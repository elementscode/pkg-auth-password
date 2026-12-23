import { Request } from "@elements/app";

/**
 * The query string of the page's address, with its "?", or "" when the
 * address has none. The sign-in and sign-up pages add it to their links to
 * each other, so a value an app carries in the address, such as the plan a
 * person chose, is in the address of the page they switch to.
 *
 * @server
 */
export function pageQuery(req: Request): string {
  return new URL(req.url ?? "/", "http://localhost").search;
}
