import type { User } from "@elements/identity";

/** A password must have at least this many characters. */
export const MIN_PASSWORD_LENGTH = 10;

/** This many wrong passwords in a row lock an email. */
export const MAX_FAILED_ATTEMPTS = 5;

/** How long an email stays locked, and how long a wrong password counts. */
export const LOCK_MINUTES = 15;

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

/** The attributes of SignInView, returned by signInPage. */
export interface SignInViewData {
  /** Where the app mounted the router. Links in the view start with it. */
  path: string;

  /** True when the sign-up page takes a new account. */
  canSignUp: boolean;
}

/** The attributes of SignUpView, returned by signUpPage. */
export interface SignUpViewData {
  path: string;

  /** False when sign-up is closed and a user already exists. */
  open: boolean;
}

/** The attributes of ForgotView, returned by forgotPage. */
export interface ForgotViewData {
  path: string;
}

/** The attributes of ResetView, returned by resetPage. */
export interface ResetViewData {
  path: string;
  token: string;

  /** False when the link was used, has expired, or was never sent. */
  valid: boolean;
}

export type { User };
