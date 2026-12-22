// Self-service for staff. Who is asking comes from the token, never from the
// request, and every caller a handler touches comes out of `findOwned`.
import {
  type AliasId,
  type App,
  type Caller,
  MAX_APPS_PER_PERSON,
  type ModelAlias,
  newCallerId,
  newOwnedApp,
  type Person,
} from "@gateway/core";
import { Hono } from "hono";
import { signedInSub } from "./auth.js";
import { ApiError, errorBody, notFound, selfAppRejected } from "./errors.js";
import { createKey, listKeys, revokeKey } from "./keys.js";
import { parseBody } from "./request.js";
import type {
  GrantView,
  MeResponse,
  MyAppsResponse,
  MyAppView,
  NoCallerResponse,
} from "./responses.js";
import { newOwnApp } from "./schemas.js";
import type { AdminDeps } from "./store.js";
import { usageOf } from "./usage.js";

/**
 * The one rule of self-service: a person may reach their own caller and the
 * apps they own, and nothing else.
 */
export function findOwned(
  person: Person,
  callers: readonly Caller[],
  targetId: string,
): Caller | undefined {
  const target = callers.find((caller) => caller.id === targetId);
  if (target === undefined) return undefined;
  const owned =
    target.id === person.id ||
    (target.kind === "app" && target.ownerId === person.id);
  return owned ? target : undefined;
}

function grantViews(
  grants: readonly AliasId[],
  aliases: readonly ModelAlias[],
): GrantView[] {
  return grants.flatMap((grant) => {
    const alias = aliases.find((a) => a.id === grant);
    if (alias === undefined) return [];
    const { upstreamModel: _hidden, ...view } = alias;
    return [view];
  });
}

type Env = {
  Variables: { person: Person; callers: readonly Caller[] };
};

export function meRoutes(deps: AdminDeps): Hono<Env> {
  const { store } = deps;
  const routes = new Hono<Env>();

  routes.use(async (c, next) => {
    const sub = signedInSub(c);
    const callers = (await store.listCallers()).sort((a, b) =>
      a.id.localeCompare(b.id),
    );
    const person = callers.find(
      (caller): caller is Person =>
        caller.kind === "person" && caller.cognitoSub === sub,
    );
    if (person === undefined) {
      return c.json(
        {
          ...errorBody(
            "no_caller",
            "You have no gateway access yet. Ask an admin to add you, and send them your user ID.",
          ),
          sub,
        } satisfies NoCallerResponse,
        403,
      );
    }
    c.set("person", person);
    c.set("callers", callers);
    return next();
  });

  /** 404 for someone else's caller too, so their ids do not leak. */
  const ownedApp = (person: Person, callers: readonly Caller[], id: string) => {
    const target = findOwned(person, callers, id);
    if (target?.kind !== "app") throw notFound("App");
    return target;
  };

  const requireActive = (...callers: readonly Caller[]) => {
    if (callers.some((caller) => caller.status === "suspended")) {
      throw new ApiError(
        409,
        "suspended",
        "A suspended caller cannot get a new key",
      );
    }
  };

  const appView = async (
    app: App,
    aliases: readonly ModelAlias[],
  ): Promise<MyAppView> => ({
    id: app.id,
    name: app.name,
    status: app.status,
    grants: grantViews(app.grants, aliases),
    usage: await usageOf(deps, app),
  });

  routes.get("/", async (c) => {
    const person = c.var.person;
    const [aliases, usage] = await Promise.all([
      store.listAliases(),
      usageOf(deps, person),
    ]);
    const { id, name, status } = person;
    return c.json({
      person: { id, name, status },
      grants: grantViews(person.grants, aliases),
      usage,
    } satisfies MeResponse);
  });

  routes.get("/keys", (c) => listKeys(c, deps, c.var.person));

  routes.post("/keys", (c) => {
    requireActive(c.var.person);
    return createKey(c, deps, c.var.person);
  });

  routes.delete("/keys/:prefix", (c) =>
    revokeKey(c, deps, c.var.person, c.req.param("prefix")),
  );

  routes.get("/apps", async (c) => {
    const { person, callers } = c.var;
    const aliases = await store.listAliases();
    const mine = callers
      .filter((caller): caller is App => caller.kind === "app")
      .filter((app) => findOwned(person, callers, app.id) !== undefined)
      .sort((a, b) => a.name.localeCompare(b.name));
    // One at a time. A person has few apps, and Lambda concurrency is scarce.
    const apps: MyAppView[] = [];
    for (const app of mine) apps.push(await appView(app, aliases));
    return c.json({
      apps,
      maxApps: MAX_APPS_PER_PERSON,
    } satisfies MyAppsResponse);
  });

  routes.post("/apps", async (c) => {
    const { person, callers } = c.var;
    const { name, grants } = await parseBody(c, newOwnApp);
    const aliases = await store.listAliases();
    const result = newOwnedApp(person, {
      id: newCallerId(name),
      name,
      grants,
      aliases,
      ownedApps: callers.filter(
        (caller) => caller.kind === "app" && caller.ownerId === person.id,
      ).length,
    });
    if (!result.ok) throw selfAppRejected(result.error);
    await store.putCaller(result.value);
    return c.json(await appView(result.value, aliases), 201);
  });

  routes.get("/apps/:id/keys", (c) => {
    const { person, callers } = c.var;
    return listKeys(c, deps, ownedApp(person, callers, c.req.param("id")));
  });

  routes.post("/apps/:id/keys", (c) => {
    const { person, callers } = c.var;
    const app = ownedApp(person, callers, c.req.param("id"));
    requireActive(person, app);
    return createKey(c, deps, app);
  });

  routes.delete("/apps/:id/keys/:prefix", (c) => {
    const { person, callers } = c.var;
    const app = ownedApp(person, callers, c.req.param("id"));
    return revokeKey(c, deps, app, c.req.param("prefix"));
  });

  return routes;
}
