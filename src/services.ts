import { ForbiddenError, NotFoundError, ValidationError, db, email, session, validate } from "@elements/app";
import { User, createUser, findUser, findUserByEmail, isEmail, listUsers, normalizeEmail, signIn } from "@elements/identity";
import { afterPassword, passwordOptions, reportSignUp } from "./configure";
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
 * Counts a wrong password for an email. A count older than LOCK_MINUTES
 * starts again at one. The count that reaches MAX_FAILED_ATTEMPTS locks the
 * email for LOCK_MINUTES and starts again at zero.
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
      failedCount = case
        when a.lastFailedAt < now() - ${LOCK_MINUTES}::int * interval '1 minute' then 1
        when a.failedCount + 1 >= ${MAX_FAILED_ATTEMPTS}::int then 0
        else a.failedCount + 1
      end,
      lockedUntil = case
        when a.lastFailedAt < now() - ${LOCK_MINUTES}::int * interval '1 minute' then null
        when a.failedCount + 1 >= ${MAX_FAILED_ATTEMPTS}::int then now() + ${LOCK_MINUTES}::int * interval '1 minute'
        else null
      end,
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
 * @server
 */
export function verifyPassword(email: string, password: string): User | undefined {
  const address = normalizeEmail(email);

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

/**
 * Makes a reset link token for a user and returns it. Earlier unused tokens
 * of the user stop working. Only the hash of the token is stored.
 *
 * @server
 */
export function createReset(userId: string): string {
  const token = newToken();

  db.tx(() => {
    db.query`
      update password.resets
      set usedAt = now()
      where userId = ${userId}
        and usedAt is null
    `;

    db.query`
      insert into password.resets (
        userId,
        tokenHash,
        expiresAt
      ) values (
        ${userId},
        ${hashToken(token)},
        now() + ${passwordOptions().resetExpiresMinutes}::int * interval '1 minute'
      )
    `;
  });

  return token;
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

/**
 * Emails a link to choose a new password, when the email is an active user.
 * It returns nothing and throws nothing either way, so the caller cannot
 * tell whether the email exists.
 *
 * @server
 */
export function requestReset(address: string): void {
  const user = findUserByEmail(address);

  if (!user || user.disabledAt) {
    return;
  }

  const token = createReset(user.id);

  try {
    email({
      to: user.email,
      subject: "Reset your password",
      body: new ResetEmail({
        name: user.name,
        url: resetUrl(token),
        minutes: passwordOptions().resetExpiresMinutes,
      }),
    });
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
