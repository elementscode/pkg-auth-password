import { FieldErrors, ValidationError, redirect } from "@elements/app";
import { AfterPasswordLinks, PasswordResult } from "../models";

/**
 * What a form of this package keeps while it is on screen, with T the
 * values the form sends. The values of the fields are not here: each field
 * is bound to a member of the page's `data`, such as `data.email`, so a
 * test or a script fills the form by assigning to the page's data, as
 * `$.data.email = "ada@example.test"`, and the form sends what `data` holds.
 */
export interface FormState<T> {
  /** The messages under each field. */
  errors: FieldErrors<T>;

  /** The message for the whole form. */
  message: string;

  /** True from the submit until its answer. */
  busy: boolean;

  /** True once the form was accepted. */
  done: boolean;
}

export function newFormState<T>(): FormState<T> {
  return { errors: {}, message: "", busy: false, done: false };
}

/* What the fragment of the owner's sign-up link starts with: /signup#setup=<secret>. */
const SETUP_FRAGMENT = "#setup=";

/**
 * The setup value of a page address's fragment, the part from "#", or ""
 * when the fragment is not "#setup=" and a value. The owner's link to the
 * sign-up page carries the setup secret there, because a browser sends the
 * fragment to no server.
 */
export function setupFromFragment(fragment: string): string {
  if (!fragment.startsWith(SETUP_FRAGMENT)) {
    return "";
  }

  const value = fragment.slice(SETUP_FRAGMENT.length);

  try {
    return decodeURIComponent(value);
  } catch (err) {
    return value;
  }
}

/**
 * The address of the page that follows a correct password, from the page's
 * own links: where a signed-in person goes, or the app's page for the step
 * that finishes the sign in. It is null when the answer carries a challenge
 * and the app passed `nextStep: null`, because the app has no page for it.
 */
export function nextAddress(result: PasswordResult, links: AfterPasswordLinks): string | null {
  if (result.signedIn) {
    return links.afterSignIn;
  }

  if (links.nextStep === null) {
    return null;
  }

  return links.nextStep(result.challenge);
}

/**
 * Opens the page that follows a correct password. The server answers what
 * happened and names no address, so the address is one of the page's links.
 * With no address to open it throws, so the form stays on its page and
 * shows the message for a failed submit.
 */
export function continueTo(result: PasswordResult, links: AfterPasswordLinks): void {
  const address = nextAddress(result, links);

  if (address === null) {
    throw new Error();
  }

  redirect(address);
}

/**
 * What every form of this package does when it is submitted. It marks the
 * form busy, calls `send`, which calls the form's RPC function, and puts
 * the answer on the form. A thrown error is shown with showError.
 *
 * The form is no longer busy once the answer is in, whether the page then
 * opens another or not, so a person who comes back to the page with
 * the browser's Back button finds a form they can submit. With `done` true
 * the form is also marked done.
 *
 * A form that is already busy is not sent again, so Enter pressed twice
 * before the answer calls the RPC function once.
 */
export async function submitForm<T>(state: FormState<T>, send: () => unknown, done: boolean = false): Promise<void> {
  if (state.busy) {
    return;
  }

  state.busy = true;

  try {
    await send();

    state.errors = {};
    state.message = "";
    state.busy = false;

    if (done) {
      state.done = true;
    }
  } catch (err) {
    showError(state, err);
  }
}

/**
 * Puts a thrown error on the form. A ValidationError with messages for
 * fields shows them under the fields. Any other message shows above the
 * form.
 */
export function showError<T>(state: FormState<T>, err: unknown): void {
  state.busy = false;
  state.errors = {};
  state.message = "Something went wrong. Try again.";

  if (err instanceof ValidationError) {
    const errors: FieldErrors<T> = err.errors ?? {};

    if (Object.keys(errors).length > 0) {
      state.errors = errors;
      state.message = "";

      return;
    }
  }

  if (err instanceof Error && err.message) {
    state.message = err.message;
  }
}
