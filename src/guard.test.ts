import { AuthError, db, equal, session, test, throws } from "@elements/app";
import { User, createUser, currentUser, guardSignIn } from "@elements/auth";
import { configure } from "./configure";
import { createReset } from "./resets";
import { chooseNewPassword, signInWithPassword } from "./rpc";
import { setPassword, verifyPassword } from "./services";

/*
 * A package that adds a second step to a sign in, such as
 * `@elements/auth-two-factor`, adds a guard to `@elements/auth` when its
 * module loads. This file adds a guard of the same form: it refuses the
 * users a test names until their second step is done. The package under
 * test imports no such package, so the guard stands in for it.
 */
const needSecondStep = new Set<string>();

guardSignIn((user) => !needSecondStep.has(user.id));

const GOOD = "correct horse battery";
const OTHER = "another long password";

function makeUser(name: string): User {
  const user = createUser({ email: `${name}.${crypto.randomUUID().slice(0, 8)}@pwguard.test`, name });

  setPassword(user.id, GOOD);

  return user;
}

function sessionCount(userId: string): number {
  return db.query<{ n: number }>`
    select count(*)::int as n
    from elements.sessions
    where userId = ${userId}
  `.firstOrThrow().n;
}

test("a user who needs a second step", () => {
  test("with no afterPassword hook, the right password signs them in on no form: no session starts", () => {
    const user = makeUser("enrolled");

    needSecondStep.add(user.id);
    configure();

    const error = throws(() => signInWithPassword({ email: user.email, password: GOOD }));

    equal(error instanceof AuthError, true);
    equal(session.isLoggedIn(), false);
    equal(currentUser(), undefined);
    equal(sessionCount(user.id), 0);
  });

  test("with an afterPassword hook that returns nothing for them, the right password still starts no session", () => {
    const user = makeUser("forgotten");

    needSecondStep.add(user.id);
    configure({}, { afterPassword: () => undefined });

    equal(throws(() => signInWithPassword({ email: user.email, password: GOOD })) instanceof AuthError, true);

    configure();

    equal(session.isLoggedIn(), false);
    equal(sessionCount(user.id), 0);
  });

  test("with no afterPassword hook, a reset link sets the new password and starts no session", async () => {
    const user = makeUser("reset");
    const token = createReset(user.id);

    needSecondStep.add(user.id);
    configure();

    let refused = false;

    try {
      await chooseNewPassword({ token, password: OTHER });
    } catch (error) {
      refused = error instanceof AuthError;
    }

    equal(refused, true);
    equal(session.isLoggedIn(), false);
    equal(sessionCount(user.id), 0);
    equal(verifyPassword(user.email, OTHER)?.id, user.id, "the new password is the password");
  });

  test("with the hook connected, the form answers with the challenge and signs nobody in", () => {
    const user = makeUser("connected");

    needSecondStep.add(user.id);
    configure({}, { afterPassword: () => "a-challenge-token" });

    const answer = signInWithPassword({ email: user.email, password: GOOD });

    configure();

    equal(answer, { signedIn: false, challenge: "a-challenge-token" });
    equal(sessionCount(user.id), 0);
  });

  test("a user who needs no second step is signed in by the right password", () => {
    const user = makeUser("plain");

    configure();

    equal(signInWithPassword({ email: user.email, password: GOOD }), { signedIn: true, challenge: "" });
    equal(currentUser()?.id, user.id);
    equal(sessionCount(user.id), 1);
  });
});
