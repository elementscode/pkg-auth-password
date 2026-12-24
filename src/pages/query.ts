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
