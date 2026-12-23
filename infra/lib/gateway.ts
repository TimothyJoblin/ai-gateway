import {
  ANTHROPIC_KEY_PARAM_ENV,
  CONNECTION_KEY_PREFIX_ENV,
  OPENAI_KEY_PARAM_ENV,
  ORIGIN_SECRET_ARN_ENV,
  TABLE_ENV,
} from "@gateway/gateway/contract";
import type { TableId } from "@gateway/storage";
import { Duration } from "aws-cdk-lib";
import type { Table } from "aws-cdk-lib/aws-dynamodb";
import {
  FunctionUrlAuthType,
  type IFunctionUrl,
  InvokeMode,
} from "aws-cdk-lib/aws-lambda";
import { Secret } from "aws-cdk-lib/aws-secretsmanager";
import { StringParameter } from "aws-cdk-lib/aws-ssm";
import { Construct } from "constructs";
import { AppFunction } from "./app-function.js";
import { connectionKeys } from "./connection-keys.js";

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

    const handler = new AppFunction(this, "Function", {
      entry: "apps/gateway/src/lambda.ts",
      timeout: Duration.minutes(5),
      environment: { [ORIGIN_SECRET_ARN_ENV]: this.originSecret.secretArn },
    });

    for (const [tableId, table] of Object.entries(props.tables)) {
      handler.addEnvironment(TABLE_ENV[tableId as TableId], table.tableName);
      if (tableId === "connections") table.grantReadData(handler);
      else table.grantReadWriteData(handler);
    }
    const keys = connectionKeys(this);
    handler.addEnvironment(CONNECTION_KEY_PREFIX_ENV, keys.prefix);
    keys.grant(handler, "ssm:GetParameter");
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
