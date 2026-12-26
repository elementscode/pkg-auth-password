![The sign-in page: an email and password form with a link to reset a forgotten password.](.github/auth-password.png)

# @elements/auth-password

Log in, also called sign in, with an email and a password, sign up, and a
reset link by email, for the users of `@elements/auth`.

Install [Elements](https://elements.dev), then add this package to your app:

```bash Terminal
elements install @elements/auth-password
```

Or tell your agent to add `@elements/auth-password` to your app.

## Integration

### Install

```bash Terminal
elements install @elements/auth-password
```

The command also installs `@elements/auth`, a peer dependency.

### Config Keys

```jsoc config.jsoc
authPassword: {
  ownerSetupSecret: env!("OWNER_SETUP_SECRET"),
},
```

```text config/env/development.env
OWNER_SETUP_SECRET=development-only-owner-setup-secret
```

`ownerSetupSecret` is the secret that makes one sign-up the owner account.
A deploy must set `OWNER_SETUP_SECRET`, to a long random value, or the build
fails. Every other key has a default: see Configuration.

### Setup

```ts setup/packages.ts
import config from "#config";
import * as authPassword from "@elements/auth-password";
import type { AuthPasswordOptions } from "@elements/auth-password";

authPassword.configure(config.authPassword as AuthPasswordOptions);
```

The cast is there because a value read from `config.jsoc` is typed `string`.
The package's pages are public. The owner opens the app's sign-up page once
with `#setup=` and the value of `OWNER_SETUP_SECRET` after the page's
address, as `/signup#setup=<secret>`, and the account created on that page
gets `firstUserRoles`. A browser sends the part of an address after `#` to
no server, so no request log holds the value. With the default `signUp: "closed"` the sign-up page takes
that one account and says that sign-up is closed on every other visit.

### Routes

```ts index.ts
import signIn from "#app/pages/account/sign-in";
import signUp from "#app/pages/account/sign-up";
import forgot from "#app/pages/account/forgot";
import reset from "#app/pages/account/reset";
import signOut from "#app/pages/account/sign-out";

app.route("/signin", signIn);
app.route("/signup", signUp);
app.route("/password/forgot", forgot);
app.route("/password/reset/:token", reset);
app.route("/signout", signOut);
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
import "./style.css";
import type { SignInData } from "@elements/auth-password/pages/sign-in";
import { SignIn } from "@elements/auth-password/pages/sign-in/template";

<html lang="en" (
  data: SignInData,
)>
  <head><title>{data.title}</title></head>
  <body>
    <SignIn
      {data}
      links={{
        signUp: "/signup",
        forgot: "/password/forgot",
        afterSignIn: "/",
        nextStep: null,
      }}
    />
  </body>
</html>
```

```css app/pages/account/sign-in/style.css
@import "#app/shared/styles/page.css";
```

The other three pages are written the same way, each with its folder, tag,
data type and `links`:

| Folder | Tag | Data type | `links` |
|---|---|---|---|
| `pages/sign-up` | `<SignUp>` | `SignUpData` | `{ signIn: "/signin", afterSignIn: "/", nextStep: null }` |
| `pages/forgot` | `<Forgot>` | `ForgotData` | `{ signIn: "/signin" }` |
| `pages/reset` | `<Reset>` | `ResetData` | `{ signIn: "/signin", forgot: "/password/forgot", afterSignIn: "/", nextStep: null }` |

The app's own route signs a person out:

```ts app/pages/account/sign-out/index.ts
import { Request, Response, redirect } from "@elements/app";
import { signOut } from "@elements/auth";

export default function route(req: Request, res: Response) {
  signOut();
  redirect("/signin");
}
```

### Menu

No page is a menu entry. The app's layout links to the sign-out route.

| Path | Label | Icon |
|---|---|---|
| `/signout` | Sign out | none |

### Hooks

No hook is required. `onResetRequested` sends the reset email, and without
it the forgot page sends nothing. It needs no email package, which an app
installs for a sent log, a suppression list or unsubscribe links: the app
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
      body: new ResetEmail({ data, url: `${getAppUrl()}/password/reset/${data.token}` }),
    });
  },
});
```

In development `email.live` is `false` in `config.jsoc`, so the email and its
link are written to the job worker's log: `elements logs -service job`. An
app with `@elements/email` calls that package's `send` in place of `email()`.

The optional hooks are `onSignUp` and `afterPassword`: see Hooks.
`afterPassword` connects `@elements/auth-two-factor`, and that package's
README has the hook and the `nextStep` link.
`elements scaffold show services` describes an app with
`@elements/auth-password`.

### Sample Data

`elements run app/scripts/sample.ts` runs this file, and `authPassword.sample()`
writes the password `demo-password` for the users of `auth.sample()` in
development only:

```ts app/scripts/sample.ts
import "../../setup";
import * as auth from "@elements/auth";
import * as authPassword from "@elements/auth-password";

