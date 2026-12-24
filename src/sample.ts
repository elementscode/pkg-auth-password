import { ForbiddenError, db, isDeployMachine } from "@elements/app";
import { setPassword } from "./services";

/*
 * A development password for sample users, so a person can sign in as one.
 * The users come from the app: the ids `auth.sample()` returned, or any
 * other. Each password is written by setPassword, the function every
 * password of the package is written by.
 */

/** The password `sample` sets when the call names none. */
export const SAMPLE_PASSWORD = "demo-password";

/** What `sample` takes. */
export interface SampleOptions {
  /** The ids of the users who get the password. */
  users: string[];

  /** The password they sign in with. Left out, it is SAMPLE_PASSWORD. */
  password?: string;
}

/** What one call of `sample` wrote. */
export interface SampleCounts {
  /** How many users got the password. 0 when each had a password already. */
  passwords: number;
}

/**
 * Gives each user of `users` who has no password the development password,
 * so a person can sign in as a sample user. A user who has a password keeps
 * it, so a second call writes nothing and a password a person chose since
 * is not replaced. All of it is one transaction: an id that is not a user
 * throws a NotFoundError and leaves nothing. On a deploy machine it throws
 * a ForbiddenError. Nothing calls it by itself.
 *
 * @server
 */
export function sample(options: SampleOptions): SampleCounts {
  if (isDeployMachine()) {
    throw new ForbiddenError();
  }

  const password = options.password ?? SAMPLE_PASSWORD;

  return db.tx(() => {
    const have = db.query<{ userId: string }>`
      select userId
      from authPassword.passwords
      where userId = any(${options.users}::uuid[])
    `.all().map((row) => row.userId);

    const without = [...new Set(options.users)].filter((id) => !have.includes(id));

    for (const id of without) {
      setPassword(id, password);
    }

    return { passwords: without.length };
  });
}
