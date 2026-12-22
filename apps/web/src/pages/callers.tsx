import type { Caller, CallerKind, CallerStatus } from "@gateway/core";
import { Plus, RefreshCw } from "lucide-react";
import { useState } from "react";
import type { Api } from "../api.js";
import {
  CallerStatusBadge,
  KIND_LABEL,
  KindTile,
} from "../components/caller-kind.js";
import { Usage } from "../components/usage.js";
import { type Directory, useUsage } from "../directory.js";
import { callerHref } from "../route.js";
import { CallerPanel } from "./caller-panel.js";
import { NewCallerDialog } from "./new-caller.js";

export type CallersPageProps = {
  readonly api: Api;
  readonly directory: Directory;
  readonly reload: () => Promise<void>;
  readonly selectedId: string | undefined;
};

type KindFilter = CallerKind | "all";
type StatusFilter = CallerStatus | "all";

const STATUSES: readonly { value: StatusFilter; label: string }[] = [
  { value: "all", label: "Any status" },
  { value: "active", label: "Active" },
  { value: "suspended", label: "Suspended" },
];

const KINDS: readonly { value: KindFilter; label: string }[] = [
  { value: "all", label: "Everyone" },
  { value: "person", label: "People" },
  { value: "app", label: "Apps" },
];

export function CallersPage({
  api,
  directory,
  reload,
  selectedId,
}: CallersPageProps) {
  const [kind, setKind] = useState<KindFilter>("all");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [creating, setCreating] = useState(false);
  const { callers, models } = directory;
  const usage = useUsage(api, callers);

  const names = new Map<string, string>(callers.map((c) => [c.id, c.name]));
  const shown = callers
    .filter((c) => kind === "all" || c.kind === kind)
    .filter((c) => status === "all" || c.status === status)
    .toSorted((a, b) => a.name.localeCompare(b.name));
  const selected = callers.find((c) => c.id === selectedId);
  const counts: Record<KindFilter, number> = {
    all: callers.length,
    person: callers.filter((c) => c.kind === "person").length,
    app: callers.filter((c) => c.kind === "app").length,
  };

  const ownerLine = (caller: Caller) =>
    caller.kind === "app"
      ? `App, owned by ${names.get(caller.ownerId) ?? caller.ownerId}`
      : KIND_LABEL.person;

  return (
    <div className={selected ? "split split-open" : "split"}>
      <section className="list" aria-labelledby="callers-title">
        <header className="page-head">
          <h1 id="callers-title">Callers</h1>
          <button
            type="button"
            className="button button-primary"
            onClick={() => setCreating(true)}
          >
            <Plus size={16} aria-hidden="true" />
            New caller
          </button>
        </header>
        <div className="filters">
          <fieldset className="segmented">
            <legend className="visually-hidden">Kind</legend>
            {KINDS.map(({ value, label }) => (
              <label key={value}>
                <input
                  type="radio"
                  name="kind"
                  checked={kind === value}
                  onChange={() => setKind(value)}
                />
                <span>
                  {label} <em>{counts[value]}</em>
                </span>
              </label>
            ))}
          </fieldset>
          <select
            aria-label="Status"
            value={status}
            onChange={(e) =>
              setStatus(
                STATUSES.find((s) => s.value === e.target.value)?.value ??
                  "all",
              )
            }
          >
            {STATUSES.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="button button-quiet"
            onClick={reload}
          >
            <RefreshCw size={15} aria-hidden="true" />
            Refresh
          </button>
        </div>
        {shown.length === 0 ? (
          <p className="empty">
            {callers.length === 0
              ? "No callers yet. Create a person or an app to issue its first key."
              : "No caller matches these filters."}
          </p>
        ) : (
          <table className="callers">
            <thead>
              <tr>
                <th scope="col">Caller</th>
                <th scope="col" className="col-models">
                  Models
                </th>
                <th scope="col">Usage</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((caller) => (
                <tr
                  key={caller.id}
                  className={caller.id === selectedId ? "selected" : undefined}
                >
                  <td className="col-who">
                    <KindTile kind={caller.kind} />
                    <div>
                      <a
                        className="row-link"
                        href={callerHref(caller.id)}
                        aria-current={
                          caller.id === selectedId ? "true" : undefined
                        }
                      >
                        {caller.name}
                      </a>
                      <div className="sub">{ownerLine(caller)}</div>
                    </div>
                  </td>
                  <td className="col-models">
                    {caller.grants.length === 0 ? (
                      <span className="hint">None</span>
                    ) : (
                      <ul className="chips">
                        {caller.grants.map((grant) => (
                          <li key={grant}>
                            <code>{grant}</code>
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                  <td className="col-usage">
                    <Usage state={usage.get(caller.id)} />
                  </td>
                  <td className="col-status">
                    <CallerStatusBadge status={caller.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      {selected && (
        <CallerPanel
          key={selected.id}
          api={api}
          caller={selected}
          people={callers
            .filter((c) => c.kind === "person")
            .toSorted((a, b) => a.name.localeCompare(b.name))}
          models={models}
          usage={usage.get(selected.id)}
          reload={reload}
        />
      )}
      {creating && (
        <NewCallerDialog
          api={api}
          directory={directory}
          reload={reload}
          onClose={() => setCreating(false)}
        />
      )}
    </div>
  );
}
