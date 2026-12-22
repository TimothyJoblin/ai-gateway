import type { MeResponse, MyAppsResponse } from "@gateway/admin-api/contract";
import { type Api, ApiError } from "../api.js";

export type MyAccess =
  /** Signed in, but no admin has added them yet. */
  | {
      readonly kind: "no-caller";
      readonly sub: string;
      readonly message: string;
    }
  | ({ readonly kind: "ready"; readonly me: MeResponse } & MyAppsResponse);

export async function loadMyAccess(api: Api): Promise<MyAccess> {
  try {
    const [me, apps] = await Promise.all([api.me(), api.myApps()]);
    return { kind: "ready", me, ...apps };
  } catch (error) {
    if (
      error instanceof ApiError &&
      error.code === "no_caller" &&
      error.sub !== undefined
    ) {
      return { kind: "no-caller", sub: error.sub, message: error.message };
    }
    throw error;
  }
}
