/** @test tx=false */

import { ForbiddenError, db, equal, test } from "@elements/app";
import { User } from "@elements/auth";
import { configure } from "./configure";
import { signUp } from "./services";

/*
 * These tests commit for real, because sign-ups sent at the same moment
 * are separate requests on separate database connections. Inside a test's
 * own transaction there is one connection and nothing runs in parallel.
 * Every row a test commits is a user at ownerrace.test or a role whose name
 * starts with "ownerrace-", and the test deletes them.
 */

const GOOD = "correct horse battery";
const SECRET = `setup-${crypto.randomUUID()}`;
const RACERS = 6;

function purge(): void {
  db.query`
    delete from auth.users
    where email like '%@ownerrace.test'
  `;

  db.query`
    delete from auth.roles
    where name like 'ownerrace-%'
  `;
}

/* What one sign-up did: the user it made, or the error it threw. */
interface Outcome {
  user?: User;
  error?: Error;
}

/* Sends this many sign-ups with the setup secret at the same moment. */
async function signUpTogether(count: number): Promise<Outcome[]> {
  const sent: Promise<Outcome>[] = [];

  for (let i = 0; i < count; i++) {
    sent.push((async () => {
      try {
        return { user: await signUp({ email: `racer.${i}.${crypto.randomUUID().slice(0, 8)}@ownerrace.test`, name: "Racer", password: GOOD, setup: SECRET }) };
      } catch (error) {
        return { error: error as Error };
      }
    })());
  }

  return Promise.all(sent);
}

test("sign-ups that send the setup secret at the same moment", () => {
  test("with sign-up closed, one creates the owner and every other one is refused", async () => {
    const role = `ownerrace-${crypto.randomUUID().slice(0, 8)}`;

    purge();
    configure({ signUp: "closed", firstUserRoles: [role], ownerSetupSecret: SECRET });

    try {
      const outcomes = await signUpTogether(RACERS);
      const owners = outcomes.filter((outcome) => outcome.user);
      const refused = outcomes.filter((outcome) => outcome.error instanceof ForbiddenError);

      equal(owners.map((outcome) => outcome.user?.roles), [[role]]);
      equal(refused.length, RACERS - 1);
    } finally {
      configure();
      purge();
    }
  });

  test("with sign-up open, one creates the owner and every other one gets an account with no role", async () => {
    const role = `ownerrace-${crypto.randomUUID().slice(0, 8)}`;

    purge();
    configure({ signUp: "open", firstUserRoles: [role], ownerSetupSecret: SECRET });

    try {
      const outcomes = await signUpTogether(RACERS);
      const roles = outcomes.map((outcome) => (outcome.user ? outcome.user.roles.length : -1)).sort();

      equal(roles, [0, 0, 0, 0, 0, 1]);
    } finally {
      configure();
      purge();
    }
  });
});
