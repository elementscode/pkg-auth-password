# @elements/auth-password

Sign in with an email and a password, sign up, and a reset link by email,
for the users of `@elements/auth`. Auth is a peer dependency.

## Add to an App

The examples are copied from the reference app `apps/services`, except where
a line says otherwise. `apps/services` also installs `@elements/email`, which
sends the reset email, and `@elements/auth-two-factor`.

### Install

```bash Terminal
elements install @elements/auth-password
```

`elements install` also installs the peer dependency `@elements/auth` when
the app does not have it.

### Config Keys

The package reads one section of the app's `config.jsoc`. Every key has a
default, so the section works in development as written here.

```jsoc config.jsoc
authPassword: {
  path: "/account",
  signUp: "closed",
  firstUserRoles: ["staff", "finance", "owner"],
  appUrl: env("APP_URL", "http://localhost:4100"),
},
```

`appUrl` is the start of the link in the reset email. In production set
`APP_URL` to the public address of the app, such as
`https://app.example.com`. `signUp: "closed"` takes a new account only while
no user exists, and `"open"` lets anyone create an account. The page a person
is sent to after signing in is the `afterSignIn` key of the `auth` section,
which `@elements/auth` reads.

### The `configure` Call

The call goes in `setup/packages.ts`. `signUp` is typed `"open" | "closed"`
and a value from `config.jsoc` is typed `string`, so the app casts the
section, and `configure` checks the value when the app starts.

```ts setup/packages.ts
import config from "#config";
import * as authPassword from "@elements/auth-password";
import type { AuthPasswordOptions } from "@elements/auth-password";
import * as authTwoFactor from "@elements/auth-two-factor";
import * as email from "@elements/email";
import { MessageKind } from "@elements/email/models";
import ResetEmail from "#app/emails/reset";

authPassword.configure(config.authPassword as AuthPasswordOptions, {
  afterPassword: (user) => authTwoFactor.challenge(user),

  onResetRequested: (data) => {
    email.send({
      to: data.to,
      subject: data.subject,
      body: new ResetEmail({ layout: email.layoutData(), data }),
      kind: MessageKind.Transactional,
      userId: data.userId,
      idempotencyKey: `password-reset:${data.resetId}`,
    });
  },
});
```

### Routes and Menu Entries

Each page with a form is a page of the app, which holds `<html>` and the
app's layout. This is the reset page of `apps/services`. `shellFor`, `Shell`,
`AuthLayout` and the favicon are files of that app. The sign-in, sign-up and
forgot pages are written the same way with `sign-in`, `SignIn` and
`SignInData`, `sign-up`, `SignUp` and `SignUpData`, and `forgot`, `Forgot`
and `ForgotData`.

```ts app/pages/account/reset/index.ts
import { Request, Response } from "@elements/app";
import load from "@elements/auth-password/pages/reset";
import { shellFor } from "#app/shared/shell";
import html from "./template";

export default function route(req: Request, res: Response) {
  return new html({
    shell: shellFor(req),
    data: load(req, res),
  });
}
```

```ehtml app/pages/account/reset/template.ehtml
import "./style.css";
import favicon from "#app/shared/assets/favicons/favicon.svg";
import type { ResetData } from "@elements/auth-password/pages/reset";
import { Reset } from "@elements/auth-password/pages/reset/template";
import { Shell } from "#app/shared/site";
import { AuthLayout } from "#app/shared/templates/auth-layout";

<html lang="en" class="page-account-reset" (
  shell: Shell = { sidebarOpen: true, userName: "" },
  data: ResetData,
)>
  <head>
    <title>{data.title}</title>
    <meta name="description" content="Choose a new password.">
    <link rel="icon" type="image/svg+xml" href={favicon} />
  </head>
  <body>
    <AuthLayout>
      <Reset {data} />
    </AuthLayout>
  </body>
</html>
```

The sign-out page has no template. Its route calls `load`, which signs the
person out and redirects to the sign-in page:

```ts app/pages/account/sign-out/index.ts
import { Request, Response } from "@elements/app";
import load from "@elements/auth-password/pages/sign-out";

export default function route(req: Request, res: Response) {
  load(req, res);
}
```

