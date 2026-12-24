import { Request, Response } from "@elements/app";
import { currentUser } from "@elements/auth";
import type { AfterPasswordLinks } from "../../models";
import { canSignUp } from "../../services";
import { pageQuery } from "../query";

/**
 * The addresses the sign-in page links to. The app's page passes them to
 * `<SignIn>` as `links`, so the app's routes decide every one.
 */
export interface SignInLinks extends AfterPasswordLinks {
  /**
   * The app's forgot-password page. `null` when the app has none, and the
   * page then draws no forgot link.
   */
  forgot: string | null;

  /**
   * The app's sign-up page. An app that carries a value in the address,
   * such as the plan a person chose, ends it with `data.query`. `null` when
   * the app has none, and the page then draws no sign-up link.
   */
  signUp: string | null;
}

/** What the sign-in page shows. */
export interface SignInData {
  /** The page's title, for the app's <title>. */
  title: string;

  /**
   * True when the person who opened the page is already signed in. The
   * app's route reads it and redirects to where its signed-in people go.
   */
  signedIn: boolean;

  /** True when the sign-up page takes a new account. */
  canSignUp: boolean;

  /**
   * The value of the email field. `load` returns "", the field is bound to
   * it, and the form sends it.
   */
  email: string;

  /** The value of the password field, held the same way. `load` returns "". */
  password: string;

  /**
   * The query string of the page's address, such as "?plan=team", or "".
   * The app's page adds it to the links it passes when the next page needs
   * what the address carries.
   */
  query: string;
}

/**
 * Loads the sign-in page. The page is public, so it calls no `authorize`.
 * It redirects nowhere: for a person who is already signed in `signedIn`
 * is true, and the app's route sends them on.
 */
export default function load(req: Request, res: Response): SignInData {
  return {
    title: "Sign In",
    signedIn: currentUser() !== undefined,
    canSignUp: canSignUp(),
    email: "",
    password: "",
    query: pageQuery(req),
  };
}
