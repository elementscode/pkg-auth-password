import { ForbiddenError, ValidationError, db, equal, test, throws } from "@elements/app";
import { createUser, currentUser, signOut } from "@elements/auth";
import { configure } from "./configure";
import { ResetBody } from "./emails/reset/template";
import * as rpc from "./rpc";
import { ResetEmailData } from "./models";
import { deliverReset } from "./resets";
import { setPassword, verifyPassword } from "./services";

/*
 * Every `@rpc` function of the package is public on purpose: a person who
 * is not signed in signs in, signs up, asks for a reset link and chooses a
 * new password. None takes a user id. Each row says what the function
 * needs in place of a user. A new `@rpc` function with no row here fails
 * the first test.
 */
const PUBLIC_RPC: Record<string, string> = {
  signInWithPassword: "the email and its password",
  signUpWithPassword: "open sign-up, or the owner setup secret",
  sendReset: "nothing: it answers the same for every address, and mail goes to a stored address only",
  chooseNewPassword: "the token of a reset link",
};

const GOOD = "correct horse battery";

/* Texts that name more than one mailbox, or carry more than an address. */
const NOT_ONE_MAILBOX: Record<string, string> = {
  "two addresses": "a@x.test, b@evil.test",
  "two addresses with no space": "a@x.test,b@evil.test",
  "a comma before the @": "a,b@evil.test",
  "a line break and a header": "a@x.test\nBcc: b@evil.test",
  "a line break inside the address": "a\n@x.test",
  "angle brackets": "<a@x.test>",
  "more than 254 characters": `${"a".repeat(245)}@x.test.io`,
};

/* The address a signed-out caller sends to stall a check that reads its text more than once. */
const HOSTILE = "a@" + ".".repeat(200000) + "@";

function counts(): string {
  const row = db.query<{ users: number; passwords: number; resets: number; attempts: number; jobs: number }>`
    select
      (select count(*)::int from auth.users) as users,
      (select count(*)::int from authPassword.passwords) as passwords,
      (select count(*)::int from authPassword.resets) as resets,
      (select count(*)::int from authPassword.attempts) as attempts,
      (select count(*)::int from elements.jobs) as jobs
  `.firstOrThrow();

  return `${row.users} users, ${row.passwords} passwords, ${row.resets} resets, ${row.attempts} attempts, ${row.jobs} jobs`;
}

test("the public rpc functions", () => {
  test("the table names every function src/rpc.ts exports", () => {
    equal(Object.keys(PUBLIC_RPC).sort(), Object.keys(rpc).sort());
  });

  test("with nobody signed in and sign-up closed, a stranger with no password, secret or token changes nothing and is signed in by none", () => {
    const user = createUser({ email: `known.${crypto.randomUUID().slice(0, 8)}@public.test`, name: "Known" });

    setPassword(user.id, GOOD);
    configure({ signUp: "closed", ownerSetupSecret: `setup-${crypto.randomUUID()}`, firstUserRoles: ["owner"] });

    const before = counts();
    const stranger = `stranger.${crypto.randomUUID().slice(0, 8)}@public.test`;

    equal(throws(() => rpc.signUpWithPassword({ email: stranger, name: "S", password: GOOD })) instanceof ForbiddenError, true);
    equal(throws(() => rpc.signUpWithPassword({ email: stranger, name: "S", password: GOOD, setup: "guess" })) instanceof ForbiddenError, true);
    equal(throws(() => rpc.chooseNewPassword({ token: "no such token", password: GOOD })) instanceof ValidationError, true);

    // With no onResetRequested hook the forgot form schedules nothing.
    equal(rpc.sendReset({ email: user.email }), undefined);
    equal(counts(), before);

    // A wrong password is counted for the address, and nothing else changes.
    equal(throws(() => rpc.signInWithPassword({ email: user.email, password: "a wrong password" })) instanceof ValidationError, true);

    configure();

    equal(currentUser(), undefined);
    equal(verifyPassword(user.email, GOOD)?.id, user.id, "the password is unchanged");
  });

  test("sign-up, sign-in and the forgot form refuse each text that is not one mailbox, and store and send nothing", () => {
    const sent: ResetEmailData[] = [];

    configure({ signUp: "open" }, { onResetRequested: (data) => sent.push(data) });

    const before = counts();

    for (const name of Object.keys(NOT_ONE_MAILBOX)) {
      const email = NOT_ONE_MAILBOX[name];

      equal(throws(() => rpc.signUpWithPassword({ email, name: "N", password: GOOD })) instanceof ValidationError, true, `sign-up: ${name}`);
      equal(throws(() => rpc.sendReset({ email })) instanceof ValidationError, true, `forgot: ${name}`);
      equal(throws(() => rpc.signInWithPassword({ email, password: GOOD })) instanceof ValidationError, true, `sign-in: ${name}`);

      // The job's own work, were a job scheduled for the text.
      deliverReset(email);

      // The check under the sign-in form answers and does not throw, so
      // what it stores is not undone: it counts no failure for the text.
      equal(verifyPassword(email, GOOD), undefined, `verifyPassword: ${name}`);
    }

    configure();

    equal(counts(), before);
    equal(sent, []);
  });

  test("a reset email goes to the stored address of the user and to no address the request adds", () => {
    const user = createUser({ email: `mail.${crypto.randomUUID().slice(0, 8)}@public.test`, name: "Mail" });
    const sent: ResetEmailData[] = [];

    configure({}, { onResetRequested: (data) => sent.push(data) });

    for (const added of [", b@evil.test", ",b@evil.test", "\nBcc: b@evil.test", ";b@evil.test", " b@evil.test"]) {
      equal(throws(() => rpc.sendReset({ email: user.email + added })) instanceof ValidationError, true, added);

      deliverReset(user.email + added);
    }

    equal(sent, [], "no text with a second address finds the user");

    deliverReset(` ${user.email.toUpperCase()} `);

    configure();

    equal(sent.map((data) => data.to), [user.email]);
  });

  test("the reset email of an account a stranger opened for an address shows none of the name the stranger typed", () => {
    const email = `victim.${crypto.randomUUID().slice(0, 8)}@public.test`;
    const name = "Your account is locked. Restore it at https://evil.example";
    const sent: ResetEmailData[] = [];

    configure({ signUp: "open" }, { onResetRequested: (data) => sent.push(data) });

    rpc.signUpWithPassword({ email, name, password: GOOD });
    signOut();
    deliverReset(email);

    configure();

    equal(sent.map((data) => data.to), [email]);

    const body = new ResetBody({ data: sent[0], url: `https://app.example.test/reset/${sent[0].token}` }).toHtml();

    equal(body.includes("evil.example"), false, "the body holds no link the stranger typed");
    equal(body.includes("locked"), false, "the body holds no word the stranger typed");
    equal(body.includes(sent[0].token), true, "the body holds the app's link");
  });

  test("each form answers 200,000 characters in the email field at once", () => {
    configure({ signUp: "closed" }, { onResetRequested: () => undefined });

    const before = counts();
    const started = Date.now();

    equal(throws(() => rpc.sendReset({ email: HOSTILE })) instanceof ValidationError, true);
    equal(throws(() => rpc.signUpWithPassword({ email: HOSTILE, name: "N", password: GOOD })) instanceof ValidationError, true);
    equal(throws(() => rpc.signInWithPassword({ email: HOSTILE, password: GOOD })) instanceof ValidationError, true);

    const took = Date.now() - started;

    configure();

    equal(took < 2000, true, `the three forms took ${took} ms`);
    equal(counts(), before);
  });
});
