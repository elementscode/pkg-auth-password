import { Request, Response } from "@elements/app";
import { signOutPage } from "../../pages";

export default function route(req: Request, res: Response) {
  signOutPage(req);
}
