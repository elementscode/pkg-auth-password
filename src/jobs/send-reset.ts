import { Job } from "@elements/app";
import { sendResetEmail } from "../resets";

export interface SendResetJobFields {
  /** The email typed into the forgot-password form, trimmed and lowercased. */
  email: string;
}

/**
 * Emails a reset link to an address, when it is an active user. The
 * forgot-password form schedules one job for every address it is given, so
 * the form answers in the same time whether or not the address is a user.
 * The lookup, the new link and the send all happen here, in the job worker.
 */
export class SendResetJob extends Job<SendResetJobFields> {
  run() {
    sendResetEmail(this.fields.email);
  }
}
