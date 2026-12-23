import type { User } from "@elements/identity";

/**
 * Plain values from the app's config.jsoc, passed as `config.password`.
 */
export interface PasswordOptions {
  /** The path the app routes the pages under. Links in the pages start with it. */
  path?: string;

  /**
   * "open": anyone can create an account. "closed": sign-up works only while
   * no user exists, so the first person creates the owner account. The type
   * is string because a value read from config.jsoc is a string. Any other
   * value is refused by configure.
   */
  signUp?: "open" | "closed";

  /**
   * True: the sign-up form asks for a name, and signUp refuses a blank one.
   * False: the form has an email field and a password field, and a new
   * user's name is "" until the app sets one.
   */
  signUpName?: boolean;

  /** The roles given to the first user who signs up. */
  firstUserRoles?: string[];

  /** How long the link in a reset email works. */
  resetExpiresMinutes?: number;

  /**
   * The base URL for the link in the reset email, such as
   * "https://app.example.com". When empty, the link uses the app's own URL
   * for the active environment.
   */
  appUrl?: string;
}

/**
 * Functions the app passes to the package. A name starting with `on` is an
 * event the package reports. `afterPassword` is a function the app supplies.
 */
export interface PasswordHooks {
  /**
   * Called after a correct password, before anyone is signed in. When it
   * returns a URL, the package does not sign the user in and sends the
   * browser to that URL, where another step, such as a two-factor code,
   * finishes the sign in. When it returns nothing, the package signs the
   * user in and sends the browser to identity's `afterSignIn` option.
   */
  afterPassword?: (user: User) => string | undefined | Promise<string | undefined>;

  /**
   * Called after a new account is created, inside the same `db.tx()`. A
   * throw removes the account.
   */
  onSignUp?: (user: User) => unknown;

  /**
   * Sends the reset email, in place of Elements' `email()`. An app that
   * sends its mail through a function of its own passes one that sends this
   * message through it, so the reset email is recorded and laid out as
   * every other message of the app. It is called in the job worker. A throw
   * runs the job again, with a new link. With no `sendEmail` passed, the
   * package sends its own `reset-email` template.
   */
  sendEmail?: (message: PasswordEmail) => unknown;
}

/** The reset email as the `sendEmail` hook is given it. */
export interface PasswordEmail {
  /** The user's email address. */
  to: string;

  /** One line. */
  subject: string;

  /** The content, with no `<html>` or `<body>`. The link is absolute, and the user's name is escaped. */
  html: string;

  /** The same content as plain text. */
  text: string;

  /** The id of the user in `identity.users`. */
  userId: string;

  /**
   * The id of the reset's row in `password.resets`. Each link has its own,
   * so an app that must send a message once keys the send on it.
   */
  resetId: string;
}

const DEFAULTS: Required<PasswordOptions> = {
  path: "/account",
  signUp: "closed",
  signUpName: true,
  firstUserRoles: [],
  resetExpiresMinutes: 60,
  appUrl: "",
};

let options: Required<PasswordOptions> = DEFAULTS;

let hooks: PasswordHooks = {};

/**
 * Sets the package's options and hooks. Call it in the app's setup/packages.ts, which the web
 * server, the job worker and tests all run.
 *
 * @server
 */
export function configure(opts?: PasswordOptions, fns?: PasswordHooks): void {
  const next = { ...DEFAULTS, ...opts };

  if (next.signUp !== "open" && next.signUp !== "closed") {
    throw new Error(`@elements/password: the signUp option is "open" or "closed", not "${next.signUp}".`);
  }

  options = next;
  hooks = { ...fns };
}

/** @server */
export function passwordOptions(): Required<PasswordOptions> {
  return options;
}

/*
 * A hook the app passes can query the database, and the build then makes it
 * async. Each hook is called through a function with a `@redirect` build tag
 * that names its async version, so the build awaits the call here and in
 * every caller, and the callers stay written as plain calls.
 */

/**
 * Calls the app's `afterPassword` hook and returns the URL it gave, or
 * undefined when no hook was passed or it returned nothing.
 *
 * @server
 * @redirect to=afterPasswordAsync
 */
export function afterPassword(user: User): string | undefined {
  throw new Error("@elements/password: afterPassword() is called through afterPasswordAsync().");
}

/** @server */
export async function afterPasswordAsync(user: User): Promise<string | undefined> {
  if (!hooks.afterPassword) {
    return undefined;
  }

  return (await hooks.afterPassword(user)) || undefined;
}

/**
 * Calls the app's `onSignUp` hook, when one was passed.
 *
 * @server
 * @redirect to=reportSignUpAsync
 */
export function reportSignUp(user: User): void {
  throw new Error("@elements/password: reportSignUp() is called through reportSignUpAsync().");
}

/** @server */
export async function reportSignUpAsync(user: User): Promise<void> {
  if (hooks.onSignUp) {
    await hooks.onSignUp(user);
  }
}

/**
 * True when the app passed a `sendEmail` hook.
 *
 * @server
 */
export function hasSendEmail(): boolean {
  return hooks.sendEmail !== undefined;
}

/**
 * Gives a message to the app's `sendEmail` hook.
 *
 * @server
 * @redirect to=sendEmailAsync
 */
export function sendEmail(message: PasswordEmail): void {
  throw new Error("@elements/password: sendEmail() is called through sendEmailAsync().");
}

/** @server */
export async function sendEmailAsync(message: PasswordEmail): Promise<void> {
  if (!hooks.sendEmail) {
    throw new Error("@elements/password: no sendEmail function was passed to password.configure().");
  }

  await hooks.sendEmail(message);
}
