import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { useAction } from "../hooks.js";
import { ErrorNote } from "./dialog.js";

export function CopyButton({
  value,
  label,
  failed,
}: {
  readonly value: string;
  readonly label: string;
  /** What to do when the browser will not copy. */
  readonly failed: string;
}) {
  const [copied, setCopied] = useState(false);
  const copy = useAction();
  return (
    <>
      <button
        type="button"
        className="button button-primary"
        onClick={() =>
          copy.run(async () => {
            await navigator.clipboard.writeText(value);
            setCopied(true);
          })
        }
      >
        {copied ? (
          <Check size={15} aria-hidden="true" />
        ) : (
          <Copy size={15} aria-hidden="true" />
        )}
        {copied ? "Copied" : label}
      </button>
      <ErrorNote message={copy.error && failed} />
    </>
  );
}
