import type { MyAppView } from "@gateway/admin-api/contract";
import { useMemo } from "react";
import type { Api } from "../api.js";
import { AliasStatusBadge } from "../components/alias-status-badge.js";
import { CallerStatusBadge, KindTile } from "../components/caller-kind.js";
import { Keys } from "../components/keys.js";
import { UsageBar } from "../components/usage-bar.js";

export function MyApps({
  api,
  apps,
  suspended,
}: {
  readonly api: Api;
  readonly apps: readonly MyAppView[];
  readonly suspended: boolean;
}) {
  return (
    <section className="my-apps" aria-labelledby="apps-title">
      <h2 id="apps-title">My apps</h2>
      {apps.length === 0 && (
        <p className="empty">
          No apps yet. An admin creates apps for you. An app has its own keys
          and its own usage, so a script or service does not spend yours.
        </p>
      )}
      {apps.map((app) => (
        <AppCard key={app.id} api={api} app={app} suspended={suspended} />
      ))}
    </section>
  );
}

function AppCard({
  api,
  app,
  suspended,
}: {
  readonly api: Api;
  readonly app: MyAppView;
  readonly suspended: boolean;
}) {
  const keys = useMemo(() => api.myAppKeys(app.id), [api, app.id]);
  const { usage } = app;
  return (
    <article className="card" aria-label={app.name}>
      <header className="app-head">
        <KindTile kind="app" />
        <div>
          <h3>{app.name}</h3>
          <p className="sub">
            <code>{app.id}</code>
          </p>
        </div>
        <CallerStatusBadge status={app.status} />
      </header>
      <ul className="app-grants">
        {app.grants.map((grant) => (
          <li key={grant.id}>
            <code>{grant.id}</code>
            {grant.status !== "active" && <AliasStatusBadge alias={grant} />}
          </li>
        ))}
      </ul>
      <UsageBar
        used={usage.input + usage.output}
        limit={usage.limit}
        resetAt={usage.resetAt}
      />
      <Keys
        source={keys}
        owner={app.name}
        blocked={
          suspended || app.status === "suspended"
            ? "No new keys while suspended."
            : undefined
        }
        empty="No keys. This app cannot call the gateway yet."
      />
    </article>
  );
}
