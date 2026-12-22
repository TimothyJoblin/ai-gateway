import {
  AdminAddUserToGroupCommand,
  AdminCreateUserCommand,
  AdminGetUserCommand,
  AdminSetUserPasswordCommand,
  type CognitoIdentityProviderClient,
  UsernameExistsException,
} from "@aws-sdk/client-cognito-identity-provider";
import { ADMIN_GROUP } from "@gateway/admin-api/contract";
import { type AliasId, callerId, type Limit } from "@gateway/core";
import type { AdminReads, AdminWrites } from "@gateway/storage";

export type CreateUserDeps = {
  readonly cognito: Pick<CognitoIdentityProviderClient, "send">;
  readonly store: Pick<AdminReads, "listCallers" | "listAliases"> &
    Pick<AdminWrites, "putCaller">;
  readonly userPoolId: string;
};

export type CreateUserInput = {
  readonly username: string;
  readonly password: string;
  /** Adds the user to the admins group. */
  readonly admin: boolean;
  /** The person caller to link, when the user should have one. */
  readonly person?: {
    readonly name: string;
    readonly grants: readonly AliasId[];
    readonly limit: Limit | null;
  };
};

/**
 * Makes a sign-in user, with a person caller to match if asked. A rerun sets
 * the password again and leaves an existing caller as it is. It never takes a
 * group away.
 */
export async function createUser(
  { cognito, store, userPoolId }: CreateUserDeps,
  { username, password, admin, person }: CreateUserInput,
): Promise<{ sub: string; callerId?: string }> {
  if (person !== undefined && person.grants.length > 0) {
    const known = new Set((await store.listAliases()).map((a) => a.id));
    const unknown = person.grants.filter((grant) => !known.has(grant));
    if (unknown.length > 0) {
      throw new Error(`unknown model alias: ${unknown.join(", ")}`);
    }
  }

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
  if (admin) {
    await cognito.send(
      new AdminAddUserToGroupCommand({ ...user, GroupName: ADMIN_GROUP }),
    );
  }
  const { UserAttributes } = await cognito.send(new AdminGetUserCommand(user));
  const sub = UserAttributes?.find((a) => a.Name === "sub")?.Value;
  if (!sub) throw new Error(`user ${username} has no sub`);
  if (person === undefined) return { sub };

  const existing = (await store.listCallers()).find(
    (caller) => caller.kind === "person" && caller.cognitoSub === sub,
  );
  if (existing !== undefined) return { sub, callerId: existing.id };

  // Derived from the sub, so two interrupted runs cannot make two callers.
  const id = callerId(`${admin ? "admin" : "staff"}-${sub}`);
  await store.putCaller({
    kind: "person",
    id,
    name: person.name,
    cognitoSub: sub,
    grants: person.grants,
    limit: person.limit,
    status: "active",
  });
  return { sub, callerId: id };
}
