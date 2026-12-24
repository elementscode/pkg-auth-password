/** A password must have at least this many characters. */
export const MIN_PASSWORD_LENGTH = 10;

/** This many wrong passwords in a row lock an email. */
export const MAX_FAILED_ATTEMPTS = 5;

/** How long an email stays locked, and how long a wrong password counts. */
export const LOCK_MINUTES = 15;

/**
 * A user is sent one reset email in this many minutes. A request made while
 * a link from that time still works sends no second email.
 */
export const RESET_EMAIL_MINUTES = 5;

/**
 * The message under the email field of the sign-up form when the email is
 * already a user. The sign-up page puts a link to the sign-in page after it.
 */
export const EMAIL_TAKEN = "This email already has an account.";

/**
 * What one reset email says. The `onResetRequested` hook is given it, the
 * app passes it to its own `@email` template, and `<ResetBody>` draws it.
 */
export interface ResetEmailData {
  /** The user's email address, which the email is sent to. */
  to: string;

  /**
   * The user's name as it is stored, which a person typed at sign-up.
   * `<ResetBody>` does not draw it.
   */
  name: string;

  /** The subject of the email, which `<ResetBody>` also draws as its heading. */
  subject: string;

  /**
   * The token of the reset. The app joins it to its own URL and the route of
   * its reset page, such as `${getAppUrl()}/account/reset/${token}`, and
   * passes that link to `<ResetBody>` as `url`. The page's `load` reads the
   * token from `req.params.token`.
   */
  token: string;

  /** How many minutes the link works for. */
  minutes: number;

  /** The id of the user in `auth.users`. */
  userId: string;

  /**
   * The id of the reset's row in `authPassword.resets`. Each link has its own,
   * so an app that must send a message once keys the send on it.
   */
  resetId: string;
}

/**
 * What a form that finishes with a correct password answers: the sign-in
 * form, the sign-up form and the form that chooses a new password. The
 * page reads it and opens one of its `links`.
 */
export interface PasswordResult {
  /** True when the person is now signed in. The page opens `links.afterSignIn`. */
  signedIn: boolean;

  /**
   * What the app's `afterPassword` hook returned when another step finishes
   * the sign in, such as the token of a two-factor challenge. The page
   * opens `links.nextStep(challenge)`. It is "" when `signedIn` is true.
   */
  challenge: string;
}

/**
 * The two addresses a page opens after a correct password. Each page's
 * `links` has them, and the app's page passes them.
 */
export interface AfterPasswordLinks {
  /** Where a person goes once signed in. */
  afterSignIn: string;

  /**
   * The app's page for the step that finishes a sign in, given what the
   * `afterPassword` hook returned. `null` when the app has no such page,
   * which is right for an app that passes no `afterPassword` hook. With
   * `null`, a form whose answer carries a challenge stays on its page and
   * shows the message for a failed submit.
   */
  nextStep: ((challenge: string) => string) | null;
}

/** The values of the sign-in form. */
export interface SignInForm {
  email: string;
  password: string;
}

/** The values of the sign-up form, and the argument of signUp. */
export interface SignUpForm {
  email: string;
  name: string;
  password: string;

  /**
   * The value after `#setup=` in the sign-up page's address, which the page
   * reads in the browser and sends with the form. The sign-up that sends the app's `ownerSetupSecret`
   * creates the owner account.
   */
  setup?: string;
}

/** The values of the forgot-password form. */
export interface ForgotForm {
  email: string;
}

/** The values of the form that chooses a new password. */
export interface ResetForm {
  token: string;
  password: string;
}
