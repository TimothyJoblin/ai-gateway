import { expect, it } from "vitest";
import { parseRoute } from "./route.js";

it.each([
  ["", { page: "home" }],
  ["#/nonsense", { page: "home" }],
  ["#/me", { page: "me" }],
  ["#/models", { page: "models" }],
  ["#/callers", { page: "callers" }],
  ["#/callers/a%3Ab", { page: "callers", callerId: "a:b" }],
])("reads %s", (hash, route) => {
  expect(parseRoute(hash)).toEqual(route);
});
