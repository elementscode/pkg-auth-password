import {
  ForbiddenError,
  NotFoundError,
  Request,
  Response,
  ValidationError,
  db,
  equal,
  session,
  test,
  throws,
} from "@elements/app";
import * as auth from "@elements/auth";
import { User, createUser, currentUser, findUser, hashToken, signIn } from "@elements/auth";
import { AuthPasswordOptions, NO_RESET_HOOK, configure } from "./configure";
import { ResetBody } from "./emails/reset/template";
import { hashPassword, verifyHash } from "./hash";
import { SendResetJob } from "./jobs/send-reset";
import { EMAIL_TAKEN, ForgotForm, LOCK_MINUTES, MAX_FAILED_ATTEMPTS, RESET_EMAIL_MINUTES, ResetEmailData } from "./models";
import loadForgot from "./pages/forgot";
import { Forgot } from "./pages/forgot/template";
import loadReset from "./pages/reset";
import { Reset } from "./pages/reset/template";
import loadSignIn from "./pages/sign-in";
import { SignIn } from "./pages/sign-in/template";
import loadSignUp from "./pages/sign-up";
import { SignUp } from "./pages/sign-up/template";
import {
  canSignUp,
  isLocked,
  requestReset,
  resetIsValid,
  resetPassword,
  setPassword,
  signUp,
  submitReset,
  submitSignIn,
  submitSignUp,
  verifyPassword,
} from "./services";
import { createReset, deliverReset, resetEmailData } from "./resets";
import { continueTo, nextAddress, submitForm, newFormState } from "./templates/form";

const GOOD = "correct horse battery";
const OTHER = "another long password";

/* Links no page of the package could make itself: a test that finds only
   these in a page knows every link came from `links`. */
const AFTER = { afterSignIn: "/x/home", nextStep: (challenge: string) => `/x/code?c=${challenge}` };
const SIGN_IN_LINKS = { ...AFTER, forgot: "/x/forgot-it", signUp: "/x/join?plan=team" };
const SIGN_UP_LINKS = { ...AFTER, signIn: "/x/enter" };
const RESET_LINKS = { ...AFTER, signIn: "/x/enter", forgot: "/x/forgot-it" };
const EMPTY = { name: "", email: "", password: "" };
const SIGN_UP_DATA = { title: "Create an Account", signedIn: false, open: true, setup: "", askName: true, ...EMPTY, query: "" };
const RESET_DATA = { title: "Choose a New Password", token: "x", valid: true, password: "" };

/* Every address a page links to, in the order of the page. */
function hrefs(page: string): string[] {
  return [...page.matchAll(/href='([^']*)'/g)].map((match) => match[1].replace(/&amp;/g, "&"));
}

/* An email no other test file uses, so two files never wait on one row. */
function uniqueEmail(name: string): string {
  return `${name}.${crypto.randomUUID().slice(0, 8)}@password.test`;
}

function makeUser(name: string, password: string = GOOD): User {
  const user = createUser({ email: uniqueEmail(name), name });

  setPassword(user.id, password);

  return user;
}

function resetCount(userId: string): number {
  return db.query<{ n: number }>`
    select count(*)::int as n
    from authPassword.resets
    where userId = ${userId}
  `.firstOrThrow().n;
}

/* The id of each session of a user. A request is signed in only while the
   row of its session exists, so a session with no row is signed out. */
function sessionIds(userId: string): (string | null)[] {
  return db.query<{ id: string }>`
    select id
    from elements.sessions
    where userId = ${userId}
  `.all().map((row) => row.id);
}

/* How many SendResetJob rows are scheduled for an address. */
function scheduledResets(email: string): number {
  return db.query<{ n: number }>`
    select count(*)::int as n
    from elements.jobs
    where fields->>'email' = ${email}
  `.firstOrThrow().n;
}

/* The id of the reset row a token belongs to. */
function resetIdOf(token: string): string {
  return db.query<{ id: string }>`
    select id
    from authPassword.resets
    where tokenHash = ${hashToken(token)}
  `.firstOrThrow().id;
}

