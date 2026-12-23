import {
  ForbiddenError,
  NotFoundError,
  ValidationError,
  db,
  email,
  getAppUrl,
  session,
  validate,
} from "@elements/app";
import { User, createUser, findUser, findUserByEmail, isEmail, listUsers, normalizeEmail, signIn } from "@elements/identity";
import { PasswordEmail, afterPassword, hasSendEmail, passwordOptions, reportSignUp, sendEmail } from "./configure";
import { hashPassword, hashToken, newToken, verifyHash } from "./hash";
import { ResetForm, LOCK_MINUTES, MAX_FAILED_ATTEMPTS, MIN_PASSWORD_LENGTH, ForgotForm, SignInForm, SignUpForm } from "./models";
import ResetEmail from "./templates/reset-email";

/* An email address is at most 254 characters. Longer text is never counted. */
const MAX_EMAIL_LENGTH = 254;

const TOO_SHORT = `Use at least ${MIN_PASSWORD_LENGTH} characters.`;

/*
 * A hash to check a password against when the email has no user or no
 * password, so that answer takes as long as a wrong password does.
 */
let placeholderHash = "";

/**
 * Sets the password of a user, replacing the one they had. A password
 * shorter than MIN_PASSWORD_LENGTH is refused. Only the hash is stored.
 *
 * @server
 */
export function setPassword(userId: string, password: string): void {
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new ValidationError({ password: [TOO_SHORT] });
  }

  if (!findUser(userId)) {
    throw new NotFoundError("No user has this id.");
  }

  const hash = hashPassword(password);

  db.query`
    insert into password.passwords (
      userId,
      hash
    ) values (
      ${userId},
      ${hash}
    )
    on conflict (userId) do update
    set hash = excluded.hash
  `;
}

/**
 * True while an email is locked after too many wrong passwords. Every
 * password for a locked email is refused, the right one included.
 *
 * @server
 */
export function isLocked(email: string): boolean {
  return !db.query`
    select 1
    from password.attempts
    where email = ${normalizeEmail(email)}
      and lockedUntil > now()
  `.empty();
}

/*
 * Makes the checks of one email's password run one after the other. The
 * lock is held until the transaction of the caller ends. A row of
 * password.attempts exists only after a failure, so the lock is a Postgres
 * advisory lock on the email and not a lock on a row.
 */
function lockAttempts(address: string): void {
  db.query`select pg_advisory_xact_lock(hashtext(${`password.attempts:${address}`}))`;
}

/*
 * Counts a wrong password for an email. The rule is identity's Postgres
 * function identity.countFailure, which two-factor calls too: a count older
 * than LOCK_MINUTES starts again at one, the count that reaches
 * MAX_FAILED_ATTEMPTS locks the email for LOCK_MINUTES and starts again at
 * zero, and a lock that has not ended stays as it is.
 */
function recordFailure(address: string): void {
  if (address.length > MAX_EMAIL_LENGTH) {
    return;
  }

  db.query`
    insert into password.attempts as a (
      email,
      failedCount,
      lastFailedAt
    ) values (
      ${address},
      1,
      now()
    )
    on conflict (email) do update
    set
      (failedCount, lockedUntil) = (
        select
          f.nextFailedCount,
          f.nextLockedUntil
        from identity.countFailure(
          a.failedCount,
          a.lastFailedAt,
          a.lockedUntil,
          ${MAX_FAILED_ATTEMPTS}::int,
          ${LOCK_MINUTES}::int
        ) f
      ),
      lastFailedAt = now()
  `;
}

function clearFailures(address: string): void {
  db.query`
    delete from password.attempts
    where email = ${address}
  `;
}

/**
 * The user with this email, when the password is theirs. Undefined when the
 * email has no user, the password is wrong, the user is disabled, or the
 * email is locked. A wrong password is counted: MAX_FAILED_ATTEMPTS in a row
 * lock the email for LOCK_MINUTES. It does not sign anyone in.
 *
 * The lock check, the password check and the count are one transaction
 * that holds a lock on the email, so passwords sent for one email at the
 * same moment are checked one after the other, and none is checked once the
 * email is locked. A caller that calls this inside its own `db.tx()` must
 * not throw for a wrong password inside that transaction, because the throw
 * would undo the count.
 *
 * @server
 */
export function verifyPassword(email: string, password: string): User | undefined {
  const address = normalizeEmail(email);

  // A locked email is answered without waiting for the lock on the email.
  if (isLocked(address)) {
    return undefined;
  }

  return db.tx(() => {
    lockAttempts(address);

    // Read again: another request may have locked the email while this one waited.
    if (isLocked(address)) {
      return undefined;
    }

    const user = findUserByEmail(address);
    let hash = "";

    if (user) {
      const row = db.query<{ hash: string }>`
        select hash
        from password.passwords
        where userId = ${user.id}
      `.first();

      hash = row ? row.hash : "";
    }

    if (hash === "") {
      if (placeholderHash === "") {
        placeholderHash = hashPassword(newToken());
      }

      hash = placeholderHash;
    }

    const matches = verifyHash(password, hash);

    if (!user || user.disabledAt || hash === placeholderHash || !matches) {
      recordFailure(address);

      return undefined;
    }

    clearFailures(address);

    return user;
  });
}

