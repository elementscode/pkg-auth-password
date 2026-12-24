// The "#crypto" import redirect does not resolve on the server yet (see the
// payroll entry in elements/notes/2026-12-22-package-system-issues.md), so
// crypto is imported by its plain name. Every function here has the @server
// build tag. Change this back to "#crypto" when the redirect resolves.
import { createHash, randomBytes, scrypt, timingSafeEqual } from "#crypto";

/*
 * scrypt parameters for a new password. They are written into each hash, so
 * a hash made with older parameters still verifies after these are raised.
 * With N = 32768 and r = 8 one hash uses 32 MB and takes tens of
 * milliseconds, which is the cost of each guess for someone holding the
 * table.
 */
const COST = 32768;
const BLOCK_SIZE = 8;
const PARALLEL = 1;
const KEY_LENGTH = 32;
const SALT_LENGTH = 16;

/**
 * The scrypt key of a password. The build awaits this call, so the hashing
 * runs on Node's thread pool and does not hold up other requests.
 *
 * @server
 * @redirect to=deriveKeyAsync
 */
function deriveKey(password: string, salt: Buffer, cost: number, blockSize: number, parallel: number, length: number): Buffer {
  throw new Error("@elements/auth-password: deriveKey() is called through deriveKeyAsync().");
}

/** @server */
function deriveKeyAsync(password: string, salt: Buffer, cost: number, blockSize: number, parallel: number, length: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const options = {
      N: cost,
      r: blockSize,
      p: parallel,
      maxmem: 256 * cost * blockSize,
    };

    scrypt(password.normalize("NFKC"), salt, length, options, (err, key) => {
      if (err) {
        reject(err);
        return;
      }

      resolve(key);
    });
  });
}

/**
 * Hashes a password with a new random salt. The result holds the
 * parameters, the salt and the key: "scrypt$32768$8$1$<salt>$<key>".
 *
 * @server
 */
export function hashPassword(password: string): string {
  const salt = randomBytes(SALT_LENGTH);
  const key = deriveKey(password, salt, COST, BLOCK_SIZE, PARALLEL, KEY_LENGTH);

  return ["scrypt", COST, BLOCK_SIZE, PARALLEL, salt.toString("base64"), key.toString("base64")].join("$");
}

/**
 * True when the password is the one the hash was made from. The keys are
 * compared in constant time. A hash this function cannot read is false.
 *
 * @server
 */
export function verifyHash(password: string, hash: string): boolean {
  const parts = hash.split("$");

  if (parts.length !== 6 || parts[0] !== "scrypt") {
    return false;
  }

  const cost = Number(parts[1]);
  const blockSize = Number(parts[2]);
  const parallel = Number(parts[3]);
  const salt = Buffer.from(parts[4], "base64");
  const expected = Buffer.from(parts[5], "base64");

  if (!Number.isInteger(cost) || !Number.isInteger(blockSize) || !Number.isInteger(parallel) || expected.length === 0) {
    return false;
  }

  const key = deriveKey(password, salt, cost, blockSize, parallel, expected.length);

  return timingSafeEqual(key, expected);
}

/**
 * True when two secrets are the same text. Each is hashed with SHA-256, so
 * the two buffers compared have one length whatever was typed, and they are
 * compared in constant time. A secret that is empty or only spaces equals
 * nothing, itself included.
 *
 * @server
 */
export function sameSecret(presented: string, secret: string): boolean {
  if (presented.trim() === "" || secret.trim() === "") {
    return false;
  }

  const left = createHash("sha256").update(presented, "utf8").digest();
  const right = createHash("sha256").update(secret, "utf8").digest();

  return timingSafeEqual(left, right);
}
