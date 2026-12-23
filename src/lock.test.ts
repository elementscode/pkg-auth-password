/** @test tx=false */

import { db, equal, test } from "@elements/app";
import { User, createUser } from "@elements/identity";
import { MAX_FAILED_ATTEMPTS } from "./models";
import { isLocked, setPassword, verifyPassword } from "./services";

/*
 * These tests commit for real, because wrong passwords sent at the same
 * moment are separate requests on separate database connections. Inside a
 * test's own transaction there is one connection and nothing runs in
 * parallel. Each test deletes the user it made.
 */

const GOOD = "correct horse battery";
const WRONG = "another long password";

function makeUser(name: string): User {
  const user = createUser({ email: `${name}.${crypto.randomUUID().slice(0, 8)}@password.test`, name });

  setPassword(user.id, GOOD);

  return user;
}

function removeUser(user: User): void {
  db.query`
    delete from password.attempts
    where email = ${user.email}
  `;

  db.query`
    delete from identity.users
    where id = ${user.id}
  `;
}

interface Attempts {
  failedCount: number;
  locked: boolean;
}

function attemptsOf(user: User): Attempts {
  return db.query<Attempts>`
    select
      failedCount,
      coalesce(lockedUntil > now(), false) as locked
    from password.attempts
    where email = ${user.email}
  `.firstOrThrow();
}

/* Sends this many wrong passwords for one email at the same moment. */
async function guessTogether(user: User, guesses: number): Promise<void> {
  const sent: Promise<User | undefined>[] = [];

  for (let i = 0; i < guesses; i++) {
    sent.push((async () => verifyPassword(user.email, WRONG))());
  }

  await Promise.all(sent);
}

test("wrong passwords sent at the same moment", () => {
  test("fewer than the limit are each counted once and do not lock the email", async () => {
    const user = makeUser("ada");

    try {
      await guessTogether(user, MAX_FAILED_ATTEMPTS - 1);

      equal(attemptsOf(user), { failedCount: MAX_FAILED_ATTEMPTS - 1, locked: false });
      equal(verifyPassword(user.email, GOOD)?.id, user.id);
    } finally {
      removeUser(user);
    }
  });

  test("more than twice the limit lock the email, and the lock holds against the right password", async () => {
    const user = makeUser("grace");

    try {
      await guessTogether(user, MAX_FAILED_ATTEMPTS * 2 + 2);

      // The failure that locks sets the count to zero. No guess after it is counted.
      equal(attemptsOf(user), { failedCount: 0, locked: true });
      equal(isLocked(user.email), true);
      equal(verifyPassword(user.email, GOOD), undefined, "the right password is refused while locked");
      equal(attemptsOf(user), { failedCount: 0, locked: true });
    } finally {
      removeUser(user);
    }
  });
});
