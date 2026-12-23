-- create password
--
-- Passwords for the users of @elements/auth, in their own schema.
-- authPassword.passwords holds one hash per user. authPassword.resets holds
-- the links sent by email to choose a new password. authPassword.attempts
-- counts the wrong passwords typed for an email, to slow down guessing.
--
-- Every statement can run twice without error. The tables are in the
-- authPassword schema. The names outside it are auth.users, which a password
-- belongs to, and auth.countFailure, the one definition of the lock rule,
-- which the package calls when it counts a wrong password.

create schema if not exists authPassword;

create or replace function authPassword.touchUpdatedAt()
returns trigger
language plpgsql
as $$
begin
  new.updatedAt = now();
  return new;
end;
$$;

create table if not exists authPassword.passwords (
  userId uuid primary key references auth.users (id) on delete cascade,
  createdAt timestamptz not null default now(),
  updatedAt timestamptz not null default now(),

  -- The scrypt parameters, the salt and the derived key, never the password.
  hash text not null check (hash <> '')
);

create or replace trigger passwordsTouchUpdatedAt
  before update on authPassword.passwords
  for each row execute function authPassword.touchUpdatedAt();

create table if not exists authPassword.resets (
  id uuid primary key default uuidGenerateV7(),
  createdAt timestamptz not null default now(),
  updatedAt timestamptz not null default now(),

  -- A link belongs to its user, and goes when the user does.
  userId uuid not null references auth.users (id) on delete cascade,

  -- The SHA-256 of the token in the emailed link. The token is not stored.
  tokenHash text not null unique check (tokenHash <> ''),
  expiresAt timestamptz not null,

  -- Set when the link was used, or when another link of the user was used.
  -- Null while the link can still be used.
  usedAt timestamptz,

  constraint resetsExpiresAfterCreated check (expiresAt > createdAt),
  constraint resetsUsedAfterCreated check (usedAt is null or usedAt >= createdAt)
);

create index if not exists resetsUserId on authPassword.resets (userId);

create or replace trigger resetsTouchUpdatedAt
  before update on authPassword.resets
  for each row execute function authPassword.touchUpdatedAt();

create table if not exists authPassword.attempts (
  -- The email as typed, lowercased. It need not be the email of a user, so
  -- the answer to a wrong password never says whether the email exists.
  email text primary key check (email = lower(btrim(email)) and email <> ''),
  createdAt timestamptz not null default now(),
  updatedAt timestamptz not null default now(),

  -- Wrong passwords in a row. The failure that locks the email sets it to
  -- zero. A row exists only after a failure, so neither column has a
  -- default: the insert states both.
  failedCount integer not null check (failedCount >= 0),
  lastFailedAt timestamptz not null,

  -- While this is in the future, every password for the email is refused.
  -- Null when the email is not locked.
  lockedUntil timestamptz
);

create or replace trigger attemptsTouchUpdatedAt
  before update on authPassword.attempts
  for each row execute function authPassword.touchUpdatedAt();
