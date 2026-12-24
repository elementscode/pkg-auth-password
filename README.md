# @elements/auth-password

Log in, also called sign in, with an email and a password, sign up, and a reset link by email,
for the users of `@elements/auth`.

## Integration

### Install

```bash Terminal
elements install @elements/auth-password
```

The command also installs `@elements/auth`, a peer dependency.

### Config Keys

No key must be set. Every key has a default, listed under Configuration.

### Setup

```ts setup/packages.ts
import * as authPassword from "@elements/auth-password";

authPassword.configure();
```

The package has no `authorize` hook, because a person opens each of its
pages before signing in.

### Routes

These four pages work by themselves: sign-in, sign-up, forgot and reset.
With the default `signUp: "closed"` the sign-up page takes the first account
and then says that sign-up is closed. The forgot page takes an email address,
and the link in the reset email opens the reset page. The app's own route
signs a person out.

```ts index.ts
import signIn from "#app/pages/account/sign-in";
import signUp from "#app/pages/account/sign-up";
import forgot from "#app/pages/account/forgot";
import reset from "#app/pages/account/reset";
import signOut from "#app/pages/account/sign-out";

app.route("/account/sign-in", signIn);
app.route("/account/sign-up", signUp);
app.route("/account/forgot", forgot);
app.route("/account/reset/:token", reset);
app.route("/account/sign-out", signOut);
```

```ts app/pages/account/sign-in/index.ts
import { Request, Response } from "@elements/app";
import load from "@elements/auth-password/pages/sign-in";
import html from "./template";

export default function route(req: Request, res: Response) {
  return new html({ data: load(req, res) });
}
```

```ehtml app/pages/account/sign-in/template.ehtml
import "#app/shared/styles/page.css";
import type { SignInData } from "@elements/auth-password/pages/sign-in";
import { SignIn } from "@elements/auth-password/pages/sign-in/template";

<html lang="en" (
  data: SignInData,
)>
  <head>
    <title>{data.title}</title>
  </head>
  <body>
    <SignIn
      {data}
      links={{
        signUp: "/account/sign-up",
        forgot: "/account/forgot",
        afterSignIn: "/",
        nextStep: null,
      }}
    />
  </body>
</html>
```

```ts app/pages/account/sign-up/index.ts
import { Request, Response } from "@elements/app";
import load from "@elements/auth-password/pages/sign-up";
import html from "./template";

export default function route(req: Request, res: Response) {
  return new html({ data: load(req, res) });
}
```

```ehtml app/pages/account/sign-up/template.ehtml
import "#app/shared/styles/page.css";
import type { SignUpData } from "@elements/auth-password/pages/sign-up";
import { SignUp } from "@elements/auth-password/pages/sign-up/template";

<html lang="en" (
  data: SignUpData,
)>
  <head>
    <title>{data.title}</title>
  </head>
  <body>
    <SignUp
      {data}
      links={{
        signIn: "/account/sign-in",
        afterSignIn: "/",
        nextStep: null,
      }}
    />
  </body>
</html>
```

```ts app/pages/account/forgot/index.ts
import { Request, Response } from "@elements/app";
import load from "@elements/auth-password/pages/forgot";
import html from "./template";

export default function route(req: Request, res: Response) {
  return new html({ data: load(req, res) });
}
```

```ehtml app/pages/account/forgot/template.ehtml
import "#app/shared/styles/page.css";
import type { ForgotData } from "@elements/auth-password/pages/forgot";
import { Forgot } from "@elements/auth-password/pages/forgot/template";

<html lang="en" (
  data: ForgotData,
)>
  <head>
    <title>{data.title}</title>
  </head>
  <body>
    <Forgot {data} links={{ signIn: "/account/sign-in" }} />
  </body>
</html>
```

```ts app/pages/account/reset/index.ts
import { Request, Response } from "@elements/app";
import load from "@elements/auth-password/pages/reset";
import html from "./template";

export default function route(req: Request, res: Response) {
  return new html({ data: load(req, res) });
}
```

