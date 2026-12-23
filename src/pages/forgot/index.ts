import { Request, Response } from "@elements/app";
import { authPasswordOptions } from "../../configure";

/** What the forgot-password page shows. */
export interface ForgotData {
  /** The page's title, for the app's <title>. */
  title: string;

  /** The path the app routes the package's pages under. Links start with it. */
  path: string;
}

/** Loads the forgot-password page. The page is public, so it calls no `authorize`. */
export default function load(req: Request, res: Response): ForgotData {
  return {
    title: "Reset Your Password",
    path: authPasswordOptions().path,
  };
}
