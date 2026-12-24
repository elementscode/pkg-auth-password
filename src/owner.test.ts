import { ForbiddenError, Request, Response, db, equal, test, throws } from "@elements/app";
import { createUser, findUser, findUserByEmail } from "@elements/auth";
import { AuthPasswordOptions, configure } from "./configure";
import loadSignUp from "./pages/sign-up";
import { SignUp } from "./pages/sign-up/template";
import { canSignUp, signUp, submitSignUp } from "./services";

/*
 * The owner account: the sign-up that sends the app's ownerSetupSecret gets
 * firstUserRoles while no user holds one of those roles, and no other
 * sign-up gets a role.
 */

const GOOD = "correct horse battery";

/* The setup secret of these tests. No other text of a test holds it. */
const SECRET = `setup-${crypto.randomUUID()}`;

const LINKS = { afterSignIn: "/x/home", nextStep: null, signIn: "/x/enter" };

/* An email no other test file uses. */
function uniqueEmail(name: string): string {
  return `${name}.${crypto.randomUUID().slice(0, 8)}@owner.test`;
}

/* A role no other test holds, so a user of another test is never the owner. */
function uniqueRole(): string {
  return `owner-${crypto.randomUUID().slice(0, 8)}`;
}

function form(name: string, setup?: string) {
  return { email: uniqueEmail(name), name, password: GOOD, setup };
}

/* Configures the package for one test. Every test ends with `configure()`. */
function setUp(options: AuthPasswordOptions): void {
  configure({ ownerSetupSecret: SECRET, ...options });
}

/* True when the call is refused the way closed sign-up refuses. */
function closed(call: () => unknown): boolean {
  return throws(call) instanceof ForbiddenError;
}

/* A response that keeps the headers a page's load sets. */
function response(headers: Record<string, string>): Response {
  return {
    setHeader: (name: string, value: string) => {
      headers[name] = value;
    },
  } as unknown as Response;
}

/* Every address a page links to. */
function hrefs(page: string): string[] {
  return [...page.matchAll(/href='([^']*)'/g)].map((match) => match[1].replace(/&amp;/g, "&"));
}

