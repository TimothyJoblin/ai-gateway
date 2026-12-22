import type {
  AliasPatchRequest,
  CallerPatchRequest,
  CallersResponse,
  CreatedKeyResponse,
  ErrorResponse,
  KeysResponse,
  KeyView,
  ModelsResponse,
  MoveResponse,
  NewAliasRequest,
  NewCallerRequest,
  UsageResponse,
} from "@gateway/admin-api/contract";
import type { Caller, ModelAlias } from "@gateway/core";
import type { Session } from "./auth.js";

export class ApiError extends Error {
  override readonly name = "ApiError";
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** The function's errors carry `error.message`. API Gateway's own do not. */
async function failure(response: Response): Promise<ApiError> {
  const body = (await response.json().catch(() => ({}))) as Partial<
    ErrorResponse & { readonly message: string }
  >;
  return new ApiError(
    response.status,
    body.error?.message ??
      body.message ??
      `The admin API answered ${response.status}`,
  );
}

export function createApi(baseUrl: string, session: Session) {
  const base = baseUrl.replace(/\/$/, "");

  async function request<T>(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<T> {
    const send = () =>
      fetch(`${base}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${session.idToken() ?? ""}`,
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });

    let response = await send();
    if (response.status === 401) {
      if (await session.refresh()) response = await send();
      if (response.status === 401) session.signOut();
    }
    if (!response.ok) throw await failure(response);
    // Our own API, typed by the contract its handlers are checked against.
    return (await response.json()) as T;
  }

  const caller = (id: string) => `/callers/${encodeURIComponent(id)}`;
  const model = (id: string) => `/models/${encodeURIComponent(id)}`;

  return {
    listCallers: () => request<CallersResponse>("GET", "/callers"),
    createCaller: (input: NewCallerRequest) =>
      request<Caller>("POST", "/callers", input),
    updateCaller: (id: string, patch: CallerPatchRequest) =>
      request<Caller>("PATCH", caller(id), patch),
    listKeys: (id: string) =>
      request<KeysResponse>("GET", `${caller(id)}/keys`),
    createKey: (id: string) =>
      request<CreatedKeyResponse>("POST", `${caller(id)}/keys`),
    revokeKey: (id: string, prefix: string) =>
      request<KeyView>(
        "DELETE",
        `${caller(id)}/keys/${encodeURIComponent(prefix)}`,
      ),
    getUsage: (id: string) =>
      request<UsageResponse>("GET", `${caller(id)}/usage`),
    listModels: () => request<ModelsResponse>("GET", "/models"),
    createModel: (input: NewAliasRequest) =>
      request<ModelAlias>("POST", "/models", input),
    updateModel: (id: string, patch: AliasPatchRequest) =>
      request<ModelAlias>("PATCH", model(id), patch),
    moveCallers: (from: string, to: string) =>
      request<MoveResponse>("POST", `${model(from)}/move`, { to }),
  };
}

export type Api = ReturnType<typeof createApi>;
