# @elements/auth-password

Sign in with an email and a password, sign up, and a reset link by email,
for the users of `@elements/auth`. Auth is a peer dependency.

## Integration

The examples are copied from the scaffold `apps/services`, except where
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
  signUp: "closed",
  firstUserRoles: ["staff", "finance", "owner"],
},
```

`signUp: "closed"` takes a new account only while no user exists, and
`"open"` lets anyone create an account. No key holds a path or a URL. Where
each page is, where a person goes after signing in and the link in the reset
email are routes and links in the app's own code, shown below.

### Setup

The call goes in `setup/packages.ts`. `signUp` is typed `"open" | "closed"`
and a value from `config.jsoc` is typed `string`, so the app casts the
section, and `configure` checks the value when the app starts.

```ts setup/packages.ts
import { getAppUrl } from "@elements/app";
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
    // The app makes the link: its own URL, its reset route and the token.
    const url = `${getAppUrl()}/account/reset/${data.token}`;

    email.send({
      to: data.to,
      subject: data.subject,
      body: new ResetEmail({ layout: email.layoutData(), data, url }),
      kind: MessageKind.Transactional,
      userId: data.userId,
      idempotencyKey: `password-reset:${data.resetId}`,
    });
  },
});
```

### Routes

Each page with a form is a page of the app, which holds `<html>` and the
app's layout. This is the reset page of `apps/services`. `shellFor`, `Shell`,
`AuthLayout` and the favicon are files of that scaffold. The app's template
passes `links`: every address the package's page leads to, so the app's own
files show where everything goes. A link left out is a compile error. The
sign-in, sign-up and forgot pages are written the same way with `sign-in`,
`SignIn` and `SignInData`, `sign-up`, `SignUp` and `SignUpData`, and
`forgot`, `Forgot` and `ForgotData`. "Pages" below lists the links of each.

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
      <Reset
        {data}
        links={{
          signIn: "/account/sign-in",
          forgot: "/account/forgot",
          afterSignIn: "/b",
          nextStep: (challenge) => `/account/two-factor?challenge=${challenge}`,
        }}
      />
    </AuthLayout>
  </body>
</html>
```

`afterSignIn` is where a person goes once signed in. `nextStep` is the app's
page for a second step, given what the `afterPassword` hook returned. An app
with no second step is never asked for it, and passes `() => "/"`.

The sign-in page's route sends a person who is already signed in onward.
`load` redirects nowhere: it returns `signedIn`, and the app's route
decides. The sign-up route is written the same way.

```ts app/pages/account/sign-in/index.ts
import { Request, Response, redirect } from "@elements/app";
import load from "@elements/auth-password/pages/sign-in";
import { shellFor } from "#app/shared/shell";
import html from "./template";

export default function route(req: Request, res: Response) {
  const data = load(req, res);

  if (data.signedIn) {
    redirect("/b");

    return;
  }

  return new html({
    shell: shellFor(req),
    data,
  });
}
```

```ehtml app/pages/account/sign-in/template.ehtml
<SignIn
  {data}
  links={{
    forgot: "/account/forgot",
    signUp: `/account/sign-up${data.query}`,
    afterSignIn: "/b",
    nextStep: (challenge) => `/account/two-factor?challenge=${challenge}`,
  }}
/>
```

The package has no sign-out page. The app's route calls `signOut` of
`@elements/auth` and redirects to the page it chooses:

```ts app/pages/account/sign-out/index.ts
import { Request, Response, redirect } from "@elements/app";
import { signOut } from "@elements/auth";

export default function route(req: Request, res: Response) {
  signOut();
  redirect("/account/sign-in");
}
```

The routes go in `index.ts`, at the paths the app chooses. The package does
not know them. `apps/services` has sign-up closed and routes no sign-up
page. The sign-up route is from `apps/saas`, where sign-up is open.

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

### Menu

The package has no page for the menu. The app's layout links to sign out
under the name of the signed-in person:

```ehtml app/shared/templates/site-layout/index.ehtml
<a class="link-action" href="/account/sign-out">Sign out</a>
```

### Hooks

`afterPassword` is called after a correct password, before anyone is signed
in. In the `configure` call above it asks `@elements/auth-two-factor` whether
the user has an authenticator app: `challenge` returns a challenge token for
a user who has one, and nothing for a user who has none. The form's answer
carries the token, and the page opens `links.nextStep(token)`, the address
of the app's code page. The hook returns no path and no URL.
Without `@elements/auth-two-factor`, leave `afterPassword` out.

`onResetRequested` is called with the data of the reset email when a reset
token was made. The forgot-password form needs this hook. The data holds the
token and no link. The app makes the link from `getAppUrl()`, the route of
its reset page and `data.token`, and sends its own `@email` template: the
package's `<ResetBody>` inside the layout of `@elements/email`. The call is
in the `configure` call above, and this is the template:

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
  url: string,
)>
  <head>
    <title>{data.subject}</title>
  </head>
  <body class="email reset">
    <Layout data={layout}>
      <ResetBody {data} {url} />
    </Layout>
  </body>
