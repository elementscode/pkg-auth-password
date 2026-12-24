import { db, equal, session, test } from "@elements/app";
import { User, createUser, currentUser, signIn } from "@elements/auth";
import { sample } from "./sample";
import { setPassword, verifyPassword } from "./services";

const GOOD = "correct horse battery";
const OTHER = "another long password";

function makeUser(name: string): User {
  const user = createUser({ email: `${name}.${crypto.randomUUID().slice(0, 8)}@pwsessions.test`, name });

  setPassword(user.id, GOOD);

  return user;
}

/* The id of each session of a user. A request is signed in only while the row of its session exists. */
function sessionIds(userId: string): (string | null)[] {
  return db.query<{ id: string }>`
    select id
    from elements.sessions
    where userId = ${userId}
  `.all().map((row) => row.id);
}

/* Signs a user in on a device and returns the id of that session. The test's own session becomes it. */
function signInOnDevice(user: User): string | null {
  signIn(user.id);

  return session.id();
}

test("the sessions a new password ends", () => {
  test("a user who sets their own password keeps this session and loses their other two, and no other user loses one", () => {
    const user = makeUser("self");
    const other = makeUser("bystander");
    const bystander = signInOnDevice(other);
    const phone = signInOnDevice(user);
    const laptop = signInOnDevice(user);
    const here = signInOnDevice(user);

    equal(sessionIds(user.id).sort(), [phone, laptop, here].sort());

    setPassword(user.id, OTHER);

    equal(sessionIds(user.id), [here]);
    equal(session.id(), here);
    equal(currentUser()?.id, user.id);
    equal(sessionIds(other.id), [bystander]);
    equal(verifyPassword(user.email, OTHER)?.id, user.id);
  });

  test("a password set for a user by somebody else ends every session of that user, and none of the one who set it", () => {
    const user = makeUser("member");
    const admin = makeUser("admin");

    signInOnDevice(user);
    signInOnDevice(user);

    const adminSession = signInOnDevice(admin);

    equal(sessionIds(user.id).length, 2);

    setPassword(user.id, OTHER);

    equal(sessionIds(user.id), []);
    equal(sessionIds(admin.id), [adminSession]);
    equal(currentUser()?.id, admin.id);
  });

  test("a password set with nobody signed in, as a job or a script sets one, ends every session of that user", () => {
    const user = makeUser("scripted");
    const other = makeUser("kept");

    const bystander = signInOnDevice(other);

    signInOnDevice(user);
    signInOnDevice(user);

    // A third device signs in and out, which leaves the two others signed in and this test signed out.
    signInOnDevice(user);
    session.logout();

    equal(session.isLoggedIn(), false);
    equal(sessionIds(user.id).length, 2);

    setPassword(user.id, OTHER);

    equal(sessionIds(user.id), []);
    equal(sessionIds(other.id), [bystander]);
  });

  test("a short password and an unknown user end no session", async () => {
    const user = makeUser("unchanged");

    signInOnDevice(user);

    const here = signInOnDevice(user);
    let refused = 0;

    for (const call of [() => setPassword(user.id, "short"), () => setPassword("00000000-0000-7000-8000-000000000000", OTHER)]) {
      try {
        await call();
      } catch (error) {
        refused++;
      }
    }

    equal(refused, 2);
    equal(sessionIds(user.id).length, 2);
    equal(session.id(), here);
  });

  test("sample sets a password only for a user who has none, so it ends no session of a user who has one", () => {
    const user = makeUser("sampled");
    const here = signInOnDevice(user);

    equal(sample({ users: [user.id] }).passwords, 0);
    equal(sessionIds(user.id), [here]);
  });
});
