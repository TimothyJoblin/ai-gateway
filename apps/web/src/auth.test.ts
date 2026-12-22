import { describe, expect, it } from "vitest";
import { isAdmin } from "./auth.js";

const token = (claims: object) =>
  `header.${btoa(JSON.stringify(claims)).replace(/=+$/, "")}.sig`;

describe("isAdmin", () => {
  it("is true for a member of admins", () => {
    expect(isAdmin(token({ "cognito:groups": ["staff", "admins"] }))).toBe(
      true,
    );
  });

  it.each([
    ["no groups claim", token({ sub: "s" })],
    ["other groups", token({ "cognito:groups": ["not-admins"] })],
    ["a token that is not a JWT", "stale"],
    ["a payload that is not JSON", "a.%%%.c"],
    ["no token", undefined],
  ])("is false for %s", (_name, value) => {
    expect(isAdmin(value)).toBe(false);
  });
});
