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
