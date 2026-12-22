import {
  type CognitoIdentityProviderClient,
  ListUsersCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import type { PoolUser } from "./store.js";

/** Every user in the pool. Cognito hands them out a page at a time. */
export function listPoolUsers(
  cognito: Pick<CognitoIdentityProviderClient, "send">,
  userPoolId: string,
): () => Promise<PoolUser[]> {
  return async () => {
    const users: PoolUser[] = [];
    let token: string | undefined;
    do {
      const page = await cognito.send(
        new ListUsersCommand({
          UserPoolId: userPoolId,
          ...(token === undefined ? {} : { PaginationToken: token }),
        }),
      );
      for (const { Username: username, Attributes } of page.Users ?? []) {
        const attribute = (name: string) =>
          Attributes?.find((a) => a.Name === name)?.Value;
        const sub = attribute("sub");
        if (username === undefined || sub === undefined) {
          throw new Error("Cognito returned a user with no username or sub");
        }
        const email = attribute("email");
        users.push({
          username,
          sub,
          ...(email === undefined ? {} : { email }),
        });
      }
      token = page.PaginationToken;
    } while (token !== undefined);
    return users;
  };
}
