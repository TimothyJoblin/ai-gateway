import { createHash, randomBytes } from "node:crypto";
import { type KeyHash, keyHash } from "./ids.js";

const KEY_PREFIX_LENGTH = 10;

export function hashApiKey(raw: string): KeyHash {
  return keyHash(createHash("sha256").update(raw).digest("hex"));
}

export function generateApiKey(): {
  raw: string;
  hash: KeyHash;
  prefix: string;
} {
  const raw = `gw_${randomBytes(32).toString("base64url")}`;
  return {
    raw,
    hash: hashApiKey(raw),
    prefix: raw.slice(0, KEY_PREFIX_LENGTH),
  };
}
