import type { ModelAlias, Provider } from "@gateway/core";
import { MoveRight, Plus } from "lucide-react";
import { useState } from "react";
import type { Api } from "../api.js";
import { AliasStatusBadge } from "../components/alias-status-badge.js";
import { FormDialog } from "../components/dialog.js";
import type { Directory } from "../directory.js";

const PROVIDERS: Readonly<
  Record<Provider, { readonly name: string; readonly endpoint: string }>
> = {
  anthropic: { name: "Anthropic", endpoint: "/anthropic/v1/messages" },
  openai: { name: "OpenAI", endpoint: "/openai/v1/chat/completions" },
};

type Open =
  | { readonly type: "create" }
  | {
      readonly type: "repoint" | "deprecate" | "retire" | "move";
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
  const { models } = directory;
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
          New alias
        </button>
      </header>
      <p className="lede">
        Callers ask for an alias. You choose the model it points to.
      </p>
      {models.length === 0 && (
        <p className="empty">
          No aliases yet. Add one, then grant it to callers.
        </p>
      )}
      {(Object.keys(PROVIDERS) as Provider[]).map((provider) => {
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
      {open && (
        <ModelDialog
          open={open}
          api={api}
          models={models}
          count={open.type === "create" ? 0 : holders(open.alias.id)}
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
  count,
  reload,
  onClose,
}: {
  readonly open: Open;
  readonly api: Api;
  readonly models: readonly ModelAlias[];
  readonly count: number;
  readonly reload: () => Promise<void>;
  readonly onClose: () => void;
}) {
  const [id, setId] = useState("");
  const [provider, setProvider] = useState<Provider>("anthropic");
  const [upstream, setUpstream] = useState(
    open.type === "repoint" ? open.alias.upstreamModel : "",
  );
  const [target, setTarget] = useState("");

  // A bulk move can fail partway, so the list reloads either way.
  const change = async (write: () => Promise<unknown>) => {
    try {
      await write();
    } finally {
      await reload();
    }
  };

  const upstreamField = (
    <label className="field">
      Upstream model
      <input
        required
        className="mono"
        value={upstream}
        onChange={(e) => setUpstream(e.target.value)}
      />
      <small>The provider's own model name, exactly as they spell it.</small>
    </label>
  );

  if (open.type === "create") {
    return (
      <FormDialog
        title="New alias"
        submit="Create alias"
        onClose={onClose}
        onSubmit={() =>
          change(() =>
            api.createModel({ id, provider, upstreamModel: upstream }),
          )
        }
      >
        <label className="field">
          Alias
          <input
            required
            className="mono"
            pattern="[A-Za-z0-9][A-Za-z0-9._:\-]{0,127}"
            value={id}
            onChange={(e) => setId(e.target.value)}
          />
          <small>
            What callers put in <code>model</code>. Letters, digits, dots,
            dashes, underscores and colons.
          </small>
        </label>
        <label className="field">
          Provider
          <select
            value={provider}
            onChange={(e) =>
              setProvider(e.target.value === "openai" ? "openai" : "anthropic")
            }
          >
            <option value="anthropic">Anthropic</option>
            <option value="openai">OpenAI</option>
          </select>
        </label>
        {upstreamField}
      </FormDialog>
    );
  }

  const { alias } = open;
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
          ready={upstream !== alias.upstreamModel}
          onClose={onClose}
          onSubmit={() =>
            change(() => api.updateModel(alias.id, { upstreamModel: upstream }))
          }
        >
          {upstreamField}
          <p className="hint">
            The next call from {callers(count)} uses the new model. They change
            nothing on their side.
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
      const _exhaustive: never = open;
      return _exhaustive;
    }
  }
}
