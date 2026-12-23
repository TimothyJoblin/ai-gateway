import type { Connection, ConnectionId } from "@gateway/core";
import type { UpstreamConfig } from "./providers.js";

/** How long a replaced key can go on being used. */
export const UPSTREAM_CACHE_MS = 60_000;

export type ConnectionUpstreamDeps = {
  readonly getConnection: (id: ConnectionId) => Promise<Connection | undefined>;
  readonly readKey: (id: ConnectionId) => Promise<string | undefined>;
  readonly now: () => Date;
};

/** Where to send a connection's calls. Only a complete answer is cached. */
export function createConnectionUpstream({
  getConnection,
  readKey,
  now,
}: ConnectionUpstreamDeps) {
  const cache = new Map<
    ConnectionId,
    { readonly upstream: UpstreamConfig; readonly until: number }
  >();

  return async (id: ConnectionId): Promise<UpstreamConfig | undefined> => {
    const started = now().getTime();
    const hit = cache.get(id);
    if (hit !== undefined && started < hit.until) return hit.upstream;

    const [connection, apiKey] = await Promise.all([
      getConnection(id),
      readKey(id),
    ]);
    if (connection === undefined || apiKey === undefined) return undefined;
    const upstream = { baseUrl: connection.baseUrl, apiKey };
    cache.set(id, { upstream, until: started + UPSTREAM_CACHE_MS });
    return upstream;
  };
}
