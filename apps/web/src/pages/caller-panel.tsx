import type { KeyView } from "@gateway/admin-api/contract";
import type { Caller, ModelAlias } from "@gateway/core";
import { Check, Copy, KeyRound, X } from "lucide-react";
import { useCallback, useState } from "react";
import type { Api } from "../api.js";
import {
  CallerStatusBadge,
  KIND_LABEL,
  KindTile,
} from "../components/caller-kind.js";
import { Dialog, ErrorNote, FormDialog } from "../components/dialog.js";
import {
  GrantFields,
  LimitFields,
  limitDraft,
  limitFromDraft,
} from "../components/fields.js";
import { Usage } from "../components/usage.js";
import type { UsageState } from "../directory.js";
import { useAction, useLoad } from "../hooks.js";
import { formatDate, formatTokens } from "../usage.js";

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

      <Keys api={api} caller={caller} />
    </aside>
  );
}

function Keys({ api, caller }: { readonly api: Api; readonly caller: Caller }) {
  const keys = useLoad(
    useCallback(() => api.listKeys(caller.id), [api, caller.id]),
  );
  const create = useAction();
  const [created, setCreated] = useState<string>();
  const [revoking, setRevoking] = useState<KeyView>();

  return (
    <section>
      <div className="section-head">
        <h3>Keys</h3>
        <button
          type="button"
          className="button"
          disabled={create.busy}
          onClick={() =>
            create.run(async () => {
              setCreated((await api.createKey(caller.id)).key);
              await keys.reload();
            })
          }
        >
          <KeyRound size={15} aria-hidden="true" />
          Create key
        </button>
      </div>
      <ErrorNote message={create.error ?? keys.error} />
      {keys.data === undefined ? (
        keys.error === undefined && <p className="hint">Loading keys…</p>
      ) : keys.data.keys.length === 0 ? (
        <p className="hint">
          No keys. This caller cannot call the gateway yet.
        </p>
      ) : (
        <ul className="keys">
          {keys.data.keys.map((key) => (
            <li key={key.prefix} className={key.revokedAt ? "revoked" : ""}>
              <code>{key.prefix}…</code>
              <span className="sub">
                {key.revokedAt
                  ? `Revoked ${formatDate(key.revokedAt)}`
                  : `Created ${formatDate(key.createdAt)}`}
              </span>
              {!key.revokedAt && (
                <button
                  type="button"
                  className="button button-quiet danger-text"
                  onClick={() => setRevoking(key)}
                >
                  Revoke
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {created !== undefined && (
        <NewKeyDialog
          value={created}
          caller={caller.name}
          onClose={() => setCreated(undefined)}
        />
      )}
      {revoking && (
        <FormDialog
          title="Revoke this key?"
          submit="Revoke key"
          danger
          onClose={() => setRevoking(undefined)}
          onSubmit={async () => {
            await api.revokeKey(caller.id, revoking.prefix);
            await keys.reload();
          }}
        >
          <p>
            Calls that use <code>{revoking.prefix}…</code> will be refused. A
            revoked key cannot be restored.
          </p>
        </FormDialog>
      )}
    </section>
  );
}

/** The only time the key is on screen, so only its own button closes it. */
function NewKeyDialog({
  value,
  caller,
  onClose,
}: {
  readonly value: string;
  readonly caller: string;
  readonly onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const copy = useAction();
  return (
    <Dialog
      title={`New key for ${caller}`}
      onClose={onClose}
      dismissable={false}
    >
      <div className="dialog-body">
        <p className="warning">
          <strong>You won't see this again.</strong> Copy it now and keep it
          somewhere safe. The gateway stores only a fingerprint of it.
        </p>
        <output className="secret">{value}</output>
        <button
          type="button"
          className="button button-primary"
          onClick={() =>
            copy.run(async () => {
              await navigator.clipboard.writeText(value);
              setCopied(true);
            })
          }
        >
          {copied ? (
            <Check size={15} aria-hidden="true" />
          ) : (
            <Copy size={15} aria-hidden="true" />
          )}
          {copied ? "Copied" : "Copy key"}
        </button>
        <ErrorNote
          message={copy.error && "Copy failed. Select the key and copy it."}
        />
      </div>
      <footer className="dialog-foot">
        <button type="button" className="button" onClick={onClose}>
          I've saved it
        </button>
      </footer>
    </Dialog>
  );
}
