import type { ListUsersCommand } from "@aws-sdk/client-cognito-identity-provider";
import { expect, it } from "vitest";
import { listPoolUsers } from "./cognito.js";

const user = (name: string, email?: string) => ({
  Username: name,
  Attributes: [
    { Name: "sub", Value: `sub-${name}` },
    ...(email === undefined ? [] : [{ Name: "email", Value: email }]),
  ],
});

it("reads every page of the pool", async () => {
  const send = async (command: ListUsersCommand) => {
    expect(command.input.UserPoolId).toBe("pool");
    return command.input.PaginationToken === undefined
      ? { Users: [user("ann", "ann@example.com")], PaginationToken: "next" }
      : { Users: [user("ben")] };
  };

  await expect(
    listPoolUsers({ send: send as never }, "pool")(),
  ).resolves.toEqual([
    { username: "ann", sub: "sub-ann", email: "ann@example.com" },
    { username: "ben", sub: "sub-ben" },
  ]);
});
