import { redirect } from "@elements/app";
import { ForgotForm, ResetForm, SignInForm, SignUpForm } from "./models";
import { submitForgot, submitReset, submitSignIn, submitSignUp } from "./services";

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
  submitForgot(form);
}

/**
 * Sets the new password from the reset form, signs every other device out,
 * and continues as a sign in does: the person is signed in on this device,
 * or sent to the second step when the app has one for them.
 *
 * @rpc
 */
export function chooseNewPassword(form: ResetForm): void {
  redirect(submitReset(form));
}
