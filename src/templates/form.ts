import { FieldErrors, ValidationError } from "@elements/app";

/** What a form of this package keeps while it is on screen. */
export interface FormState<T> {
  form: T;

  /** The messages under each field. */
  errors: FieldErrors<T>;

  /** The message for the whole form. */
  message: string;

  /** True from the submit until its answer. */
  busy: boolean;

  /** True once the form was accepted. */
  done: boolean;
}

export function newFormState<T>(form: T): FormState<T> {
  return { form, errors: {}, message: "", busy: false, done: false };
}

/**
 * What every form of this package does when it is submitted. It marks the
 * form busy, calls `send`, which calls the form's RPC function, and puts
 * the answer on the form. A thrown error is shown with showError.
 *
 * The form is no longer busy once the answer is in, whether the answer
 * carries a redirect or not, so a person who comes back to the page with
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
