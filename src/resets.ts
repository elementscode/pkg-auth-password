import { NotFoundError, db } from "@elements/app";
import { User, findUser, findUserByEmail, hashToken, newToken } from "@elements/auth";
import { authPasswordOptions, reportResetRequested } from "./configure";
import { RESET_EMAIL_MINUTES, ResetEmailData } from "./models";

/*
 * Reset links: making one, and handing the data of its email to the app.
 * SendResetJob calls deliverReset, so the request that asks for a link does
 * the same work whether or not the email is a user.
 */

/* The subject of the reset email, and the heading of its body. */
const RESET_SUBJECT = "Reset your password";

/* A reset that was just made: the id of its row, and the token of its link. */
interface NewReset {
  id: string;
  token: string;
}

/* Stores a reset for a user and returns it with its token. Only the hash of
   the token is stored. The user's earlier links keep working until one of
   them is used or they expire, so asking for a link for someone else's
   email does not stop the link that person is about to open. */
function addReset(userId: string): NewReset {
  const token = newToken();

  const added = db.query<{ id: string }>`
    insert into authPassword.resets (
      userId,
      tokenHash,
      expiresAt
    ) values (
      ${userId},
      ${hashToken(token)},
      now() + ${authPasswordOptions().resetExpiresMinutes}::int * interval '1 minute'
    )
    returning id
  `.firstOrThrow();

  return { id: added.id, token };
}

/**
 * Makes a reset link token for a user and returns it. Only the hash of the
 * token is stored. The package's tests make their tokens with it.
 *
 * @server
 */
export function createReset(userId: string): string {
  return addReset(userId).token;
}

/* Makes a reset token for a user and returns what its email says. The app
   makes the link: it joins the token to its own URL and its reset route. */
function newResetEmail(user: User): ResetEmailData {
  const reset = addReset(user.id);

  return {
    to: user.email,
    name: user.name,
    subject: RESET_SUBJECT,
    token: reset.token,
    minutes: authPasswordOptions().resetExpiresMinutes,
    userId: user.id,
    resetId: reset.id,
  };
}

/**
 * Makes a reset token for a user and returns the data of its email, which
 * `<ResetBody>` draws with the link the app makes from the token. An app
 * calls it to send a reset email of its own
 * accord, such as for a user an owner has just added. Throws a
 * NotFoundError for an id that is not a user.
 *
 * @server
 */
export function resetEmailData(userId: string): ResetEmailData {
  const user = findUser(userId);

  if (!user) {
    throw new NotFoundError("No user has this id.");
  }

  return newResetEmail(user);
}

/*
 * Removes every reset whose link no longer works because its time ran out.
 * A link that was used is removed by resetPassword when it is used.
 */
function removeExpiredResets(): void {
  db.query`
    delete from authPassword.resets
    where expiresAt <= now()
  `;
}

/* True when a link that still works was made for the user in the last RESET_EMAIL_MINUTES. */
function hasRecentReset(userId: string): boolean {
  return !db.query`
    select 1
    from authPassword.resets
    where userId = ${userId}
      and usedAt is null
      and expiresAt > now()
      and createdAt > now() - ${RESET_EMAIL_MINUTES}::int * interval '1 minute'
  `.empty();
}

/**
 * Makes a reset link and gives the data of its email to the app's
 * `onResetRequested` hook, when the address is an active user. For any
 * other address it does nothing. The link and the hook are one `db.tx()`,
 * so a hook that throws removes the link. SendResetJob calls it, and the
 * throw runs the job again, which makes a new link.
 *
 * A user gets one email in RESET_EMAIL_MINUTES: while a link made in that
 * time still works, a further request makes no link and calls no hook, and
 * the person uses the email they have. Requests for one user at the same
 * moment are taken one after the other, so they send one email. Each call
 * removes the links whose time ran out.
 *
 * @server
 */
export function deliverReset(address: string): void {
  removeExpiredResets();

  const user = findUserByEmail(address);

  if (!user || user.disabledAt) {
    return;
  }

  db.tx(() => {
    db.query`select pg_advisory_xact_lock(hashtext(${`authPassword.resets:${user.id}`}))`;

    if (hasRecentReset(user.id)) {
      return;
    }

    reportResetRequested(newResetEmail(user));
  });
}
