import { expect, test } from "vitest";
import { generateApiKey, hashApiKey } from "./index.js";

test("the raw key starts with gw_", () => {
  expect(generateApiKey().raw.startsWith("gw_")).toBe(true);
});

test("hashApiKey of the raw key equals the returned hash", () => {
  const { raw, hash } = generateApiKey();
  expect(hashApiKey(raw)).toBe(hash);
});

test("hashApiKey is a sha256 hex digest", () => {
  expect(hashApiKey("abc")).toBe(
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  );
});

test("two calls give different keys", () => {
  const a = generateApiKey();
  const b = generateApiKey();
  expect(a.raw).not.toBe(b.raw);
  expect(a.hash).not.toBe(b.hash);
});

test("the prefix is the first 10 chars of the raw key", () => {
  const { raw, prefix } = generateApiKey();
  expect(prefix).toBe(raw.slice(0, 10));
  expect(prefix).toHaveLength(10);
});
