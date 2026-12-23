import { Request, Response } from "@elements/app";
import { authPasswordOptions } from "../../configure";
import { resetIsValid } from "../../services";

/** What the page a reset link opens shows. */
export interface ResetData {
  /** The page's title, for the app's <title>. */
  title: string;

  /** The path the app routes the package's pages under. Links start with it. */
  path: string;

  /** The token from the address of the page. */
  token: string;

  /** False when the link was used, has expired, or was never sent. */
  valid: boolean;
}

/**
 * Loads the page a reset link opens. The token is the `:token` part of the
 * route. The page is public, so it calls no `authorize`.
 */
export default function load(req: Request, res: Response): ResetData {
  const token = String(req.params.token ?? "");

  return {
    title: "Choose a New Password",
    path: authPasswordOptions().path,
    token,
    valid: resetIsValid(token),
  };
}
