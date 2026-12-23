import type { DenyReason, Provider } from "@gateway/core";
import { type ErrorType, gatewayPath, providerSpecs } from "./providers.js";

export type GatewayError = {
  readonly status: 400 | 401 | 403 | 404 | 429 | 502 | 503;
  readonly type: ErrorType;
  readonly code: string;
  readonly message: string;
  readonly headers?: Readonly<Record<string, string>>;
};

export const DENY_STATUS: Readonly<
  Record<DenyReason, { status: GatewayError["status"]; type: ErrorType }>
> = {
  bad_key: { status: 401, type: "authentication_error" },
  revoked_key: { status: 401, type: "authentication_error" },
  suspended: { status: 403, type: "permission_error" },
  no_grant: { status: 403, type: "permission_error" },
  unknown_model: { status: 404, type: "not_found_error" },
  retired: { status: 404, type: "not_found_error" },
  wrong_endpoint: { status: 400, type: "invalid_request_error" },
  over_limit: { status: 429, type: "rate_limit_error" },
};

export function errorResponse(
  provider: Provider,
  error: GatewayError,
): Response {
  const body = providerSpecs[provider].errorBody(
    error.type,
    error.message,
    error.code,
  );
  return new Response(JSON.stringify(body), {
    status: error.status,
    headers: { "content-type": "application/json", ...error.headers },
  });
}

export function badRequest(message: string): GatewayError {
  return {
    status: 400,
    type: "invalid_request_error",
    code: "invalid_request",
    message,
  };
}

export function upstreamUnavailable(): GatewayError {
  return {
    status: 502,
    type: "api_error",
    code: "upstream_unavailable",
    message: "The upstream provider could not be reached",
  };
}

export function providerNotConfigured(provider: Provider): GatewayError {
  return {
    status: 503,
    type: "api_error",
    code: "provider_not_configured",
    message: `The ${provider} provider is not configured on this gateway`,
  };
}

export function connectionUnavailable(): GatewayError {
  return {
    status: 503,
    type: "api_error",
    code: "provider_not_configured",
    message:
      "The upstream key for this model is missing. Ask an admin to check it on the Models page",
  };
}

export type DenyContext = {
  readonly model: string;
  readonly aliasProvider: Provider | undefined;
  readonly replacedBy: string | undefined;
  readonly retryAfterSeconds: number | undefined;
};

function denyMessage(reason: DenyReason, ctx: DenyContext): string {
  switch (reason) {
    case "bad_key":
      return "Invalid gateway key";
    case "revoked_key":
      return "This gateway key has been revoked";
    case "suspended":
      return "This caller is suspended";
    case "no_grant":
      return `This caller has no access to model ${ctx.model}`;
    case "unknown_model":
      return `Unknown model ${ctx.model}`;
    case "retired":
      return ctx.replacedBy === undefined
        ? `Model ${ctx.model} is retired`
        : `Model ${ctx.model} is retired, use ${ctx.replacedBy}`;
    case "wrong_endpoint":
      return ctx.aliasProvider === undefined
        ? `Model ${ctx.model} is not served on this endpoint`
        : `Model ${ctx.model} is served on ${gatewayPath(ctx.aliasProvider)}`;
    case "over_limit":
      return "Token limit reached for this period";
    default: {
      const _exhaustive: never = reason;
      return _exhaustive;
    }
  }
}

export function denyError(reason: DenyReason, ctx: DenyContext): GatewayError {
  const { status, type } = DENY_STATUS[reason];
  return {
    status,
    type,
    code: reason,
    message: denyMessage(reason, ctx),
    ...(ctx.retryAfterSeconds === undefined
      ? {}
      : { headers: { "retry-after": String(ctx.retryAfterSeconds) } }),
  };
}
