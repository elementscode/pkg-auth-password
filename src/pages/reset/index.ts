import { Request, Response } from "@elements/app";
import type { AfterPasswordLinks } from "../../models";
import { resetIsValid } from "../../services";

/**
 * The addresses the page a reset link opens links to. The app's page passes
 * them to `<Reset>` as `links`, so the app's routes decide every one.
 */
export interface ResetLinks extends AfterPasswordLinks {
  /** The app's sign-in page. */
  signIn: string;

  /** The app's forgot-password page, where a person asks for a new link. */
  forgot: string;
}

/** What the page a reset link opens shows. */
export interface ResetData {
  /** The page's title, for the app's <title>. */
  title: string;

  /** The token from the address of the page. */
  token: string;

  /** False when the link was used, has expired, or was never sent. */
  valid: boolean;

  /**
   * The value of the new password field. `load` returns "", the field is
   * bound to it, and the form sends it with the token.
   */
  password: string;
}

/**
 * Loads the page a reset link opens. The token is the `:token` part of the
 * route. The page is public, so it calls no `authorize`.
 */
export default function load(req: Request, res: Response): ResetData {
  const token = String(req.params.token ?? "");

  return {
    title: "Choose a New Password",
    token,
    valid: resetIsValid(token),
    password: "",
  };
}
