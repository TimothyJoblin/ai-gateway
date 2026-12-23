import type { Connection, Provider } from "@gateway/core";
import { useState } from "react";
import type { Api } from "../api.js";
import { FormDialog } from "../components/dialog.js";
import {
  deployKeyLabel,
  EMPTY_KEY,
  NewKeyFields,
  savedKeyLabel,
} from "../components/key-fields.js";

type KeyChoice =
  | { readonly type: "saved"; readonly id: string }
  | { readonly type: "deploy"; readonly provider: Provider }
  | { readonly type: "new" };

const choiceValue = (choice: KeyChoice): string => {
  switch (choice.type) {
    case "saved":
      return `saved:${choice.id}`;
    case "deploy":
      return `deploy:${choice.provider}`;
    case "new":
      return "new";
    default: {
      const _exhaustive: never = choice;
      return _exhaustive;
    }
  }
};

/** Names an alias and its upstream model, making the key first if need be. */
export function AddModelDialog({
  api,
  connections,
  reload,
  onClose,
}: {
  readonly api: Api;
  readonly connections: readonly Connection[];
  readonly reload: () => Promise<void>;
  readonly onClose: () => void;
}) {
  const [id, setId] = useState("");
  const [upstreamModel, setUpstreamModel] = useState("");
  const [choice, setChoice] = useState<KeyChoice>(() => {
    const [first] = connections;
    return first ? { type: "saved", id: first.id } : { type: "new" };
  });
  const [draft, setDraft] = useState(EMPTY_KEY);
  // The key this dialog made, listed even before the reload brings it back.
  const [made, setMade] = useState<Connection>();

  const saved =
    made === undefined || connections.some((c) => c.id === made.id)
      ? connections
      : [...connections, made];
  const choices: readonly (KeyChoice & { readonly label: string })[] = [
    ...saved.map((c) => ({
      type: "saved" as const,
      id: c.id,
      label: savedKeyLabel(c),
    })),
    ...(["anthropic", "openai"] as const).map((provider) => ({
      type: "deploy" as const,
      provider,
      label: deployKeyLabel(provider),
    })),
    { type: "new", label: "Add a new key" },
  ];

  const createModel = async (key: Exclude<KeyChoice, { type: "new" }>) =>
    api.createModel({
      id,
      upstreamModel,
      ...(key.type === "saved"
        ? { connectionId: key.id }
        : { provider: key.provider }),
    });

  const submit = async () => {
    try {
      if (choice.type !== "new") {
        await createModel(choice);
        return;
      }
      const connection = await api.createConnection(draft);
      // Selected from here on, so a retry never makes a second key.
      const key = { type: "saved", id: connection.id } as const;
      setMade(connection);
      setChoice(key);
      setDraft(EMPTY_KEY);
      await createModel(key);
    } finally {
      await reload();
    }
  };

  return (
    <FormDialog
      title="Add model"
      submit="Add model"
      onClose={onClose}
      onSubmit={submit}
    >
      <label className="field">
        Name callers use
        <input
          required
          className="mono"
          pattern="[A-Za-z0-9][A-Za-z0-9._:\-]{0,127}"
          value={id}
          onChange={(e) => setId(e.target.value)}
        />
        <small>
          The alias they put in <code>model</code>. Letters, digits, dots,
          dashes, underscores and colons.
        </small>
      </label>
      <label className="field">
        Upstream key
        <select
          value={choiceValue(choice)}
          onChange={(e) => {
            const picked = choices.find(
              (c) => choiceValue(c) === e.target.value,
            );
            if (picked) setChoice(picked);
          }}
        >
          {choices.map((c) => (
            <option key={choiceValue(c)} value={choiceValue(c)}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
      {choice.type === "new" && (
        <NewKeyFields value={draft} onChange={setDraft} />
      )}
      {made !== undefined && (
        <p className="hint">The key “{made.name}” is saved.</p>
      )}
      <label className="field">
        Upstream model
        <input
          required
          className="mono"
          value={upstreamModel}
          onChange={(e) => setUpstreamModel(e.target.value)}
        />
        <small>The provider's own model name, exactly as they spell it.</small>
      </label>
    </FormDialog>
  );
}