The routes go in `index.ts`, each under the `path` key. `apps/services` has
sign-up closed and routes no sign-up page. The sign-up route is from
`apps/saas`, where sign-up is open.

```ts index.ts
import signIn from "#app/pages/account/sign-in";
import signOut from "#app/pages/account/sign-out";
import forgot from "#app/pages/account/forgot";
import reset from "#app/pages/account/reset";
import signUp from "#app/pages/account/sign-up";

app.route("/account/sign-in", signIn);
app.route("/account/sign-out", signOut);
app.route("/account/forgot", forgot);
app.route("/account/reset/:token", reset);
app.route("/account/sign-up", signUp);
```

A person opens every one of these pages before signing in, so the app's
middleware lets the five paths through without a session.

The package has no page for the menu. The app's layout links to sign out
under the name of the signed-in person:

```ehtml app/shared/templates/site-layout/index.ehtml
<a class="link-action" href="/account/sign-out">Sign out</a>
```

### Hooks

`afterPassword` is called after a correct password, before anyone is signed
in. In the `configure` call above it asks `@elements/auth-two-factor` whether
the user has an authenticator app: `challenge` returns the address of the
code page for a user who has one, and nothing for a user who has none.
Without `@elements/auth-two-factor`, leave `afterPassword` out.

`onResetRequested` is called with the data of the reset email when a reset
link was made. The forgot-password form needs this hook. The app sends its
own `@email` template from the data: the package's `<ResetBody>` inside the
layout of `@elements/email`. The call is in the `configure` call above, and
this is the template:

```ehtml app/emails/reset/index.ehtml
import "./style.css";
import type { ResetEmailData } from "@elements/auth-password/models";
import { ResetBody } from "@elements/auth-password/emails/reset/template";
import type { LayoutData } from "@elements/email/models";
import { Layout } from "@elements/email/emails/layout/template";

/**
 * The email with a link to choose a new password: the password package's
 * body inside the email package's layout. setup/packages.ts sends it from
 * the onResetRequested hook.
 *
 * @email
 */
<html lang="en" (
  layout: LayoutData,
  data: ResetEmailData,
)>
  <head>
    <title>{data.subject}</title>
  </head>
  <body class="email reset">
    <Layout data={layout}>
      <ResetBody {data} />
    </Layout>
  </body>
</html>
```

`onSignUp` is called after an account is created, in the same `db.tx()`, and
a throw removes the account. No reference app passes it. This example gives
every new account the `client` role. It is compiled and run by the package's
test `src/readme.test.ts`:

```ts setup/packages.ts
import * as auth from "@elements/auth";

authPassword.configure(config.authPassword as AuthPasswordOptions, {
  onSignUp: (user) => {
    auth.setRoles(user.id, ["client"]);
  },
});
```

## Tables

Schema `authPassword`.

| Table | Columns | Keys and references |
|---|---|---|
| `authPassword.passwords` | `userId`, `createdAt`, `updatedAt`, `hash` | Primary key `userId`, which references `auth.users` with `on delete cascade`. A check refuses an empty `hash`. |
| `authPassword.resets` | `id`, `createdAt`, `updatedAt`, `userId`, `tokenHash`, `expiresAt`, `usedAt` | Primary key `id`. `userId` references `auth.users` with `on delete cascade` and has an index. `tokenHash` is unique and not empty. A check refuses an `expiresAt` that is not after `createdAt`, and a `usedAt` before `createdAt`. `usedAt` is null while the link can still be used. |
| `authPassword.attempts` | `email`, `createdAt`, `updatedAt`, `failedCount`, `lastFailedAt`, `lockedUntil` | Primary key `email`, checked trimmed and lowercased. It is not a foreign key, because the email need not be a user. `failedCount` is checked zero or more. `failedCount` and `lastFailedAt` have no default, because a row is inserted only after a failure. `lockedUntil` is null when the email is not locked. |

No column holds a fixed set of values, so the package has no enum type.

