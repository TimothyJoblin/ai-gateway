import type { TableId } from "@gateway/storage";
import { CfnOutput, Stack, type StackProps } from "aws-cdk-lib";
import type { Construct } from "constructs";
import { Auth } from "./auth.js";
import { GATEWAY_URL_OUTPUT, TABLE_OUTPUTS } from "./config.js";
import { Data } from "./data.js";
import { Edge } from "./edge.js";
import { Gateway, type ProviderKeyParams } from "./gateway.js";

export type GatewayStackProps = StackProps & ProviderKeyParams;

export class GatewayStack extends Stack {
  constructor(scope: Construct, id: string, props: GatewayStackProps) {
    super(scope, id, props);

    const data = new Data(this, "Data");
    const auth = new Auth(this, "Auth");
    const gateway = new Gateway(this, "Gateway", {
      ...props,
      tables: data.tables,
    });
    const edge = new Edge(this, "Edge", gateway);

    const output = (name: string, value: string) =>
      new CfnOutput(this, name, { value });
    output(
      GATEWAY_URL_OUTPUT,
      `https://${edge.distribution.distributionDomainName}`,
    );
    output("FunctionUrl", gateway.functionUrl.url);
    for (const [tableId, name] of Object.entries(TABLE_OUTPUTS)) {
      output(name, data.tables[tableId as TableId].tableName);
    }
    output("UserPoolId", auth.userPool.userPoolId);
    output("UserPoolClientId", auth.client.userPoolClientId);
  }
}
