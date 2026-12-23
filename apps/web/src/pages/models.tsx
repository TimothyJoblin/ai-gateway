import type { Connection, ModelAlias } from "@gateway/core";
import { MoveRight, Plus } from "lucide-react";
import { useState } from "react";
import type { Api } from "../api.js";
import { AliasStatusBadge } from "../components/alias-status-badge.js";
import { FormDialog } from "../components/dialog.js";
import {
  deployKeyLabel,
  keyInUse,
  savedKeyLabel,
} from "../components/key-fields.js";
import { PROVIDERS } from "../components/providers.js";
import { UpstreamKeys } from "../components/upstream-keys.js";
import type { Directory } from "../directory.js";
import { AddModelDialog } from "./add-model.js";

type Open =
  | { readonly type: "create" }
  | {
      readonly type: "repoint" | "deprecate" | "retire" | "delete" | "move";
      readonly alias: ModelAlias;
    };

const callers = (count: number) =>
  count === 1 ? "1 caller" : `${count} callers`;

export function ModelsPage({
  api,
  directory,
  reload,
}: {
  readonly api: Api;
  readonly directory: Directory;
  readonly reload: () => Promise<void>;
}) {
  const [open, setOpen] = useState<Open>();
  const { models, connections } = directory;
  const holders = (id: string) =>
    directory.callers.filter((c) => c.grants.some((g) => g === id)).length;

  return (
    <section className="list models" aria-labelledby="models-title">
      <header className="page-head">
        <h1 id="models-title">Models</h1>
        <button
          type="button"
          className="button button-primary"
          onClick={() => setOpen({ type: "create" })}
        >
          <Plus size={16} aria-hidden="true" />
          Add model
        </button>
      </header>
      <p className="lede">
        Callers send a model name, called an alias. You choose the model and
        upstream key behind it, so you can switch either without callers
        changing their code.
      </p>
      {models.length === 0 && (
        <p className="empty">
          No models yet. Add one, then grant it to callers.
        </p>
      )}
      {(["anthropic", "openai"] as const).map((provider) => {
        const group = models.filter((m) => m.provider === provider);
        if (group.length === 0) return null;
        return (
          <section key={provider} className="provider">
            <h2>
              {PROVIDERS[provider].name}
              <code>{PROVIDERS[provider].endpoint}</code>
            </h2>
            <ul className="routes">
              {group.map((alias) => (
                <li key={alias.id} className={`route route-${alias.status}`}>
                  <div className="route-path">
                    <code className="route-alias">{alias.id}</code>
                    <span className="route-wire" aria-hidden="true" />
                    <span className="visually-hidden">points to</span>
                    <code className="route-model">{alias.upstreamModel}</code>
                  </div>
                  <div className="route-meta">
                    <AliasStatusBadge alias={alias} />
                    <span className="sub">
                      Key: {keyInUse(alias, connections)}
                    </span>
                    <span className="sub">{callers(holders(alias.id))}</span>
                  </div>
                  <div className="route-actions">
                    {alias.status !== "retired" && (
                      <button
                        type="button"
                        className="button button-quiet"
                        onClick={() => setOpen({ type: "repoint", alias })}
                      >
                        Repoint
                      </button>
                    )}
                    {alias.status === "active" && (
                      <button
                        type="button"
                        className="button button-quiet"
                        onClick={() => setOpen({ type: "deprecate", alias })}
                      >
                        Deprecate
                      </button>
                    )}
                    {alias.status === "deprecated" && (
                      <button
                        type="button"
                        className="button button-quiet danger-text"
                        onClick={() => setOpen({ type: "retire", alias })}
                      >
                        Retire
                      </button>
                    )}
                    {alias.status === "retired" && (
                      <button
                        type="button"
                        className="button button-quiet danger-text"
                        onClick={() => setOpen({ type: "delete", alias })}
                      >
                        Delete
                      </button>
                    )}
                    {holders(alias.id) > 0 && (
                      <button
                        type="button"
                        className="button"
                        onClick={() => setOpen({ type: "move", alias })}
                      >
                        <MoveRight size={15} aria-hidden="true" />
                        Move callers
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      <UpstreamKeys
        api={api}
        connections={connections}
        models={models}
        reload={reload}
      />
      {open?.type === "create" && (
        <AddModelDialog
          api={api}
          connections={connections}
          reload={reload}
          onClose={() => setOpen(undefined)}
        />
      )}
      {open && open.type !== "create" && (
        <ModelDialog
          open={open}
          api={api}
          models={models}
          connections={connections}
          count={holders(open.alias.id)}
          reload={reload}
          onClose={() => setOpen(undefined)}
        />
      )}
    </section>
  );
}

function ModelDialog({
  open,
  api,
  models,
  connections,
  count,
  reload,
  onClose,
}: {
  readonly open: Exclude<Open, { type: "create" }>;
  readonly api: Api;
  readonly models: readonly ModelAlias[];
  readonly connections: readonly Connection[];
  readonly count: number;
  readonly reload: () => Promise<void>;
  readonly onClose: () => void;
}) {
  const { alias } = open;
  const [upstream, setUpstream] = useState(alias.upstreamModel);
  // Empty stands for the deploy-time key.
  const currentKey = alias.connectionId ?? "";
  const [key, setKey] = useState<string>(currentKey);
  const [target, setTarget] = useState("");

  // A bulk move can fail partway, so the list reloads either way.
  const change = async (write: () => Promise<unknown>) => {
    try {
      await write();
    } finally {
      await reload();
    }
  };

  const others = models.filter(
    (m) =>
      m.id !== alias.id &&
      m.provider === alias.provider &&
      m.status !== "retired",
  );
  const targetField = (label: string) =>
    others.length === 0 ? (
      <p className="warning">
        There is no other {PROVIDERS[alias.provider].name} alias to use. Create
        one first.
      </p>
    ) : (
      <label className="field">
        {label}
        <select
          required
          value={target}
          onChange={(e) => setTarget(e.target.value)}
        >
          <option value="" disabled>
            Choose an alias
          </option>
          {others.map((m) => (
            <option key={m.id} value={m.id}>
              {m.id} ({m.upstreamModel})
            </option>
          ))}
        </select>
      </label>
    );

  switch (open.type) {
    case "repoint":
      return (
        <FormDialog
          title={`Repoint ${alias.id}`}
          submit="Repoint alias"
          ready={upstream !== alias.upstreamModel || key !== currentKey}
          onClose={onClose}
          onSubmit={() =>
            change(() =>
              api.updateModel(alias.id, {
                upstreamModel: upstream,
                ...(key === currentKey
                  ? {}
                  : { connectionId: key === "" ? null : key }),
              }),
            )
          }
        >
          <label className="field">
            Upstream model
            <input
              required
              className="mono"
              value={upstream}
              onChange={(e) => setUpstream(e.target.value)}
            />
            <small>
              The provider's own model name, exactly as they spell it.
            </small>
          </label>
          <label className="field">
            Upstream key
            <select value={key} onChange={(e) => setKey(e.target.value)}>
              {connections
                .filter((c) => c.provider === alias.provider)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {savedKeyLabel(c)}
                  </option>
                ))}
              <option value="">{deployKeyLabel(alias.provider)}</option>
            </select>
            <small>
              Only {PROVIDERS[alias.provider].standard} keys, because callers
              already speak that API.
            </small>
          </label>
          <p className="hint">
            The next call from {callers(count)} uses this model and key. They
            change nothing on their side.
          </p>
        </FormDialog>
      );
    case "deprecate":
      return (
        <FormDialog
          title={`Deprecate ${alias.id}?`}
          submit="Deprecate alias"
          onClose={onClose}
          onSubmit={() =>
            change(() => api.updateModel(alias.id, { status: "deprecated" }))
          }
        >
          <p>
            It keeps working for now, and can be retired later. A deprecated
            alias cannot become active again.
          </p>
        </FormDialog>
      );
    case "retire":
      return (
        <FormDialog
          title={`Retire ${alias.id}?`}
          submit="Retire alias"
          danger
          ready={target !== ""}
          onClose={onClose}
          onSubmit={() =>
            change(() =>
              api.updateModel(alias.id, {
                status: "retired",
                replacedBy: target,
              }),
            )
          }
        >
          <p>
            Every call to <code>{alias.id}</code> will be refused, with an error
            that names its replacement. This cannot be undone.
          </p>
          {targetField("Replaced by")}
          {count > 0 && (
            <p className="warning">
              {callers(count)} still {count === 1 ? "uses" : "use"} this alias.
              Retiring does not move them.
            </p>
          )}
        </FormDialog>
      );
    case "delete":
      return (
        <FormDialog
          title={`Delete ${alias.id}?`}
          submit="Delete alias"
          danger
          onClose={onClose}
          onSubmit={() => change(() => api.deleteModel(alias.id))}
        >
          <p>
            It leaves this list for good. Calls to <code>{alias.id}</code> are
            still refused, but the error no longer names a replacement.
          </p>
          {count > 0 && (
            <p className="warning">
              {callers(count)} still {count === 1 ? "has" : "have"} access to
              this alias and will lose it. To give them another model, use Move
              callers first.
            </p>
          )}
        </FormDialog>
      );
    case "move":
      return (
        <FormDialog
          title={`Move callers off ${alias.id}`}
          submit={`Move ${callers(count)}`}
          ready={target !== ""}
          onClose={onClose}
          onSubmit={() => change(() => api.moveCallers(alias.id, target))}
        >
          {targetField("Move them to")}
          <p className="move-summary">
            <strong>{callers(count)}</strong> will lose access to{" "}
            <code>{alias.id}</code> and get{" "}
            {target ? <code>{target}</code> : "the alias you choose"} instead.
            Their code must ask for the new name.
          </p>
        </FormDialog>
      );
    default: {
      const _exhaustive: never = open.type;
      return _exhaustive;
    }
  }
}
