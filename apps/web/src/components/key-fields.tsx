import type { NewConnectionRequest } from "@gateway/admin-api/contract";
import type { Connection, Provider } from "@gateway/core";
import { DEFAULT_BASE_URLS } from "@gateway/core/providers";
import { PROVIDERS } from "./providers.js";

const hint = (connection: Connection) =>
  connection.keyHint === "" ? "" : `....${connection.keyHint}`;

export function savedKeyLabel(connection: Connection): string {
  const parts = [
    PROVIDERS[connection.provider].standard,
    hint(connection),
  ].filter(Boolean);
  return `${connection.name} (${parts.join(", ")})`;
}

export function deployKeyLabel(provider: Provider): string {
  return `${PROVIDERS[provider].name} key from the deploy`;
}

/** The key an alias uses, in a few words. */
export function keyInUse(
  alias: { readonly provider: Provider; readonly connectionId?: string },
  connections: readonly Connection[],
): string {
  if (alias.connectionId === undefined) return deployKeyLabel(alias.provider);
  const found = connections.find((c) => c.id === alias.connectionId);
  if (found === undefined) return "Removed key";
  return [found.name, hint(found)].filter(Boolean).join(" ");
}

export const EMPTY_KEY: Required<NewConnectionRequest> = {
  name: "",
  provider: "anthropic",
  apiKey: "",
  baseUrl: DEFAULT_BASE_URLS.anthropic,
};

export function SecretInput({
  label,
  value,
  onChange,
}: {
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
}) {
  return (
    <label className="field">
      {label}
      <input
        type="password"
        autoComplete="off"
        required
        className="mono"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <small>It is stored encrypted and never shown again.</small>
    </label>
  );
}

export function NewKeyFields({
  value,
  onChange,
}: {
  readonly value: Required<NewConnectionRequest>;
  readonly onChange: (value: Required<NewConnectionRequest>) => void;
}) {
  const chooseProvider = (provider: Provider) => {
    // A base URL that was typed in stays.
    const untouched = value.baseUrl === DEFAULT_BASE_URLS[value.provider];
    onChange({
      ...value,
      provider,
      baseUrl: untouched ? DEFAULT_BASE_URLS[provider] : value.baseUrl,
    });
  };
  return (
    <>
      <label className="field">
        Key name
        <input
          required
          maxLength={200}
          value={value.name}
          onChange={(e) => onChange({ ...value, name: e.target.value })}
        />
      </label>
      <label className="field">
        API standard
        <select
          value={value.provider}
          onChange={(e) =>
            chooseProvider(e.target.value === "openai" ? "openai" : "anthropic")
          }
        >
          <option value="anthropic">{PROVIDERS.anthropic.standard}</option>
          <option value="openai">{PROVIDERS.openai.standard}</option>
        </select>
      </label>
      <SecretInput
        label="API key"
        value={value.apiKey}
        onChange={(apiKey) => onChange({ ...value, apiKey })}
      />
      <label className="field">
        Base URL
        <input
          type="url"
          required
          pattern="https://.*"
          className="mono"
          value={value.baseUrl}
          onChange={(e) => onChange({ ...value, baseUrl: e.target.value })}
        />
        <small>
          Change it only for a proxy or a compatible vendor. It cannot be edited
          later.
        </small>
      </label>
    </>
  );
}
