import {
  AdminAddUserToGroupCommand,
  AdminCreateUserCommand,
  AdminGetUserCommand,
  AdminSetUserPasswordCommand,
  UsernameExistsException,
} from "@aws-sdk/client-cognito-identity-provider";
import { aliasId, type Caller } from "@gateway/core";
import { describe, expect, it } from "vitest";
import {
  type CreateUserDeps,
  type CreateUserInput,
  createUser,
} from "../lib/create-user.js";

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

  const deps: CreateUserDeps = {
    cognito: { send: send as CreateUserDeps["cognito"]["send"] },
    store: {
      listCallers: async () => [...callers.values()],
      listAliases: async () => [
        {
          id: aliasId("fast"),
          provider: "anthropic",
          upstreamModel: "up",
          status: "active",
        },
      ],
      putCaller: async (caller) => void callers.set(caller.id, caller),
    },
    userPoolId: "pool",
  };
  return { users, callers, deps };
}

const person = { name: "Ann", grants: [], limit: null };
const input: CreateUserInput = {
  username: "ann",
  password: "first",
  admin: true,
  person,
};
const staff: CreateUserInput = {
  ...input,
  admin: false,
  person: {
    name: "Ann",
    grants: [aliasId("fast")],
    limit: { tokens: 500, period: "day" },
  },
};

describe("createUser", () => {
  it("makes an admin user and a matching person caller", async () => {
    const w = world();

    await createUser(w.deps, input);

    expect(w.users.get("ann")).toEqual({
      password: "first",
      groups: new Set(["admins"]),
    });
    expect([...w.callers.values()]).toMatchObject([
      {
        id: "admin-sub-ann",
        kind: "person",
        name: "Ann",
        cognitoSub: "sub-ann",
      },
    ]);
  });

  it("makes a staff user outside the admins group", async () => {
    const w = world();

    await createUser(w.deps, staff);

    expect(w.users.get("ann")?.groups).toEqual(new Set());
    expect([...w.callers.values()]).toMatchObject([
      {
        id: "staff-sub-ann",
        grants: ["fast"],
        limit: { tokens: 500, period: "day" },
        status: "active",
      },
    ]);
  });

  it("can make a user with no caller", async () => {
    const w = world();
    const { person: _none, ...bare } = staff;

    await expect(createUser(w.deps, bare)).resolves.toEqual({
      sub: "sub-ann",
    });
    expect(w.callers.size).toBe(0);
  });

  it("creates nothing for a grant that names no alias", async () => {
    const w = world();

    await expect(
      createUser(w.deps, {
        ...staff,
        person: { name: "Ann", grants: [aliasId("typo")], limit: null },
      }),
    ).rejects.toThrow("unknown model alias: typo");
    expect(w.users.size).toBe(0);
    expect(w.callers.size).toBe(0);
  });

  it("converges on rerun and keeps the caller's edits", async () => {
    const w = world();
    const first = await createUser(w.deps, input);
    const caller = w.callers.get(first.callerId ?? "");
    if (caller === undefined) throw new Error("no caller");
    w.callers.set(caller.id, { ...caller, name: "Edited" });

    const second = await createUser(w.deps, { ...input, password: "second" });

    expect(second).toEqual(first);
    expect(w.users.get("ann")?.password).toBe("second");
    expect([...w.callers.values()]).toMatchObject([{ name: "Edited" }]);
  });
});
