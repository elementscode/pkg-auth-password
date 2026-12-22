import { Request, Response, redirect } from "@elements/app";
import { currentUser } from "@elements/identity";
import { passwordOptions } from "../../configure";
import { canSignUp } from "../../services";

/** What the sign-up page shows. */
export interface SignUpData {
  /** The page's title, for the app's <title>. */
  title: string;

  /** The path the app routes the package's pages under. Links start with it. */
  path: string;

  /** False when sign-up is closed and a user already exists. */
  open: boolean;
}

/**
 * Loads the sign-up page. The page is public, so it calls no `authorize`. A
 * person who is already signed in is sent on to the `afterSignIn` path.
 */
export default function load(req: Request, res: Response): SignUpData {
  if (currentUser()) {
    redirect(passwordOptions().afterSignIn);
  }

  return {
    title: "Create an Account",
    path: passwordOptions().path,
    open: canSignUp(),
  };
}
