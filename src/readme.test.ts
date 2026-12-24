import { equal, getAppUrl, test } from "@elements/app";
import * as auth from "@elements/auth";
import * as authPassword from "./index";
import type { AuthPasswordOptions } from "./index";
import {
  ReadmeForgot,
  ReadmeReset,
  ReadmeResetEmail,
  ReadmeSignIn,
  ReadmeSignUp,
  ReadmeSignUpNote,
} from "./readme-pages";

/*
 * The README's configure call with a section of config.jsoc, written here
 * as the README prints it, so the build type checks the cast, and the test
 * runs it. The README's pages are in readme-pages.ehtml, and the second
 * test renders them.
 */

const config = {
  authPassword: {
    signUp: "open",
    firstUserRoles: ["owner"],
    ownerSetupSecret: "development-only-owner-setup-secret",
  },
};

function configureAsTheReadmeDoes(): void {
  authPassword.configure(config.authPassword as AuthPasswordOptions);
}

test("the readme's configure call takes the section of config.jsoc, and sign-up is open", () => {
  const email = `readme.${crypto.randomUUID().slice(0, 8)}@authpassword.test`;

  configureAsTheReadmeDoes();

  const open = authPassword.canSignUp();
  const user = authPassword.signUp({ email, name: "Readme", password: "a long enough password" });

  authPassword.configure();

  equal(open, true);
  equal(auth.findUser(user.id)?.email, email);
});

/* The body of the README's sample program. */
function sampleAsTheReadmeDoes(): void {
  const people = auth.sample();

  authPassword.sample({ users: people.all.map((user) => user.id) });
}

test("the readme's sample program lets a sample user sign in with demo-password", () => {
  sampleAsTheReadmeDoes();

  const customer = auth.sample().customers[0];

  equal(authPassword.verifyPassword(customer.email, "demo-password")?.id, customer.id);
});

/* Every address a page links to, in the order of the page. */
function hrefs(page: string): string[] {
  return [...page.matchAll(/href='([^']*)'/g)].map((match) => match[1].replace(/&amp;/g, "&"));
}

test("the readme's pages pass their links, and the reset email's link is the app's URL, route and token", () => {
  const signIn = { title: "Sign In", signedIn: false, canSignUp: true, email: "", password: "", query: "" };
  const signUp = { title: "Create an Account", signedIn: false, open: true, setup: "", askName: true, name: "", email: "", password: "", query: "" };
  const links = { signIn: "/account/sign-in", afterSignIn: "/", nextStep: null };

  const expired = { title: "Choose a New Password", token: "x", valid: false, password: "" };

  equal(hrefs(new ReadmeSignIn({ data: signIn }).toHtml()), ["/account/forgot", "/account/sign-up"]);
  equal(hrefs(new ReadmeSignUp({ data: signUp }).toHtml()), ["/account/sign-in"]);
  equal(hrefs(new ReadmeForgot({ data: { title: "Reset Your Password", email: "" } }).toHtml()), ["/account/sign-in"]);
  equal(hrefs(new ReadmeReset({ data: expired }).toHtml()), ["/account/sign-in", "/account/forgot"]);

  const noted = new ReadmeSignUpNote({ data: signUp, links }).toHtml();

  equal(hrefs(noted), ["/account/sign-in"]);
  equal(noted.includes("Next you enter your card at Stripe."), true);

  // What the README's onResetRequested hook does with the data it is given.
  const user = auth.createUser({ email: `reset.${crypto.randomUUID().slice(0, 8)}@authpassword.test`, name: "Reset" });
  const data = authPassword.resetEmailData(user.id);
  const url = `${getAppUrl()}/account/reset/${data.token}`;

  equal(hrefs(new ReadmeResetEmail({ data, url }).toHtml()), [url]);
  equal(authPassword.resetIsValid(url.slice(url.lastIndexOf("/") + 1)), true);
});
