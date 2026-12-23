import { Request, Response, redirect } from "@elements/app";
import { currentUser, authOptions } from "@elements/auth";
import { authPasswordOptions } from "../../configure";
import { canSignUp } from "../../services";
import { pageQuery } from "../query";

/** What the sign-up page shows. */
export interface SignUpData {
  /** The page's title, for the app's <title>. */
  title: string;

  /** The path the app routes the package's pages under. Links start with it. */
  path: string;

  /** False when sign-up is closed and a user already exists. */
  open: boolean;

  /** The `signUpName` option: true when the form asks for a name. */
  askName: boolean;

  /** The query string of the page's address, such as "?plan=team", or "". The links to the sign-in page end with it. */
  query: string;
}

/**
 * Loads the sign-up page. The page is public, so it calls no `authorize`. A
 * person who is already signed in is sent on to auth's `afterSignIn`
 * path.
 */
export default function load(req: Request, res: Response): SignUpData {
  if (currentUser()) {
    redirect(authOptions().afterSignIn);
  }

  return {
    title: "Create an Account",
    path: authPasswordOptions().path,
    open: canSignUp(),
    askName: authPasswordOptions().signUpName,
    query: pageQuery(req),
  };
}