```ehtml app/pages/account/reset/template.ehtml
import "#app/shared/styles/page.css";
import type { ResetData } from "@elements/auth-password/pages/reset";
import { Reset } from "@elements/auth-password/pages/reset/template";

<html lang="en" (
  data: ResetData,
)>
  <head>
    <title>{data.title}</title>
  </head>
  <body>
    <Reset
      {data}
      links={{
        signIn: "/account/sign-in",
        forgot: "/account/forgot",
        afterSignIn: "/",
        nextStep: null,
      }}
    />
  </body>
</html>
```

```ts app/pages/account/sign-out/index.ts
import { Request, Response, redirect } from "@elements/app";
import { signOut } from "@elements/auth";

export default function route(req: Request, res: Response) {
  signOut();
  redirect("/account/sign-in");
}
```

### Menu

A person opens each page before signing in, so no page is a menu entry. The
app's layout links to the sign-out route.

| Path | Label | Icon |
|---|---|---|
| `/account/sign-out` | Sign out | none |

### Hooks

`onResetRequested` sends the reset email, and it needs no email package. The
app makes the link from `getAppUrl()`, its reset route and `data.token`, and
calls `email()` of `@elements/app` with its own `@email` template, which
holds the package's `<ResetBody>`.

```ehtml app/emails/reset/index.ehtml
import type { ResetEmailData } from "@elements/auth-password/models";
import { ResetBody } from "@elements/auth-password/emails/reset/template";

/** @email */
<html lang="en" (
  data: ResetEmailData,
  url: string,
)>
  <body>
    <ResetBody {data} {url} />
  </body>
</html>
```

```ts setup/packages.ts
import { email, getAppUrl } from "@elements/app";
import ResetEmail from "#app/emails/reset";

authPassword.configure({}, {
  onResetRequested: (data) => {
    email({
      to: data.to,
      subject: data.subject,
      body: new ResetEmail({ data, url: `${getAppUrl()}/account/reset/${data.token}` }),
    });
  },
});
```

In development the `config.jsoc` of a new app sets `email.live` to `false`,
so Elements sends no email and writes each email, with its link, to the log
of the job worker. `elements logs -service job` prints that log. With no
`onResetRequested` hook the forgot page shows the same message, the package
makes no link, and one line in the app's log says that no hook is configured.

A real app sends it with `@elements/email`, which adds a layout, a record of
each message and a suppression list. The `onResetRequested` function then
calls that package's `send` in place of `email()`, as the Hooks section of
its README says.

`afterPassword` connects the package to `@elements/auth-two-factor`. The
README of that package has the hook and the `nextStep` link.

The services scaffold shows this package in a full app:
`apps/services/setup/packages.ts` and
`apps/services/app/pages/account/sign-in/template.ehtml`.

## Hooks

The package awaits each hook, so a hook may query the database.

| Hook | Type | Meaning |
|---|---|---|
| `afterPassword` | `(user: User) => string \| undefined \| Promise<string \| undefined>` | Called after a correct password, before anyone is signed in. When it returns a challenge, such as the token of a two-factor challenge, the package does not sign the user in, and the form's answer is `{ signedIn: false, challenge }`. When it returns nothing, the package calls `auth.signIn(user.id)` and the answer is `{ signedIn: true, challenge: "" }`. |
| `onSignUp` | `(user: User) => unknown` | Called after an account is created, in the same `db.tx()`. A throw removes the account. |
| `onResetRequested` | `(data: ResetEmailData) => unknown` | Called in the job worker, in the `db.tx()` that made the reset token. A throw removes the token and fails the job, and the job runs again and makes a new token. Without the hook `requestReset` makes no token and writes one line to the app's log, and the forgot page shows the same message as with the hook. |

`User` is the user of `@elements/auth`: `id`, `email`, `name`, `roles`,
`disabledAt`, `createdAt` and `updatedAt`. `onResetRequested` is given:

```ts
interface ResetEmailData {
  to: string;       // the user's email address
  name: string;     // the user's name
  subject: string;  // "Reset your password"
  token: string;    // the reset page's load reads it from req.params.token
  minutes: number;  // the resetExpiresMinutes option
  userId: string;   // the id of the user in auth.users, a UUID
  resetId: string;  // the id of the row in authPassword.resets, a UUID
}
```

An app that must send an email once keys the send on `resetId`.

## Pages

Each page is public, so no `load` calls `authorize`. Each data type has a
`title`.

