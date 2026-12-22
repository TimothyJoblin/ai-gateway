import { callerId, periodKeyFromString } from "@gateway/core";
import { createDocumentClient } from "../src/client.js";
import { createDynamoStore } from "../src/dynamo-store.js";
import {
  createTables,
  dockerAvailable,
  type LocalDynamo,
  rawClient,
  startDynamoLocal,
} from "../testing/dynamodb-local.js";
import { freshTableNames } from "../testing/fixture-names.js";

const CALLS = 1000;

async function main(): Promise<number> {
  let local: LocalDynamo | undefined;
  let endpoint = process.env.DYNAMODB_ENDPOINT;
  if (endpoint === undefined) {
    if (!(await dockerAvailable())) {
      console.error("docker is not available and DYNAMODB_ENDPOINT is unset");
      return 2;
    }
    local = await startDynamoLocal();
    endpoint = local.endpoint;
  }
  try {
    const names = freshTableNames();
    const dropTables = await createTables(endpoint, names);
    try {
      const store = createDynamoStore({
        client: createDocumentClient(rawClient(endpoint)),
        names,
      });
      const id = callerId("concurrency-caller");
      const period = periodKeyFromString("2026-12-22");
      const started = performance.now();
      await Promise.all(
        Array.from({ length: CALLS }, () =>
          store.addUsage(id, period, { input: 1, output: 1 }),
        ),
      );
      const usage = await store.getUsage(id, period);
      const elapsedMs = Math.round(performance.now() - started);
      const lost = CALLS - Math.min(usage.input, usage.output);
      console.log(
        `counter ${usage.input}/${usage.output} expected ${CALLS}/${CALLS} lost ${lost} elapsed ${elapsedMs}ms`,
      );
      return usage.input === CALLS && usage.output === CALLS ? 0 : 1;
    } finally {
      await dropTables();
    }
  } finally {
    await local?.stop();
  }
}

process.exitCode = await main();
