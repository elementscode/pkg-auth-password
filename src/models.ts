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
