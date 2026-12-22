import type { KeyView } from "@gateway/admin-api/contract";
import { KeyRound } from "lucide-react";
import { useState } from "react";
import type { KeySource } from "../api.js";
import { useAction, useLoad } from "../hooks.js";
import { formatDate } from "../usage.js";
import { CopyButton } from "./copy-button.js";
import { Dialog, ErrorNote, FormDialog } from "./dialog.js";

export type KeysProps = {
  /** Whose keys. It must be stable, or the list loads on every render. */
  readonly source: KeySource;
  /** Who a new key is for, as the dialog names them. */
  readonly owner: string;
  readonly title?: string;
  /** Why no new key can be made, when one cannot. */
  readonly blocked?: string | undefined;
  readonly empty: string;
};

/** One caller's keys, with create and revoke. */
export function Keys({
  source,
  owner,
  title = "Keys",
  blocked,
  empty,
}: KeysProps) {
  const keys = useLoad(source.list);
  const create = useAction();
  const [created, setCreated] = useState<string>();
  const [revoking, setRevoking] = useState<KeyView>();

  return (
    <section className="key-section">
      <div className="section-head">
        <h3>{title}</h3>
        <button
          type="button"
          className="button"
          disabled={create.busy || blocked !== undefined}
          onClick={() =>
            create.run(async () => {
              setCreated((await source.create()).key);
              await keys.reload();
            })
          }
        >
          <KeyRound size={15} aria-hidden="true" />
          Create key
        </button>
      </div>
      {blocked !== undefined && <p className="hint">{blocked}</p>}
      <ErrorNote message={create.error ?? keys.error} />
      {keys.data === undefined ? (
        keys.error === undefined && <p className="hint">Loading keys…</p>
      ) : keys.data.keys.length === 0 ? (
        <p className="hint">{empty}</p>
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
          owner={owner}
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
            await source.revoke(revoking.prefix);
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
  owner,
  onClose,
}: {
  readonly value: string;
  readonly owner: string;
  readonly onClose: () => void;
}) {
  return (
    <Dialog
      title={`New key for ${owner}`}
      onClose={onClose}
      dismissable={false}
    >
      <div className="dialog-body">
        <p className="warning">
          <strong>You won't see this again.</strong> Copy it now and keep it
          somewhere safe. The gateway stores only a fingerprint of it.
        </p>
        <output className="secret">{value}</output>
        <CopyButton
          value={value}
          label="Copy key"
          failed="Copy failed. Select the key and copy it."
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
