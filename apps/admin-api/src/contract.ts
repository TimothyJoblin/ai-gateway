// What the infrastructure must set up for the admin API. `infra` imports these
// names, so the two sides cannot drift.
export { CONNECTION_KEY_PREFIX_ENV, TABLE_ENV } from "@gateway/storage";

/** Environment variable naming the user pool whose users admins can list. */
export const USER_POOL_ENV = "USER_POOL_ID";

/** The Cognito group whose members may call the admin API. */
export const ADMIN_GROUP = "admins";

export type * from "./responses.js";
