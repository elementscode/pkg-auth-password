import { Request, Response } from "@elements/app";
import { currentUser } from "@elements/auth";
import { authPasswordOptions } from "../../configure";
import type { AfterPasswordLinks } from "../../models";
import { canSignUp, createsOwner } from "../../services";
import { pageQueryWithoutSetup, setupValue } from "../query";

/**
 * The addresses the sign-up page links to. The app's page passes them to
 * `<SignUp>` as `links`, so the app's routes decide every one.
 */
export interface SignUpLinks extends AfterPasswordLinks {
  /**
   * The app's sign-in page. An app that carries a value in the address,
   * such as the plan a person chose, ends it with `data.query`.
   */
  signIn: string;
}

/** What the sign-up page shows. */
export interface SignUpData {
  /** The page's title, for the app's <title>. */
  title: string;

  /**
   * True when the person who opened the page is already signed in. The
   * app's route reads it and redirects to where its signed-in people go.
   */
  signedIn: boolean;

  /**
   * True when the form takes an account: sign-up is open, or the page was
   * opened with the app's `ownerSetupSecret` and the app has no owner
   * account yet.
   */
  open: boolean;

  /**
   * The `setup` value of the page's address when it is the app's
   * `ownerSetupSecret` and the app has no owner account yet, and ""
   * otherwise. The form sends it, and that sign-up creates the owner
   * account.
   */
  setup: string;

  /** The `signUpName` option: true when the form asks for a name. */
  askName: boolean;

  /**
   * The values of the name, email and password fields. `load` returns each
   * as "", each field is bound to its member, and the form sends them.
   */
  name: string;
  email: string;
  password: string;

  /**
   * The query string of the page's address, such as "?plan=team", or "".
   * The app's page adds it to the links it passes when the next page needs
   * what the address carries. It never holds the `setup` value.
   */
  query: string;
}

/**
 * Loads the sign-up page. The page is public, so it calls no `authorize`.
 * It redirects nowhere: for a person who is already signed in `signedIn`
 * is true, and the app's route sends them on. For an address with a
 * `setup` value the response has the header `Referrer-Policy:
 * no-referrer`, so the browser sends that address to no other page.
 */
export default function load(req: Request, res: Response): SignUpData {
  const setup = setupValue(req);
  const owner = createsOwner(setup);

  if (setup !== "") {
    res.setHeader("Referrer-Policy", "no-referrer");
  }

  return {
    title: "Create an Account",
    signedIn: currentUser() !== undefined,
    open: owner || canSignUp(),
    setup: owner ? setup : "",
    askName: authPasswordOptions().signUpName,
    name: "",
    email: "",
    password: "",
    query: pageQueryWithoutSetup(req),
  };
}
