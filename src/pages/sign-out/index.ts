import { Request, Response, redirect } from "@elements/app";
import { signOut } from "@elements/auth";
import { authPasswordOptions } from "../../configure";

/**
 * Signs the current user out and sends the browser to the sign-in page. The
 * page has no template: the app's route calls `load` and returns nothing.
 */
export default function load(req: Request, res: Response): void {
  signOut();
  redirect(`${authPasswordOptions().path}/sign-in`);
}