test("the owner account", () => {
  test("a stranger who signs up first on an empty database gets no role with sign-up open, and is refused with sign-up closed", () => {
    // The first account depends on the whole table, so this test empties it
    // inside its own transaction, which is rolled back.
    db.query`delete from auth.users`;

    setUp({ signUp: "closed", firstUserRoles: ["owner"] });

    equal(canSignUp(), false);
    equal(closed(() => signUp(form("stranger"))), true);

    setUp({ signUp: "open", firstUserRoles: ["owner"] });

    const stranger = signUp(form("stranger"));

    configure();

    equal(stranger.roles, []);
  });

  test("the sign-up with the setup secret creates the owner on an empty database, with sign-up closed and with it open", () => {
    db.query`delete from auth.users`;

    setUp({ signUp: "closed", firstUserRoles: ["owner", "employee"] });

    equal(canSignUp(SECRET), true);

    const first = signUp(form("owner", SECRET));

    db.query`delete from auth.users`;

    setUp({ signUp: "open", firstUserRoles: ["owner", "employee"] });

    const second = signUp(form("owner", SECRET));

    configure();

    equal(first.roles, ["employee", "owner"]);
    equal(second.roles, ["employee", "owner"]);
    equal(findUser(second.id)?.roles, ["employee", "owner"]);
  });

  test("the sign-up with the setup secret creates the owner after strangers signed up first", () => {
    const role = uniqueRole();

    setUp({ signUp: "open", firstUserRoles: [role] });

    const strangers = [signUp(form("one")), signUp(form("two"))];
    const owner = signUp(form("owner", SECRET));

    setUp({ signUp: "closed", firstUserRoles: [uniqueRole()] });

    const ownerOfClosed = signUp(form("owner", SECRET));

    configure();

    equal(strangers.map((user) => user.roles), [[], []]);
    equal(owner.roles, [role]);
    equal(ownerOfClosed.roles.length, 1);
  });

  test("a wrong, an empty and a spaces-only setup value each grant nothing", () => {
    const role = uniqueRole();
    const wrong = [`${SECRET}x`, SECRET.slice(0, -1), SECRET.toUpperCase(), ` ${SECRET}`, "", "   ", undefined];

    setUp({ signUp: "closed", firstUserRoles: [role] });

    const allowed = wrong.map((setup) => canSignUp(setup));
    const refused = wrong.map((setup) => closed(() => signUp(form("guess", setup))));

    setUp({ signUp: "open", firstUserRoles: [role] });

    const roles = wrong.map((setup) => signUp(form("guess", setup)).roles.length);

    configure();

    equal(allowed, wrong.map(() => false));
    equal(refused, wrong.map(() => true));
    equal(roles, wrong.map(() => 0));
  });

  test("a configured secret that is empty or only spaces grants nothing, also to a sign-up that sends the same text", () => {
    const role = uniqueRole();
    const blanks = ["", " ", "    ", "\t\n"];
    const allowed: boolean[] = [];
    const roles: number[] = [];

    for (const blank of blanks) {
      configure({ signUp: "closed", firstUserRoles: [role], ownerSetupSecret: blank });

      allowed.push(canSignUp(blank));
      allowed.push(!closed(() => signUp(form("blank", blank))));

      configure({ signUp: "open", firstUserRoles: [role], ownerSetupSecret: blank });

      roles.push(signUp(form("blank", blank)).roles.length);
    }

    // A section of config.jsoc that leaves the key out, or gives it no text.
    configure({ signUp: "open", firstUserRoles: [role], ownerSetupSecret: undefined });

    roles.push(signUp(form("blank", "undefined")).roles.length);

    configure({ signUp: "open", firstUserRoles: [role], ownerSetupSecret: null as unknown as string });

    roles.push(signUp(form("blank", "null")).roles.length);

    configure();

    equal(allowed, blanks.flatMap(() => [false, false]));
    equal(roles, [0, 0, 0, 0, 0, 0]);
  });

  test("after an owner exists the setup secret grants nothing: closed sign-up refuses it, and open sign-up makes an account with no role", () => {
    const role = uniqueRole();
    const other = uniqueRole();

    setUp({ signUp: "closed", firstUserRoles: [role, other] });

    const owner = signUp(form("owner", SECRET));
    const allowed = canSignUp(SECRET);
    const refused = closed(() => signUp(form("second", SECRET)));

    setUp({ signUp: "open", firstUserRoles: [role, other] });

    const second = signUp(form("second", SECRET));

    configure();

    equal(owner.roles, [other, role].sort());
    equal(allowed, false);
    equal(refused, true);
    equal(second.roles, []);
  });

  test("a user who was given one of firstUserRoles another way is the owner, so the setup secret grants nothing", () => {
    const role = uniqueRole();

    createUser({ email: uniqueEmail("added"), name: "Added", roles: [role] });

    setUp({ signUp: "closed", firstUserRoles: [uniqueRole(), role] });

    const allowed = canSignUp(SECRET);
    const refused = closed(() => signUp(form("late", SECRET)));

    configure();

    equal(allowed, false);
    equal(refused, true);
  });

  test("with no firstUserRoles the setup secret admits the first user and no second one", () => {
    db.query`delete from auth.users`;

    setUp({ signUp: "closed" });

    const first = signUp(form("first", SECRET));
    const allowed = canSignUp(SECRET);
    const refused = closed(() => signUp(form("second", SECRET)));

    configure();

    equal(first.roles, []);
    equal(allowed, false);
    equal(refused, true);
  });

  test("the sign-up form with the setup secret creates the owner and signs them in", () => {
    const role = uniqueRole();

    setUp({ signUp: "closed", firstUserRoles: [role] });

    const owner = form("owner", SECRET);
    const next = submitSignUp(owner);

    configure();

    equal(next, { signedIn: true, challenge: "" });
    equal(findUserByEmail(owner.email)?.roles, [role]);
  });

  test("the setup secret is in no line the sign-ups log and in no error they throw", async () => {
    const role = uniqueRole();
    const lines: string[] = [];
    const errors: string[] = [];
    const kept = { log: console.log, info: console.info, warn: console.warn, error: console.error, debug: console.debug };

    const keep = (...parts: unknown[]) => {
      lines.push(parts.map((part) => String(part)).join(" "));
    };

    const attempt = async (call: () => unknown) => {
      try {
        await call();
      } catch (error) {
        const err = error as Error & { errors?: unknown };

        errors.push(`${err.name} ${err.message} ${err.stack} ${JSON.stringify(err.errors ?? {})}`);
      }
    };

    console.log = keep;
    console.info = keep;
    console.warn = keep;
    console.error = keep;
    console.debug = keep;

    try {
      setUp({ signUp: "closed", firstUserRoles: [role] });

      // A form the validation refuses, the owner, the owner's email again,
      // and the secret after the owner exists.
      const owner = form("owner", SECRET);

      await attempt(() => signUp({ email: "nope", name: "", password: "short", setup: SECRET }));
      await attempt(() => signUp(owner));
      await attempt(() => signUp(owner));
      await attempt(() => signUp(form("late", SECRET)));
      await attempt(() => submitSignUp(form("late", SECRET)));
      await attempt(() => canSignUp(SECRET));
      await attempt(() => loadSignUp({ url: `/x/join?setup=${SECRET}` } as Request, response({})));
    } finally {
      console.log = kept.log;
      console.info = kept.info;
      console.warn = kept.warn;
      console.error = kept.error;
      console.debug = kept.debug;

      configure();
    }

    equal(errors.length, 4);
    equal(errors.filter((text) => text.includes(SECRET)), []);
    equal(lines.filter((text) => text.includes(SECRET)), []);
  });

  test("the sign-up page opened with the setup secret is open with sign-up closed, sends the secret with its form and puts it in no link", () => {
    const role = uniqueRole();
    const headers: Record<string, string> = {};

    setUp({ signUp: "closed", firstUserRoles: [role] });

    const plain = loadSignUp({ url: "/x/join" } as Request, {} as Response);
    const data = loadSignUp({ url: `/x/join?plan=team&setup=${SECRET}` } as Request, response(headers));
    const page = new SignUp({ data, links: { ...LINKS, signIn: `/x/enter${data.query}` } }).toHtml();

    configure();

    equal([plain.open, plain.setup], [false, ""]);
    equal([data.open, data.setup, data.query], [true, SECRET, "?plan=team"]);
    equal(headers, { "Referrer-Policy": "no-referrer" });
    equal(hrefs(page), ["/x/enter?plan=team"]);
    equal(page.includes("<form"), true);
  });

  test("the sign-up page opened with a wrong setup value, or with the secret after an owner exists, is closed and holds no setup value", () => {
    const role = uniqueRole();
    const wrongHeaders: Record<string, string> = {};

    setUp({ signUp: "closed", firstUserRoles: [role] });

    const wrong = loadSignUp({ url: "/x/join?setup=guess" } as Request, response(wrongHeaders));

    signUp(form("owner", SECRET));

    const late = loadSignUp({ url: `/x/join?setup=${SECRET}` } as Request, response({}));
    const page = new SignUp({ data: late, links: LINKS }).toHtml();

    setUp({ signUp: "open", firstUserRoles: [role] });

    const open = loadSignUp({ url: `/x/join?setup=${SECRET}` } as Request, response({}));

    configure();

    equal([wrong.open, wrong.setup, wrong.query], [false, "", ""]);
    equal(wrongHeaders, { "Referrer-Policy": "no-referrer" });
    equal([late.open, late.setup, late.query], [false, "", ""]);
    equal(page.includes(SECRET), false);
    equal(page.includes("<form"), false);
    equal([open.open, open.setup, open.query], [true, "", ""]);
  });
});
