import { Router } from "@elements/app";
import forgot from "./pages/forgot";
import reset from "./pages/reset";
import signIn from "./pages/sign-in";
import signOut from "./pages/sign-out";
import signUp from "./pages/sign-up";

/**
 * The package's pages. They are public. The app mounts the router at the
 * path it passed to configure:
 *
 *   app.route("/account/*", password.router);
 *
 * @server
 */
export const router: Router = new Router();

router.route("/sign-in", signIn);
router.route("/sign-up", signUp);
router.route("/forgot", forgot);
router.route("/reset/:token", reset);
router.route("/sign-out", signOut);
