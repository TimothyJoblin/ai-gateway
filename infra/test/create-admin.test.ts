import {
  AdminAddUserToGroupCommand,
  AdminCreateUserCommand,
  AdminGetUserCommand,
  AdminSetUserPasswordCommand,
  UsernameExistsException,
} from "@aws-sdk/client-cognito-identity-provider";
import type { Caller } from "@gateway/core";
import { describe, expect, it } from "vitest";
import { type CreateAdminDeps, createAdmin } from "../lib/create-admin.js";

type User = { password?: string; groups: Set<string> };

function world() {
  const users = new Map<string, User>();
  const callers = new Map<string, Caller>();

  const send = async (command: unknown): Promise<object> => {
    if (command instanceof AdminCreateUserCommand) {
      const username = command.input.Username ?? "";
      if (users.has(username)) {
        throw new UsernameExistsException({ $metadata: {}, message: "exists" });
      }
      users.set(username, { groups: new Set() });
      return {};
    }
    const user = (input: { Username?: string | undefined }) => {
      const found = users.get(input.Username ?? "");
      if (found === undefined) throw new Error("no such user");
      return found;
    };
    if (command instanceof AdminSetUserPasswordCommand) {
      const found = user(command.input);
      if (command.input.Permanent)
        found.password = command.input.Password ?? "";
      return {};
    }
    if (command instanceof AdminAddUserToGroupCommand) {
      user(command.input).groups.add(command.input.GroupName ?? "");
      return {};
    }
    if (command instanceof AdminGetUserCommand) {
      user(command.input);
      return {
        UserAttributes: [
          { Name: "sub", Value: `sub-${command.input.Username}` },
        ],
      };
    }
    throw new Error("unexpected command");
  };

  const deps: CreateAdminDeps = {
    cognito: { send: send as CreateAdminDeps["cognito"]["send"] },
    store: {
      listCallers: async () => [...callers.values()],
      putCaller: async (caller) => void callers.set(caller.id, caller),
    },
    userPoolId: "pool",
  };
  return { users, callers, deps };
}

const input = { username: "ann", password: "first", name: "Ann" };

describe("createAdmin", () => {
  it("makes an admin user and a matching person caller", async () => {
    const w = world();

    await createAdmin(w.deps, input);

    expect(w.users.get("ann")).toEqual({
      password: "first",
      groups: new Set(["admins"]),
    });
    expect([...w.callers.values()]).toMatchObject([
      { kind: "person", name: "Ann", cognitoSub: "sub-ann" },
    ]);
  });

  it("converges on rerun and keeps the caller's edits", async () => {
    const w = world();
    const first = await createAdmin(w.deps, input);
    const caller = w.callers.get(first.callerId);
    if (caller === undefined) throw new Error("no caller");
    w.callers.set(caller.id, { ...caller, name: "Edited" });

    const second = await createAdmin(w.deps, { ...input, password: "second" });

    expect(second).toEqual(first);
    expect(w.users.get("ann")?.password).toBe("second");
    expect([...w.callers.values()]).toMatchObject([{ name: "Edited" }]);
  });
});
