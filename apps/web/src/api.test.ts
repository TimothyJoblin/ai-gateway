import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApi } from "./api.js";
import { createSession, signIn } from "./auth.js";

const config = {
  region: "ap-southeast-2",
  userPoolId: "pool",
  userPoolClientId: "client",
  adminApiUrl: "https://admin.example",
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status });

/** A fake admin API that takes one ID token, and a fake Cognito. */
function fakeAws({ accepts = "new", refreshWorks = true } = {}) {
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url.startsWith("https://cognito-idp.")) {
      calls.push("refresh");
      return refreshWorks
        ? json(200, { AuthenticationResult: { IdToken: "new" } })
        : json(400, { __type: "NotAuthorizedException", message: "expired" });
    }
    calls.push("api");
    const { authorization } = init.headers as Record<string, string>;
    return authorization === `Bearer ${accepts}`
      ? json(200, { callers: [] })
      : json(401, { message: "Unauthorized" });
  });
  return calls;
}

function signedInApi() {
  const changes: boolean[] = [];
  const session = createSession(config, (value) => changes.push(value));
  session.signedIn({ idToken: "old", refreshToken: "refresh" });
  return { api: createApi(config.adminApiUrl, session), session, changes };
}

beforeEach(() => sessionStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe("an expired ID token", () => {
  it("is refreshed once for requests that fail together", async () => {
    const calls = fakeAws();
    const { api, session } = signedInApi();

    await Promise.all([api.listCallers(), api.listCallers()]);

    expect(calls.filter((call) => call === "refresh")).toHaveLength(1);
    expect(session.idToken()).toBe("new");
  });

  it("signs out when the refresh token is refused", async () => {
    fakeAws({ refreshWorks: false });
    const { api, session, changes } = signedInApi();

    await expect(api.listCallers()).rejects.toThrow("Unauthorized");

    expect(session.idToken()).toBeUndefined();
    expect(changes.at(-1)).toBe(false);
  });

  it("signs out, without looping, when the new token is refused too", async () => {
    const calls = fakeAws({ accepts: "none" });
    const { api, session } = signedInApi();

    await expect(api.listCallers()).rejects.toThrow("Unauthorized");

    expect(calls).toEqual(["api", "refresh", "api"]);
    expect(session.idToken()).toBeUndefined();
  });
});

it("shows the message the admin API sent", async () => {
  vi.stubGlobal("fetch", async () =>
    json(409, {
      error: { code: "alias_exists", message: "claude-x already exists" },
    }),
  );
  const { api, session } = signedInApi();

  await expect(api.listModels()).rejects.toThrow("claude-x already exists");
  expect(session.idToken()).toBe("old");
});

it("asks for a new password when Cognito does", async () => {
  vi.stubGlobal("fetch", async () =>
    json(200, { ChallengeName: "NEW_PASSWORD_REQUIRED", Session: "s1" }),
  );

  await expect(signIn(config, "ann", "temporary")).resolves.toEqual({
    kind: "new-password",
    username: "ann",
    session: "s1",
  });
});
