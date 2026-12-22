import { Request, Response } from "@elements/app";
import { signUpPage } from "../../pages";
import html from "./template";

export default function route(req: Request, res: Response) {
  return new html(signUpPage(req));
}
