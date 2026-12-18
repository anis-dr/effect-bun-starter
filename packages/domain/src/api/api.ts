import { HttpApi, HttpApiMiddleware } from "effect/http-api";

import * as AccountAvatarContract from "./account-avatar-contract.js";
import * as AdminAdminsContract from "./admin-admins-contract.js";
import * as AdminSessionContract from "./admin-session-contract.js";
import * as AdminStoresContract from "./admin-stores-contract.js";
import * as StoresContract from "./stores-contract.js";
import * as SystemContract from "./system-contract.js";

export class RequestOperation extends HttpApiMiddleware.Service<RequestOperation>()(
  "@effect-bun-starter/domain/RequestOperation"
) {}

// Last middleware wraps authentication, decoding and the handler.
export class Api extends HttpApi.make("Api")
  .add(SystemContract.Group)
  .add(StoresContract.Group)
  .add(AdminStoresContract.Group)
  .add(AdminSessionContract.Group)
  .add(AdminAdminsContract.Group)
  .add(AccountAvatarContract.Group)
  .middleware(RequestOperation) {}
