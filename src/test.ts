import { ForbiddenError, Request, Response, ValidationError, db, equal, session, test, throws } from "@elements/app";
import { User, createUser, currentUser, findUser, signIn } from "@elements/identity";
import { PasswordEmail, PasswordOptions, configure } from "./configure";
import { hashPassword, hashToken, verifyHash } from "./hash";
import { LOCK_MINUTES, MAX_FAILED_ATTEMPTS } from "./models";
import loadReset from "./pages/reset";
import { Reset } from "./pages/reset/template";
import loadSignIn from "./pages/sign-in";
import { SignIn } from "./pages/sign-in/template";
import loadSignUp from "./pages/sign-up";
import { SignUp } from "./pages/sign-up/template";
import {
  canSignUp,
  createReset,
  isLocked,
  requestReset,
  resetIsValid,
  resetPassword,
  resetUrl,
  setPassword,
  signUp,
  submitReset,
  submitSignIn,
  submitSignUp,
  verifyPassword,
} from "./services";
import ResetEmail from "./templates/reset-email";

const GOOD = "correct horse battery";
const OTHER = "another long password";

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
    from password.resets
    where userId = ${userId}
  `.firstOrThrow().n;
}

/* The link of a reset email's text, and the token at its end. */
function resetLink(text: string): { url: string; token: string } {
  const found = /Choose a new password: (\S+\/reset\/(\S+))/.exec(text);

  if (!found) {
    throw new Error("the text has no reset link");
  }

  return { url: found[1], token: found[2] };
}

/* The id of the reset row a token belongs to. */
function resetIdOf(token: string): string {
  return db.query<{ id: string }>`
    select id
    from password.resets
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
      from password.passwords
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
      update identity.users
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
      update password.attempts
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
      update password.attempts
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

  test("signUp with sign-up closed takes the first user, who gets firstUserRoles, then refuses", () => {
    configure({ signUp: "closed", firstUserRoles: ["owner", "employee"] });

    // Closed sign-up depends on the whole table, so this test empties it
    // inside its own transaction, which is rolled back.
    db.query`delete from identity.users`;

    equal(canSignUp(), true);

    const owner = signUp({ email: uniqueEmail("owner"), name: "Owner", password: GOOD });

    equal(owner.roles, ["employee", "owner"]);
    equal(canSignUp(), false);
    equal(throws(() => signUp({ email: uniqueEmail("second"), name: "Second", password: GOOD })) instanceof ForbiddenError, true);

    configure({ signUp: "open", firstUserRoles: ["owner"] });

    equal(signUp({ email: uniqueEmail("third"), name: "Third", password: GOOD }).roles, []);

    configure();
  });

  test("configure refuses a signUp option that is not open or closed", () => {
    // A value from config.jsoc is typed as a string, and an app casts it, so
    // a wrong one reaches configure only at run time.
    const fromConfig = { signUp: "invite" as string };

    throws(() => configure(fromConfig as PasswordOptions));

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

  test("requestReset answers the same for a user and for an unknown email, and makes a link only for the user", () => {
    const user = makeUser("dennis");

    equal(requestReset(user.email), undefined);
    equal(requestReset(uniqueEmail("unknown")), undefined);
    equal(resetCount(user.id), 1);
  });

  test("with a sendEmail hook, the reset email goes through it with the link, the words and a key for each reset", () => {
    const sent: PasswordEmail[] = [];

    // The hook answers late, as one that writes to the database does.
    configure({ appUrl: "https://app.example.test" }, {
      sendEmail: async (message) => {
        await Promise.resolve();

        sent.push(message);
      },
    });

    const user = createUser({ email: uniqueEmail("grace"), name: "Grace <Hopper>" });

    equal(requestReset(user.email), undefined);
    equal(requestReset(uniqueEmail("unknown")), undefined);
    equal(requestReset(user.email), undefined);

    equal(sent.length, 2);

    const [first, second] = sent;

    equal(first.to, user.email);
    equal(first.subject, "Reset your password");
    equal(first.kind, "transactional");
    equal(first.userId, user.id);

    const firstLink = resetLink(first.text);
    const secondLink = resetLink(second.text);

    equal(firstLink.url.startsWith("https://app.example.test/account/reset/"), true);
    equal(first.html.includes(`href="${firstLink.url}"`), true);
    equal(first.html.includes(">Choose a new password</a>"), true);
    equal(first.html.includes("<p>Hello Grace &lt;Hopper&gt;,</p>"), true);
    equal(first.text.includes("Hello Grace <Hopper>,"), true);

    for (const body of [first.html, first.text]) {
      equal(body.includes("Reset your password"), true);
      equal(body.includes("Use this link to choose a new password. It works once, for the next 60 minutes."), true);
      equal(body.includes("If you did not ask for this, ignore this email. Your password stays the same."), true);
    }

    // The second reset replaced the first, and each has the key of its own row.
    equal(resetIsValid(firstLink.token), false);
    equal(resetIsValid(secondLink.token), true);
    equal(first.idempotencyKey, `password-reset:${resetIdOf(firstLink.token)}`);
    equal(second.idempotencyKey, `password-reset:${resetIdOf(secondLink.token)}`);
    equal(first.idempotencyKey === second.idempotencyKey, false);

    // With no hook the package sends its own email again, and the hook is not called.
    configure();

    equal(requestReset(user.email), undefined);
    equal(sent.length, 2);
    equal(resetCount(user.id), 3);
  });

  test("with a sendEmail hook and no appUrl, the link starts with the app's own URL", () => {
    const sent: PasswordEmail[] = [];

    configure({}, {
      sendEmail: (message) => {
        sent.push(message);
      },
    });

    const user = makeUser("katherine");

    requestReset(user.email);
    configure();

    equal(/^https?:\/\/[^/]+\/account\/reset\//.test(resetLink(sent[0].text).url), true);
  });

  test("a sendEmail hook that fails after a wait leaves requestReset answering as it does for an unknown email", () => {
    configure({}, {
      sendEmail: async () => {
        await Promise.resolve();

        throw new Error("the mail server is down");
      },
    });

    const user = makeUser("margaret");

    equal(requestReset(user.email), undefined);
    equal(resetCount(user.id), 1);

    configure();
  });

  test("the reset email holds the link, and the link starts with appUrl", () => {
    configure({ path: "/login", appUrl: "https://app.example.test/" });

    const url = resetUrl("TOKEN");

    configure();

    equal(url, "https://app.example.test/login/reset/TOKEN");
    equal(resetUrl("TOKEN"), "/account/reset/TOKEN");

    const body = new ResetEmail({ name: "Dennis", url, minutes: 60 });

    equal(body.toHtml().includes(url), true);
    equal(body.toText().includes("60 minutes"), true);
  });

  test("resetPassword sets the new password once, and stores only the hash of the token", () => {
    const user = makeUser("barbara");
    const token = createReset(user.id);

    const stored = db.query<{ tokenHash: string }>`
      select tokenHash
      from password.resets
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
      db.query`update password.passwords set hash = '' where userId = ${user.id}`;
    });

    throws(() => {
      db.query`insert into password.attempts (email, failedCount, lastFailedAt) values ('Upper@password.test', 1, now())`;
    });

    throws(() => {
      db.query`insert into password.attempts (email, failedCount, lastFailedAt) values (' spaced@password.test', 1, now())`;
    });

    throws(() => {
      db.query`insert into password.attempts (email, failedCount, lastFailedAt) values (${uniqueEmail("negative")}, -1, now())`;
    });

    throws(() => {
      db.query`insert into password.attempts (email) values (${uniqueEmail("nodefault")})`;
    });

    throws(() => {
      db.query`
        insert into password.resets (userId, tokenHash, expiresAt)
        values (${user.id}, ${hashToken("early")}, now() - interval '1 minute')
      `;
    });

    throws(() => {
      db.query`
        insert into password.resets (userId, tokenHash, expiresAt)
        values (${user.id}, '', now() + interval '1 minute')
      `;
    });
  });

  test("deleting a user removes their password and their reset links", () => {
    const user = makeUser("removed");

    createReset(user.id);
    db.query`delete from identity.users where id = ${user.id}`;

    equal(db.query`select 1 from password.passwords where userId = ${user.id}`.empty(), true);
    equal(db.query`select 1 from password.resets where userId = ${user.id}`.empty(), true);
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
      from password.attempts
      where email = ${user.email}
    `.firstOrThrow();

    equal(before, { failedCount: MAX_FAILED_ATTEMPTS - 1, locked: false });

    verifyPassword(user.email, OTHER);

    const after = db.query<{ failedCount: number; minutes: number }>`
      select
        failedCount,
        round(extract(epoch from lockedUntil - now()) / 60)::int as minutes
      from password.attempts
      where email = ${user.email}
    `.firstOrThrow();

    equal(after, { failedCount: 0, minutes: LOCK_MINUTES });
  });

  test("resetPassword refuses an expired token, an unknown token, and a token replaced by a newer one", () => {
    const user = makeUser("edsger");
    const replaced = createReset(user.id);
    const expired = createReset(user.id);

    db.query`
      update password.resets
      set
        createdAt = now() - interval '2 hours',
        expiresAt = now() - interval '1 second'
      where tokenHash = ${hashToken(expired)}
    `;

    throws(() => resetPassword(replaced, OTHER));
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

  test("the reset form signs the person in on this device when afterPassword returns nothing", () => {
    const user = makeUser("frances");
    const token = createReset(user.id);

    configure({ afterSignIn: "/home" }, { afterPassword: () => undefined });

    const next = submitReset({ token, password: OTHER });

    configure();

    equal(next, "/home");
    equal(currentUser()?.id, user.id);
    equal(verifyPassword(user.email, OTHER)?.id, user.id);
  });

  test("the reset form signs nobody in when afterPassword returns a URL, so a reset link does not skip the second step", () => {
    const user = makeUser("jean");
    const token = createReset(user.id);

    configure({}, { afterPassword: () => "/account/two-factor" });

    const next = submitReset({ token, password: OTHER });

    configure();

    equal(next, "/account/two-factor");
    equal(session.isLoggedIn(), false);
    equal(verifyPassword(user.email, OTHER)?.id, user.id);
  });

  test("submitSignIn signs the user in when afterPassword returns nothing", () => {
    const user = makeUser("john");

    configure({ afterSignIn: "/home" }, { afterPassword: () => undefined });

    const next = submitSignIn({ email: user.email, password: GOOD });

    configure();

    equal(next, "/home");
    equal(currentUser()?.id, user.id);
  });

  test("submitSignIn does not sign the user in when afterPassword returns a URL", () => {
    const user = makeUser("radia");
    const seen: string[] = [];

    configure({}, {
      afterPassword: (checked) => {
        // A hook that queries is made async by the build, and is awaited.
        seen.push(findUser(checked.id)?.id ?? "");

        return "/account/two-factor";
      },
    });

    const next = submitSignIn({ email: user.email, password: GOOD });

    configure();

    equal(next, "/account/two-factor");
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

    equal(next, "/");
    equal(currentUser()?.email, email);
  });

  test("each page's load returns the data of its template", () => {
    const user = makeUser("lynn");
    const token = createReset(user.id);
    const res = {} as Response;

    configure({ path: "/login", signUp: "open" });

    const signInData = loadSignIn({} as Request, res);
    const signUpData = loadSignUp({} as Request, res);
    const valid = loadReset({ params: { token } } as unknown as Request, res);
    const invalid = loadReset({ params: { token: "no such token" } } as unknown as Request, res);

    configure();

    equal(signInData, { title: "Sign In", path: "/login", canSignUp: true, email: "", password: "" });
    equal(signUpData, { title: "Create an Account", path: "/login", open: true });
    equal(valid, { title: "Choose a New Password", path: "/login", token, valid: true });
    equal(invalid.valid, false);
  });

  test("the page templates link under the path option", () => {
    const signInData = { title: "Sign In", path: "/login", canSignUp: true, email: "", password: "" };
    const signInHtml = new SignIn({ data: signInData }).toHtml();
    const noSignUp = new SignIn({ data: { ...signInData, canSignUp: false } }).toHtml();
    const closed = new SignUp({ data: { title: "Create an Account", path: "/login", open: false } }).toHtml();
    const expired = new Reset({ data: { title: "Choose a New Password", path: "/login", token: "x", valid: false } }).toHtml();

    equal(signInHtml.includes("/login/forgot"), true);
    equal(signInHtml.includes("/login/sign-up"), true);
    equal(noSignUp.includes("/login/sign-up"), false);
    equal(closed.includes("Sign-up is closed"), true);
    equal(closed.includes("<form"), false);
    equal(expired.includes("not valid or has expired"), true);
    equal(expired.includes("<form"), false);
  });
});
