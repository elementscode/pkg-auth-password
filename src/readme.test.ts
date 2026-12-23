import { equal, test } from "@elements/app";
import * as auth from "@elements/auth";
import * as authPassword from "./index";
import type { AuthPasswordOptions } from "./index";

/*
 * The README's example of the onSignUp hook, which no reference app passes
 * yet. The configure call below is the call the README prints, so the build
 * type checks it, and the test runs it.
 */

const config = {
  authPassword: {
    path: "/account",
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
