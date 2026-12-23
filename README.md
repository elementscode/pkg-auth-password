# @elements/password

Sign in with an email and a password, sign up, and a reset link by email,
for the users of `@elements/identity`. Identity is a peer dependency.

## Tables

Schema `password`.

| Table | Columns | Keys and references |
|---|---|---|
| `password.passwords` | `userId`, `createdAt`, `updatedAt`, `hash` | Primary key `userId`, which references `identity.users` with `on delete cascade`. A check refuses an empty `hash`. |
| `password.resets` | `id`, `createdAt`, `updatedAt`, `userId`, `tokenHash`, `expiresAt`, `usedAt` | Primary key `id`. `userId` references `identity.users` with `on delete cascade` and has an index. `tokenHash` is unique and not empty. A check refuses an `expiresAt` that is not after `createdAt`, and a `usedAt` before `createdAt`. `usedAt` is null while the link can still be used. |
| `password.attempts` | `email`, `createdAt`, `updatedAt`, `failedCount`, `lastFailedAt`, `lockedUntil` | Primary key `email`, checked trimmed and lowercased. It is not a foreign key, because the email need not be a user. `failedCount` is checked zero or more. `failedCount` and `lastFailedAt` have no default, because a row is inserted only after a failure. `lockedUntil` is null when the email is not locked. |

No column holds a fixed set of values, so the package has no enum type.

A password is hashed with Node's `crypto.scrypt` (N 32768, r 8, p 1) and a
random 16 byte salt for each password, and compared in constant time. The
minimum length is 10. A reset token is 32 random bytes from identity's
`newToken`, and the table keeps its SHA-256 from identity's `hashToken`. No password or token is written to a log by the package. With
`email.live` false, Elements writes the reset email, link included, to the
development log.

5 wrong passwords in a row for one email lock that email for 15 minutes.
While it is locked every password is refused, the right one included. The
count is kept per email as typed, whether or not the email is a user.

The rule that counts a wrong password and sets the lock is the Postgres
function `identity.countFailure`, which `@elements/identity` creates and
`@elements/two-factor` also calls. `MAX_FAILED_ATTEMPTS` and `LOCK_MINUTES`
are the two numbers this package passes to it.

`verifyPassword` checks the lock, checks the password and counts a wrong one
in one transaction that holds a Postgres advisory lock on the email. Passwords
sent for one email at the same moment are checked one after the other, the
fifth wrong one locks the email, and no password after it is checked until
the lock ends. Call `verifyPassword` outside a `db.tx()` that is rolled back
for a wrong password, because the rollback would undo the count.

## configure

```ts
configure(opts?: PasswordOptions, hooks?: PasswordHooks): void
```

| Option | Type | Default | Meaning |
|---|---|---|---|
| `path` | `string` | `"/account"` | The path the app routes the pages under. Links in the pages start with it. |
| `signUp` | `"open" \| "closed"` | `"closed"` | `"open"`: anyone can create an account. `"closed"`: sign-up works only while no user exists, so the first person creates the owner account. Another value throws. |
| `signUpName` | `boolean` | `true` | `true`: the sign-up form asks for a name, and `signUp` refuses a blank one. `false`: the form has an email field and a password field, and a new user's name is `""`. |
| `firstUserRoles` | `string[]` | `[]` | The roles of the first user who signs up. |
| `resetExpiresMinutes` | `number` | `60` | How long a reset link works. |
| `appUrl` | `string` | `""` | The base URL of the link in the reset email. When empty, the email build uses the app's URL for the active environment. |

| Hook | Type | Meaning |
|---|---|---|
| `afterPassword` | `(user: User) => string \| undefined \| Promise<string \| undefined>` | Called after a correct password, before anyone is signed in. When it returns a URL, the package does not sign the user in and redirects to that URL. When it returns nothing, the package calls `identity.signIn(user.id)` and redirects to the `afterSignIn` option of `@elements/identity`. |
| `onSignUp` | `(user: User) => unknown` | Called after an account is created, in the same `db.tx()`. A throw removes the account. |
| `sendEmail` | `(message: PasswordEmail) => unknown` | Sends the reset email, in place of Elements' `email()`. It is called in the job worker. A throw fails the job, and the job runs again with a new link. With no `sendEmail`, the package sends its own `reset-email` template. |

A hook may query the database. The package awaits each hook.

## Functions

All have the `@server` build tag. Import them from `@elements/password`.

