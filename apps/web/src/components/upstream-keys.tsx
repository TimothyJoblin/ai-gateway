import type { Connection, ModelAlias } from "@gateway/core";
import { Plus } from "lucide-react";
import { useState } from "react";
import type { Api } from "../api.js";
import { FormDialog } from "./dialog.js";
import { EMPTY_KEY, NewKeyFields, SecretInput } from "./key-fields.js";
import { PROVIDERS } from "./providers.js";

type Open =
  | { readonly type: "add" }
  | {
      readonly type: "replace" | "remove";
      readonly connection: Connection;
    };

export function UpstreamKeys({
  api,
  connections,
  models,
  reload,
}: {
  readonly api: Api;
  readonly connections: readonly Connection[];
  readonly models: readonly ModelAlias[];
  readonly reload: () => Promise<void>;
}) {
  const [open, setOpen] = useState<Open>();
  const usersOf = (connection: Connection) =>
    models
      .filter((m) => m.status !== "retired" && m.connectionId === connection.id)
      .map((m) => m.id);

  return (
    <section className="upstream-keys" aria-labelledby="keys-title">
      <header className="page-head">
        <h2 id="keys-title">Upstream keys</h2>
        <button
          type="button"
          className="button"
          onClick={() => setOpen({ type: "add" })}
        >
          <Plus size={16} aria-hidden="true" />
          Add key
        </button>
      </header>
      <p className="lede">
        The provider API keys that models call with. Keys set at deploy time are
        not listed.
      </p>
      {connections.length === 0 ? (
        <p className="empty">No saved keys yet.</p>
      ) : (
        <ul className="routes">
          {connections.map((connection) => {
            const users = usersOf(connection);
            const reason = `${connection.id}-in-use`;
            return (
              <li key={connection.id} className="route">
                <div className="upstream-key">
                  <strong>{connection.name}</strong>
                  <span className="sub">
                    {PROVIDERS[connection.provider].standard}
                  </span>
                  {connection.keyHint !== "" && (
                    <code>....{connection.keyHint}</code>
                  )}
                </div>
                <code className="sub upstream-url">{connection.baseUrl}</code>
                <span className="sub" id={reason}>
                  {users.length === 0
                    ? "Not used by any model"
                    : `Used by ${users.join(", ")}. Repoint or retire ${users.length === 1 ? "it" : "them"} before removing.`}
                </span>
                <div className="route-actions">
                  <button
                    type="button"
                    className="button button-quiet"
                    onClick={() => setOpen({ type: "replace", connection })}
                  >
                    Replace key
                  </button>
                  <button
                    type="button"
                    className="button button-quiet danger-text"
                    disabled={users.length > 0}
                    aria-describedby={reason}
                    onClick={() => setOpen({ type: "remove", connection })}
                  >
                    Remove
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {open && (
        <KeyDialog
          open={open}
          api={api}
          reload={reload}
          onClose={() => setOpen(undefined)}
        />
      )}
    </section>
  );
}

function KeyDialog({
  open,
  api,
  reload,
  onClose,
}: {
  readonly open: Open;
  readonly api: Api;
  readonly reload: () => Promise<void>;
  readonly onClose: () => void;
}) {
  const [draft, setDraft] = useState(EMPTY_KEY);
  const [apiKey, setApiKey] = useState("");
  const change = async (write: () => Promise<unknown>) => {
    try {
      await write();
    } finally {
      await reload();
    }
  };

  switch (open.type) {
    case "add":
      return (
        <FormDialog
          title="Add key"
          submit="Add key"
          onClose={onClose}
          onSubmit={() => change(() => api.createConnection(draft))}
        >
          <NewKeyFields value={draft} onChange={setDraft} />
        </FormDialog>
      );
    case "replace":
      return (
        <FormDialog
          title={`Replace the key of ${open.connection.name}`}
          submit="Replace key"
          onClose={onClose}
          onSubmit={() =>
            change(() =>
              api.replaceConnectionKey(open.connection.id, { apiKey }),
            )
          }
        >
          <SecretInput
            label="New API key"
            value={apiKey}
            onChange={setApiKey}
          />
          <p className="hint">
            Calls switch to the new key within a minute. Revoke the old one at
            the provider after that.
          </p>
        </FormDialog>
      );
    case "remove":
      return (
        <FormDialog
          title={`Remove ${open.connection.name}?`}
          submit="Remove key"
          danger
          onClose={onClose}
          onSubmit={() =>
            change(() => api.removeConnection(open.connection.id))
          }
        >
          <p>
            The gateway deletes its copy of this key. To stop the key working
            anywhere else, revoke it at the provider.
          </p>
        </FormDialog>
      );
    default: {
      const _exhaustive: never = open;
      return _exhaustive;
    }
  }
}
