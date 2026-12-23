import { describe, expect, it } from "vitest";
import { createTableInputs } from "./tables.js";

describe("createTableInputs", () => {
  it("builds one input per table with its key schema", () => {
    const names = {
      callers: "c",
      connections: "n",
      keys: "k",
      models: "m",
      usage: "u",
    };
    const inputs = createTableInputs(names);
    expect(inputs.map((input) => input.TableName)).toEqual([
      "c",
      "n",
      "k",
      "m",
      "u",
    ]);
    expect(inputs[4]?.KeySchema).toEqual([
      { AttributeName: "callerId", KeyType: "HASH" },
      { AttributeName: "periodKey", KeyType: "RANGE" },
    ]);
  });
});
