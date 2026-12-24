import { Request, Response } from "@elements/app";

/**
 * The address the forgot-password page links to. The app's page passes it
 * to `<Forgot>` as `links`, so the app's routes decide it.
 */
export interface ForgotLinks {
  /** The app's sign-in page. */
  signIn: string;
}

/** What the forgot-password page shows. */
export interface ForgotData {
  /** The page's title, for the app's <title>. */
  title: string;

  /**
   * The value of the email field. `load` returns "", the field is bound to
   * it, and the form sends it.
   */
  email: string;
}

/** Loads the forgot-password page. The page is public, so it calls no `authorize`. */
export default function load(req: Request, res: Response): ForgotData {
  return {
    title: "Reset Your Password",
    email: "",
  };
}