| Page folder | Tag | Data type | Links type | What `load` reads |
|---|---|---|---|---|
| `pages/sign-in` | `<SignIn>` | `SignInData` | `SignInLinks` | Whether a person is already signed in, returned as `signedIn`. The app's route may redirect on it. |
| `pages/sign-up` | `<SignUp>` | `SignUpData` | `SignUpLinks` | `signedIn`, and `open`, which is false when sign-up is closed and a user exists. |
| `pages/forgot` | `<Forgot>` | `ForgotData` | `ForgotLinks` | Nothing. |
| `pages/reset` | `<Reset>` | `ResetData` | `ResetLinks` | Whether the token in `req.params.token` can still be used, returned as `valid`. |

Every member of a links type is required. A member that takes `null` is
written `null` by an app that has no such page.

| Links type | Member | Type | Where it leads | With `null` |
|---|---|---|---|---|
| `SignInLinks` | `forgot` | `string \| null` | The app's forgot page. | The page draws no forgot link. |
| `SignInLinks` | `signUp` | `string \| null` | The app's sign-up page. | The page draws no sign-up link. |
| `SignUpLinks`, `ForgotLinks`, `ResetLinks` | `signIn` | `string` | The app's sign-in page. | |
| `ResetLinks` | `forgot` | `string` | The app's forgot page. | |
| `SignInLinks`, `SignUpLinks`, `ResetLinks` | `afterSignIn` | `string` | Where a person goes once signed in. | |
| `SignInLinks`, `SignUpLinks`, `ResetLinks` | `nextStep` | `((challenge: string) => string) \| null` | The app's page for the step that finishes a sign in, given what `afterPassword` returned. | A form whose answer has a challenge stays on its page and shows the message of a submit that failed. |

`afterSignIn` and `nextStep` are `AfterPasswordLinks`, exported from
`@elements/auth-password/models`.

| Behaviour | Detail |
|---|---|
| Messages | A message is shown under its field on a line the field always has, and the form keeps what was typed. |
| Taken email | The sign-up email field shows `EMAIL_TAKEN` ("This email already has an account.") with a link to `links.signIn`. |
| Sent twice | A form submitted twice before the server answers is sent once. A person who signed up, went back and submits again gets no second account. |
| `data.query` | `SignInData` and `SignUpData` have the query string of the page's address. An app that carries a value such as `?plan=team` ends the `signUp` and `signIn` links with it. |
| `data.email`, `data.password` | `SignInData` fills the form with them. `load` returns both as `""`. |

`<SignIn>` and `<SignUp>` have a `note` slot, drawn under the submit button:

```ehtml
<SignUp {data} {links}>
  <p slot="note" class="hint">Next you enter your card at Stripe.</p>
</SignUp>
```

## Configuration

`configure(opts?: AuthPasswordOptions, hooks?: AuthPasswordHooks): void`

| Option | Type | Default | Meaning |
|---|---|---|---|
| `signUp` | `"open" \| "closed"` | `"closed"` | `"open"`: anyone can create an account. `"closed"`: sign-up works only while no user exists, so the first person creates the owner account. Another value throws. |
| `signUpName` | `boolean` | `true` | `true`: the sign-up form asks for a name, and `signUp` refuses a blank one. `false`: the form has no name field, and a new user's name is `""`. |
| `firstUserRoles` | `string[]` | `[]` | The roles of the first user who signs up. |
| `resetExpiresMinutes` | `number` | `60` | How long a reset link works. |

A value read from `config.jsoc` is typed `string` and `signUp` is typed
`"open" | "closed"`, so an app that sets `signUp` in an `authPassword`
section of `config.jsoc` casts the section. An app that sets only the other
keys needs no cast.

```ts setup/packages.ts
import config from "#config";
import * as authPassword from "@elements/auth-password";
import type { AuthPasswordOptions } from "@elements/auth-password";

authPassword.configure(config.authPassword as AuthPasswordOptions);
```

## Emails

`requestReset` schedules `SendResetJob` with the address, and the job worker
runs the job. For an active user the job makes a token and calls
`onResetRequested` with a `ResetEmailData`. For any other address the job
does nothing, so neither the answer of the forgot form nor its timing says
whether an address is a user. A link works once, for `resetExpiresMinutes`.
A second request makes a second link, and both work until one is used.

