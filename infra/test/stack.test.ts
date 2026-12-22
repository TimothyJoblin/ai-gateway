import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { App } from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import { beforeAll, describe, expect, it } from "vitest";
import type { ProviderKeyParams } from "../lib/gateway.js";
import { GatewayStack } from "../lib/stack.js";

// Stands in for the built web page, which tests must not depend on.
const siteDir = mkdtempSync(join(tmpdir(), "site-"));
writeFileSync(join(siteDir, "index.html"), "<!doctype html>");

function synth(params: ProviderKeyParams = {}): Template {
  // Skip esbuild here. `cdk synth` is what proves the function bundles.
  const app = new App({ context: { "aws:cdk:bundling-stacks": [] } });
  return Template.fromStack(
    new GatewayStack(app, "Test", {
      env: { region: "ap-southeast-2" },
      siteDir,
      ...params,
    }),
  );
}

// The gateway function is the one that holds the origin secret's ARN.
function gatewayEnv(of: Template) {
  const functions = Object.values(of.findResources("AWS::Lambda::Function"));
  const fn = functions.find(
    (f) => f.Properties.Environment?.Variables.ORIGIN_SECRET_ARN,
  );
  return fn?.Properties.Environment.Variables;
}

let template: Template;
let withOpenai: Template;

beforeAll(() => {
  template = synth();
  withOpenai = synth({ openaiKeyParam: "/gateway/openai" });
});

describe("gateway stack", () => {
  it("streams from the function URL", () => {
    template.hasResourceProperties("AWS::Lambda::Url", {
      AuthType: "NONE",
      InvokeMode: "RESPONSE_STREAM",
    });
  });

  it("keeps point-in-time recovery on all four tables", () => {
    template.resourceCountIs("AWS::DynamoDB::Table", 4);
    template.allResourcesProperties("AWS::DynamoDB::Table", {
      BillingMode: "PAY_PER_REQUEST",
      PointInTimeRecoverySpecification: { PointInTimeRecoveryEnabled: true },
    });
  });

  it("has CloudFront add the origin secret by reference", () => {
    template.hasResourceProperties("AWS::CloudFront::Distribution", {
      DistributionConfig: {
        Origins: [
          Match.objectLike({
            OriginCustomHeaders: [
              {
                HeaderName: "x-origin-secret",
                HeaderValue: {
                  "Fn::Join": [
                    "",
                    Match.arrayWith(["{{resolve:secretsmanager:"]),
                  ],
                },
              },
            ],
          }),
        ],
      },
    });
  });

  it("gives the function the secret's ARN and no secret value", () => {
    const env = gatewayEnv(withOpenai);
    const [secretId] = Object.keys(
      withOpenai.findResources("AWS::SecretsManager::Secret"),
    );

    expect(env.ORIGIN_SECRET_ARN).toEqual({ Ref: secretId });
    expect(env.OPENAI_KEY_PARAM).toBe("/gateway/openai");
    expect(JSON.stringify(env)).not.toContain("resolve:");
  });

  it("leaves a provider off without its parameter name", () => {
    const env = gatewayEnv(template);

    expect(env).not.toHaveProperty("OPENAI_KEY_PARAM");
    expect(env).not.toHaveProperty("ANTHROPIC_KEY_PARAM");
    expect(JSON.stringify(template.toJSON())).not.toContain("ssm:GetParameter");
  });

  it("lets the function read the parameter it was given", () => {
    withOpenai.hasResourceProperties("AWS::IAM::Policy", {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: Match.arrayWith(["ssm:GetParameter"]),
            Resource: {
              "Fn::Join": [
                "",
                Match.arrayWith([
                  Match.stringLikeRegexp(":parameter/gateway/openai$"),
                ]),
              ],
            },
          }),
        ]),
      },
    });
  });

  it("closes sign-up and has an admins group", () => {
    template.hasResourceProperties("AWS::Cognito::UserPool", {
      AdminCreateUserConfig: { AllowAdminCreateUserOnly: true },
    });
    template.hasResourceProperties("AWS::Cognito::UserPoolGroup", {
      GroupName: "admins",
    });
    template.hasResourceProperties("AWS::Cognito::UserPoolClient", {
      GenerateSecret: false,
    });
  });

  it("lets scripts sign in with a password, and keeps SRP", () => {
    template.hasResourceProperties("AWS::Cognito::UserPoolClient", {
      ExplicitAuthFlows: Match.arrayWith([
        "ALLOW_USER_PASSWORD_AUTH",
        "ALLOW_USER_SRP_AUTH",
      ]),
    });
  });
});