| Function | Result |
|---|---|
| `setPassword(userId, password): void` | Sets or replaces a user's password. Throws a `ValidationError` under 10 characters. |
| `verifyPassword(email, password): User \| undefined` | The user, when the password is theirs. Undefined for a wrong email or password, a disabled user, or a locked email. Counts a wrong password. Signs nobody in. |
| `isLocked(email): boolean` | True while the email is locked. |
| `signUp({ email, name, password }): User` | Creates a user with a password. Throws `ForbiddenError` when sign-up is closed and a user exists. An email that is already a user throws a `ValidationError` whose message for `email` is `EMAIL_TAKEN`. Signs nobody in. |
| `canSignUp(): boolean` | True when `signUp` takes a new account. |
| `requestReset(email): void` | Schedules a `SendResetJob` for the address and does nothing else. The job emails a reset link when the address is an active user. The request does the same work for every address, so neither its answer nor the time it takes says whether the email exists. |
| `resetIsValid(token): boolean` | True while a reset token can be used. |
| `resetPassword(token, password): User` | Sets the new password. A token works once. The user's other unused links stop working. Clears the lock and ends every session of the user. Signs nobody in. The reset form then continues as a sign in does: it signs the person in on that device, or sends them to the second step when `afterPassword` returns a URL. |
| `submitSignIn(form): string` | What the sign-in form does. Returns the URL the browser goes to next. |
| `submitSignUp(form): string` | What the sign-up form does. Returns the URL the browser goes to next. |
| `submitForgot(form): void` | What the forgot form does. |

The reset email is the template `@elements/password/templates/reset-email`,
with the attributes `name`, `url` and `minutes`.

The words of the email are in `src/templates/reset-email/words.ts`. The
template and the message for the `sendEmail` hook are both built from them.

## The reset email is sent by a job

`requestReset` schedules `SendResetJob`, in `src/jobs/send-reset.ts`, with
the address. The job worker runs it. The job looks the address up, makes a
link for an active user and sends the email. For any other address the job
does nothing. An app needs no code for the job: the build finds the class.

A link works once, for `resetExpiresMinutes`. A second request makes a
second link, and the first link still works. A request typed by another
person for the same email therefore does not stop the link the user is about
to open. When a link is used, the user's other links stop working.

With a `sendEmail` hook, the job gives the hook the email as a
`PasswordEmail` and does not call `email()`:

| Field | Value |
|---|---|
| `to` | The user's email address. |
| `subject` | `Reset your password` |
| `html` | The heading, the greeting, the sentence about the link, the link with the class `button`, and the sentence for a person who did not ask. It has no `<html>` or `<body>`, and the user's name is escaped. |
| `text` | The same sentences and the link as plain text. |
| `userId` | The id of the user in `identity.users`. |
| `resetId` | The id of the row in `password.resets`. Each link has its own. |

The link in `html` and `text` is absolute: it starts with the `appUrl` option,
or with `getAppUrl()` when `appUrl` is empty. The app passes a function that
sends the message through its own mail function, in `setup/packages.ts`:

```ts setup/packages.ts
import * as password from "@elements/password";
import { sendMail } from "#app/shared/mail";

password.configure(config.password, {
  sendEmail: (message) => sendMail({
    to: message.to,
    subject: message.subject,
    html: message.html,
    text: message.text,
    userId: message.userId,
    key: `password-reset:${message.resetId}`,
  }),
});
```

`sendMail` stands for the app's function. One that must send a message once
keys the send on `resetId`, as the example does.

## Pages and templates

The package has no `<html>` page and no router. Each page is a folder with a
`load` function and a template, and the app routes it from a page of its own.
`load(req, res)` is the default export of `@elements/password/pages/<folder>`, and
the data type is exported from the same file. The tag is exported from
`@elements/password/pages/<folder>/template` and takes one attribute, `data`. Each
data type has a `title` for the app's `<title>`.

Every page is public, so no `load` calls `authorize`.

| Page folder | Tag | Data type | Path an app routes it at | What `load` checks |
|---|---|---|---|---|
| `pages/sign-in` | `<SignIn>` | `SignInData` | `<path>/sign-in` | Redirects a signed-in user to identity's `afterSignIn`. |
| `pages/sign-up` | `<SignUp>` | `SignUpData` | `<path>/sign-up` | Redirects a signed-in user to identity's `afterSignIn`. |
| `pages/forgot` | `<Forgot>` | `ForgotData` | `<path>/forgot` | Nothing. |
| `pages/reset` | `<Reset>` | `ResetData` | `<path>/reset/:token` | Whether the token in `req.params.token` can still be used. |
| `pages/sign-out` | none | none | `<path>/sign-out` | Signs the user out and redirects to `<path>/sign-in`. |

