import {
  CONNECTION_KEY_PREFIX_ENV,
  TABLE_ENV,
  USER_POOL_ENV,
} from "@gateway/admin-api/contract";
import type { TableId } from "@gateway/storage";
import { Duration, Stack } from "aws-cdk-lib";
import {
  CorsHttpMethod,
  HttpApi,
  HttpMethod,
} from "aws-cdk-lib/aws-apigatewayv2";
import { HttpJwtAuthorizer } from "aws-cdk-lib/aws-apigatewayv2-authorizers";
import { HttpLambdaIntegration } from "aws-cdk-lib/aws-apigatewayv2-integrations";
import type { Table } from "aws-cdk-lib/aws-dynamodb";
import { Construct } from "constructs";
import { AppFunction } from "./app-function.js";
import type { Auth } from "./auth.js";
import { connectionKeys } from "./connection-keys.js";

export type AdminProps = {
  readonly tables: Readonly<Record<TableId, Table>>;
  readonly auth: Auth;
  /** Web pages that may call the API from a browser. */
  readonly allowOrigins: readonly string[];
};

/** The admin API: an HTTP API that only takes this user pool's tokens. */
export class Admin extends Construct {
  readonly api: HttpApi;

  constructor(scope: Construct, id: string, props: AdminProps) {
    const { tables, auth, allowOrigins } = props;
    super(scope, id);

    // An HTTP API gives up after 30 seconds, so the function need not run on.
    const handler = new AppFunction(this, "Function", {
      entry: "apps/admin-api/src/lambda.ts",
      timeout: Duration.seconds(29),
    });
    for (const [tableId, table] of Object.entries(tables)) {
      handler.addEnvironment(TABLE_ENV[tableId as TableId], table.tableName);
    }
    tables.callers.grantReadWriteData(handler);
    tables.connections.grantReadWriteData(handler);
    tables.keys.grantReadWriteData(handler);
    tables.models.grantReadWriteData(handler);
    tables.usage.grantReadData(handler);
    // Write and remove only. No route ever needs to read an upstream key.
    const keys = connectionKeys(this);
    handler.addEnvironment(CONNECTION_KEY_PREFIX_ENV, keys.prefix);
    keys.grant(handler, "ssm:PutParameter", "ssm:DeleteParameter");
    handler.addEnvironment(USER_POOL_ENV, auth.userPool.userPoolId);
    auth.userPool.grant(handler, "cognito-idp:ListUsers");

    const authorizer = new HttpJwtAuthorizer(
      "Cognito",
      `https://cognito-idp.${Stack.of(this).region}.amazonaws.com/${auth.userPool.userPoolId}`,
      { jwtAudience: [auth.client.userPoolClientId] },
    );
    this.api = new HttpApi(this, "Api", {
      corsPreflight: {
        allowOrigins: [...allowOrigins],
        allowMethods: [
          CorsHttpMethod.GET,
          CorsHttpMethod.POST,
          CorsHttpMethod.PATCH,
          CorsHttpMethod.DELETE,
        ],
        allowHeaders: ["authorization", "content-type"],
      },
    });
    // Named methods rather than ANY, so OPTIONS stays open for preflights.
    this.api.addRoutes({
      path: "/{proxy+}",
      methods: [
        HttpMethod.GET,
        HttpMethod.POST,
        HttpMethod.PATCH,
        HttpMethod.DELETE,
      ],
      integration: new HttpLambdaIntegration("Handler", handler),
      authorizer,
    });
  }
}
