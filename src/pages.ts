import { Request, redirect } from "@elements/app";
import { currentUser, signOut } from "@elements/identity";
import { passwordOptions } from "./configure";
import { ForgotViewData, ResetViewData, SignInViewData, SignUpViewData } from "./models";
import { canSignUp, resetIsValid } from "./services";

/*
 * These pages are public: a person who is not signed in opens them, so none
 * calls `authorize`. A person who is already signed in is sent on to the
 * `afterSignIn` path from the sign-in and sign-up pages.
 */

/**
 * The data of the sign-in page, the attributes of SignInView.
 *
 * @server
 */
export function signInPage(req: Request): SignInViewData {
  if (currentUser()) {
    redirect(passwordOptions().afterSignIn);
  }

  return {
    path: passwordOptions().path,
    canSignUp: canSignUp(),
  };
}

/**
 * The data of the sign-up page, the attributes of SignUpView.
 *
 * @server
 */
export function signUpPage(req: Request): SignUpViewData {
  if (currentUser()) {
    redirect(passwordOptions().afterSignIn);
  }

  return {
    path: passwordOptions().path,
    open: canSignUp(),
  };
}

/**
 * The data of the forgot-password page, the attributes of ForgotView.
 *
 * @server
 */
export function forgotPage(req: Request): ForgotViewData {
  return {
    path: passwordOptions().path,
  };
}

/**
 * The data of the page a reset link opens, the attributes of ResetView. The
 * token is the `:token` part of the route.
 *
 * @server
 */
export function resetPage(req: Request): ResetViewData {
  const token = String(req.params.token ?? "");

  return {
    path: passwordOptions().path,
    token,
    valid: resetIsValid(token),
  };
}

/**
 * Signs the current user out and sends the browser to the sign-in page. It
 * is the whole sign-out route, and has no view.
 *
 * @server
 */
export function signOutPage(req: Request): void {
  signOut();
  redirect(`${passwordOptions().path}/sign-in`);
}
