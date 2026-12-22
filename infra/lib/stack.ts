import { fileURLToPath } from "node:url";
import type { TableId } from "@gateway/storage";
import { CfnOutput, Stack, type StackProps } from "aws-cdk-lib";
import type { Construct } from "constructs";
import { Admin } from "./admin.js";
import { Auth } from "./auth.js";
import {
  ADMIN_URL_OUTPUT,
  GATEWAY_URL_OUTPUT,
  TABLE_OUTPUTS,
  USER_POOL_CLIENT_OUTPUT,
  USER_POOL_OUTPUT,
  WEB_URL_OUTPUT,
} from "./config.js";
import { Data } from "./data.js";
import { Edge } from "./edge.js";
import { Gateway, type ProviderKeyParams } from "./gateway.js";
import { Web } from "./web.js";

// `cdk.json` builds the web page here before every synth.
const BUILT_SITE = fileURLToPath(
  new URL("../../apps/web/dist", import.meta.url),
);

// Where `vite dev` serves the page.
const DEV_ORIGIN = "http://localhost:5173";

export type GatewayStackProps = StackProps &
  ProviderKeyParams & {
    /** The built admin page. Tests point this somewhere else. */
    readonly siteDir?: string;
  };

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
    const web = new Web(this, "Web");
    const admin = new Admin(this, "Admin", {
      tables: data.tables,
      auth,
      allowOrigins: [web.url, DEV_ORIGIN],
    });
    web.publish(props.siteDir ?? BUILT_SITE, {
      region: this.region,
      userPoolId: auth.userPool.userPoolId,
      userPoolClientId: auth.client.userPoolClientId,
      adminApiUrl: admin.api.apiEndpoint,
    });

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
    output(ADMIN_URL_OUTPUT, admin.api.apiEndpoint);
    output(WEB_URL_OUTPUT, web.url);
    output(USER_POOL_OUTPUT, auth.userPool.userPoolId);
    output(USER_POOL_CLIENT_OUTPUT, auth.client.userPoolClientId);
  }
}
