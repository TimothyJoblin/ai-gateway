import type { Caller, ModelAlias } from "@gateway/core";
import { X } from "lucide-react";
import { useMemo, useState } from "react";
import type { Api } from "../api.js";
import {
  CallerStatusBadge,
  KIND_LABEL,
  KindTile,
} from "../components/caller-kind.js";
import { ErrorNote } from "../components/dialog.js";
import {
  GrantFields,
  LimitFields,
  limitDraft,
  limitFromDraft,
} from "../components/fields.js";
import { Keys } from "../components/keys.js";
import { Usage } from "../components/usage.js";
import type { UsageState } from "../directory.js";
import { useAction } from "../hooks.js";
import { formatTokens } from "../usage.js";

type PanelProps = {
  readonly api: Api;
  readonly caller: Caller;
  readonly owner: string | undefined;
  readonly models: readonly ModelAlias[];
  readonly usage: UsageState;
  readonly reload: () => Promise<void>;
};

export function CallerPanel({
  api,
  caller,
  owner,
  models,
  usage,
  reload,
}: PanelProps) {
  const [limit, setLimit] = useState(() => limitDraft(caller.limit));
  const [grants, setGrants] = useState<readonly string[]>(caller.grants);
  const status = useAction();
  const limitSave = useAction();
  const grantSave = useAction();
  const keys = useMemo(() => api.callerKeys(caller.id), [api, caller.id]);

  const update = async (patch: Parameters<Api["updateCaller"]>[1]) => {
    await api.updateCaller(caller.id, patch);
    await reload();
  };

  const next = limitFromDraft(limit);
  const limitChanged =
    next?.tokens !== caller.limit?.tokens ||
    next?.period !== caller.limit?.period;
  const grantsChanged =
    grants.toSorted().join() !== caller.grants.toSorted().join();
  const suspended = caller.status === "suspended";

  return (
    <aside className="panel" aria-label={`Details of ${caller.name}`}>
      <header className="panel-head">
        <KindTile kind={caller.kind} size={44} />
        <div>
          <h2>{caller.name}</h2>
          <p className="sub">
            {KIND_LABEL[caller.kind]}
            {owner !== undefined && `, owned by ${owner}`}
          </p>
          <p className="sub">
            <code>{caller.id}</code>
          </p>
        </div>
        <a className="icon-button" href="#/callers" aria-label="Close details">
          <X size={18} aria-hidden="true" />
        </a>
      </header>

      <div className="panel-status">
        <CallerStatusBadge status={caller.status} />
        <button
          type="button"
          className="button"
          disabled={status.busy}
          onClick={() =>
            status.run(() =>
              update({ status: suspended ? "active" : "suspended" }),
            )
          }
        >
          {suspended ? "Reactivate" : "Suspend"}
        </button>
      </div>
      <ErrorNote message={status.error} />

      <section>
        <h3>Usage</h3>
        <Usage state={usage} />
        {typeof usage === "object" && (
          <p className="hint">
            {formatTokens(usage.input)} input and {formatTokens(usage.output)}{" "}
            output tokens in <code>{usage.periodKey}</code>
          </p>
        )}
      </section>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void limitSave.run(() => update({ limit: next }));
        }}
      >
        <h3>Limit</h3>
        <LimitFields value={limit} onChange={setLimit} />
        <ErrorNote message={limitSave.error} />
        {limitChanged && (
          <button
            type="submit"
            className="button button-primary"
            disabled={limitSave.busy}
          >
            Save limit
          </button>
        )}
      </form>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void grantSave.run(() => update({ grants: [...grants] }));
        }}
      >
        <h3>Model access</h3>
        <GrantFields models={models} value={grants} onChange={setGrants} />
        <ErrorNote message={grantSave.error} />
        {grantsChanged && (
          <button
            type="submit"
            className="button button-primary"
            disabled={grantSave.busy}
          >
            Save access
          </button>
        )}
      </form>

      <Keys
        source={keys}
        owner={caller.name}
        empty="No keys. This caller cannot call the gateway yet."
      />
    </aside>
  );
}
