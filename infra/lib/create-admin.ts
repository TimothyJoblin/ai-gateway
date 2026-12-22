import {
  AdminAddUserToGroupCommand,
  AdminCreateUserCommand,
  AdminGetUserCommand,
  AdminSetUserPasswordCommand,
  type CognitoIdentityProviderClient,
  UsernameExistsException,
} from "@aws-sdk/client-cognito-identity-provider";
import { ADMIN_GROUP } from "@gateway/admin-api/contract";
import { callerId } from "@gateway/core";
import type { AdminReads, AdminWrites } from "@gateway/storage";

export type CreateAdminDeps = {
  readonly cognito: Pick<CognitoIdentityProviderClient, "send">;
  readonly store: Pick<AdminReads, "listCallers"> &
    Pick<AdminWrites, "putCaller">;
  readonly userPoolId: string;
};

export type CreateAdminInput = {
  readonly username: string;
  readonly password: string;
  readonly name: string;
};

/**
 * Makes a user who can use the admin API, with a person caller to match. A
 * rerun sets the password again and leaves an existing caller as it is.
 */
export async function createAdmin(
  { cognito, store, userPoolId }: CreateAdminDeps,
  { username, password, name }: CreateAdminInput,
): Promise<{ callerId: string }> {
  const user = { UserPoolId: userPoolId, Username: username };
  try {
    await cognito.send(
      new AdminCreateUserCommand({ ...user, MessageAction: "SUPPRESS" }),
    );
  } catch (error) {
    if (!(error instanceof UsernameExistsException)) throw error;
  }
  await cognito.send(
    new AdminSetUserPasswordCommand({
      ...user,
      Password: password,
      Permanent: true,
    }),
  );
  await cognito.send(
    new AdminAddUserToGroupCommand({ ...user, GroupName: ADMIN_GROUP }),
  );
  const { UserAttributes } = await cognito.send(new AdminGetUserCommand(user));
  const sub = UserAttributes?.find((a) => a.Name === "sub")?.Value;
  if (!sub) throw new Error(`user ${username} has no sub`);

  const existing = (await store.listCallers()).find(
    (caller) => caller.kind === "person" && caller.cognitoSub === sub,
  );
  if (existing !== undefined) return { callerId: existing.id };

  // Derived from the sub, so two interrupted runs cannot make two callers.
  const id = callerId(`admin-${sub}`);
  await store.putCaller({
    kind: "person",
    id,
    name,
    cognitoSub: sub,
    grants: [],
    limit: null,
    status: "active",
  });
  return { callerId: id };
}
