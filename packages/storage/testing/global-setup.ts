import type { TestProject } from "vitest/node";
import { dockerAvailable, startDynamoLocal } from "./dynamodb-local.js";

declare module "vitest" {
  export interface ProvidedContext {
    dynamoEndpoint: string | null;
  }
}

export default async function setup(project: TestProject) {
  if (!(await dockerAvailable())) {
    console.warn(
      "[storage] docker is not available: skipping DynamoDB Local tests",
    );
    project.provide("dynamoEndpoint", null);
    return;
  }
  const local = await startDynamoLocal();
  project.provide("dynamoEndpoint", local.endpoint);
  return () => local.stop();
}