`<ResetBody>` takes `data`, the `ResetEmailData` under Hooks, and `url`, the absolute link
the app made. It has no `<html>`. Its link has the class
`auth-password-reset-button`.

## API

Each function has the `@server` build tag and is imported from
`@elements/auth-password`. A `userId` is a UUID.

| Function | Result |
|---|---|
| `setPassword(userId, password): void` | Sets or replaces a user's password. Throws `ValidationError` under 10 characters. Ends no session and clears no lock: `resetPassword` does both. |
| `verifyPassword(email, password): User \| undefined` | The user, when the password is theirs. Undefined for a wrong email or password, a disabled user, or a locked email. Counts a wrong password. Signs nobody in. |
| `isLocked(email): boolean` | True while the email is locked. |
| `signUp({ email, name, password }): User` | Creates a user with a password. Throws `ForbiddenError` when sign-up is closed and a user exists, and `ValidationError` with `EMAIL_TAKEN` for an email that is already a user. Signs nobody in. |
| `canSignUp(): boolean` | True when `signUp` takes a new account. |
| `requestReset(email): void` | Schedules a `SendResetJob` for the address. Sends no email: the app's `onResetRequested` hook sends it, and with no hook no job is scheduled. |
| `resetEmailData(userId): ResetEmailData` | Makes a reset token for a user and returns the data of its email, for a reset email no person asked for. Sends nothing and calls no hook: the caller sends the email. Throws `NotFoundError` for an id that is not a user. |
| `resetIsValid(token): boolean` | True while a reset token can be used. |
| `resetPassword(token, password): User` | Sets the new password. A token works once. The user's other unused links stop working. Clears the lock and ends every session of the user. Signs nobody in. |
| `submitSignIn({ email, password }): PasswordResult` | What the sign-in form does. Returns `{ signedIn: boolean, challenge: string }`. |
| `submitSignUp({ email, name, password }): PasswordResult` | What the sign-up form does. |
| `submitForgot({ email }): void` | What the forgot form does. |

`signInWithPassword({ email, password })`,
`signUpWithPassword({ email, name, password })`, `sendReset({ email })` and
`chooseNewPassword({ token, password })` are the `@rpc` functions the four forms call. They
are exported, so an app's own page can call them. The first, second and
fourth return a `PasswordResult`, and the page that called opens its own
address for `signedIn` or for `challenge`.

## Tables

Schema `authPassword`.

| Table | Columns | Keys and references |
|---|---|---|
| `authPassword.passwords` | `userId`, `createdAt`, `updatedAt`, `hash` | Primary key `userId`, which references `auth.users` with `on delete cascade`. A check refuses an empty `hash`. |
| `authPassword.resets` | `id`, `createdAt`, `updatedAt`, `userId`, `tokenHash`, `expiresAt`, `usedAt` | Primary key `id`. `userId` references `auth.users` with `on delete cascade` and has an index. `tokenHash` is unique and not empty. A check refuses an `expiresAt` that is not after `createdAt`, and a `usedAt` before `createdAt`. `usedAt` is null while the link can still be used. |
| `authPassword.attempts` | `email`, `createdAt`, `updatedAt`, `failedCount`, `lastFailedAt`, `lockedUntil` | Primary key `email`, checked trimmed and lowercased. It is not a foreign key, because the email need not be a user. `failedCount` is checked zero or more. `lockedUntil` is null when the email is not locked. |

The package has no enum type.

| Rule | Value |
|---|---|
| Password hash | Node's `crypto.scrypt` (N 32768, r 8, p 1) with a random 16 byte salt, compared in constant time. |
| Minimum password length | 10 (`MIN_PASSWORD_LENGTH`) |
| Reset token | 32 random bytes from auth's `newToken`. The table keeps its SHA-256. |
| Lock | 5 wrong passwords in a row (`MAX_FAILED_ATTEMPTS`) lock the email for 15 minutes (`LOCK_MINUTES`), whether or not the email is a user. While it is locked every password is refused. The Postgres function `auth.countFailure` counts. |

`verifyPassword` checks the lock, checks the password and counts a wrong one
in one transaction that holds a Postgres advisory lock on the email. Call it
outside a `db.tx()` that is rolled back for a wrong password, because the
rollback would undo the count.
