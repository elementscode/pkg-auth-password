import { ForbiddenError, NotFoundError, ValidationError, db, session, validate } from "@elements/app";
import {
  User,
  createUser,
  currentUser,
  findUser,
  findUserByEmail,
  hasUsers,
  hashToken,
  isEmail,
  listUsers,
  newToken,
  normalizeEmail,
  normalizeRoles,
  signIn,
} from "@elements/auth";
import { NO_RESET_HOOK, afterPassword, authPasswordOptions, hasResetHook, reportSignUp } from "./configure";
import { hashPassword, sameSecret, verifyHash } from "./hash";
import { SendResetJob } from "./jobs/send-reset";
import {
  EMAIL_TAKEN,
  ForgotForm,
  LOCK_MINUTES,
  MAX_FAILED_ATTEMPTS,
  MIN_PASSWORD_LENGTH,
  PasswordResult,
  ResetForm,
  SignInForm,
  SignUpForm,
} from "./models";

const TOO_SHORT = `Use at least ${MIN_PASSWORD_LENGTH} characters.`;

/*
 * A hash to check a password against when the email has no user or no
 * password, so that answer takes as long as a wrong password does.
 */
let placeholderHash = "";

/*
 * The sessions a new password ends, called by setPassword. A user who sets
 * their own password keeps the session that set it and loses every other
 * one. A password set for a user by anyone else, or by a job or a script,
 * ends every session of that user. `session` of `@elements/app` has a call
 * for neither yet, so each branch is the one line that call goes on, and
 * setPassword ends no session today. resetPassword ends the user's sessions
 * itself.
 */
function endSessionsAfterPassword(userId: string): void {
  if (session.isLoggedIn() && session.userId() === userId) {
    // The call that ends every session of the signed-in user but this one.
    return;
  }

  // The call that ends every session of the user with this id.
}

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
    insert into authPassword.passwords (
      userId,
      hash
    ) values (
      ${userId},
      ${hash}
    )
    on conflict (userId) do update
    set hash = excluded.hash
  `;

  endSessionsAfterPassword(userId);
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
    from authPassword.attempts
    where email = ${normalizeEmail(email)}
      and lockedUntil > now()
  `.empty();
}

/*
 * Makes the checks of one email's password run one after the other. The
 * lock is held until the transaction of the caller ends. A row of
 * authPassword.attempts exists only after a failure, so the lock is a Postgres
 * advisory lock on the email and not a lock on a row.
 */
function lockAttempts(address: string): void {
  db.query`select pg_advisory_xact_lock(hashtext(${`authPassword.attempts:${address}`}))`;
}

/*
 * Counts a wrong password for an email. The rule is auth's Postgres
 * function auth.countFailure, which two-factor calls too: a count older
 * than LOCK_MINUTES starts again at one, the count that reaches
 * MAX_FAILED_ATTEMPTS locks the email for LOCK_MINUTES and starts again at
 * zero, and a lock that has not ended stays as it is. Text that is not the
 * address of one mailbox, which is at most 254 characters, is no user's
 * email and is never stored.
 */
