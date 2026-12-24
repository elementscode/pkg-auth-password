import { Request, Response, equal, session, test } from "@elements/app";
import { createUser, currentUser, findUserByEmail } from "@elements/auth";
import { configure } from "./configure";
import loadForgot from "./pages/forgot";
import { Forgot } from "./pages/forgot/template";
import loadReset from "./pages/reset";
import { Reset } from "./pages/reset/template";
import loadSignIn from "./pages/sign-in";
import { SignIn } from "./pages/sign-in/template";
import loadSignUp from "./pages/sign-up";
import { SignUp } from "./pages/sign-up/template";
import { createReset } from "./resets";
import { chooseNewPassword, sendReset, signInWithPassword, signUpWithPassword } from "./rpc";
import { setPassword, verifyPassword } from "./services";

/*
 * Each form keeps the values of its fields in the page's `data`, so a test
 * or a script fills a form the way `elements man browser` says to: it
 * assigns to the page's data, as `$.data.email = "ada@example.test"` in a
 * browser, and then submits. Each test here does that to the data `load`
 * returned: it assigns the fields, checks that the page draws them in its
 * inputs, and sends what the form sends, which is the same members of
 * `data`.
 */

const GOOD = "correct horse battery";
const LINKS = { afterSignIn: "/x/home", nextStep: null, signIn: "/x/enter", signUp: "/x/join", forgot: "/x/forgot-it" };

function uniqueEmail(name: string): string {
  return `${name}.${crypto.randomUUID().slice(0, 8)}@forms.test`;
}

/* The value the page drew in the input with a name, or null when the input has none. */
function valueOf(page: string, name: string): string | null {
  const input = page.match(new RegExp(`<input[^>]*name='${name}'[^>]*>`))?.[0] ?? "";

  return input.match(/value='([^']*)'/)?.[1] ?? null;
}

test("forms", () => {
  test("every form's load returns each of its fields empty", () => {
    const req = { params: { token: "x" } } as unknown as Request;
    const res = {} as Response;
    const signIn = loadSignIn({} as Request, res);
    const signUp = loadSignUp({} as Request, res);

    equal([signIn.email, signIn.password], ["", ""]);
    equal([signUp.name, signUp.email, signUp.password], ["", "", ""]);
    equal(loadForgot({} as Request, res).email, "");
    equal(loadReset(req, res).password, "");
  });

  test("sign-in: the fields are data.email and data.password, and the form signs the user in", () => {
    const email = uniqueEmail("signin");
    const user = createUser({ email, name: "Sign In" });

    setPassword(user.id, GOOD);
    session.logout();

    const data = loadSignIn({} as Request, {} as Response);

    data.email = email;
    data.password = GOOD;

    const page = new SignIn({ data, links: LINKS }).toHtml();

    equal(valueOf(page, "email"), email);
    equal(valueOf(page, "password"), GOOD);
    equal(signInWithPassword({ email: data.email, password: data.password }), { signedIn: true, challenge: "" });
    equal(currentUser()?.id, user.id);

    session.logout();
  });

  test("sign-up: the fields are data.name, data.email and data.password, and the form creates the account", () => {
    configure({ signUp: "open" });
    session.logout();

    const data = loadSignUp({} as Request, {} as Response);

    data.name = "Ada Example";
    data.email = uniqueEmail("signup");
    data.password = GOOD;

    const page = new SignUp({ data, links: LINKS }).toHtml();

    equal(valueOf(page, "name"), "Ada Example");
    equal(valueOf(page, "email"), data.email);
    equal(valueOf(page, "password"), GOOD);

    const result = signUpWithPassword({ email: data.email, name: data.name, password: data.password });

    configure();

    equal(result, { signedIn: true, challenge: "" });
    equal(findUserByEmail(data.email)?.name, "Ada Example");
    equal(currentUser()?.email, data.email);

    session.logout();
  });

  test("forgot: the field is data.email, and the form answers the same for any address", () => {
    const data = loadForgot({} as Request, {} as Response);

    data.email = uniqueEmail("forgot");

    equal(valueOf(new Forgot({ data, links: LINKS }).toHtml(), "email"), data.email);
    equal(sendReset({ email: data.email }), undefined);
  });

  test("reset: the field is data.password, and the form sets it for the token in data.token", () => {
    const email = uniqueEmail("reset");
    const user = createUser({ email, name: "Reset" });
    const token = createReset(user.id);

    session.logout();

    const data = loadReset({ params: { token } } as unknown as Request, {} as Response);

    data.password = GOOD;

    equal(data.valid, true);
    equal(valueOf(new Reset({ data, links: LINKS }).toHtml(), "password"), GOOD);
    equal(chooseNewPassword({ token: data.token, password: data.password }), { signedIn: true, challenge: "" });
    equal(verifyPassword(email, GOOD)?.id, user.id);

    session.logout();
  });
});
