import type { ConnectionId, GatewayStore } from "@gateway/core";
import type {
  AdminReads,
  AdminWrites,
  ConnectionStore,
} from "@gateway/storage";

export type AdminApiStore = AdminReads &
  AdminWrites &
  ConnectionStore &
  Pick<GatewayStore, "getCaller" | "getAlias" | "getUsage">;

/** Where upstream keys are written. The admin API cannot read them back. */
export type ConnectionKeys = {
  readonly put: (id: ConnectionId, key: string) => Promise<void>;
  /** Succeeds when there is no such key. */
  readonly delete: (id: ConnectionId) => Promise<void>;
};

/** A sign-in user, as Cognito holds them. */
export type PoolUser = {
  readonly username: string;
  readonly sub: string;
  readonly email?: string;
};

export type AdminDeps = {
  readonly store: AdminApiStore;
  readonly connectionKeys: ConnectionKeys;
  readonly listUsers: () => Promise<PoolUser[]>;
  readonly now: () => Date;
};
