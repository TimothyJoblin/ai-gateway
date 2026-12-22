import type { GatewayStore } from "@gateway/core";
import type { AdminReads, AdminWrites } from "@gateway/storage";

export type AdminApiStore = AdminReads &
  AdminWrites &
  Pick<GatewayStore, "getCaller" | "getAlias" | "getUsage">;

export type AdminDeps = {
  readonly store: AdminApiStore;
  readonly now: () => Date;
};
