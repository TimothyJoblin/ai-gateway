import { ORIGIN_SECRET_HEADER } from "@gateway/gateway/contract";
import { Duration } from "aws-cdk-lib";
import {
  AllowedMethods,
  CachePolicy,
  Distribution,
  OriginRequestPolicy,
  ViewerProtocolPolicy,
} from "aws-cdk-lib/aws-cloudfront";
import { FunctionUrlOrigin } from "aws-cdk-lib/aws-cloudfront-origins";
import type { IFunctionUrl } from "aws-cdk-lib/aws-lambda";
import type { Secret } from "aws-cdk-lib/aws-secretsmanager";
import { Construct } from "constructs";

export type EdgeProps = {
  readonly functionUrl: IFunctionUrl;
  readonly originSecret: Secret;
};

export class Edge extends Construct {
  readonly distribution: Distribution;

  constructor(scope: Construct, id: string, props: EdgeProps) {
    super(scope, id);
    this.distribution = new Distribution(this, "Distribution", {
      defaultBehavior: {
        origin: new FunctionUrlOrigin(props.functionUrl, {
          customHeaders: {
            // Renders as a CloudFormation dynamic reference, not the value.
            [ORIGIN_SECRET_HEADER]:
              props.originSecret.secretValue.unsafeUnwrap(),
          },
          // How long a non-streaming reply may take to start. The default of
          // 30s cuts off long model calls, and 120s is the most an account
          // gets without a quota increase.
          readTimeout: Duration.seconds(120),
        }),
        allowedMethods: AllowedMethods.ALLOW_ALL,
        cachePolicy: CachePolicy.CACHING_DISABLED,
        originRequestPolicy: OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
        // A redirect would mean the key already crossed the network in clear.
        viewerProtocolPolicy: ViewerProtocolPolicy.HTTPS_ONLY,
        compress: false,
      },
    });
  }
}
