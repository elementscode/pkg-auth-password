import { db, email, getAppUrl } from "@elements/app";
import { User, findUserByEmail, hashToken, newToken } from "@elements/identity";
import { PasswordEmail, hasSendEmail, passwordOptions, sendEmail } from "./configure";
import ResetEmail from "./templates/reset-email";
import { RESET_ACTION, RESET_IGNORE, RESET_SUBJECT, resetGreeting, resetHow } from "./templates/reset-email/words";

/*
 * Reset links: making one, and emailing it. SendResetJob calls
 * sendResetEmail, so the request that asks for a link does the same work
 * whether or not the email is a user.
 */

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
   `reset-email` template. */
function resetMessage(user: User, reset: NewReset): PasswordEmail {
  const url = absoluteResetUrl(reset.token);
  const minutes = passwordOptions().resetExpiresMinutes;

  const html = [
    `<h1>${RESET_SUBJECT}</h1>`,
    `<p>${escapeHtml(resetGreeting(user.name))}</p>`,
    `<p>${resetHow(minutes)}</p>`,
    `<p><a class="button" href="${escapeHtml(url)}">${RESET_ACTION}</a></p>`,
    `<p>${RESET_IGNORE}</p>`,
  ].join("\n");

  const text = [
    RESET_SUBJECT,
    resetGreeting(user.name),
    resetHow(minutes),
    `${RESET_ACTION}: ${url}`,
    RESET_IGNORE,
  ].join("\n\n");

  return {
    to: user.email,
    subject: RESET_SUBJECT,
    html,
    text,
    userId: user.id,
    resetId: reset.id,
  };
}

/**
 * Makes a reset link and emails it, when the address is an active user. For
 * any other address it does nothing. The email goes through the app's
 * `sendEmail` hook when one was passed, and through Elements' `email()`
 * otherwise. SendResetJob calls it. A failed send throws, so the job runs
 * again and sends a new link.
 *
 * @server
 */
export function sendResetEmail(address: string): void {
  const user = findUserByEmail(address);

  if (!user || user.disabledAt) {
    return;
  }

  const reset = addReset(user.id);

  if (hasSendEmail()) {
    sendEmail(resetMessage(user, reset));

    return;
  }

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
