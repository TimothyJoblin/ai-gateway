import type { GatewayStore } from "@gateway/core";
import type { AdminReads, AdminWrites } from "@gateway/storage";

export type AdminApiStore = AdminReads &
  AdminWrites &
  Pick<GatewayStore, "getCaller" | "getAlias" | "getUsage">;

/** A sign-in user, as Cognito holds them. */
export type PoolUser = {
  readonly username: string;
  readonly sub: string;
  readonly email?: string;
};

export type AdminDeps = {
  readonly store: AdminApiStore;
  readonly listUsers: () => Promise<PoolUser[]>;
  readonly now: () => Date;
};
