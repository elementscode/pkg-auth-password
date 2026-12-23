import { ForgotForm, PasswordResult, ResetForm, SignInForm, SignUpForm } from "./models";
import { submitForgot, submitReset, submitSignIn, submitSignUp } from "./services";

/*
 * These are the functions the package's forms call. They are public: a
 * person who is not signed in calls them, so none calls `authorize`. None
 * sends the browser anywhere: each answers what happened, and the page that
 * called it opens one of the links the app's page passed it.
 */

/**
 * Checks an email and password from the sign-in form, then signs the user
 * in, or answers with the challenge of the step that finishes the sign in.
 * The answer to a wrong email and to a wrong password is the same.
 *
 * @rpc
 */
export function signInWithPassword(form: SignInForm): PasswordResult {
  return submitSignIn(form);
}

/**
 * Creates an account from the sign-up form and signs the new user in.
 *
 * @rpc
 */
export function signUpWithPassword(form: SignUpForm): PasswordResult {
  return submitSignUp(form);
}

/**
 * Emails a reset link from the forgot-password form. The answer is the same
 * whether or not the email is a user.
 *
 * @rpc
 */
export function sendReset(form: ForgotForm): void {
  submitForgot(form);
}

/**
 * Sets the new password from the reset form, signs every other device out,
 * and continues as a sign in does: the person is signed in on this device,
 * or the answer carries the challenge of the second step when the app has
 * one for them.
 *
 * @rpc
 */
export function chooseNewPassword(form: ResetForm): PasswordResult {
  return submitReset(form);
}
