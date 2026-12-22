import { afterEach, describe, expect, it, vi } from "vitest";
import { createApi } from "../api.js";
import { createSession } from "../auth.js";
import { loadMyAccess } from "./load.js";

const config = {
  region: "ap-southeast-2",
  userPoolId: "pool",
  userPoolClientId: "client",
  adminApiUrl: "https://admin.example",
};
const api = createApi(
  config.adminApiUrl,
  createSession(config, () => {}),
);

const answer = (status: number, body: (path: string) => unknown) =>
  vi.stubGlobal(
    "fetch",
    async (url: string) =>
      new Response(JSON.stringify(body(new URL(url).pathname)), { status }),
  );

afterEach(() => vi.unstubAllGlobals());

describe("loadMyAccess", () => {
  it("joins my access with my apps", async () => {
    answer(200, (path) =>
      path === "/me"
        ? { person: { id: "ann" } }
        : { apps: [{ id: "bot" }], maxApps: 5 },
    );

    await expect(loadMyAccess(api)).resolves.toEqual({
      kind: "ready",
      me: { person: { id: "ann" } },
      apps: [{ id: "bot" }],
      maxApps: 5,
    });
  });

  it("keeps the user's id when no caller stands for them", async () => {
    answer(403, () => ({
      error: { code: "no_caller", message: "Ask an admin" },
      sub: "sub-new",
    }));

    await expect(loadMyAccess(api)).resolves.toEqual({
      kind: "no-caller",
      sub: "sub-new",
      message: "Ask an admin",
    });
  });

  it("fails on any other refusal", async () => {
    answer(403, () => ({ error: { code: "forbidden", message: "No" } }));

    await expect(loadMyAccess(api)).rejects.toThrow("No");
  });
});
