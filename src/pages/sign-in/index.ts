import { Request, Response, redirect } from "@elements/app";
import { currentUser, identityOptions } from "@elements/identity";
import { passwordOptions } from "../../configure";
import { canSignUp } from "../../services";
import { pageQuery } from "../query";

/** What the sign-in page shows. */
export interface SignInData {
  /** The page's title, for the app's <title>. */
  title: string;

  /** The path the app routes the package's pages under. Links start with it. */
  path: string;

  /** True when the sign-up page takes a new account. */
  canSignUp: boolean;

  /** The email the form starts with. `load` returns "". */
  email: string;

  /** The password the form starts with. `load` returns "". */
  password: string;

  /** The query string of the page's address, such as "?plan=team", or "". The link to the sign-up page ends with it. */
  query: string;
}

/**
 * Loads the sign-in page. The page is public, so it calls no `authorize`. A
 * person who is already signed in is sent on to identity's `afterSignIn`
 * path. It has a route's signature, so it can call redirect(), throw a
 * not-found error, or set a status, cookie or header.
 */
export default function load(req: Request, res: Response): SignInData {
  if (currentUser()) {
    redirect(identityOptions().afterSignIn);
  }

  return {
    title: "Sign In",
    path: passwordOptions().path,
    canSignUp: canSignUp(),
    email: "",
    password: "",
    query: pageQuery(req),
  };
}
