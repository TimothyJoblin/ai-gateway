import { App } from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import { beforeAll, describe, expect, it } from "vitest";
import type { ProviderKeyParams } from "../lib/gateway.js";
import { GatewayStack } from "../lib/stack.js";

function synth(params: ProviderKeyParams = {}): Template {
  // Skip esbuild here. `cdk synth` is what proves the function bundles.
  const app = new App({ context: { "aws:cdk:bundling-stacks": [] } });
  return Template.fromStack(
    new GatewayStack(app, "Test", {
      env: { region: "ap-southeast-2" },
      ...params,
    }),
  );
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
    const [fn] = Object.values(
      withOpenai.findResources("AWS::Lambda::Function"),
    );
    const env = fn?.Properties.Environment.Variables;
    const [secretId] = Object.keys(
      withOpenai.findResources("AWS::SecretsManager::Secret"),
    );

    expect(env.ORIGIN_SECRET_ARN).toEqual({ Ref: secretId });
    expect(env.OPENAI_KEY_PARAM).toBe("/gateway/openai");
    expect(JSON.stringify(env)).not.toContain("resolve:");
  });

  it("leaves a provider off without its parameter name", () => {
    const [fn] = Object.values(template.findResources("AWS::Lambda::Function"));
    const env = fn?.Properties.Environment.Variables;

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
});
