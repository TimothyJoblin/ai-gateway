import { RemovalPolicy } from "aws-cdk-lib";
import {
  CfnUserPoolGroup,
  UserPool,
  type UserPoolClient,
} from "aws-cdk-lib/aws-cognito";
import { Construct } from "constructs";

/** Sign-in for the admin API and web page. Nothing calls it yet. */
export class Auth extends Construct {
  readonly userPool: UserPool;
  readonly client: UserPoolClient;

  constructor(scope: Construct, id: string) {
    super(scope, id);
    this.userPool = new UserPool(this, "Users", {
      selfSignUpEnabled: false,
      signInAliases: { username: true },
      removalPolicy: RemovalPolicy.DESTROY,
    });
    new CfnUserPoolGroup(this, "Admins", {
      userPoolId: this.userPool.userPoolId,
      groupName: "admins",
    });
    this.client = this.userPool.addClient("Web", {
      generateSecret: false,
      authFlows: { userSrp: true },
      disableOAuth: true,
    });
  }
}
