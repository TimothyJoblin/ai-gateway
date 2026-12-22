import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  CreateTableCommand,
  DeleteTableCommand,
  DynamoDBClient,
  ListTablesCommand,
} from "@aws-sdk/client-dynamodb";
import { createTableInputs, type TableNames } from "../src/tables.js";

const run = promisify(execFile);

export type LocalDynamo = {
  readonly endpoint: string;
  stop(): Promise<void>;
};

export async function dockerAvailable(): Promise<boolean> {
  try {
    await run("docker", ["info", "--format", "{{.ServerVersion}}"]);
    return true;
  } catch {
    return false;
  }
}

export function rawClient(endpoint: string): DynamoDBClient {
  return new DynamoDBClient({
    endpoint,
    region: "local",
    credentials: { accessKeyId: "local", secretAccessKey: "local" },
  });
}

async function waitUntilReady(endpoint: string): Promise<void> {
  const client = rawClient(endpoint);
  const deadline = Date.now() + 60_000;
  for (;;) {
    try {
      await client.send(new ListTablesCommand({}));
      return;
    } catch (error) {
      if (Date.now() > deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
}

export async function startDynamoLocal(): Promise<LocalDynamo> {
  const { stdout } = await run("docker", [
    "run",
    "--detach",
    "--rm",
    "--label",
    "gateway-test=dynamodb-local",
    "--publish",
    "127.0.0.1::8000",
    "amazon/dynamodb-local:latest",
    "-jar",
    "DynamoDBLocal.jar",
    "-inMemory",
    "-sharedDb",
  ]);
  const containerId = stdout.trim();
  const stop = async () => {
    await run("docker", ["rm", "--force", containerId]);
  };
  try {
    const { stdout: mapping } = await run("docker", [
      "port",
      containerId,
      "8000/tcp",
    ]);
    const port = mapping.trim().split("\n")[0]?.split(":").at(-1);
    if (!port) throw new Error(`no host port for container ${containerId}`);
    const endpoint = `http://127.0.0.1:${port}`;
    await waitUntilReady(endpoint);
    return { endpoint, stop };
  } catch (error) {
    await stop();
    throw error;
  }
}

export async function createTables(
  endpoint: string,
  names: TableNames,
): Promise<() => Promise<void>> {
  const client = rawClient(endpoint);
  for (const input of createTableInputs(names)) {
    await client.send(new CreateTableCommand(input));
  }
  return async () => {
    for (const tableName of Object.values(names)) {
      await client.send(new DeleteTableCommand({ TableName: tableName }));
    }
  };
}
