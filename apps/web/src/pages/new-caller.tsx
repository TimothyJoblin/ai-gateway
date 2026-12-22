import type { CallerKind } from "@gateway/core";
import { useState } from "react";
import type { Api } from "../api.js";
import { KIND_LABEL, KindTile } from "../components/caller-kind.js";
import { FormDialog } from "../components/dialog.js";
import {
  GrantFields,
  LimitFields,
  limitDraft,
  limitFromDraft,
} from "../components/fields.js";
import type { Directory } from "../directory.js";
import { callerHref } from "../route.js";

export function NewCallerDialog({
  api,
  directory,
  reload,
  onClose,
}: {
  readonly api: Api;
  readonly directory: Directory;
  readonly reload: () => Promise<void>;
  readonly onClose: () => void;
}) {
  const [kind, setKind] = useState<CallerKind>("person");
  const [name, setName] = useState("");
  const [sub, setSub] = useState("");
  const [ownerId, setOwnerId] = useState("");
  const [grants, setGrants] = useState<string[]>([]);
  const [limit, setLimit] = useState(limitDraft(null));
  const people = directory.callers.filter((c) => c.kind === "person");

  const submit = async () => {
    const base = { name, grants, limit: limitFromDraft(limit) };
    const created = await api.createCaller(
      kind === "person"
        ? { ...base, kind, cognitoSub: sub.trim() }
        : { ...base, kind, ownerId },
    );
    await reload();
    window.location.hash = callerHref(created.id);
  };

  return (
    <FormDialog
      title="New caller"
      submit={`Create ${KIND_LABEL[kind].toLowerCase()}`}
      onSubmit={submit}
      onClose={onClose}
    >
      <fieldset className="kind-choice">
        <legend className="visually-hidden">Kind</legend>
        {(["person", "app"] as const).map((value) => (
          <label key={value}>
            <input
              type="radio"
              name="new-kind"
              checked={kind === value}
              onChange={() => setKind(value)}
            />
            <KindTile kind={value} />
            <span>
              <strong>{KIND_LABEL[value]}</strong>
              <small>
                {value === "person"
                  ? "A member of staff"
                  : "A service with an owner"}
              </small>
            </span>
          </label>
        ))}
      </fieldset>
      <label className="field">
        Name
        <input
          required
          maxLength={200}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      {kind === "person" ? (
        <label className="field">
          Cognito user ID
          <input
            required
            className="mono"
            value={sub}
            onChange={(e) => setSub(e.target.value)}
          />
          <small>
            The user's <code>sub</code> attribute, shown on their page in the
            Cognito console.
          </small>
        </label>
      ) : (
        <label className="field">
          Owner
          <select
            required
            value={ownerId}
            onChange={(e) => setOwnerId(e.target.value)}
          >
            <option value="" disabled>
              Choose a person
            </option>
            {people.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </select>
          <small>The person responsible for this app.</small>
        </label>
      )}
      <fieldset className="group">
        <legend>Model access</legend>
        <GrantFields
          models={directory.models}
          value={grants}
          onChange={setGrants}
        />
      </fieldset>
      <fieldset className="group">
        <legend>Usage limit</legend>
        <LimitFields value={limit} onChange={setLimit} />
      </fieldset>
    </FormDialog>
  );
}