/**
 * True when signUp takes a new account: sign-up is "open", or it is
 * "closed" and no user exists yet.
 *
 * @server
 */
export function canSignUp(): boolean {
  return passwordOptions().signUp === "open" || listUsers().length === 0;
}

/**
 * Creates a user with a password and returns the user. With sign-up
 * "closed" it works only while no user exists. The first user gets
 * `firstUserRoles`. The `onSignUp` hook runs in the same transaction. It
 * does not sign the user in.
 *
 * @server
 */
export function signUp(form: SignUpForm): User {
  validate(form, (form, errors) => {
    if (form.name.trim() === "") {
      errors.add("name", "Enter your name.");
    }

    if (!isEmail(normalizeEmail(form.email))) {
      errors.add("email", "Enter a valid email address.");
    }

    if (form.password.length < MIN_PASSWORD_LENGTH) {
      errors.add("password", TOO_SHORT);
    }
  });

  return db.tx(() => {
    // One sign-up at a time, so two people cannot both be the first user.
    db.query`select pg_advisory_xact_lock(hashtext('password.signUp'))`;

    const first = listUsers().length === 0;

    if (!first && passwordOptions().signUp !== "open") {
      throw new ForbiddenError("Sign-up is closed.");
    }

    const user = createUser({
      email: form.email,
      name: form.name,
      roles: first ? passwordOptions().firstUserRoles : [],
    });

    setPassword(user.id, form.password);
    reportSignUp(user);

    return user;
  });
}

/*
 * After a correct password the app's `afterPassword` hook decides. A URL
 * from it means another step finishes the sign in, and nobody is signed in
 * here. Nothing from it means the password was enough, and the user is
 * signed in. Either way the result is the URL the browser goes to next.
 */
function finishSignIn(user: User): string {
  const next = afterPassword(user);

  if (next) {
    return next;
  }

  signIn(user.id);

  return passwordOptions().afterSignIn;
}

/**
 * What the sign-in form does: checks the email and password, calls the
 * `afterPassword` hook, signs the user in unless the hook returned a URL,
 * and returns the URL the browser goes to next. A wrong email and a wrong
 * password throw the same ValidationError.
 *
 * @server
 */
export function submitSignIn(form: SignInForm): string {
  validate(form, (form, errors) => {
    if (form.email.trim() === "") {
      errors.add("email", "Enter your email.");
    }

    if (form.password === "") {
      errors.add("password", "Enter your password.");
    }
  });

  if (isLocked(form.email)) {
    throw new ValidationError(`Too many wrong passwords. Try again in ${LOCK_MINUTES} minutes.`);
  }

  const user = verifyPassword(form.email, form.password);

  if (!user) {
    throw new ValidationError("The email or password is wrong.");
  }

  return finishSignIn(user);
}

/**
 * What the sign-up form does: creates the account with signUp, then
 * continues as a sign in does, and returns the URL the browser goes to next.
 *
 * @server
 */
export function submitSignUp(form: SignUpForm): string {
  return finishSignIn(signUp(form));
}

/**
 * What the reset form does: sets the new password with resetPassword, which
 * ends every session of the user, then continues as a sign in does and
 * returns the URL the browser goes to next. A user with a second step, such
 * as a two-factor code, is sent to it and is not signed in here: a reset
 * link proves the person reads the email, not that they hold the second
 * factor.
 *
 * @server
 */
export function submitReset(form: ResetForm): string {
  return finishSignIn(resetPassword(form.token, form.password));
}

/* A reset that was just made: the id of its row, and the token of its link. */
interface NewReset {
  id: string;
  token: string;
}

/* Stores a reset for a user and returns it with its token. Earlier unused
   tokens of the user stop working. Only the hash of the token is stored. */
function addReset(userId: string): NewReset {
  const token = newToken();

  return db.tx(() => {
    db.query`
      update password.resets
      set usedAt = now()
      where userId = ${userId}
        and usedAt is null
    `;

    const added = db.query<{ id: string }>`
      insert into password.resets (
        userId,
        tokenHash,
        expiresAt
      ) values (
        ${userId},
        ${hashToken(token)},
        now() + ${passwordOptions().resetExpiresMinutes}::int * interval '1 minute'
      )
      returning id
    `.firstOrThrow();

    return { id: added.id, token };
  });
}

/**
 * Makes a reset link token for a user and returns it. Earlier unused tokens
 * of the user stop working. Only the hash of the token is stored.
 *
 * @server
 */
