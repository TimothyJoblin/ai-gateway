import { App } from "aws-cdk-lib";
import { DEFAULT_REGION, STACK_NAME } from "../lib/config.js";
import { GatewayStack } from "../lib/stack.js";

const app = new App();

function context(name: string): string | undefined {
  const value: unknown = app.node.tryGetContext(name);
  return typeof value === "string" && value !== "" ? value : undefined;
}

const anthropicKeyParam = context("anthropicKeyParam");
const openaiKeyParam = context("openaiKeyParam");

new GatewayStack(app, STACK_NAME, {
  // No account: nothing here looks anything up, so synth needs no credentials.
  env: { region: context("region") ?? DEFAULT_REGION },
  ...(anthropicKeyParam === undefined ? {} : { anthropicKeyParam }),
  ...(openaiKeyParam === undefined ? {} : { openaiKeyParam }),
});
