import { Stack } from "aws-cdk-lib";
import { type IGrantable, PolicyStatement } from "aws-cdk-lib/aws-iam";
import type { Construct } from "constructs";

/**
 * Where this stack's upstream keys live in SSM. The admin function makes the
 * parameters at run time, so the stack neither creates nor deletes them.
 */
export function connectionKeys(scope: Construct) {
  const stack = Stack.of(scope);
  const path = `${stack.stackName}/connections`;
  const arn = stack.formatArn({
    service: "ssm",
    resource: "parameter",
    resourceName: `${path}/*`,
  });
  return {
    prefix: `/${path}`,
    grant(grantee: IGrantable, ...actions: string[]): void {
      grantee.grantPrincipal.addToPrincipalPolicy(
        new PolicyStatement({ actions, resources: [arn] }),
      );
    },
  };
}