export function createReset(userId: string): string {
  return addReset(userId).token;
}

/**
 * The link in a reset email. It starts with the `appUrl` option. When that
 * is empty the link is root-relative, and the email build puts the app's
 * own URL in front of it.
 *
 * @server
 */
export function resetUrl(token: string): string {
  const options = passwordOptions();

  return `${options.appUrl.replace(/\/+$/, "")}${options.path}/reset/${token}`;
}

const RESET_SUBJECT = "Reset your password";

/* Text a person typed, such as a name, written into HTML. */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/* The link in a reset email the `sendEmail` hook is given. The hook's
   message is an HTML string that no email build reads, so a link with no
   `appUrl` option starts with the app's own URL here. */
function absoluteResetUrl(token: string): string {
  const url = resetUrl(token);

  return url.startsWith("/") ? `${getAppUrl().replace(/\/+$/, "")}${url}` : url;
}

/* The reset email for the `sendEmail` hook, with the words of the
   `reset-email` template. The key names the reset's row, so a reset is
   sent once however many times the hook is given it. */
function resetMessage(user: User, reset: NewReset): PasswordEmail {
  const url = absoluteResetUrl(reset.token);
  const minutes = passwordOptions().resetExpiresMinutes;
  const how = `Use this link to choose a new password. It works once, for the next ${minutes} minutes.`;
  const ignore = "If you did not ask for this, ignore this email. Your password stays the same.";

  const html = [
    `<h1>${RESET_SUBJECT}</h1>`,
    `<p>Hello ${escapeHtml(user.name)},</p>`,
    `<p>${how}</p>`,
    `<p><a class="button" href="${escapeHtml(url)}">Choose a new password</a></p>`,
    `<p>${ignore}</p>`,
  ].join("\n");

  const text = [
    RESET_SUBJECT,
    `Hello ${user.name},`,
    how,
    `Choose a new password: ${url}`,
    ignore,
  ].join("\n\n");

  return {
    to: user.email,
    subject: RESET_SUBJECT,
    html,
    text,
    kind: "transactional",
    userId: user.id,
    idempotencyKey: `password-reset:${reset.id}`,
  };
}

/**
 * Emails a link to choose a new password, when the email is an active user.
 * The email goes through the app's `sendEmail` hook when one was passed,
 * and through Elements' `email()` otherwise. It returns nothing and throws
 * nothing either way, so the caller cannot tell whether the email exists.
 *
 * @server
 */
export function requestReset(address: string): void {
  const user = findUserByEmail(address);

  if (!user || user.disabledAt) {
    return;
  }

  const reset = addReset(user.id);

  try {
    if (hasSendEmail()) {
      sendEmail(resetMessage(user, reset));
    }
    else {
      email({
        to: user.email,
        subject: RESET_SUBJECT,
        body: new ResetEmail({
          name: user.name,
          url: resetUrl(reset.token),
          minutes: passwordOptions().resetExpiresMinutes,
        }),
      });
    }
  } catch (err) {
    // The log gets the reason, never the token or the address.
    console.error("@elements/password: the reset email was not sent.", err instanceof Error ? err.message : "");
  }
}

/**
 * What the forgot-password form does: refuses text that is not an email
 * address, then calls requestReset.
 *
 * @server
 */
export function submitForgot(form: ForgotForm): void {
  validate(form, (form, errors) => {
    if (!isEmail(normalizeEmail(form.email))) {
      errors.add("email", "Enter a valid email address.");
    }
  });

  requestReset(form.email);
}

/**
 * True when a reset token can still be used.
 *
 * @server
 */
export function resetIsValid(token: string): boolean {
  return !db.query`
    select 1
    from password.resets
    where tokenHash = ${hashToken(token)}
      and usedAt is null
      and expiresAt > now()
  `.empty();
}

/**
 * Sets a new password with the token from a reset email, and returns the
 * user. A token works once and until it expires. The user's lock is cleared
 * and their sessions on every device are ended. It does not sign the user
 * in.
 *
 * @server
 */
export function resetPassword(token: string, password: string): User {
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new ValidationError({ password: [TOO_SHORT] });
  }

  return db.tx(() => {
    const reset = db.query<{ userId: string }>`
      update password.resets
      set usedAt = now()
      where tokenHash = ${hashToken(token)}
        and usedAt is null
        and expiresAt > now()
      returning userId
    `.first();

    const user = reset ? findUser(reset.userId) : undefined;

    if (!user || user.disabledAt) {
      throw new ValidationError("This link is not valid or has expired. Ask for a new one.");
    }

    setPassword(user.id, password);
    clearFailures(user.email);

    // The session holds only a user id. Signing the person in and then
    // ending every session of that user signs out every device, this one
    // included, so the next sign in anywhere needs the new password.
    session.login(user.id);
    session.logout(true);

    return user;
  });
}
