import { db, equal, test, throws } from "@elements/app";
import { User, createUser, hashToken } from "@elements/auth";
import { configure } from "./configure";
import { SendResetJob } from "./jobs/send-reset";
import { RESET_EMAIL_MINUTES, ResetEmailData } from "./models";
import { createReset, deliverReset } from "./resets";
import { sendReset } from "./rpc";
import { resetIsValid, resetPassword, setPassword } from "./services";

const GOOD = "correct horse battery";
const OTHER = "another long password";

function makeUser(name: string): User {
  const user = createUser({ email: `${name}.${crypto.randomUUID().slice(0, 8)}@resets.test`, name });

  setPassword(user.id, GOOD);

  return user;
}

function resetCount(userId: string): number {
  return db.query<{ n: number }>`
    select count(*)::int as n
    from authPassword.resets
    where userId = ${userId}
  `.firstOrThrow().n;
}

/* How many SendResetJob rows are scheduled for an address. */
function scheduledResets(email: string): number {
  return db.query<{ n: number }>`
    select count(*)::int as n
    from elements.jobs
    where fields->>'email' = ${email}
  `.firstOrThrow().n;
}

/* Makes every link of a user this many minutes old. */
function age(userId: string, minutes: number): void {
  db.query`
    update authPassword.resets
    set createdAt = now() - ${minutes}::int * interval '1 minute'
    where userId = ${userId}
  `;
}

/* Makes the link of a token one whose time ran out a second ago. */
function expire(token: string): void {
  db.query`
    update authPassword.resets
    set
      createdAt = now() - interval '2 hours',
      expiresAt = now() - interval '1 second'
    where tokenHash = ${hashToken(token)}
  `;
}

test("reset emails", () => {
  test("twenty requests for one user in a row send one email and make one link", () => {
    const user = makeUser("flood");
    const sent: ResetEmailData[] = [];

    configure({}, { onResetRequested: (data) => sent.push(data) });

    for (let i = 0; i < 20; i++) {
      new SendResetJob({ email: user.email }).run();
    }

    configure();

    equal(sent.length, 1);
    equal(resetCount(user.id), 1);
    equal(resetIsValid(sent[0].token), true, "the link of the one email works");
  });

  test("a request sends a new email once the last link is RESET_EMAIL_MINUTES old, once it was used, and once it expired", () => {
    const user = makeUser("again");
    const sent: ResetEmailData[] = [];

    configure({}, { onResetRequested: (data) => sent.push(data) });

    deliverReset(user.email);
    age(user.id, RESET_EMAIL_MINUTES - 1);
    deliverReset(user.email);

    equal(sent.length, 1, "a link made four minutes ago is the one to use");

    age(user.id, RESET_EMAIL_MINUTES + 1);
    deliverReset(user.email);

    equal(sent.length, 2, "an older link does not stop a new email");

    resetPassword(sent[1].token, OTHER);
    deliverReset(user.email);

    equal(sent.length, 3, "a used link does not stop a new email");

    expire(sent[2].token);
    deliverReset(user.email);

    configure();

    equal(sent.length, 4, "an expired link does not stop a new email");
  });

  test("one user's recent link does not stop another user's email", () => {
    const first = makeUser("first");
    const second = makeUser("second");
    const sent: string[] = [];

    configure({}, { onResetRequested: (data) => sent.push(data.to) });

    deliverReset(first.email);
    deliverReset(second.email);
    deliverReset(first.email);

    configure();

    equal(sent, [first.email, second.email]);
  });

  test("a hook that throws leaves no link, so the job's next run sends the email", () => {
    const user = makeUser("retry");
    const sent: ResetEmailData[] = [];
    let fail = true;

    configure({}, {
      onResetRequested: (data) => {
        if (fail) {
          throw new Error("the mail server is down");
        }

        sent.push(data);
      },
    });

    // `throws` undoes what the call wrote, as the end of the job's own
    // transaction does when the hook throws in the job worker.
    equal(throws(() => deliverReset(user.email)).message, "the mail server is down");
    equal(resetCount(user.id), 0);

    fail = false;
    deliverReset(user.email);

    configure();

    equal(sent.length, 1);
    equal(resetCount(user.id), 1);
  });

  test("a used link's row and the user's other links are removed, and another user's link stays", () => {
    const user = makeUser("used");
    const other = makeUser("other");
    const token = createReset(user.id);
    const others = createReset(other.id);

    createReset(user.id);
    createReset(user.id);

    equal(resetCount(user.id), 3);

    resetPassword(token, OTHER);

    equal(resetCount(user.id), 0);
    equal(resetIsValid(token), false);
    equal(resetCount(other.id), 1);
    equal(resetIsValid(others), true);
  });

  test("a request for any address removes every link whose time ran out, and no link that still works", () => {
    const user = makeUser("expired");
    const other = makeUser("kept");
    const old = createReset(user.id);
    const live = createReset(other.id);

    expire(old);

    configure({}, { onResetRequested: () => undefined });

    deliverReset(`nobody.${crypto.randomUUID().slice(0, 8)}@resets.test`);

    configure();

    equal(resetCount(user.id), 0);
    equal(resetIsValid(live), true);
  });

  test("the forgot form answers the same and schedules one job each time, for a user, for a user who was just sent an email, and for nobody", () => {
    const user = makeUser("same");
    const unknown = `nobody.${crypto.randomUUID().slice(0, 8)}@resets.test`;
    const sent: string[] = [];

    configure({}, { onResetRequested: (data) => sent.push(data.to) });

    const first = sendReset({ email: user.email });

    deliverReset(user.email);

    const second = sendReset({ email: user.email });
    const third = sendReset({ email: unknown });

    configure();

    equal([first, second, third], [undefined, undefined, undefined]);
    equal(scheduledResets(user.email), 2);
    equal(scheduledResets(unknown), 1);
    equal(sent, [user.email]);
  });
});
