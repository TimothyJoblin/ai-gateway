import type { GrantView } from "@gateway/admin-api/contract";
import { Ban, CircleCheck, TriangleAlert } from "lucide-react";

const BADGE = {
  active: { icon: CircleCheck, label: "Active" },
  deprecated: { icon: TriangleAlert, label: "Deprecated" },
  retired: { icon: Ban, label: "Retired" },
} as const;

export function AliasStatusBadge({ alias }: { readonly alias: GrantView }) {
  const { icon: Icon, label } = BADGE[alias.status];
  return (
    <span className={`badge badge-${alias.status}`}>
      <Icon size={13} aria-hidden="true" />
      {label}
      {alias.status === "retired" && alias.replacedBy !== undefined && (
        <span className="badge-detail">
          , replaced by <code>{alias.replacedBy}</code>
        </span>
      )}
    </span>
  );
}
