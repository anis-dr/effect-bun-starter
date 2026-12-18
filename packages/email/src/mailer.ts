import { Context, type Effect, Schema } from "effect";

import type { RenderedEmail } from "./rendered-email.js";

export class MailError extends Schema.TaggedError<MailError>()("MailError", {
  cause: Schema.Defect(),
}) {}

/**
 * Sends every email the app sends. Render one with its `render…Email` function, then
 * hand it here with its recipient; new emails add a template and a render
 * function, never a second way to send.
 */
export class Mailer extends Context.Service<
  Mailer,
  {
    readonly send: (
      to: string,
      email: RenderedEmail
    ) => Effect.Effect<void, MailError>;
  }
>()("@effect-bun-starter/email/Mailer") {}
