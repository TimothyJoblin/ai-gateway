import { fileURLToPath } from "node:url";
import {
  ANTHROPIC_KEY_PARAM_ENV,
  OPENAI_KEY_PARAM_ENV,
  ORIGIN_SECRET_ARN_ENV,
  TABLE_ENV,
} from "@gateway/gateway/contract";
import type { TableId } from "@gateway/storage";
import { Duration, RemovalPolicy } from "aws-cdk-lib";
import type { Table } from "aws-cdk-lib/aws-dynamodb";
import {
  Architecture,
  FunctionUrlAuthType,
  type IFunctionUrl,
  InvokeMode,
  Runtime,
} from "aws-cdk-lib/aws-lambda";
import { NodejsFunction, OutputFormat } from "aws-cdk-lib/aws-lambda-nodejs";
import { LogGroup, RetentionDays } from "aws-cdk-lib/aws-logs";
import { Secret } from "aws-cdk-lib/aws-secretsmanager";
import { StringParameter } from "aws-cdk-lib/aws-ssm";
import { Construct } from "constructs";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));

/** Names of SSM SecureString parameters. A provider without one is off. */
export type ProviderKeyParams = {
  readonly anthropicKeyParam?: string;
  readonly openaiKeyParam?: string;
};

export type GatewayProps = ProviderKeyParams & {
  readonly tables: Readonly<Record<TableId, Table>>;
};

export class Gateway extends Construct {
  readonly functionUrl: IFunctionUrl;
  /** Shared by CloudFront and the function, so only CloudFront gets through. */
  readonly originSecret: Secret;

  constructor(scope: Construct, id: string, props: GatewayProps) {
    super(scope, id);

    this.originSecret = new Secret(this, "OriginSecret", {
      generateSecretString: { passwordLength: 48, excludePunctuation: true },
    });

    const handler = new NodejsFunction(this, "Function", {
      entry: `${repoRoot}apps/gateway/src/lambda.ts`,
      projectRoot: repoRoot,
      depsLockFilePath: `${repoRoot}pnpm-lock.yaml`,
      runtime: Runtime.NODEJS_26_X,
      architecture: Architecture.ARM_64,
      memorySize: 512,
      timeout: Duration.minutes(5),
      logGroup: new LogGroup(this, "Logs", {
        retention: RetentionDays.ONE_MONTH,
        removalPolicy: RemovalPolicy.DESTROY,
      }),
      environment: { [ORIGIN_SECRET_ARN_ENV]: this.originSecret.secretArn },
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

    for (const [tableId, table] of Object.entries(props.tables)) {
      handler.addEnvironment(TABLE_ENV[tableId as TableId], table.tableName);
      table.grantReadWriteData(handler);
    }
    this.originSecret.grantRead(handler);

    const keyParams = [
      [ANTHROPIC_KEY_PARAM_ENV, props.anthropicKeyParam],
      [OPENAI_KEY_PARAM_ENV, props.openaiKeyParam],
    ] as const;
    for (const [envName, parameterName] of keyParams) {
      if (parameterName === undefined) continue;
      handler.addEnvironment(envName, parameterName);
      StringParameter.fromSecureStringParameterAttributes(this, envName, {
        parameterName,
      }).grantRead(handler);
    }

    this.functionUrl = handler.addFunctionUrl({
      // CloudFront cannot sign SDK POSTs, so the function checks a header.
      authType: FunctionUrlAuthType.NONE,
      invokeMode: InvokeMode.RESPONSE_STREAM,
    });
  }
}
