import type { CallerKind, CallerStatus } from "@gateway/core";
import { AppWindow, CirclePause, User } from "lucide-react";

export const KIND_LABEL: Readonly<Record<CallerKind, string>> = {
  person: "Person",
  app: "App",
};

const ICON = { person: User, app: AppWindow } as const;

/**
 * People are round and light. Apps are square and solid. The kind is always
 * written next to the tile, so screen readers skip it.
 */
export function KindTile({
  kind,
  size = 34,
}: {
  readonly kind: CallerKind;
  readonly size?: number;
}) {
  const Icon = ICON[kind];
  return (
    <span
      className={`tile tile-${kind}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <Icon size={Math.round(size * 0.53)} />
    </span>
  );
}

export function CallerStatusBadge({
  status,
}: {
  readonly status: CallerStatus;
}) {
  return status === "active" ? (
    <span className="status status-active">Active</span>
  ) : (
    <span className="status status-suspended">
      <CirclePause size={13} aria-hidden="true" />
      Suspended
    </span>
  );
}
