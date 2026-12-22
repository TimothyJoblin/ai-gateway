import { ADMIN_GROUP } from "@gateway/admin-api/contract";
import { RemovalPolicy } from "aws-cdk-lib";
import {
  CfnUserPoolGroup,
  UserPool,
  type UserPoolClient,
} from "aws-cdk-lib/aws-cognito";
import { Construct } from "constructs";

/** Sign-in for the admin API and web page. */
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
      groupName: ADMIN_GROUP,
    });
    this.client = this.userPool.addClient("Web", {
      generateSecret: false,
      // Password auth lets scripts and curl sign in without SRP maths.
      authFlows: { userSrp: true, userPassword: true },
      disableOAuth: true,
    });
  }
}