A password is hashed with Node's `crypto.scrypt` (N 32768, r 8, p 1) and a
random 16 byte salt for each password, and compared in constant time. The
minimum length is 10. A reset token is 32 random bytes from auth's
`newToken`, and the table keeps its SHA-256 from auth's `hashToken`. No password or token is written to a log by the package. With
`email.live` false, Elements writes the reset email, link included, to the
development log.

5 wrong passwords in a row for one email lock that email for 15 minutes.
While it is locked every password is refused, the right one included. The
count is kept per email as typed, whether or not the email is a user.

The rule that counts a wrong password and sets the lock is the Postgres
function `auth.countFailure`, which `@elements/auth` creates and
`@elements/auth-two-factor` also calls. `MAX_FAILED_ATTEMPTS` and `LOCK_MINUTES`
are the two numbers this package passes to it.

`verifyPassword` checks the lock, checks the password and counts a wrong one
in one transaction that holds a Postgres advisory lock on the email. Passwords
sent for one email at the same moment are checked one after the other, the
fifth wrong one locks the email, and no password after it is checked until
the lock ends. Call `verifyPassword` outside a `db.tx()` that is rolled back
for a wrong password, because the rollback would undo the count.

## configure

```ts
configure(opts?: AuthPasswordOptions, hooks?: AuthPasswordHooks): void
```

| Option | Type | Default | Meaning |
|---|---|---|---|
| `path` | `string` | `"/account"` | The path the app routes the pages under. Links in the pages start with it. |
| `signUp` | `"open" \| "closed"` | `"closed"` | `"open"`: anyone can create an account. `"closed"`: sign-up works only while no user exists, so the first person creates the owner account. Another value throws. |
| `signUpName` | `boolean` | `true` | `true`: the sign-up form asks for a name, and `signUp` refuses a blank one. `false`: the form has an email field and a password field, and a new user's name is `""`. |
| `firstUserRoles` | `string[]` | `[]` | The roles of the first user who signs up. |
| `resetExpiresMinutes` | `number` | `60` | How long a reset link works. |
| `appUrl` | `string` | `""` | The base URL of the link in the reset email. When empty, the link starts with the app's URL for the active environment, from `getAppUrl()`. |

| Hook | Type | Meaning |
|---|---|---|
| `afterPassword` | `(user: User) => string \| undefined \| Promise<string \| undefined>` | Called after a correct password, before anyone is signed in. When it returns a URL, the package does not sign the user in and redirects to that URL. When it returns nothing, the package calls `auth.signIn(user.id)` and redirects to the `afterSignIn` option of `@elements/auth`. |
| `onSignUp` | `(user: User) => unknown` | Called after an account is created, in the same `db.tx()`. A throw removes the account. |
| `onResetRequested` | `(data: ResetEmailData) => unknown` | Called when a reset link was made for a user, with the data of the reset email. The app sends its own `@email` template from the data. It is called in the job worker, in the `db.tx()` that made the link. A throw removes the link and fails the job, and the job runs again and makes a new link. The forgot-password form needs this hook: without it `requestReset` throws. |

A hook may query the database. The package awaits each hook.

## Functions

All have the `@server` build tag. Import them from `@elements/auth-password`.

| Function | Result |
|---|---|
| `setPassword(userId, password): void` | Sets or replaces a user's password. Throws a `ValidationError` under 10 characters. |
| `verifyPassword(email, password): User \| undefined` | The user, when the password is theirs. Undefined for a wrong email or password, a disabled user, or a locked email. Counts a wrong password. Signs nobody in. |
| `isLocked(email): boolean` | True while the email is locked. |
| `signUp({ email, name, password }): User` | Creates a user with a password. Throws `ForbiddenError` when sign-up is closed and a user exists. An email that is already a user throws a `ValidationError` whose message for `email` is `EMAIL_TAKEN`. Signs nobody in. |
| `canSignUp(): boolean` | True when `signUp` takes a new account. |
| `requestReset(email): void` | Schedules a `SendResetJob` for the address and does nothing else. The job makes a reset link when the address is an active user and calls `onResetRequested`. The request does the same work for every address, so neither its answer nor the time it takes says whether the email exists. |
| `resetEmailData(userId): ResetEmailData` | Makes a reset link for a user and returns the data of its email. An app calls it to send a reset email that no person asked for on the forgot-password form. Throws a `NotFoundError` for an id that is not a user. |
| `resetIsValid(token): boolean` | True while a reset token can be used. |
| `resetPassword(token, password): User` | Sets the new password. A token works once. The user's other unused links stop working. Clears the lock and ends every session of the user. Signs nobody in. The reset form then continues as a sign in does: it signs the person in on that device, or sends them to the second step when `afterPassword` returns a URL. |
| `submitSignIn(form): string` | What the sign-in form does. Returns the URL the browser goes to next. |
| `submitSignUp(form): string` | What the sign-up form does. Returns the URL the browser goes to next. |
| `submitForgot(form): void` | What the forgot form does. |

