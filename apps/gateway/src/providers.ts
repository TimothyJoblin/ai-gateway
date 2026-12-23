import type { Provider } from "@gateway/core";

export type ErrorType =
  | "authentication_error"
  | "permission_error"
  | "not_found_error"
  | "invalid_request_error"
  | "rate_limit_error"
  | "api_error";

export type JsonObject = Readonly<Record<string, unknown>>;

export type ProviderSpec = {
  /** The route this gateway serves. */
  readonly path: string;
  /** Added to the upstream base URL, which follows the provider SDK's habit. */
  readonly upstreamPath: string;
  readonly authHeaders: (key: string) => Readonly<Record<string, string>>;
  readonly forwardedHeaders: readonly string[];
  readonly errorBody: (
    type: ErrorType,
    message: string,
    code: string,
  ) => unknown;
  readonly prepareBody: (body: JsonObject) => JsonObject;
};

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function withUsageInStream(body: JsonObject): JsonObject {
  if (body.stream !== true) return body;
  const options = isObject(body.stream_options) ? body.stream_options : {};
  return { ...body, stream_options: { ...options, include_usage: true } };
}

export const providerSpecs: Readonly<Record<Provider, ProviderSpec>> = {
  anthropic: {
    path: "/v1/messages",
    upstreamPath: "/v1/messages",
    authHeaders: (key) => ({ "x-api-key": key }),
    forwardedHeaders: ["anthropic-version", "anthropic-beta"],
    errorBody: (type, message) => ({ type: "error", error: { type, message } }),
    prepareBody: (body) => body,
  },
  openai: {
    path: "/v1/chat/completions",
    upstreamPath: "/chat/completions",
    authHeaders: (key) => ({ authorization: `Bearer ${key}` }),
    forwardedHeaders: [],
    errorBody: (type, message, code) => ({ error: { message, type, code } }),
    prepareBody: withUsageInStream,
  },
};

export const providers: readonly Provider[] = ["anthropic", "openai"];

export function gatewayPath(provider: Provider): string {
  return `/${provider}${providerSpecs[provider].path}`;
}

export type UpstreamConfig = {
  readonly baseUrl: string;
  readonly apiKey: string;
};

export type ProviderConfig = Readonly<
  Partial<Record<Provider, UpstreamConfig>>
>;

type Env = Readonly<Record<string, string | undefined>>;

function required(env: Env, name: string): string {
  const value = env[name];
  if (value === undefined || value === "") {
    throw new Error(`missing environment variable ${name}`);
  }
  return value;
}

export function fromEnv(env: Env): ProviderConfig {
  return {
    anthropic: {
      baseUrl: required(env, "ANTHROPIC_BASE_URL"),
      apiKey: required(env, "ANTHROPIC_API_KEY"),
    },
    openai: {
      baseUrl: required(env, "OPENAI_BASE_URL"),
      apiKey: required(env, "OPENAI_API_KEY"),
    },
  };
}
