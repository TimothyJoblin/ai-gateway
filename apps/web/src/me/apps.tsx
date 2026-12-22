import type { GrantView, MyAppView } from "@gateway/admin-api/contract";
import type { Limit } from "@gateway/core";
import { Plus } from "lucide-react";
import { useMemo, useState } from "react";
import type { Api } from "../api.js";
import { AliasStatusBadge } from "../components/alias-status-badge.js";
import { CallerStatusBadge, KindTile } from "../components/caller-kind.js";
import { FormDialog } from "../components/dialog.js";
import { GrantFields } from "../components/fields.js";
import { Keys } from "../components/keys.js";
import { UsageBar } from "../components/usage-bar.js";
import { formatTokens } from "../usage.js";

export function MyApps({
  api,
  apps,
  maxApps,
  grants,
  limit,
  suspended,
  reload,
}: {
  readonly api: Api;
  readonly apps: readonly MyAppView[];
  readonly maxApps: number;
  readonly grants: readonly GrantView[];
  readonly limit: Limit | null;
  readonly suspended: boolean;
  readonly reload: () => Promise<void>;
}) {
  const [creating, setCreating] = useState(false);
  const usable = grants.filter((grant) => grant.status !== "retired");
  const blocked = suspended
    ? "You cannot create apps while your access is suspended."
    : apps.length >= maxApps
      ? `You have ${apps.length} apps, which is the most allowed. Ask an admin if you need more.`
      : usable.length === 0
        ? "You need access to a model before you can create an app."
        : undefined;

  return (
    <section className="my-apps" aria-labelledby="apps-title">
      <div className="section-head">
        <h2 id="apps-title">My apps</h2>
        <button
          type="button"
          className="button button-primary"
          disabled={blocked !== undefined}
          onClick={() => setCreating(true)}
        >
          <Plus size={16} aria-hidden="true" />
          New app
        </button>
      </div>
      {blocked !== undefined && <p className="hint">{blocked}</p>}
      {apps.length === 0 && (
        <p className="empty">
          No apps yet. An app has its own keys and its own usage, so a script or
          service does not spend yours.
        </p>
      )}
      {apps.map((app) => (
        <AppCard key={app.id} api={api} app={app} suspended={suspended} />
      ))}
      {creating && (
        <NewAppDialog
          api={api}
          grants={usable}
          limit={limit}
          reload={reload}
          onClose={() => setCreating(false)}
        />
      )}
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

function NewAppDialog({
  api,
  grants,
  limit,
  reload,
  onClose,
}: {
  readonly api: Api;
  readonly grants: readonly GrantView[];
  readonly limit: Limit | null;
  readonly reload: () => Promise<void>;
  readonly onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [chosen, setChosen] = useState<string[]>([]);
  return (
    <FormDialog
      title="New app"
      submit="Create app"
      ready={chosen.length > 0}
      onClose={onClose}
      onSubmit={async () => {
        await api.createMyApp({ name, grants: chosen });
        await reload();
      }}
    >
      <label className="field">
        Name
        <input
          required
          maxLength={200}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <fieldset className="group">
        <legend>Models it may use</legend>
        <GrantFields models={grants} value={chosen} onChange={setChosen} />
      </fieldset>
      <p className="hint">
        {limit === null
          ? "Like you, the app has no token limit."
          : `The app gets its own limit of ${formatTokens(limit.tokens)} tokens per ${limit.period}, the same as yours.`}{" "}
        You own it, and you cannot delete it yourself.
      </p>
    </FormDialog>
  );
}