describe("admin API", () => {
  it("puts the JWT authorizer on every route", () => {
    const [authorizerId] = Object.keys(
      template.findResources("AWS::ApiGatewayV2::Authorizer"),
    );
    const routes = Object.values(
      template.findResources("AWS::ApiGatewayV2::Route"),
    ).map((route) => route.Properties);

    // No ANY or $default route: it would catch the CORS preflight too.
    expect(routes.map((route) => route.RouteKey).sort()).toEqual([
      "DELETE /{proxy+}",
      "GET /{proxy+}",
      "PATCH /{proxy+}",
      "POST /{proxy+}",
    ]);
    for (const route of routes) {
      expect(route).toMatchObject({
        AuthorizationType: "JWT",
        AuthorizerId: { Ref: authorizerId },
      });
    }
  });

  it("accepts tokens from this pool's client only", () => {
    const [clientId] = Object.keys(
      template.findResources("AWS::Cognito::UserPoolClient"),
    );
    template.hasResourceProperties("AWS::ApiGatewayV2::Authorizer", {
      AuthorizerType: "JWT",
      JwtConfiguration: { Audience: [{ Ref: clientId }] },
    });
  });

  it("can read usage but not write it", () => {
    const policies = Object.entries(
      template.findResources("AWS::IAM::Policy"),
    ).filter(([id]) => id.startsWith("Admin"));
    const [usageTable] = Object.keys(
      template.findResources("AWS::DynamoDB::Table"),
    ).filter((id) => id.startsWith("Datausage"));
    const statements = policies.flatMap(
      ([, policy]) => policy.Properties.PolicyDocument.Statement,
    );
    const onUsage = statements.filter((statement) =>
      JSON.stringify(statement.Resource).includes(`"${usageTable}"`),
    );

    expect(onUsage).not.toHaveLength(0);
    for (const statement of onUsage) {
      expect(statement.Action).not.toContain("dynamodb:PutItem");
      expect(statement.Action).not.toContain("dynamodb:UpdateItem");
    }
  });
});

describe("admin API users", () => {
  const cognitoStatements = () =>
    Object.values(template.findResources("AWS::IAM::Policy"))
      .flatMap((policy) => policy.Properties.PolicyDocument.Statement)
      .filter((statement) =>
        JSON.stringify(statement.Action).includes("cognito-idp:"),
      );

  it("may list users on this pool, and do nothing else in Cognito", () => {
    const [pool] = Object.keys(
      template.findResources("AWS::Cognito::UserPool"),
    );

    expect(cognitoStatements()).toEqual([
      {
        Action: "cognito-idp:ListUsers",
        Effect: "Allow",
        Resource: { "Fn::GetAtt": [pool, "Arn"] },
      },
    ]);
  });

  it("tells the function which pool", () => {
    const [pool] = Object.keys(
      template.findResources("AWS::Cognito::UserPool"),
    );

    template.hasResourceProperties("AWS::Lambda::Function", {
      Environment: {
        Variables: Match.objectLike({ USER_POOL_ID: { Ref: pool } }),
      },
    });
  });
});

describe("admin web page", () => {
  const webDistribution = () => {
    const ids = Object.keys(
      template.findResources("AWS::CloudFront::Distribution"),
    ).filter((id) => id.startsWith("Web"));
    expect(ids).toHaveLength(1);
    return ids[0] ?? "";
  };

  it("keeps the bucket closed to the public", () => {
    template.resourceCountIs("AWS::S3::Bucket", 1);
    template.hasResourceProperties("AWS::S3::Bucket", {
      PublicAccessBlockConfiguration: {
        BlockPublicAcls: true,
        BlockPublicPolicy: true,
        IgnorePublicAcls: true,
        RestrictPublicBuckets: true,
      },
    });
  });

  it("reads the bucket through origin access control", () => {
    const [oac] = Object.keys(
      template.findResources("AWS::CloudFront::OriginAccessControl"),
    );
    const { DistributionConfig } = template.findResources(
      "AWS::CloudFront::Distribution",
    )[webDistribution()]?.Properties ?? { DistributionConfig: {} };

    expect(DistributionConfig.Origins).toEqual([
      expect.objectContaining({
        OriginAccessControlId: { "Fn::GetAtt": [oac, "Id"] },
      }),
    ]);
    expect(DistributionConfig.DefaultRootObject).toBe("index.html");
  });

  it("lets only the page and local dev call the admin API", () => {
    template.hasResourceProperties("AWS::ApiGatewayV2::Api", {
      CorsConfiguration: {
        AllowOrigins: [
          {
            "Fn::Join": [
              "",
              ["https://", { "Fn::GetAtt": [webDistribution(), "DomainName"] }],
            ],
          },
          "http://localhost:5173",
        ],
      },
    });
  });

  it("outputs the page's URL", () => {
    template.hasOutput("WebUrl", {});
  });
});
