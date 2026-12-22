import { aliasId, type ModelAlias } from "@gateway/core";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AliasStatusBadge } from "./alias-status-badge.js";

afterEach(cleanup);

const base = {
  id: aliasId("claude-old"),
  provider: "anthropic",
  upstreamModel: "claude-haiku-5-5",
} as const;

const text = (alias: ModelAlias) =>
  render(<AliasStatusBadge alias={alias} />).container.textContent;

describe("AliasStatusBadge", () => {
  it.each([
    ["active", "Active"],
    ["deprecated", "Deprecated"],
  ] as const)("names the %s status", (status, label) => {
    expect(text({ ...base, status })).toBe(label);
  });

  it("names the replacement of a retired alias", () => {
    const replacedBy = aliasId("claude-standard");

    expect(text({ ...base, status: "retired", replacedBy })).toBe(
      "Retired, replaced by claude-standard",
    );
  });

  it("says only retired when no replacement was recorded", () => {
    expect(text({ ...base, status: "retired" })).toBe("Retired");
  });
});
