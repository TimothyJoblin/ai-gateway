import type { MeResponse } from "@gateway/admin-api/contract";
import { RefreshCw } from "lucide-react";
import { useCallback, useMemo } from "react";
import type { Api } from "../api.js";
import { AliasStatusBadge } from "../components/alias-status-badge.js";
import { ErrorNote } from "../components/dialog.js";
import { Keys } from "../components/keys.js";
import { PROVIDERS } from "../components/providers.js";
import { UsageBar } from "../components/usage-bar.js";
import { useLoad } from "../hooks.js";
import { formatTokens } from "../usage.js";
import { MyApps } from "./apps.js";
import { loadMyAccess } from "./load.js";
import { NoCaller } from "./no-caller.js";

/** What a signed-in person sees about themselves, admin or not. */
export function MePage({ api }: { readonly api: Api }) {
  const { data, error, reload } = useLoad(
    useCallback(() => loadMyAccess(api), [api]),
  );
  const keys = useMemo(() => api.myKeys(), [api]);

  if (data === undefined) {
    return (
      <>
        <ErrorNote message={error} />
        {error === undefined ? (
          <p className="loading">Loading your access…</p>
        ) : (
          <button type="button" className="button" onClick={reload}>
            Try again
          </button>
        )}
      </>
    );
  }
  if (data.kind === "no-caller") {
    return <NoCaller sub={data.sub} message={data.message} onRetry={reload} />;
  }

  const { me, apps, maxApps } = data;
  const { person, grants, usage } = me;
  const suspended = person.status === "suspended";

  return (
    <section className="me" aria-labelledby="me-title">
      <header className="page-head">
        <div>
          <h1 id="me-title">My access</h1>
          <p className="sub">{person.name}</p>
        </div>
        <button type="button" className="button button-quiet" onClick={reload}>
          <RefreshCw size={15} aria-hidden="true" />
          Refresh
        </button>
      </header>
      <ErrorNote message={error} />
      {suspended && (
        <p className="warning">
          Your access is suspended. The gateway refuses your keys. Ask an admin
          why.
        </p>
      )}

      <section className="card">
        <h2>My usage</h2>
        <UsageBar
          used={usage.input + usage.output}
          limit={usage.limit}
          resetAt={usage.resetAt}
        />
        <p className="hint">
          {formatTokens(usage.input)} input and {formatTokens(usage.output)}{" "}
          output tokens in <code>{usage.periodKey}</code>
        </p>
      </section>

      <Models grants={grants} />

      <div className="card">
        <Keys
          source={keys}
          owner={person.name}
          title="My keys"
          blocked={suspended ? "No new keys while suspended." : undefined}
          empty="No keys yet. Create one to call the gateway."
        />
      </div>

      <MyApps
        api={api}
        apps={apps}
        maxApps={maxApps}
        grants={grants}
        limit={usage.limit}
        suspended={suspended}
        reload={reload}
      />
    </section>
  );
}

function Models({ grants }: { readonly grants: MeResponse["grants"] }) {
  return (
    <section className="card">
      <h2>My models</h2>
      {grants.length === 0 ? (
        <p className="hint">
          You have no models yet. Ask an admin to give you access.
        </p>
      ) : (
        <ul className="my-models">
          {grants.map((grant) => (
            <li key={grant.id}>
              <code className="route-alias">{grant.id}</code>
              <span className="sub">
                {PROVIDERS[grant.provider].name}{" "}
                <code>{PROVIDERS[grant.provider].endpoint}</code>
              </span>
              <AliasStatusBadge alias={grant} />
              {grant.status === "deprecated" && (
                <p className="warning">
                  <code>{grant.id}</code> still works but will be retired. Plan
                  to move to another model.
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