Each form shows a message under the field it belongs to. The line for the
message is part of the field before any message is shown, so a message moves
nothing, and the form keeps what was typed.

The first field of the sign-in form and of the sign-up form has focus when
the page opens. The sign-in email field has `autocomplete="username"` and the
password field `current-password`. The sign-up fields have `name`, `email`
and `new-password`. Both email fields have `type="email"` and
`inputmode="email"`, and both password fields have a button that shows and
hides the password.

When the sign-up email already has an account, the email field shows
`EMAIL_TAKEN` ("This email already has an account.") with a link to the
sign-in page.

`SignInData` and `SignUpData` have `query`, the query string of the page's
address. The links between the sign-in page and the sign-up page end with
it, so an app that carries a value in the address, such as `?plan=team`,
finds it in the address of the page a person switches to.

`<SignIn>` and `<SignUp>` have a `note` slot, drawn under the submit button:

```ehtml
<SignUp {data}>
  <p slot="note" class="hint">Next you enter your card at Stripe.</p>
</SignUp>
```

A form that is submitted twice before the server answers is sent once. A
person who signed up, went back in the browser and submits the sign-up form
again is already signed in with that email: `submitSignUp` makes no second
account and returns the URL a sign in leads to.

`SignInData` has `email` and `password`, which fill the form when the page
opens. `load` returns both as `""`. An app sets them from a development-only
config value before it renders, so a local sign in is ready to submit.

## The app's files

The `configure` call goes in the app's `setup/packages.ts`, which every process runs: the web server, the job
worker and tests.

```ts
import * as password from "@elements/password";

password.configure(config.password, {
  afterPassword: (user) => twoFactor.challenge(user),
});
```

Without `@elements/two-factor`, leave `afterPassword` out.

Each page with a template is a page of the app, in the app's own layout:

```ts
// app/pages/account/sign-in/index.ts
import { Request, Response } from "@elements/app";
import load from "@elements/password/pages/sign-in";
import html from "./template";

export default function route(req: Request, res: Response) {
  return new html({
    data: load(req, res),
  });
}
```

```ehtml
// app/pages/account/sign-in/template.ehtml
import type { SignInData } from "@elements/password/pages/sign-in";
import { SignIn } from "@elements/password/pages/sign-in/template";

<html lang="en" (
  data: SignInData,
)>
  <head>
    <title>{data.title}</title>
  </head>
  <body>
    <main class="container">
      <SignIn {data} />
    </main>
  </body>
</html>
```

The sign-out page has no template. Its route calls `load` and returns
nothing:

```ts
// app/pages/account/sign-out/index.ts
import { Request, Response } from "@elements/app";
import load from "@elements/password/pages/sign-out";

export default function route(req: Request, res: Response) {
  load(req, res);
}
```

The routes go in `index.ts`:

```ts
app.route("/account/sign-in", signIn);
app.route("/account/sign-up", signUp);
app.route("/account/forgot", forgot);
app.route("/account/reset/:token", reset);
app.route("/account/sign-out", signOut);
```

`config.jsoc`:

```jsoc
package: {
  dependencies: {
    "@elements/identity": "^0.1.0",
    "@elements/password": "^0.1.0",
  },
  local: ["@elements/*"],
},

password: {
  path: "/account",
  signUp: "closed",
  firstUserRoles: ["owner"],
},
```

Where a person goes after signing in is the `afterSignIn` option of
`@elements/identity`, in the `identity` section.

The options have precise types. A value from `config.jsoc` is typed as a
plain string, so the app casts at the call, and `configure` checks the value
when the app starts:

```ts
import type { PasswordOptions } from "@elements/password";

password.configure(config.password as PasswordOptions, { ... });
```

## The forms' rpc functions

`signInWithPassword(form)`, `signUpWithPassword(form)`, `sendReset(form)` and
`chooseNewPassword(form)` are the `@rpc` functions the four forms call, and
they are exported, so an app's own page can call them. An app with a demo
sign-in card calls `signInWithPassword({ email, password })` from the card's
button. It runs every step of a sign in, the `afterPassword` hook included.
