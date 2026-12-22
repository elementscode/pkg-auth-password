import { redirect, validate } from "@elements/app";
import { isEmail, normalizeEmail } from "@elements/identity";
import { ForgotForm, ResetForm, SignInForm, SignUpForm } from "./models";
import { requestReset, resetPassword, submitSignIn, submitSignUp } from "./services";

/*
 * These are the functions the package's forms call. They are public: a
 * person who is not signed in calls them, so none calls `authorize`.
 */

/**
 * Checks an email and password from the sign-in form, then signs the user
 * in or sends the browser to the next step. The answer to a wrong email and
 * to a wrong password is the same.
 *
 * @rpc
 */
export function signInWithPassword(form: SignInForm): void {
  redirect(submitSignIn(form));
}

/**
 * Creates an account from the sign-up form and signs the new user in.
 *
 * @rpc
 */
export function signUpWithPassword(form: SignUpForm): void {
  redirect(submitSignUp(form));
}

/**
 * Emails a reset link from the forgot-password form. The answer is the same
 * whether or not the email is a user.
 *
 * @rpc
 */
export function sendReset(form: ForgotForm): void {
  validate(form, (form, errors) => {
    if (!isEmail(normalizeEmail(form.email))) {
      errors.add("email", "Enter a valid email address.");
    }
  });

  requestReset(form.email);
}

/**
 * Sets the new password from the reset form. The person then signs in with
 * it, so every step of sign in still applies.
 *
 * @rpc
 */
export function chooseNewPassword(form: ResetForm): void {
  resetPassword(form.token, form.password);
}
