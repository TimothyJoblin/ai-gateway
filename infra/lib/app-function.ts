import { fileURLToPath } from "node:url";
import { type Duration, RemovalPolicy } from "aws-cdk-lib";
import { Architecture, Runtime } from "aws-cdk-lib/aws-lambda";
import { NodejsFunction, OutputFormat } from "aws-cdk-lib/aws-lambda-nodejs";
import { LogGroup, RetentionDays } from "aws-cdk-lib/aws-logs";
import type { Construct } from "constructs";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));

export type AppFunctionProps = {
  /** Path from the repository root. */
  readonly entry: string;
  readonly timeout: Duration;
  readonly environment?: Record<string, string>;
};

/**
 * A Lambda function bundled from this workspace, with its own log group. Make
 * one per construct: the log group's id is fixed, so a rename cannot replace
 * a deployed group.
 */
export class AppFunction extends NodejsFunction {
  constructor(scope: Construct, id: string, props: AppFunctionProps) {
    super(scope, id, {
      entry: `${repoRoot}${props.entry}`,
      projectRoot: repoRoot,
      depsLockFilePath: `${repoRoot}pnpm-lock.yaml`,
      runtime: Runtime.NODEJS_26_X,
      architecture: Architecture.ARM_64,
      memorySize: 512,
      timeout: props.timeout,
      logGroup: new LogGroup(scope, "Logs", {
        retention: RetentionDays.ONE_MONTH,
        removalPolicy: RemovalPolicy.DESTROY,
      }),
      ...(props.environment === undefined
        ? {}
        : { environment: props.environment }),
      bundling: {
        format: OutputFormat.ESM,
        minify: true,
        // Ship the SDK we tested with, not whatever the runtime carries.
        externalModules: [],
        mainFields: ["module", "main"],
        // Some bundled CommonJS dependencies call `require`.
        banner:
          "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
      },
    });
  }
}