test("password", () => {
  test("hashPassword salts each hash, and verifyHash accepts only the password", () => {
    const first = hashPassword(GOOD);
    const second = hashPassword(GOOD);

    equal(first === second, false);
    equal(first.startsWith("scrypt$"), true);
    equal(first.includes(GOOD), false);
    equal(verifyHash(GOOD, first), true);
    equal(verifyHash(GOOD, second), true);
    equal(verifyHash(OTHER, first), false);
    equal(verifyHash(GOOD, "not a hash"), false);
  });

  test("setPassword stores a hash, and verifyPassword returns the user for it", () => {
    const user = makeUser("ada");

    const stored = db.query<{ hash: string }>`
      select hash
      from authPassword.passwords
      where userId = ${user.id}
    `.firstOrThrow().hash;

    equal(stored.includes(GOOD), false);
    equal(verifyPassword(user.email, GOOD)?.id, user.id);
    equal(verifyPassword(user.email.toUpperCase(), GOOD)?.id, user.id);
    equal(verifyPassword(user.email, OTHER), undefined);
    equal(verifyPassword(uniqueEmail("nobody"), GOOD), undefined);
  });

  test("setPassword replaces the password, and refuses a short one and a missing user", () => {
    const user = makeUser("grace");

    setPassword(user.id, OTHER);

    equal(verifyPassword(user.email, GOOD), undefined);
    equal(verifyPassword(user.email, OTHER)?.id, user.id);
    equal(throws(() => setPassword(user.id, "too short")) instanceof ValidationError, true);
    throws(() => setPassword("00000000-0000-7000-8000-000000000000", GOOD));
  });

  test("verifyPassword refuses a user without a password and a disabled user", () => {
    const bare = createUser({ email: uniqueEmail("bare"), name: "Bare" });
    const disabled = makeUser("disabled");

    db.query`
      update auth.users
      set disabledAt = now()
      where id = ${disabled.id}
    `;

    equal(verifyPassword(bare.email, GOOD), undefined);
    equal(verifyPassword(disabled.email, GOOD), undefined);
  });

  test("verifyPassword does not sign anyone in", () => {
    const user = makeUser("quiet");

    verifyPassword(user.email, GOOD);

    equal(session.isLoggedIn(), false);
  });

  test("wrong passwords lock the email, and the lock ends", () => {
    const user = makeUser("linus");

    for (let i = 0; i < MAX_FAILED_ATTEMPTS - 1; i++) {
      equal(verifyPassword(user.email, OTHER), undefined);
    }

    equal(isLocked(user.email), false);
    equal(verifyPassword(user.email, OTHER), undefined);
    equal(isLocked(user.email), true);
    equal(verifyPassword(user.email, GOOD), undefined, "the right password is refused while locked");
    equal(throws(() => submitSignIn({ email: user.email, password: GOOD })).message.includes(`${LOCK_MINUTES} minutes`), true);

    db.query`
      update authPassword.attempts
      set lockedUntil = now() - interval '1 second'
      where email = ${user.email}
    `;

    equal(isLocked(user.email), false);
    equal(verifyPassword(user.email, GOOD)?.id, user.id);
  });

  test("a correct password clears the count of wrong ones", () => {
    const user = makeUser("margaret");

    for (let i = 0; i < MAX_FAILED_ATTEMPTS - 1; i++) {
      verifyPassword(user.email, OTHER);
    }

    equal(verifyPassword(user.email, GOOD)?.id, user.id);

    for (let i = 0; i < MAX_FAILED_ATTEMPTS - 1; i++) {
      verifyPassword(user.email, OTHER);
    }

    equal(isLocked(user.email), false);
  });

  test("wrong passwords older than the lock time are not counted", () => {
    const user = makeUser("ken");

    for (let i = 0; i < MAX_FAILED_ATTEMPTS - 1; i++) {
      verifyPassword(user.email, OTHER);
    }

    db.query`
      update authPassword.attempts
      set lastFailedAt = now() - interval '1 hour'
      where email = ${user.email}
    `;

    verifyPassword(user.email, OTHER);

    equal(isLocked(user.email), false);
  });

  test("an email with no user locks the same way", () => {
    const email = uniqueEmail("ghost");

    for (let i = 0; i < MAX_FAILED_ATTEMPTS; i++) {
      verifyPassword(email, OTHER);
    }

    equal(isLocked(email), true);
  });

  test("signUp with sign-up open creates a user who can sign in with the password", () => {
    const seen: string[] = [];

    configure({ signUp: "open" }, { onSignUp: (user) => seen.push(user.id) });

    const email = uniqueEmail("Open");
    const user = signUp({ email, name: "Open", password: GOOD });

    equal(user.email, email.toLowerCase());
    equal(verifyPassword(email, GOOD)?.id, user.id);
    equal(seen, [user.id]);
    equal(session.isLoggedIn(), false);
    equal(throws(() => signUp({ email, name: "Again", password: GOOD })) instanceof ValidationError, true);

    configure();
  });

  test("signUp refuses a blank name, a bad email and a short password, with a message for each field", () => {
    configure({ signUp: "open" });

    const err = throws(() => signUp({ email: "nope", name: " ", password: "short" })) as ValidationError;

    configure();

    equal(Object.keys(err.errors ?? {}).sort(), ["email", "name", "password"]);
  });

  test("with no ownerSetupSecret configured, nobody gets firstUserRoles by signing up, and closed sign-up takes no account", () => {
    // The first account depends on the whole table, so this test empties it
    // inside its own transaction, which is rolled back.
    db.query`delete from auth.users`;

    configure({ signUp: "closed", firstUserRoles: ["owner", "employee"] });

    equal(canSignUp(), false);
    equal(canSignUp(""), false);
    equal(throws(() => signUp({ email: uniqueEmail("first"), name: "First", password: GOOD })) instanceof ForbiddenError, true);
    equal(throws(() => signUp({ email: uniqueEmail("first"), name: "First", password: GOOD, setup: "" })) instanceof ForbiddenError, true);

    configure({ signUp: "open", firstUserRoles: ["owner"] });

    equal(signUp({ email: uniqueEmail("first"), name: "First", password: GOOD }).roles, []);

    configure();
  });

  test("configure refuses a signUp option that is not open or closed", () => {
    // A value from config.jsoc is typed as a string, and an app casts it, so
    // a wrong one reaches configure only at run time.
    const fromConfig = { signUp: "invite" as string };

    throws(() => configure(fromConfig as AuthPasswordOptions));

    configure();
  });

  test("a throw in onSignUp removes the account", () => {
    const email = uniqueEmail("refused");

    configure({ signUp: "open" }, {
      onSignUp: () => {
        throw new Error("refused by the app");
      },
    });

    throws(() => signUp({ email, name: "Refused", password: GOOD }));

    configure();

    equal(verifyPassword(email, GOOD), undefined);
  });

  test("requestReset schedules one job for a user and one for an unknown email, and looks neither up", () => {
    const user = makeUser("dennis");
    const unknown = uniqueEmail("unknown");

    configure({}, { onResetRequested: () => {} });

    equal(requestReset(user.email.toUpperCase()), undefined);
    equal(requestReset(unknown), undefined);

    configure();

    equal(scheduledResets(user.email), 1);
    equal(scheduledResets(unknown), 1);
    equal(resetCount(user.id), 0, "the link is made by the job, not by the request");
  });

  test("with no onResetRequested hook, requestReset answers as it does with one, schedules no job and logs one line", () => {
    const user = makeUser("dennis");
    const unknown = uniqueEmail("unknown");
    const logged: unknown[] = [];
    const warn = console.warn;

    configure();

    console.warn = (line: unknown) => {
      logged.push(line);
    };

    try {
      equal(requestReset(user.email), undefined);
      equal(requestReset(unknown), undefined);
    } finally {
      console.warn = warn;
    }

    equal(logged, [NO_RESET_HOOK, NO_RESET_HOOK]);
    equal(resetCount(user.id), 0);
    equal(scheduledResets(user.email), 0);
    equal(scheduledResets(unknown), 0);
  });

  test("SendResetJob makes a link for an active user, and none for an unknown email or a disabled user", () => {
    const user = makeUser("dennis");
    const disabled = makeUser("disabled");
    const sent: ResetEmailData[] = [];

    db.query`
      update auth.users
      set disabledAt = now()
      where id = ${disabled.id}
    `;

    configure({}, {
      onResetRequested: (data) => {
        sent.push(data);
      },
    });

    new SendResetJob({ email: user.email }).run();
    new SendResetJob({ email: uniqueEmail("unknown") }).run();
    new SendResetJob({ email: disabled.email }).run();

    configure();

    equal(resetCount(user.id), 1);
    equal(resetCount(disabled.id), 0);
    equal(sent.map((data) => data.to), [user.email]);
  });

  test("the onResetRequested hook is given who the email goes to, the token and the id of each reset", () => {
    const sent: ResetEmailData[] = [];

    // The hook answers late, as one that writes to the database does.
    configure({}, {
      onResetRequested: async (data) => {
        await Promise.resolve();

        sent.push(data);
      },
    });

    const user = createUser({ email: uniqueEmail("grace"), name: "Grace <Hopper>" });

    deliverReset(user.email);
    deliverReset(uniqueEmail("unknown"));

    // The first link is older than the time in which a user gets one email.
    db.query`
      update authPassword.resets
      set createdAt = now() - ${RESET_EMAIL_MINUTES + 1}::int * interval '1 minute'
      where userId = ${user.id}
    `;

    deliverReset(user.email);

    configure();

    equal(sent.length, 2);

    const [first, second] = sent;

    // The data holds a token and no link: the app joins the token to its own route.
    equal(Object.keys(first).sort(), ["minutes", "name", "resetId", "subject", "to", "token", "userId"]);
    equal(first.token.includes("/"), false);
    equal(first.to, user.email);
    equal(first.name, "Grace <Hopper>");
    equal(first.subject, "Reset your password");
    equal(first.minutes, 60);
    equal(first.userId, user.id);

    // A second token does not stop the first, and each email has the id of its own row.
    equal(resetIsValid(first.token), true);
    equal(resetIsValid(second.token), true);
    equal(first.resetId, resetIdOf(first.token));
    equal(second.resetId, resetIdOf(second.token));
    equal(first.resetId === second.resetId, false);
  });

  test("an onResetRequested hook that fails after a wait fails the job and removes the link", () => {
    configure({}, {
      onResetRequested: async () => {
        await Promise.resolve();

        throw new Error("the mail server is down");
      },
    });

    const user = makeUser("margaret");
    const error = throws(() => new SendResetJob({ email: user.email }).run());

    configure();

    equal(error.message, "the mail server is down");
    equal(resetCount(user.id), 0);
  });

  test("resetEmailData makes a token for a user, and refuses an id that is not a user", () => {
    const user = makeUser("ada");

    configure({ resetExpiresMinutes: 30 });

    const data = resetEmailData(user.id);

    configure();

    equal(data.to, user.email);
    equal(data.minutes, 30);
    equal(resetIsValid(data.token), true);
    equal(data.resetId, resetIdOf(data.token));
    equal(throws(() => resetEmailData("00000000-0000-7000-8000-000000000000")) instanceof NotFoundError, true);
  });

  test("the reset email's body holds the link the app gives it and how long the link works, and no name and no <html>", () => {
    const data: ResetEmailData = {
      to: "dennis@password.test",
      name: "Dennis",
      subject: "Reset your password",
      token: "TOKEN",
      minutes: 45,
      userId: "00000000-0000-7000-8000-000000000001",
      resetId: "00000000-0000-7000-8000-000000000002",
    };

    // The app makes the link from its own URL, its route and the token.
    const url = `https://app.example.test/choose/${data.token}`;
    const body = new ResetBody({ data, url }).toHtml();

    equal([...body.matchAll(/href='([^']*)'/g)].map((match) => match[1]), [url]);
    equal(body.includes("Dennis"), false);
    equal(body.includes("45"), true);
    equal(body.includes("<html"), false);
  });

  test("resetPassword sets the new password once, and stores only the hash of the token", () => {
    const user = makeUser("barbara");
    const token = createReset(user.id);

    const stored = db.query<{ tokenHash: string }>`
      select tokenHash
      from authPassword.resets
      where userId = ${user.id}
    `.firstOrThrow().tokenHash;

    equal(stored, hashToken(token));
    equal(stored.includes(token), false);
    equal(resetIsValid(token), true);
    equal(resetPassword(token, OTHER).id, user.id);
    equal(verifyPassword(user.email, OTHER)?.id, user.id);
    equal(verifyPassword(user.email, GOOD), undefined);
    equal(resetIsValid(token), false);
    equal(throws(() => resetPassword(token, GOOD)) instanceof ValidationError, true);
  });

  test("the database refuses an empty hash, an untrimmed or uppercase email, a negative count, and a reset that expires before it was made", () => {
    const user = makeUser("constraints");

    throws(() => {
      db.query`update authPassword.passwords set hash = '' where userId = ${user.id}`;
    });

    throws(() => {
      db.query`insert into authPassword.attempts (email, failedCount, lastFailedAt) values ('Upper@password.test', 1, now())`;
    });

    throws(() => {
      db.query`insert into authPassword.attempts (email, failedCount, lastFailedAt) values (' spaced@password.test', 1, now())`;
    });

    throws(() => {
      db.query`insert into authPassword.attempts (email, failedCount, lastFailedAt) values (${uniqueEmail("negative")}, -1, now())`;
    });

    throws(() => {
      db.query`insert into authPassword.attempts (email) values (${uniqueEmail("nodefault")})`;
    });

    throws(() => {
      db.query`
        insert into authPassword.resets (userId, tokenHash, expiresAt)
        values (${user.id}, ${hashToken("early")}, now() - interval '1 minute')
      `;
    });

    throws(() => {
      db.query`
        insert into authPassword.resets (userId, tokenHash, expiresAt)
        values (${user.id}, '', now() + interval '1 minute')
      `;
    });
  });

  test("deleting a user removes their password and their reset links", () => {
    const user = makeUser("removed");

    createReset(user.id);
    db.query`delete from auth.users where id = ${user.id}`;

    equal(db.query`select 1 from authPassword.passwords where userId = ${user.id}`.empty(), true);
    equal(db.query`select 1 from authPassword.resets where userId = ${user.id}`.empty(), true);
  });

  test("the failure that locks an email sets its count to zero and its lock to LOCK_MINUTES from now", () => {
    const user = makeUser("counted");

    for (let i = 0; i < MAX_FAILED_ATTEMPTS - 1; i++) {
      verifyPassword(user.email, OTHER);
    }

    const before = db.query<{ failedCount: number; locked: boolean }>`
      select
        failedCount,
        lockedUntil is not null as locked
      from authPassword.attempts
      where email = ${user.email}
    `.firstOrThrow();

    equal(before, { failedCount: MAX_FAILED_ATTEMPTS - 1, locked: false });

    verifyPassword(user.email, OTHER);

    const after = db.query<{ failedCount: number; minutes: number }>`
      select
        failedCount,
        round(extract(epoch from lockedUntil - now()) / 60)::int as minutes
      from authPassword.attempts
      where email = ${user.email}
    `.firstOrThrow();

    equal(after, { failedCount: 0, minutes: LOCK_MINUTES });
  });

  test("a newer link does not stop an older one, and using one link stops the user's other links", () => {
    const user = makeUser("alan");
    const other = makeUser("other");
    const older = createReset(user.id);
    const newer = createReset(user.id);
    const others = createReset(other.id);

    equal(resetIsValid(older), true);
    equal(resetIsValid(newer), true);

    resetPassword(older, OTHER);

    equal(resetIsValid(newer), false);
    equal(throws(() => resetPassword(newer, GOOD)) instanceof ValidationError, true);
    equal(resetIsValid(others), true, "another user's link still works");
  });

  test("resetPassword refuses an expired token and an unknown token", () => {
    const user = makeUser("edsger");
    const expired = createReset(user.id);

    db.query`
      update authPassword.resets
      set
        createdAt = now() - interval '2 hours',
        expiresAt = now() - interval '1 second'
      where tokenHash = ${hashToken(expired)}
    `;

    throws(() => resetPassword(expired, OTHER));
    throws(() => resetPassword("no such token", OTHER));

    equal(verifyPassword(user.email, GOOD)?.id, user.id);
  });

  test("resetPassword refuses a short password and keeps the token usable", () => {
    const user = makeUser("tony");
    const token = createReset(user.id);

    equal(throws(() => resetPassword(token, "short")) instanceof ValidationError, true);
    equal(resetIsValid(token), true);
  });

  test("resetPassword unlocks the email", () => {
    const user = makeUser("frances");

    for (let i = 0; i < MAX_FAILED_ATTEMPTS; i++) {
      verifyPassword(user.email, OTHER);
    }

    resetPassword(createReset(user.id), OTHER);

    equal(isLocked(user.email), false);
    equal(verifyPassword(user.email, OTHER)?.id, user.id);
  });

  test("resetPassword ends both sessions of a user signed in on two devices, and no session of another user", () => {
    const user = makeUser("grace");
    const other = makeUser("hedy");
    const token = createReset(user.id);

    signIn(other.id);
    signIn(user.id);

    const first = session.id();

    signIn(user.id);

    const second = session.id();

    equal(first === second, false);
    equal(sessionIds(user.id).sort(), [first, second].sort());

    resetPassword(token, OTHER);

    equal(sessionIds(user.id), []);
    equal(session.isLoggedIn(), false);
    equal(sessionIds(other.id).length, 1);
    equal(verifyPassword(user.email, GOOD), undefined);
    equal(verifyPassword(user.email, OTHER)?.id, user.id);
  });

  test("the reset form leaves the user one session, the new one of this device", () => {
    const user = makeUser("ida");
    const token = createReset(user.id);

    signIn(user.id);
    signIn(user.id);

    const before = sessionIds(user.id);

    equal(before.length, 2);

    configure({}, { afterPassword: () => undefined });

    submitReset({ token, password: OTHER });

    configure();

    const after = sessionIds(user.id);

    equal(after, [session.id()]);
    equal(before.includes(after[0]), false);
  });

  test("the reset form signs the person in on this device when afterPassword returns nothing", () => {
    const user = makeUser("frances");
    const token = createReset(user.id);

    configure({}, { afterPassword: () => undefined });

    const next = submitReset({ token, password: OTHER });

    configure();

    equal(next, { signedIn: true, challenge: "" });
    equal(currentUser()?.id, user.id);
    equal(verifyPassword(user.email, OTHER)?.id, user.id);
  });

  test("the reset form signs nobody in when afterPassword returns a challenge, so a reset link does not skip the second step", () => {
    const user = makeUser("jean");
    const token = createReset(user.id);

    configure({}, { afterPassword: () => "CHALLENGE" });

    const next = submitReset({ token, password: OTHER });

    configure();

    equal(next, { signedIn: false, challenge: "CHALLENGE" });
    equal(session.isLoggedIn(), false);
    equal(verifyPassword(user.email, OTHER)?.id, user.id);
  });

  test("submitSignIn signs the user in when afterPassword returns nothing", () => {
    const user = makeUser("john");

    configure({}, { afterPassword: () => undefined });

    const next = submitSignIn({ email: user.email, password: GOOD });

    configure();

    equal(next, { signedIn: true, challenge: "" });
    equal(currentUser()?.id, user.id);
  });

  test("submitSignIn does not sign the user in when afterPassword returns a challenge", () => {
    const user = makeUser("radia");
    const seen: string[] = [];

    configure({}, {
      afterPassword: (checked) => {
        // A hook that queries is made async by the build, and is awaited.
        seen.push(findUser(checked.id)?.id ?? "");

        return "CHALLENGE";
      },
    });

    const next = submitSignIn({ email: user.email, password: GOOD });

    configure();

    equal(next, { signedIn: false, challenge: "CHALLENGE" });
    equal(seen, [user.id]);
    equal(session.isLoggedIn(), false);
  });

  test("submitSignIn answers a wrong email and a wrong password the same", () => {
    const user = makeUser("leslie");
    const wrongPassword = throws(() => submitSignIn({ email: user.email, password: OTHER }));
    const wrongEmail = throws(() => submitSignIn({ email: uniqueEmail("nobody"), password: OTHER }));

    equal(wrongPassword.message, wrongEmail.message);
    equal(wrongPassword instanceof ValidationError, true);
    equal(session.isLoggedIn(), false);
  });

  test("submitSignUp creates the account and signs the new user in", () => {
    const email = uniqueEmail("shafi");

    configure({ signUp: "open" });

    const next = submitSignUp({ email, name: "Shafi", password: GOOD });

    configure();

    equal(next, { signedIn: true, challenge: "" });
    equal(currentUser()?.email, email);
  });

  test("submitSignUp sent again by the person it signed in makes no second account", () => {
    const email = uniqueEmail("twice");
    const form = { email, name: "Twice", password: GOOD };

    configure({ signUp: "open" });

    submitSignUp(form);

    const first = currentUser();
    const again = submitSignUp({ ...form, email: email.toUpperCase() });

    configure();

    equal(again, { signedIn: true, challenge: "" });
    equal(currentUser()?.id, first?.id);
  });

  test("signUp refuses an email that already has an account with the message the page links to sign in", () => {
    const user = makeUser("taken");

    configure({ signUp: "open" });

    const err = throws(() => signUp({ email: user.email, name: "Other", password: GOOD })) as ValidationError;

    configure();

    equal(err.errors, { email: [EMAIL_TAKEN] });
  });

  test("with signUpName false, signUp takes no name and the form has no name field", () => {
    configure({ signUp: "open", signUpName: false });

    const user = signUp({ email: uniqueEmail("nameless"), name: "", password: GOOD });
    const data = loadSignUp({} as Request, {} as Response);
    const html = new SignUp({ data, links: SIGN_UP_LINKS }).toHtml();

    configure();

    equal(user.name, "");
    equal(data.askName, false);
    equal(html.includes("name='name'"), false);
    equal(html.includes("name='email'"), true);
  });

  test("each page's load returns the data of its template", () => {
    const user = makeUser("lynn");
    const token = createReset(user.id);
    const res = {} as Response;

    configure({ signUp: "open" });
    session.logout();

    const signInData = loadSignIn({} as Request, res);
    const signUpData = loadSignUp({} as Request, res);
    const withQuery = loadSignUp({ url: "/login/sign-up?plan=team" } as Request, res);
    const valid = loadReset({ params: { token } } as unknown as Request, res);
    const invalid = loadReset({ params: { token: "no such token" } } as unknown as Request, res);

    configure();

    equal(signInData, { title: "Sign In", signedIn: false, canSignUp: true, email: "", password: "", query: "" });
    equal(signUpData, SIGN_UP_DATA);
    equal(withQuery.query, "?plan=team");
    equal(valid, { title: "Choose a New Password", token, valid: true, password: "" });
    equal(invalid.valid, false);
    equal(loadForgot({} as Request, res), { title: "Reset Your Password", email: "" });
  });

  test("the sign-in and sign-up loads say a person is already signed in, and redirect nowhere", () => {
    const user = makeUser("signed");
    const res = {} as Response;

    signIn(user.id);

    const signInData = loadSignIn({} as Request, res);
    const signUpData = loadSignUp({} as Request, res);

    session.logout();

    equal(signInData.signedIn, true);
    equal(signUpData.signedIn, true);
    equal(loadSignIn({} as Request, res).signedIn, false);
  });

  test("every link of the sign-in page is one the app passed in links", () => {
    const data = { title: "Sign In", signedIn: false, canSignUp: true, email: "", password: "", query: "?plan=team" };
    const html = new SignIn({ data, links: SIGN_IN_LINKS }).toHtml();
    const noSignUp = new SignIn({ data: { ...data, canSignUp: false }, links: SIGN_IN_LINKS }).toHtml();

    equal(hrefs(html), ["/x/forgot-it", "/x/join?plan=team"]);
    equal(hrefs(noSignUp), ["/x/forgot-it"]);
  });

  test("the sign-in page draws no link for forgot or signUp passed as null, and keeps its form", () => {
    const data = { title: "Sign In", signedIn: false, canSignUp: true, email: "", password: "", query: "" };
    const noForgot = new SignIn({ data, links: { ...SIGN_IN_LINKS, forgot: null } }).toHtml();
    const noSignUp = new SignIn({ data, links: { ...SIGN_IN_LINKS, signUp: null } }).toHtml();
    const neither = new SignIn({ data, links: { ...SIGN_IN_LINKS, forgot: null, signUp: null } }).toHtml();

    equal(hrefs(noForgot), ["/x/join?plan=team"]);
    equal(noForgot.includes("Forgot your password?"), false);
    equal(hrefs(noSignUp), ["/x/forgot-it"]);
    equal(noSignUp.includes("Create an account"), false);
    equal(hrefs(neither), []);
    equal(neither.includes("<form"), true);
    equal(neither.includes("Sign in"), true);
  });

  test("with nextStep null a form opens afterSignIn for a signed-in person and no address for a challenge", () => {
    const links = { afterSignIn: "/x/home", nextStep: null };
    const data = { title: "Sign In", signedIn: false, canSignUp: false, email: "", password: "", query: "" };

    equal(nextAddress({ signedIn: true, challenge: "" }, links), "/x/home");
    equal(nextAddress({ signedIn: false, challenge: "abc" }, links), null);
    equal(throws(() => continueTo({ signedIn: false, challenge: "abc" }, links)) instanceof Error, true);
    equal(hrefs(new SignIn({ data, links: { ...links, forgot: "/x/forgot-it", signUp: null } }).toHtml()), ["/x/forgot-it"]);
    equal(hrefs(new SignUp({ data: SIGN_UP_DATA, links: { ...links, signIn: "/x/enter" } }).toHtml()), ["/x/enter"]);
    equal(hrefs(new Reset({ data: RESET_DATA, links: { ...links, signIn: "/x/enter", forgot: "/x/forgot-it" } }).toHtml()), ["/x/enter"]);
  });

  test("every link of the sign-up page is one the app passed in links", () => {
    const data = SIGN_UP_DATA;
    const html = new SignUp({ data, links: SIGN_UP_LINKS }).toHtml();
    const closed = new SignUp({ data: { ...data, open: false }, links: SIGN_UP_LINKS }).toHtml();

    equal(hrefs(html), ["/x/enter"]);
    equal(hrefs(closed), ["/x/enter"]);
    equal(closed.includes("Sign-up is closed"), true);
    equal(closed.includes("<form"), false);
  });

  test("every link of the reset page is one the app passed in links", () => {
    const data = RESET_DATA;
    const html = new Reset({ data, links: RESET_LINKS }).toHtml();
    const expired = new Reset({ data: { ...data, valid: false }, links: RESET_LINKS }).toHtml();

    equal(hrefs(html), ["/x/enter"]);
    equal(hrefs(expired), ["/x/enter", "/x/forgot-it"]);
    equal(expired.includes("not valid or has expired"), true);
    equal(expired.includes("<form"), false);
  });

  test("every link of the forgot page is one the app passed in links", () => {
    const html = new Forgot({ data: { title: "Reset Your Password", email: "" }, links: { signIn: "/x/enter" } }).toHtml();

    equal(hrefs(html), ["/x/enter"]);
  });

  test("a form opens afterSignIn for a signed-in person and the next step for a challenge, both from links", () => {
    const links = { afterSignIn: "/x/home", nextStep: (challenge: string) => `/x/code?c=${challenge}` };

    equal(nextAddress({ signedIn: true, challenge: "" }, links), "/x/home");
    equal(nextAddress({ signedIn: false, challenge: "abc" }, links), "/x/code?c=abc");
  });

  test("submitForm leaves a form that redirects no longer busy, marks a form that stays done, and shows a thrown error", async () => {
    const redirects = newFormState<ForgotForm>();
    const stays = newFormState<ForgotForm>();
    const refused = newFormState<ForgotForm>();

    await submitForm(redirects, async () => {});
    await submitForm(stays, async () => {}, true);

    await submitForm(refused, async () => {
      await Promise.resolve();

      throw new ValidationError({ email: ["Enter a valid email address."] });
    }, true);

    equal({ busy: redirects.busy, done: redirects.done }, { busy: false, done: false });
    equal({ busy: stays.busy, done: stays.done }, { busy: false, done: true });
    equal({ busy: refused.busy, done: refused.done }, { busy: false, done: false });
    equal(refused.errors, { email: ["Enter a valid email address."] });
  });

  test("submitForm sends a form once when it is submitted twice before the answer", async () => {
    const state = newFormState<ForgotForm>();
    let sent = 0;

    const send = async () => {
      sent++;
    };

    await Promise.all([submitForm(state, send), submitForm(state, send)]);

    equal(sent, 1);
  });
});
