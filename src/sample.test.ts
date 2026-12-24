import { ForbiddenError, NotFoundError, db, equal, test, throws } from "@elements/app";
import { User, createUser } from "@elements/auth";
import { SAMPLE_PASSWORD, sample } from "./sample";
import { setPassword, submitSignIn, verifyPassword } from "./services";

/* A user no other test has, with no password. */
function makeUser(name: string): User {
  return createUser({ email: `${name}.${crypto.randomUUID().slice(0, 8)}@sample.test`, name });
}

/* How many of the users have a row of authPassword.passwords. */
function withPassword(users: User[]): number {
  return db.query<{ count: number }>`
    select count(*)::int as count
    from authPassword.passwords
    where userId = any(${users.map((user) => user.id)}::uuid[])
  `.firstOrThrow().count;
}

test("sample", () => {
  test("each user signs in with the development password", () => {
    const users = [makeUser("one"), makeUser("two"), makeUser("three")];

    equal(sample({ users: users.map((user) => user.id) }), { passwords: 3 });
    equal(SAMPLE_PASSWORD, "demo-password");

    for (const user of users) {
      equal(verifyPassword(user.email, SAMPLE_PASSWORD)?.id, user.id);
    }

    equal(submitSignIn({ email: users[0].email, password: SAMPLE_PASSWORD }).signedIn, true);
  });

  test("the call names another password", () => {
    const user = makeUser("named");

    equal(sample({ users: [user.id], password: "a password of the app" }), { passwords: 1 });
    equal(verifyPassword(user.email, "a password of the app")?.id, user.id);
    equal(verifyPassword(user.email, SAMPLE_PASSWORD), undefined);
  });

  test("a second call writes nothing, and a user who has a password keeps it", () => {
    const fresh = makeUser("fresh");
    const chosen = makeUser("chosen");

    setPassword(chosen.id, "the password she chose");

    equal(sample({ users: [fresh.id, chosen.id] }), { passwords: 1 });
    equal(sample({ users: [fresh.id, chosen.id] }), { passwords: 0 });
    equal(verifyPassword(chosen.email, "the password she chose")?.id, chosen.id);
    equal(verifyPassword(chosen.email, SAMPLE_PASSWORD), undefined);
  });

  test("an id given twice is one password, and no id writes nothing", () => {
    const user = makeUser("twice");

    equal(sample({ users: [user.id, user.id] }), { passwords: 1 });
    equal(sample({ users: [] }), { passwords: 0 });
  });

  test("a password that is too short, and an id that is no user, leave nothing", () => {
    const user = makeUser("kept");

    equal(throws(() => sample({ users: [user.id], password: "short" })) instanceof Error, true);
    equal(throws(() => sample({ users: [user.id, crypto.randomUUID()] })) instanceof NotFoundError, true);
    equal(withPassword([user]), 0);
  });

  test("it refuses on a deploy machine and writes nothing", () => {
    const user = makeUser("deployed");

    process.env.ELEMENTS_DEPLOY_MACHINE = "1";

    let refusal: unknown = null;

    try {
      sample({ users: [user.id] });
    } catch (error) {
      refusal = (error as Error).constructor;
    } finally {
      delete process.env.ELEMENTS_DEPLOY_MACHINE;
    }

    equal(refusal, ForbiddenError);
    equal(withPassword([user]), 0);
  });
});