</html>
```

`onSignUp` is called after an account is created, in the same `db.tx()`, and
a throw removes the account. No scaffold passes it. This example gives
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

## Configuration

```ts
configure(opts?: AuthPasswordOptions, hooks?: AuthPasswordHooks): void
```

| Option | Type | Default | Meaning |
|---|---|---|---|
| `signUp` | `"open" \| "closed"` | `"closed"` | `"open"`: anyone can create an account. `"closed"`: sign-up works only while no user exists, so the first person creates the owner account. Another value throws. |
| `signUpName` | `boolean` | `true` | `true`: the sign-up form asks for a name, and `signUp` refuses a blank one. `false`: the form has an email field and a password field, and a new user's name is `""`. |
| `firstUserRoles` | `string[]` | `[]` | The roles of the first user who signs up. |
| `resetExpiresMinutes` | `number` | `60` | How long a reset link works. |

No option holds a path or a URL.

| Hook | Type | Meaning |
|---|---|---|
| `afterPassword` | `(user: User) => string \| undefined \| Promise<string \| undefined>` | Called after a correct password, before anyone is signed in. When it returns a challenge, such as the token of a two-factor challenge, the package does not sign the user in, and the form's answer is `{ signedIn: false, challenge }`: the page opens `links.nextStep(challenge)`. When it returns nothing, the package calls `auth.signIn(user.id)`, the answer is `{ signedIn: true, challenge: "" }`, and the page opens `links.afterSignIn`. It returns no path and no URL. |
| `onSignUp` | `(user: User) => unknown` | Called after an account is created, in the same `db.tx()`. A throw removes the account. |
| `onResetRequested` | `(data: ResetEmailData) => unknown` | Called when a reset token was made for a user, with the data of the reset email. The app makes the link from `getAppUrl()`, its reset route and `data.token`, and sends its own `@email` template. It is called in the job worker, in the `db.tx()` that made the token. A throw removes the token and fails the job, and the job runs again and makes a new one. The forgot-password form needs this hook: without it `requestReset` throws. |

A hook may query the database. The package awaits each hook.

## API

All have the `@server` build tag. Import them from `@elements/auth-password`.

| Function | Result |
|---|---|
| `setPassword(userId, password): void` | Sets or replaces a user's password. Throws a `ValidationError` under 10 characters. |
| `verifyPassword(email, password): User \| undefined` | The user, when the password is theirs. Undefined for a wrong email or password, a disabled user, or a locked email. Counts a wrong password. Signs nobody in. |
| `isLocked(email): boolean` | True while the email is locked. |
| `signUp({ email, name, password }): User` | Creates a user with a password. Throws `ForbiddenError` when sign-up is closed and a user exists. An email that is already a user throws a `ValidationError` whose message for `email` is `EMAIL_TAKEN`. Signs nobody in. |
| `canSignUp(): boolean` | True when `signUp` takes a new account. |
| `requestReset(email): void` | Schedules a `SendResetJob` for the address and does nothing else. The job makes a reset link when the address is an active user and calls `onResetRequested`. The request does the same work for every address, so neither its answer nor the time it takes says whether the email exists. |
| `resetEmailData(userId): ResetEmailData` | Makes a reset token for a user and returns the data of its email, from which the app makes the link. An app calls it to send a reset email that no person asked for on the forgot-password form. Throws a `NotFoundError` for an id that is not a user. |
| `resetIsValid(token): boolean` | True while a reset token can be used. |
| `resetPassword(token, password): User` | Sets the new password. A token works once. The user's other unused links stop working. Clears the lock and ends every session of the user. Signs nobody in. The reset form then continues as a sign in does: it signs the person in on that device, or answers with the challenge of the second step when `afterPassword` returns one. |
| `submitSignIn(form): PasswordResult` | What the sign-in form does. Returns `{ signedIn, challenge }`: whether the person is signed in, or the challenge of the step that finishes the sign in. It returns no address. |
| `submitSignUp(form): PasswordResult` | What the sign-up form does. Returns what `submitSignIn` returns. |
| `submitForgot(form): void` | What the forgot form does. |

## Emails

The app sends the reset email. The package makes the token, gives the app
the data of the email, and exports the content of the email as a template.
The app makes the link, because only the app knows its URL and the route of
its reset page.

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
| `token` | The token of the reset. The app joins it to `getAppUrl()` and the route of its reset page, such as `/account/reset/<token>`. The reset page's `load` reads it from `req.params.token`. |
| `minutes` | The `resetExpiresMinutes` option. |
| `userId` | The id of the user in `auth.users`. |
| `resetId` | The id of the row in `authPassword.resets`. Each link has its own, so an app that must send an email once keys the send on it. |

`<ResetBody>` is exported from
`@elements/auth-password/emails/reset/template` and takes two attributes:
`data`, a `ResetEmailData`, and `url`, the absolute link the app made. It draws the subject as a heading, a greeting
with the name, the sentence about the link, the link, and the sentence for a
person who did not ask. It has no `<html>`. The link has the class
`auth-password-reset-button`, which the template's own stylesheet styles.

The app writes the `@email` template, with its own layout around
`<ResetBody>`, and sends it from the `onResetRequested` hook. "Integration"
at the top of this page has both files.

## Pages

The package has no `<html>` page and no router. Each page is a folder with a
`load` function and a template, and the app routes it from a page of its own.
`load(req, res)` is the default export of `@elements/auth-password/pages/<folder>`, and
the data type is exported from the same file. The tag is exported from
`@elements/auth-password/pages/<folder>/template` and takes two attributes, `data`
and `links`. Each data type has a `title` for the app's `<title>`. The links
type is exported beside the data type, and every member is required.

Every page is public, so no `load` calls `authorize`.

Each template draws its heading with `PageHeader` from `@elements/ui`,
from `data.title`, its fields in a `FormSection` and its submit button in a
`FormFooter`.

The paths in the table are examples. The app's routes decide them.

| Page folder | Tag | Data type | Links type | Path an app routes it at | What `load` checks |
|---|---|---|---|---|---|
| `pages/sign-in` | `<SignIn>` | `SignInData` | `SignInLinks` | `/account/sign-in` | Whether a person is already signed in, returned as `signedIn`. It redirects nowhere. |
| `pages/sign-up` | `<SignUp>` | `SignUpData` | `SignUpLinks` | `/account/sign-up` | Whether a person is already signed in, returned as `signedIn`. It redirects nowhere. |
| `pages/forgot` | `<Forgot>` | `ForgotData` | `ForgotLinks` | `/account/forgot` | Nothing. |
| `pages/reset` | `<Reset>` | `ResetData` | `ResetLinks` | `/account/reset/:token` | Whether the token in `req.params.token` can still be used. |

| Links type | Member | Type | Where it leads |
|---|---|---|---|
| `SignInLinks` | `forgot` | `string` | The app's forgot-password page. |
| `SignInLinks` | `signUp` | `string` | The app's sign-up page. |
| `SignUpLinks` | `signIn` | `string` | The app's sign-in page. |
| `ForgotLinks` | `signIn` | `string` | The app's sign-in page. |
| `ResetLinks` | `signIn` | `string` | The app's sign-in page. |
| `ResetLinks` | `forgot` | `string` | The app's forgot-password page. |
| `SignInLinks`, `SignUpLinks`, `ResetLinks` | `afterSignIn` | `string` | Where a person goes once signed in. |
| `SignInLinks`, `SignUpLinks`, `ResetLinks` | `nextStep` | `(challenge: string) => string` | The app's page for the step that finishes a sign in, given what `afterPassword` returned. |

The last two are `AfterPasswordLinks`, exported from
`@elements/auth-password/models`. The package has no sign-out page: the
app's route calls `signOut` of `@elements/auth` and redirects.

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
address. An app that carries a value in the address, such as `?plan=team`,
ends the `signUp` and `signIn` links it passes with `data.query`, and finds
the value in the address of the page a person switches to.

`<SignIn>` and `<SignUp>` have a `note` slot, drawn under the submit button:

```ehtml
<SignUp {data} {links}>
  <p slot="note" class="hint">Next you enter your card at Stripe.</p>
