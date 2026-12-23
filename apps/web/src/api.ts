import type {
  AliasPatchRequest,
  CallerPatchRequest,
  CallersResponse,
  ConnectionPatchRequest,
  ConnectionsResponse,
  CreatedKeyResponse,
  KeysResponse,
  KeyView,
  MeResponse,
  ModelsResponse,
  MoveResponse,
  MyAppsResponse,
  NewAliasRequest,
  NewCallerRequest,
  NewConnectionRequest,
  NoCallerResponse,
  UsageResponse,
  UsersResponse,
} from "@gateway/admin-api/contract";
import type { Caller, Connection, ModelAlias } from "@gateway/core";
import type { Session } from "./auth.js";

export class ApiError extends Error {
  override readonly name = "ApiError";
  readonly status: number;
  readonly code: string | undefined;
  /** The signed-in user's id, sent when no caller stands for them yet. */
  readonly sub: string | undefined;

  constructor(
    status: number,
    message: string,
    detail: { code?: string | undefined; sub?: string | undefined } = {},
  ) {
    super(message);
    this.status = status;
    this.code = detail.code;
    this.sub = detail.sub;
  }
}

/** The function's errors carry `error.message`. API Gateway's own do not. */
async function failure(response: Response): Promise<ApiError> {
  const body = (await response.json().catch(() => ({}))) as Partial<
    NoCallerResponse & { readonly message: string }
  >;
  return new ApiError(
    response.status,
    body.error?.message ??
      body.message ??
      `The admin API answered ${response.status}`,
    { code: body.error?.code, sub: body.sub },
  );
}

/** One caller's keys, however this user is allowed to reach them. */
export type KeySource = {
  readonly list: () => Promise<KeysResponse>;
  readonly create: () => Promise<CreatedKeyResponse>;
  readonly revoke: (prefix: string) => Promise<KeyView>;
};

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
  const connection = (id: string) => `/connections/${encodeURIComponent(id)}`;
  const keySource = (path: string): KeySource => ({
    list: () => request<KeysResponse>("GET", path),
    create: () => request<CreatedKeyResponse>("POST", path),
    revoke: (prefix) =>
      request<KeyView>("DELETE", `${path}/${encodeURIComponent(prefix)}`),
  });

  return {
    listCallers: () => request<CallersResponse>("GET", "/callers"),
    createCaller: (input: NewCallerRequest) =>
      request<Caller>("POST", "/callers", input),
    updateCaller: (id: string, patch: CallerPatchRequest) =>
      request<Caller>("PATCH", caller(id), patch),
    callerKeys: (id: string) => keySource(`${caller(id)}/keys`),
    getUsage: (id: string) =>
      request<UsageResponse>("GET", `${caller(id)}/usage`),
    listModels: () => request<ModelsResponse>("GET", "/models"),
    createModel: (input: NewAliasRequest) =>
      request<ModelAlias>("POST", "/models", input),
    updateModel: (id: string, patch: AliasPatchRequest) =>
      request<ModelAlias>("PATCH", model(id), patch),
    deleteModel: (id: string) => request<ModelAlias>("DELETE", model(id)),
    moveCallers: (from: string, to: string) =>
      request<MoveResponse>("POST", `${model(from)}/move`, { to }),
    listConnections: () => request<ConnectionsResponse>("GET", "/connections"),
    createConnection: (input: NewConnectionRequest) =>
      request<Connection>("POST", "/connections", input),
    replaceConnectionKey: (id: string, patch: ConnectionPatchRequest) =>
      request<Connection>("PATCH", connection(id), patch),
    removeConnection: (id: string) =>
      request<Connection>("DELETE", connection(id)),
    listUsers: () => request<UsersResponse>("GET", "/users"),
    me: () => request<MeResponse>("GET", "/me"),
    myKeys: () => keySource("/me/keys"),
    myApps: () => request<MyAppsResponse>("GET", "/me/apps"),
    myAppKeys: (id: string) =>
      keySource(`/me/apps/${encodeURIComponent(id)}/keys`),
  };
}

export type Api = ReturnType<typeof createApi>;
