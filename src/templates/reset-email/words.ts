/*
 * The words of the reset email, written once. The `reset-email` template
 * shows them, and the message the `sendEmail` hook is given is built from
 * them too, so the two emails read the same.
 */

/** The subject of the reset email, and its heading. */
export const RESET_SUBJECT = "Reset your password";

/** The text of the link in the reset email. */
export const RESET_ACTION = "Choose a new password";

/** The last paragraph of the reset email. */
export const RESET_IGNORE = "If you did not ask for this, ignore this email. Your password stays the same.";

/** The first line of the reset email. */
export function resetGreeting(name: string): string {
  return `Hello ${name},`;
}

/** The paragraph above the link. `minutes` is how long the link works. */
export function resetHow(minutes: number): string {
  return `Use this link to choose a new password. It works once, for the next ${minutes} minutes.`;
}
