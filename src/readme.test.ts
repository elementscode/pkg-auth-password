import { equal, getAppUrl, test } from "@elements/app";
import * as auth from "@elements/auth";
import * as authPassword from "./index";
import type { AuthPasswordOptions } from "./index";
import { ReadmeReset, ReadmeResetEmail, ReadmeSignIn, ReadmeSignUp } from "./readme-pages";

/*
 * The README's example of the onSignUp hook, which no reference app passes
 * yet. The configure call below is the call the README prints, so the build
 * type checks it, and the test runs it. The README's pages are in
 * readme-pages.ehtml, and the second test renders them.
 */

const config = {
  authPassword: {
    signUp: "open",
  },
};

function configureAsTheReadmeDoes(): void {
  authPassword.configure(config.authPassword as AuthPasswordOptions, {
    onSignUp: (user) => {
      auth.setRoles(user.id, ["client"]);
    },
  });
}

test("the readme's onSignUp hook gives a new account the client role", () => {
  const email = `readme.${crypto.randomUUID().slice(0, 8)}@authpassword.test`;

  configureAsTheReadmeDoes();

  const user = authPassword.signUp({ email, name: "Readme", password: "a long enough password" });

  authPassword.configure();

  equal(auth.findUser(user.id)?.roles, ["client"]);
});

/* Every address a page links to, in the order of the page. */
function hrefs(page: string): string[] {
  return [...page.matchAll(/href='([^']*)'/g)].map((match) => match[1].replace(/&amp;/g, "&"));
}

test("the readme's pages pass their links, and the reset email's link is the app's URL, route and token", () => {
  const signIn = { title: "Sign In", signedIn: false, canSignUp: true, email: "", password: "", query: "?plan=team" };
  const reset = { title: "Choose a New Password", token: "x", valid: false };
  const signUp = { title: "Create an Account", signedIn: false, open: true, askName: true, query: "" };
  const after = { afterSignIn: "/b", nextStep: (challenge: string) => `/account/two-factor?challenge=${challenge}` };

  equal(hrefs(new ReadmeSignIn({ data: signIn }).toHtml()), ["/account/forgot", "/account/sign-up?plan=team"]);
  equal(hrefs(new ReadmeReset({ data: reset }).toHtml()), ["/account/sign-in", "/account/forgot"]);

  const joined = new ReadmeSignUp({ data: signUp, links: { ...after, signIn: "/account/sign-in" } }).toHtml();

  equal(hrefs(joined), ["/account/sign-in"]);
  equal(joined.includes("Next you enter your card at Stripe."), true);

  // What the README's onResetRequested hook does with the data it is given.
  const user = auth.createUser({ email: `reset.${crypto.randomUUID().slice(0, 8)}@authpassword.test`, name: "Reset" });
  const data = authPassword.resetEmailData(user.id);
  const url = `${getAppUrl()}/account/reset/${data.token}`;

  equal(hrefs(new ReadmeResetEmail({ data, url }).toHtml()), [url]);
  equal(authPassword.resetIsValid(url.slice(url.lastIndexOf("/") + 1)), true);
});
