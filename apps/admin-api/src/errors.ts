import {
  MAX_APPS_PER_PERSON,
  type MoveError,
  type SelfAppError,
  type TransitionError,
} from "@gateway/core";
import type { ErrorResponse } from "./responses.js";

export class ApiError extends Error {
  override readonly name = "ApiError";
  readonly status: 400 | 403 | 404 | 409;
  readonly code: string;

  constructor(status: ApiError["status"], code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function errorBody(code: string, message: string): ErrorResponse {
  return { error: { code, message } };
}

export function notFound(what: string): ApiError {
  return new ApiError(404, "not_found", `${what} not found`);
}

export function invalidRequest(message: string): ApiError {
  return new ApiError(400, "invalid_request", message);
}

type Rejection = readonly [status: ApiError["status"], message: string];

const TRANSITION: Readonly<Record<TransitionError, Rejection>> = {
  already_retired: [409, "A retired model alias cannot change"],
  not_deprecated: [409, "Deprecate the model alias before retiring it"],
  unknown_replacement: [400, "replacedBy names no model alias"],
  self_replacement: [400, "A model alias cannot replace itself"],
  retired_replacement: [400, "replacedBy names a retired model alias"],
  provider_mismatch: [400, "replacedBy must have the same provider"],
};

const MOVE: Readonly<Record<MoveError, Rejection>> = {
  unknown_from: [404, "Model alias not found"],
  unknown_to: [400, "`to` names no model alias"],
  same_alias: [400, "`to` must be a different model alias"],
  retired_target: [400, "`to` names a retired model alias"],
  provider_mismatch: [400, "Both model aliases must have the same provider"],
};

const SELF_APP: Readonly<Record<SelfAppError, Rejection>> = {
  owner_suspended: [409, "Your access is suspended"],
  too_many_apps: [
    409,
    `You already have ${MAX_APPS_PER_PERSON} apps, which is the most allowed`,
  ],
  grant_not_held: [400, "An app can only use models that you can use"],
  grant_retired: [400, "A retired model alias cannot be granted"],
};

export function selfAppRejected(reason: SelfAppError): ApiError {
  const [status, message] = SELF_APP[reason];
  return new ApiError(status, reason, message);
}

export function transitionRejected(reason: TransitionError): ApiError {
  const [status, message] = TRANSITION[reason];
  return new ApiError(status, reason, message);
}

export function moveRejected(reason: MoveError): ApiError {
  const [status, message] = MOVE[reason];
  return new ApiError(status, reason, message);
}
