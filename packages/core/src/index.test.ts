import { expect, test } from "vitest";
import { GATEWAY_NAME } from "./index.js";

test("GATEWAY_NAME is gateway", () => {
  expect(GATEWAY_NAME).toBe("gateway");
});
