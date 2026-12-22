import { RemovalPolicy } from "aws-cdk-lib";
import {
  Distribution,
  ResponseHeadersPolicy,
  ViewerProtocolPolicy,
} from "aws-cdk-lib/aws-cloudfront";
import { S3BucketOrigin } from "aws-cdk-lib/aws-cloudfront-origins";
import { BlockPublicAccess, Bucket, type IBucket } from "aws-cdk-lib/aws-s3";
import {
  BucketDeployment,
  CacheControl,
  Source,
} from "aws-cdk-lib/aws-s3-deployment";
import { Construct } from "constructs";

/** What the page reads from /config.json. */
export type WebConfig = {
  readonly region: string;
  readonly userPoolId: string;
  readonly userPoolClientId: string;
  readonly adminApiUrl: string;
};

/**
 * The admin page: a private bucket behind its own distribution, apart from
 * the gateway's. Publishing is a second step, because the admin API needs
 * this URL for CORS and the page's config needs the admin API's URL.
 */
export class Web extends Construct {
  readonly url: string;
  private readonly bucket: IBucket;
  private readonly distribution: Distribution;

  constructor(scope: Construct, id: string) {
    super(scope, id);
    // aws-cdk-lib's own `Bucket` and `IBucket` types clash under
    // `exactOptionalPropertyTypes`, so it is held as the interface.
    this.bucket = new Bucket(this, "Site", {
      blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      // Holds only what a deploy puts there.
      removalPolicy: RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    }) as IBucket;
    this.distribution = new Distribution(this, "Distribution", {
      defaultRootObject: "index.html",
      defaultBehavior: {
        origin: S3BucketOrigin.withOriginAccessControl(this.bucket),
        viewerProtocolPolicy: ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        responseHeadersPolicy: ResponseHeadersPolicy.SECURITY_HEADERS,
      },
      // S3 answers 403 for a missing object when it may not be listed.
      errorResponses: [403, 404].map((httpStatus) => ({
        httpStatus,
        responseHttpStatus: 200,
        responsePagePath: "/index.html",
      })),
    });
    this.url = `https://${this.distribution.distributionDomainName}`;
  }

  /** Uploads the built page from `siteDir` with its config beside it. */
  publish(siteDir: string, config: WebConfig): void {
    new BucketDeployment(this, "Deployment", {
      destinationBucket: this.bucket,
      sources: [Source.asset(siteDir), Source.jsonData("config.json", config)],
      // Browsers check back each time, so a deploy shows at once.
      cacheControl: [CacheControl.noCache()],
      distribution: this.distribution,
    });
  }
}