async function main(): Promise<void> {
  const people = auth.sample();

  console.log(authPassword.sample({ users: people.all.map((user) => user.id) }));
  process.exit(0);
}

main();
```

## Hooks

The package awaits each hook.

| Hook | Type | Meaning |
|---|---|---|
| `afterPassword` | `(user: User) => string \| undefined \| Promise<string \| undefined>` | Called after a correct password, before anyone is signed in. When it returns a challenge, such as the token of a two-factor challenge, nobody is signed in and the form's answer is `{ signedIn: false, challenge }`. When it returns nothing, the package calls `auth.signIn(user.id)` and the answer is `{ signedIn: true, challenge: "" }`. |
| `onSignUp` | `(user: User) => unknown` | Called after an account is created, in the same `db.tx()`. A throw removes the account. |
| `onResetRequested` | `(data: ResetEmailData) => unknown` | Called in the job worker, in the `db.tx()` that made the reset token. A throw removes the token and fails the job, and the job runs again with a new token. Without the hook `requestReset` makes no token and writes one line to the app's log. |

`ResetEmailData` has `to`, `name`, `subject` ("Reset your password"),
`token`, `minutes` (the `resetExpiresMinutes` option), `userId` and
`resetId`, the id of the row in `authPassword.resets`. An app that must send
an email once keys the send on `resetId`.

## Pages

No `load` calls `authorize`. Each data type has a `title` and a member for
each field of its form, `""` from `load`. The field is bound to the member
and the form sends it, so a script fills a form by assigning to the page's
data, as `$.data.email = "ada@example.test"`, and clicking the submit button.

| Data type | Fields | Other members `load` sets |
|---|---|---|
| `SignInData` | `email`, `password` | `signedIn`, which the app's route may redirect on, and `query`. |
| `SignUpData` | `name`, `email`, `password` | `signedIn`, `query`, `open`, true when the page draws the form, and `setup`, `""` from `load`. In the browser the page reads the value after `#setup=` into `setup`, sets `open` and takes the value out of the address bar. |
| `ForgotData` | `email` | None. |
| `ResetData` | `password` | `valid`, whether the token in `req.params.token` can still be used. |

`query` is the query string of the page's address. An app that carries a
value such as `?plan=team` ends its `signUp` and `signIn` links with it.
The setup value is after `#`, so it is no part of `query` or of a link.

Every member of a links type (`SignInLinks`, `SignUpLinks`, `ForgotLinks`,
`ResetLinks`) is required.

| Member | Type | Where it leads |
|---|---|---|
| `signIn`, `forgot` | `string` | The app's sign-in and forgot pages. |
| `signUp`, and `forgot` of `SignInLinks` | `string \| null` | The app's sign-up and forgot pages. With `null` the page draws no such link. |
| `afterSignIn` | `string` | Where a person goes once signed in. |
| `nextStep` | `((challenge: string) => string) \| null` | The app's page for the step that finishes a sign in, given what `afterPassword` returned. With `null`, a form whose answer has a challenge shows the message of a submit that failed. |

