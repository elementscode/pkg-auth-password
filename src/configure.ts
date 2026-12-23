import type { User } from "@elements/auth";
import type { ResetEmailData } from "./models";

/**
 * Plain values from the app's config.jsoc, passed as `config.authPassword`.
 */
export interface AuthPasswordOptions {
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
export interface AuthPasswordHooks {
  /**
   * Called after a correct password, before anyone is signed in. When it
   * returns a URL, the package does not sign the user in and sends the
   * browser to that URL, where another step, such as a two-factor code,
   * finishes the sign in. When it returns nothing, the package signs the
   * user in and sends the browser to auth's `afterSignIn` option.
   */
  afterPassword?: (user: User) => string | undefined | Promise<string | undefined>;

  /**
   * Called after a new account is created, inside the same `db.tx()`. A
   * throw removes the account.
   */
  onSignUp?: (user: User) => unknown;

  /**
   * Called when a reset link was made for a user, with what the reset email
   * says: who it goes to, the link, and the id of the reset. The app sends
   * its own `@email` template from it, with the package's `<ResetBody>`
   * inside. It is called in the job worker, inside the `db.tx()` that made
   * the link. A throw removes the link and runs the job again, which makes
   * a new one. The forgot-password form needs this hook.
   */
  onResetRequested?: (data: ResetEmailData) => unknown;
}

const DEFAULTS: Required<AuthPasswordOptions> = {
  path: "/account",
  signUp: "closed",
  signUpName: true,
  firstUserRoles: [],
  resetExpiresMinutes: 60,
  appUrl: "",
};

let options: Required<AuthPasswordOptions> = DEFAULTS;

let hooks: AuthPasswordHooks = {};

/**
 * Sets the package's options and hooks. Call it in the app's setup/packages.ts, which the web
 * server, the job worker and tests all run.
 *
 * @server
 */
export function configure(opts?: AuthPasswordOptions, fns?: AuthPasswordHooks): void {
  const next = { ...DEFAULTS, ...opts };

  if (next.signUp !== "open" && next.signUp !== "closed") {
    throw new Error(`@elements/auth-password: the signUp option is "open" or "closed", not "${next.signUp}".`);
  }

  options = next;
  hooks = { ...fns };
}

/** @server */
export function authPasswordOptions(): Required<AuthPasswordOptions> {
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
  throw new Error("@elements/auth-password: afterPassword() is called through afterPasswordAsync().");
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
  throw new Error("@elements/auth-password: reportSignUp() is called through reportSignUpAsync().");
}

/** @server */
export async function reportSignUpAsync(user: User): Promise<void> {
  if (hooks.onSignUp) {
    await hooks.onSignUp(user);
  }
}

/** What a function says when the app passed no `onResetRequested` hook. */
export const NO_RESET_HOOK =
  "@elements/auth-password: pass an onResetRequested function to authPassword.configure() to send the reset email.";

/**
 * True when the app passed an `onResetRequested` hook.
 *
 * @server
 */
export function hasResetHook(): boolean {
  return hooks.onResetRequested !== undefined;
}

/**
 * Calls the app's `onResetRequested` hook with the data of a reset email.
 *
 * @server
 * @redirect to=reportResetRequestedAsync
 */
export function reportResetRequested(data: ResetEmailData): void {
  throw new Error("@elements/auth-password: reportResetRequested() is called through reportResetRequestedAsync().");
}

/** @server */
export async function reportResetRequestedAsync(data: ResetEmailData): Promise<void> {
  if (!hooks.onResetRequested) {
    throw new Error(NO_RESET_HOOK);
  }

  await hooks.onResetRequested(data);
}