function recordFailure(address: string): void {
  if (!isEmail(address)) {
    return;
  }

  db.query`
    insert into authPassword.attempts as a (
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
        from auth.countFailure(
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
    delete from authPassword.attempts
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
        from authPassword.passwords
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

/*
 * True when the app has its owner account. With `firstUserRoles` it is a
 * user who holds one of those roles, however that user was added. With no
 * `firstUserRoles` it is any user.
 */
function hasOwner(): boolean {
  const roles = normalizeRoles(authPasswordOptions().firstUserRoles);

  if (roles.length === 0) {
    return hasUsers();
  }

  return listUsers().some((user) => user.roles.some((role) => roles.includes(role)));
}

/**
 * True when a sign-up that sends this `setup` value creates the owner
 * account: the value is the app's `ownerSetupSecret`, and the app has no
 * owner account yet. The users are read only for the right secret.
 *
 * @server
 */
export function createsOwner(setup: string | undefined): boolean {
  if (typeof setup !== "string" || !sameSecret(setup, authPasswordOptions().ownerSetupSecret)) {
    return false;
  }

  return !hasOwner();
}

/**
 * True when signUp takes a new account: sign-up is "open", or `setup` is
 * the app's `ownerSetupSecret` and the app has no owner account yet.
 *
 * @server
 */
export function canSignUp(setup?: string): boolean {
  return authPasswordOptions().signUp === "open" || createsOwner(setup);
}

/**
 * Creates a user with a password and returns the user. A form whose
 * `setup` is the app's `ownerSetupSecret` creates the owner account, with
 * `firstUserRoles`, while no user holds one of those roles, whatever the
 * `signUp` option is. Every other form creates a user with no role when
 * sign-up is "open" and is refused when it is "closed". The `onSignUp`
 * hook runs in the same transaction. It does not sign the user in. A blank
 * name is refused unless the `signUpName` option is false. An email that
 * is already a user is refused with EMAIL_TAKEN as the email field's
 * message.
 *
 * @server
 */
export function signUp(form: SignUpForm): User {
  validate(form, (form, errors) => {
    if (authPasswordOptions().signUpName && form.name.trim() === "") {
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
    // One sign-up at a time, so two people who send the setup secret at the
    // same moment cannot both create the owner account.
    db.query`select pg_advisory_xact_lock(hashtext('authPassword.signUp'))`;

    const owner = createsOwner(form.setup);

    if (!owner && authPasswordOptions().signUp !== "open") {
      throw new ForbiddenError("Sign-up is closed.");
    }

    if (findUserByEmail(normalizeEmail(form.email))) {
      throw new ValidationError({ email: [EMAIL_TAKEN] });
    }

    const user = createUser({
      email: form.email,
      name: form.name,
      roles: owner ? authPasswordOptions().firstUserRoles : [],
    });

    setPassword(user.id, form.password);
    reportSignUp(user);

    return user;
  });
}

/*
 * After a correct password the app's `afterPassword` hook decides. A
 * challenge from it means another step finishes the sign in, and nobody is
 * signed in here. Nothing from it means the password was enough, and the
 * user is signed in. The result says which happened and names no address:
 * the page that asked opens one of its own links.
 */
function finishSignIn(user: User): PasswordResult {
  const challenge = afterPassword(user);

  if (challenge) {
    return { signedIn: false, challenge };
  }

  signIn(user.id);

  return { signedIn: true, challenge: "" };
}

/**
 * What the sign-in form does: checks the email and password, calls the
 * `afterPassword` hook, signs the user in unless the hook returned a
 * challenge, and returns which happened. A wrong email and a wrong
 * password throw the same ValidationError.
 *
 * @server
 */
export function submitSignIn(form: SignInForm): PasswordResult {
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
 * continues as a sign in does, and returns what a sign in returns.
 *
 * A person who signed up, went back in the browser and submits the form
 * again is already signed in as the user with the form's email. No second
 * account is made, and the answer is that the person is signed in.
 *
 * @server
 */
export function submitSignUp(form: SignUpForm): PasswordResult {
  const signedIn = currentUser();

  if (signedIn && signedIn.email === normalizeEmail(form.email)) {
    return { signedIn: true, challenge: "" };
  }

  return finishSignIn(signUp(form));
}

/**
 * What the reset form does: sets the new password with resetPassword, which
 * ends every session of the user, then continues as a sign in does and
 * returns what a sign in returns. A user with a second step, such as a
 * two-factor code, gets its challenge and is not signed in here: a reset
 * link proves the person reads the email, not that they hold the second
 * factor.
 *
 * @server
 */
export function submitReset(form: ResetForm): PasswordResult {
  return finishSignIn(resetPassword(form.token, form.password));
}

/**
 * Asks for a reset link to be emailed to an address. It schedules a
 * SendResetJob and does nothing else: it does not look the address up. The
 * job makes a link when the address is an active user, and the app's
 * `onResetRequested` hook emails it. The work done here is the same for
 * every address, and so is the answer, so the caller cannot tell whether
 * the email exists, by the answer or by how long the answer takes. With no
 * `onResetRequested` hook no email could be sent, so it schedules no job
 * and writes one line to the server log that says so. The answer is the
 * same as with a hook, for every address, so the forgot page shows a
 * visitor the same message.
 *
 * @server
 */
export function requestReset(address: string): void {
  if (!hasResetHook()) {
    console.warn(NO_RESET_HOOK);

    return;
  }

  new SendResetJob({ email: normalizeEmail(address) }).schedule();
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
    from authPassword.resets
    where tokenHash = ${hashToken(token)}
      and usedAt is null
      and expiresAt > now()
  `.empty();
}

/**
 * Sets a new password with the token from a reset email, and returns the
 * user. A token works once and until it expires. The user's other unused
 * links stop working, their lock is cleared and their sessions on every
 * device are ended. It does not sign the user in.
 *
 * @server
 */
export function resetPassword(token: string, password: string): User {
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new ValidationError({ password: [TOO_SHORT] });
  }

  return db.tx(() => {
    // The row of a link is removed when the link is used, so a token is
    // found once. Of two requests with one token, the second finds no row.
    const reset = db.query<{ userId: string }>`
      delete from authPassword.resets
      where tokenHash = ${hashToken(token)}
        and usedAt is null
        and expiresAt > now()
      returning userId
    `.first();

    const user = reset ? findUser(reset.userId) : undefined;

    if (!user || user.disabledAt) {
      throw new ValidationError("This link is not valid or has expired. Ask for a new one.");
    }

    // Every other link sent to the user stops working with this one, and
    // its row is removed too.
    db.query`
      delete from authPassword.resets
      where userId = ${user.id}
    `;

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
