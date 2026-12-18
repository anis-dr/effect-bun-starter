import { AsyncLocalStorage } from "node:async_hooks";

import { Context, Effect } from "effect";

// Start calls loaders through promises. Keep their API spans in the
// initiating request, even when different visitors render concurrently.
export const requestContext = new AsyncLocalStorage<Context.Context<never>>();

export const runServerRequest = <A, E>(effect: Effect.Effect<A, E>) =>
  Effect.runPromiseWith(requestContext.getStore() ?? Context.empty())(effect);