</SignUp>
```

A form that is submitted twice before the server answers is sent once. A
person who signed up, went back in the browser and submits the sign-up form
again is already signed in with that email: `submitSignUp` makes no second
account and answers that the person is signed in.

`SignInData` has `email` and `password`, which fill the form when the page
opens. `load` returns both as `""`. An app sets them from a development-only
config value before it renders, so a local sign in is ready to submit.

## Forms

`signInWithPassword(form)`, `signUpWithPassword(form)`, `sendReset(form)` and
`chooseNewPassword(form)` are the `@rpc` functions the four forms call, and
they are exported, so an app's own page can call them. An app with a demo
sign-in card calls `signInWithPassword({ email, password })` from the card's
button. It runs every step of a sign in, the `afterPassword` hook included.

None of them sends the browser anywhere. `signInWithPassword`,
`signUpWithPassword` and `chooseNewPassword` return a `PasswordResult`,
`{ signedIn: boolean; challenge: string }`, and the page that called opens
one of its own links: `links.afterSignIn` when `signedIn` is true, and
`links.nextStep(challenge)` otherwise. An app's own page that calls one of
them does the same with `redirect()` from `@elements/app`:

```ts
const result = signInWithPassword({ email, password });

redirect(result.signedIn ? "/b" : `/account/two-factor?challenge=${result.challenge}`);
```