## The reset email

The app sends the reset email. The package makes the link, gives the app the
data of the email, and exports the content of the email as a template.

`requestReset` schedules `SendResetJob`, in `src/jobs/send-reset.ts`, with
the address. The job worker runs the job. The job looks the address up, makes
a link for an active user and calls the app's `onResetRequested` hook with a
`ResetEmailData`. For any other address the job does nothing. An app needs
no code for the job: the build finds the class.

The email is sent from a job and not from the request for two reasons. The
request does the same work for an address that is a user and for one that is
not, so the time of its answer does not say which the address is. And a job
whose send fails runs again, so a mail server that is down for a minute does
not lose the email.

A link works once, for `resetExpiresMinutes`. A second request makes a
second link, and the first link still works. A request typed by another
person for the same email therefore does not stop the link the user is about
to open. When a link is used, the user's other links stop working.

`ResetEmailData` is exported from `@elements/auth-password` and from
`@elements/auth-password/models`:

| Field | Value |
|---|---|
| `to` | The user's email address. |
| `name` | The user's name. |
| `subject` | `Reset your password` |
| `url` | The link to the page that takes the new password. It is absolute: it starts with the `appUrl` option, or with `getAppUrl()` when `appUrl` is empty. |
| `minutes` | The `resetExpiresMinutes` option. |
| `userId` | The id of the user in `auth.users`. |
| `resetId` | The id of the row in `authPassword.resets`. Each link has its own, so an app that must send an email once keys the send on it. |

`<ResetBody>` is exported from
`@elements/auth-password/emails/reset/template` and takes one attribute,
`data`, a `ResetEmailData`. It draws the subject as a heading, a greeting
with the name, the sentence about the link, the link, and the sentence for a
person who did not ask. It has no `<html>`. The link has the class
`auth-password-reset-button`, which the template's own stylesheet styles.

The app writes the `@email` template, with its own layout around
`<ResetBody>`, and sends it from the `onResetRequested` hook. "Add to an App"
at the top of this page has both files.

## Pages and templates

The package has no `<html>` page and no router. Each page is a folder with a
`load` function and a template, and the app routes it from a page of its own.
`load(req, res)` is the default export of `@elements/auth-password/pages/<folder>`, and
the data type is exported from the same file. The tag is exported from
`@elements/auth-password/pages/<folder>/template` and takes one attribute, `data`. Each
data type has a `title` for the app's `<title>`.

Every page is public, so no `load` calls `authorize`.

Each template draws its heading with `PageHeader` from `@elements/ui`,
from `data.title`, its fields in a `FormSection` and its submit button in a
`FormFooter`.

| Page folder | Tag | Data type | Path an app routes it at | What `load` checks |
|---|---|---|---|---|
| `pages/sign-in` | `<SignIn>` | `SignInData` | `<path>/sign-in` | Redirects a signed-in user to auth's `afterSignIn`. |
| `pages/sign-up` | `<SignUp>` | `SignUpData` | `<path>/sign-up` | Redirects a signed-in user to auth's `afterSignIn`. |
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

## The forms' rpc functions

`signInWithPassword(form)`, `signUpWithPassword(form)`, `sendReset(form)` and
`chooseNewPassword(form)` are the `@rpc` functions the four forms call, and
they are exported, so an app's own page can call them. An app with a demo
sign-in card calls `signInWithPassword({ email, password })` from the card's
button. It runs every step of a sign in, the `afterPassword` hook included.
