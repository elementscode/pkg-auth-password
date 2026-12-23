import { Job } from "@elements/app";
import { deliverReset } from "../resets";

export interface SendResetJobFields {
  /** The email typed into the forgot-password form, trimmed and lowercased. */
  email: string;
}

/**
 * Makes a reset link for an address, when it is an active user, and calls
 * the app's `onResetRequested` hook, which sends the email. The
 * forgot-password form schedules one job for every address it is given, so
 * the form answers in the same time whether or not the address is a user.
 * The lookup, the new link and the send all happen here, in the job worker.
 */
export class SendResetJob extends Job<SendResetJobFields> {
  run() {
    deliverReset(this.fields.email);
  }
}