The sign-up email field shows `EMAIL_TAKEN` ("This email already has an
account.") with a link to `links.signIn`. A form submitted twice before the
server answers is sent once.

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
| `signUp` | `"open" \| "closed"` | `"closed"` | `"open"`: anyone can create an account. `"closed"`: the sign-up page takes the owner account and no other. |
| `ownerSetupSecret` | `string` | `""` | The sign-up that sends it creates the owner account, while no user holds one of `firstUserRoles`. With no `firstUserRoles`, while no user exists. |
| `signUpName` | `boolean` | `true` | `false`: the form has no name field, and a new user's name is `""`. |
| `firstUserRoles` | `string[]` | `[]` | The roles of the owner account. Every other sign-up creates a user with no role. |
| `resetExpiresMinutes` | `number` | `60` | How long a reset link works. |

## Emails

`requestReset` schedules `SendResetJob`, and the job worker runs it. For an
active user the job makes a token and calls `onResetRequested`. For any
other address the job does nothing, so the forgot form does not say whether
an address is a user. A link works once, for `resetExpiresMinutes`. A request
for a user who has a working link less than 5 minutes old sends no second
email, and the form answers as it does for any address. The row of a link is deleted when the link is used or expires.

`<ResetBody>` takes `data` and `url`, the absolute link the app made. It has
no `<html>`. Its link has the class `auth-password-reset-button`.

## API

Each function has the `@server` build tag and is imported from
`@elements/auth-password`.

| Function | Result |
|---|---|
| `setPassword(userId, password): void` | Sets or replaces a user's password. Throws `ValidationError` under 10 characters. When the signed-in user sets their own password, their other sessions end and this one stays. Set for a user by anyone else, or by a job or a script, every session of that user ends. Clears no lock. |
| `sample({ users, password? }): { passwords: number }` | Sets `password`, or `SAMPLE_PASSWORD` (`"demo-password"`), for each user id of `users` that has no password, and returns how many it set. A user who has a password keeps it, so a second call sets none. Throws `ForbiddenError` on a deploy machine. |
| `verifyPassword(email, password): User \| undefined` | The user, when the password is theirs. Undefined for a wrong email or password, a disabled user, or a locked email. Counts a wrong password. Signs nobody in. Call it outside a `db.tx()` that is rolled back for a wrong password, because the rollback would undo the count. |
| `isLocked(email): boolean` | True while the email is locked. |
| `signUp({ email, name, password, setup? }): User` | Creates a user with a password. With the app's `ownerSetupSecret` as `setup` it creates the owner account. Throws `ForbiddenError` for any other sign-up when sign-up is closed, and `ValidationError` with `EMAIL_TAKEN` for an email that is already a user. Signs nobody in. |
| `canSignUp(setup?): boolean` | True when `signUp` takes a new account that sends this `setup` value. |
| `requestReset(email): void` | Schedules a `SendResetJob` for the address. With no `onResetRequested` hook no job is scheduled. |
| `resetEmailData(userId): ResetEmailData` | Makes a reset token for a user and returns the data of its email, for a reset email no person asked for. Sends nothing and calls no hook. Throws `NotFoundError` for an unknown id. |
| `resetIsValid(token): boolean` | True while a reset token can be used. |
| `resetPassword(token, password): User` | Sets the new password. The link's row and the user's other links are deleted. Clears the lock and ends every session of the user. Signs nobody in. |
| `submitSignIn({ email, password })`, `submitSignUp({ email, name, password, setup? })`, `submitForgot({ email })` | What each form does. The first two return a `PasswordResult`, `{ signedIn: boolean, challenge: string }`. |

The `@rpc` functions the four forms call are exported, so an app's own page
can call them: `signInWithPassword({ email, password })`,
`signUpWithPassword({ email, name, password, setup? })`, `sendReset({ email })` and
`chooseNewPassword({ token, password })`. Each but `sendReset` returns a
`PasswordResult`.

## Tables

Schema `authPassword`. The package has no enum type.

| Table | Columns | Keys and references |
|---|---|---|
| `authPassword.passwords` | `userId`, `createdAt`, `updatedAt`, `hash` | Primary key `userId`, which references `auth.users` with `on delete cascade`. |
| `authPassword.resets` | `id`, `createdAt`, `updatedAt`, `userId`, `tokenHash`, `expiresAt` | Primary key `id`. `userId` references `auth.users` with `on delete cascade`. `tokenHash` is unique. A row is a link that works until `expiresAt`, and is deleted when the link is used. |
| `authPassword.attempts` | `email`, `createdAt`, `updatedAt`, `failedCount`, `lastFailedAt`, `lockedUntil` | Primary key `email`, trimmed and lowercased. It is not a foreign key, because the email need not be a user. `lockedUntil` is null when the email is not locked. |

| Rule | Value |
|---|---|
| Password hash | Node's `crypto.scrypt` (N 32768, r 8, p 1) with a random 16 byte salt. |
| Minimum password length | 10 (`MIN_PASSWORD_LENGTH`) |
| Reset token | 32 random bytes. The table keeps its SHA-256. |
| Reset email | None for a user whose newest working link is less than 5 minutes old (`RESET_EMAIL_MINUTES`). |
| Email address | One mailbox, at most 254 characters. Every form refuses any other text. |
| Lock | 5 wrong passwords in a row (`MAX_FAILED_ATTEMPTS`) lock the email for 15 minutes (`LOCK_MINUTES`), whether or not the email is a user. While it is locked every password is refused. |
