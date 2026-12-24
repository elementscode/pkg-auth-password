import { Request } from "@elements/app";

/**
 * The query string of the page's address, with its "?", or "" when the
 * address has none. The sign-in and sign-up pages return it as `data.query`,
 * and the app's page adds it to the links it passes, so a value an app
 * carries in the address, such as the plan a person chose, is in the
 * address of the page they switch to.
 *
 * @server
 */
export function pageQuery(req: Request): string {
  return new URL(req.url ?? "/", "http://localhost").search;
}

/** The name of the value the sign-up page's address carries the setup secret in. */
const SETUP = "setup";

/**
 * The `setup` value of the sign-up page's address, or "" when the address
 * has none.
 *
 * @server
 */
export function setupValue(req: Request): string {
  return new URL(req.url ?? "/", "http://localhost").searchParams.get(SETUP) ?? "";
}

/**
 * What pageQuery returns, with the `setup` value left out, so no link the
 * app's page makes from `data.query` carries the setup secret.
 *
 * @server
 */
export function pageQueryWithoutSetup(req: Request): string {
  const url = new URL(req.url ?? "/", "http://localhost");

  if (!url.searchParams.has(SETUP)) {
    return url.search;
  }

  url.searchParams.delete(SETUP);

  return url.search;
}
