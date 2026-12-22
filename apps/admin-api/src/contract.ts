// What the infrastructure must set up for the admin API. `infra` imports these
// names, so the two sides cannot drift.
export { TABLE_ENV } from "@gateway/storage";

/** The Cognito group whose members may call the admin API. */
export const ADMIN_GROUP = "admins";

export type * from "./responses.js";
