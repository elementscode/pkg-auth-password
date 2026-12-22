# @elements/password

Sign in with an email and a password, sign up, and a reset link by email,
for the users of `@elements/identity`. Identity is a peer dependency.

## Tables

Schema `password`.

- `password.passwords`: `userId` (references `identity.users`), `hash`,
  `createdAt`, `updatedAt`.
- `password.resets`: `id`, `userId`, `tokenHash`, `expiresAt`, `usedAt`.
- `password.attempts`: `email`, `failedCount`, `lastFailedAt`, `lockedUntil`.

A password is hashed with Node's `crypto.scrypt` (N 32768, r 8, p 1) and a
random 16 byte salt for each password, and compared in constant time. The
minimum length is 10. A reset token is 32 random bytes, and the table keeps
its SHA-256. No password or token is written to a log by the package. With
`email.live` false, Elements writes the reset email, link included, to the
development log.

5 wrong passwords in a row for one email lock that email for 15 minutes.
While it is locked every password is refused, the right one included. The
count is kept per email as typed, whether or not the email is a user.

## configure

```ts
configure(opts?: PasswordOptions, hooks?: PasswordHooks): void
```

| Option | Type | Default | Meaning |
|---|---|---|---|
| `path` | `string` | `"/account"` | The path the app mounts the router at. |
| `signUp` | `"open" \| "closed"` | `"closed"` | `"open"`: anyone can create an account. `"closed"`: sign-up works only while no user exists, so the first person creates the owner account. Another value throws. |
| `firstUserRoles` | `string[]` | `[]` | The roles of the first user who signs up. |
| `afterSignIn` | `string` | `"/"` | Where the browser goes after sign in. |
| `resetExpiresMinutes` | `number` | `60` | How long a reset link works. |
| `appUrl` | `string` | `""` | The base URL of the link in the reset email. When empty, the email build uses the app's URL for the active environment. |

| Hook | Type | Meaning |
|---|---|---|
| `afterPassword` | `(user: User) => string \| undefined \| Promise<string \| undefined>` | Called after a correct password, before anyone is signed in. When it returns a URL, the package does not sign the user in and redirects to that URL. When it returns nothing, the package calls `identity.signIn(user.id)` and redirects to `afterSignIn`. |
| `onSignUp` | `(user: User) => unknown` | Called after an account is created, in the same `db.tx()`. A throw removes the account. |

A hook may query the database. The package awaits each hook.

## Functions

All have the `@server` build tag. Import them from `@elements/password`.

| Function | Result |
|---|---|
| `setPassword(userId, password): void` | Sets or replaces a user's password. Throws a `ValidationError` under 10 characters. |
| `verifyPassword(email, password): User \| undefined` | The user, when the password is theirs. Undefined for a wrong email or password, a disabled user, or a locked email. Counts a wrong password. Signs nobody in. |
| `isLocked(email): boolean` | True while the email is locked. |
| `signUp({ email, name, password }): User` | Creates a user with a password. Throws `ForbiddenError` when sign-up is closed and a user exists. Signs nobody in. |
| `canSignUp(): boolean` | True when `signUp` takes a new account. |
| `requestReset(email): void` | Emails a reset link when the email is an active user. Returns nothing and throws nothing either way. |
| `resetIsValid(token): boolean` | True while a reset token can be used. |
| `resetPassword(token, password): User` | Sets the new password. A token works once. Clears the lock and ends every session of the user. Signs nobody in. The reset form then continues as a sign in does: it signs the person in on that device, or sends them to the second step when `afterPassword` returns a URL. |
| `submitSignIn(form): string` | What the sign-in form does. Returns the URL the browser goes to next. |
| `submitSignUp(form): string` | What the sign-up form does. Returns the URL the browser goes to next. |
| `submitForgot(form): void` | What the forgot form does. |

The reset email is the template `@elements/password/templates/reset-email`,
with the attributes `name`, `url` and `minutes`.

## Pages and templates

Every page is public and calls no `authorize`.

| Route | View | Page function |
|---|---|---|
| `<path>/sign-in` | `SignInView` from `@elements/password/templates/sign-in-view` | `signInPage(req)` |
| `<path>/sign-up` | `SignUpView` from `@elements/password/templates/sign-up-view` | `signUpPage(req)` |
| `<path>/forgot` | `ForgotView` from `@elements/password/templates/forgot-view` | `forgotPage(req)` |
| `<path>/reset/:token` | `ResetView` from `@elements/password/templates/reset-view` | `resetPage(req)` |
| `<path>/sign-out` | none | `signOutPage(req)` signs out and redirects to `<path>/sign-in` |

Each form shows a message under the field it belongs to. `signInPage` and
`signUpPage` redirect a signed-in user to `afterSignIn`.

## index.ts

The `configure` call goes in the app's `setup/packages.ts`, which every process runs: the web server, the job
worker and tests. The routes go in `index.ts`.

```ts
import * as password from "@elements/password";
import { router as passwordRouter } from "@elements/password/router";

password.configure(config.password, {
  afterPassword: (user) => twoFactor.challenge(user),
});

app.route("/account/users/*", identityRouter);
app.route("/account/two-factor/*", twoFactorRouter);
app.route("/account/*", passwordRouter);
```

A mounted router answers every address under its mount, so
`"/account/*"` goes after the narrower mounts. Without
`@elements/two-factor`, leave `afterPassword` out.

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
  afterSignIn: "/",
},
```

The options have precise types. A value from `config.jsoc` is typed as a
plain string, so the app casts at the call, and `configure` checks the value
when the app starts:

```ts
import type { PasswordOptions } from "@elements/password";

password.configure(config.password as PasswordOptions, { ... });
```

`SignInView` also takes `email` and `password`, which fill the form when the
page opens. An app passes them from a development-only config value so a
local sign in is ready to submit, and leaves them out in production.

## The forms' rpc functions

`signInWithPassword(form)`, `signUpWithPassword(form)`, `sendReset(form)` and
`chooseNewPassword(form)` are the `@rpc` functions the four forms call, and
they are exported, so an app's own page can call them. An app with a demo
sign-in card calls `signInWithPassword({ email, password })` from the card's
button. It runs every step of a sign in, the `afterPassword` hook included.
