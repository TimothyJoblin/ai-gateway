// Creates or updates a staff user (not an admin) in the deployed stack.
//
//   USER_PASSWORD=... pnpm create-user --username bo
//
// With --caller it also makes the person who may use the gateway:
//
//   ... --caller [--name "Bo Ng"] [--grant claude-standard]... \
//       [--limit 100000 [--period day|month]]
import { parseArgs } from "node:util";
import { CognitoIdentityProviderClient } from "@aws-sdk/client-cognito-identity-provider";
import { aliasId, type Limit } from "@gateway/core";
import {
  DEFAULT_REGION,
  USER_POOL_CLIENT_OUTPUT,
  USER_POOL_OUTPUT,
  WEB_URL_OUTPUT,
} from "../lib/config.js";
import { createUser } from "../lib/create-user.js";
import { readStack } from "./stack-outputs.js";

const { values } = parseArgs({
  options: {
    region: { type: "string", default: DEFAULT_REGION },
    username: { type: "string" },
    password: { type: "string" },
    caller: { type: "boolean", default: false },
    name: { type: "string" },
    grant: { type: "string", multiple: true, default: [] },
    limit: { type: "string" },
    period: { type: "string", default: "month" },
  },
});
const { region, username } = values;
const password = values.password ?? process.env.USER_PASSWORD;
if (!username) throw new Error("--username is required");
if (!password) throw new Error("set USER_PASSWORD or pass --password");
if (!values.caller && (values.grant.length > 0 || values.limit)) {
  throw new Error("--grant and --limit need --caller");
}

function parseLimit(tokens: string | undefined, period: string): Limit | null {
  if (tokens === undefined) return null;
  const count = Number(tokens);
  if (!Number.isSafeInteger(count) || count <= 0) {
    throw new Error(`--limit must be a positive whole number, not ${tokens}`);
  }
  if (period !== "day" && period !== "month") {
    throw new Error(`--period must be day or month, not ${period}`);
  }
  return { tokens: count, period };
}

const person = values.caller
  ? {
      name: values.name ?? username,
      grants: [...new Set(values.grant.map(aliasId))],
      limit: parseLimit(values.limit, values.period),
    }
  : undefined;

const { output, store } = await readStack(region);
const { sub, callerId } = await createUser(
  {
    cognito: new CognitoIdentityProviderClient({ region }),
    store,
    userPoolId: output(USER_POOL_OUTPUT),
  },
  {
    username,
    password,
    admin: false,
    ...(person === undefined ? {} : { person }),
  },
);

console.log(`user: ${username} (sub ${sub})`);
if (callerId !== undefined) console.log(`CALLER_ID=${callerId}`);
console.log(`WEB_URL=${output(WEB_URL_OUTPUT)}`);
console.log(`USER_POOL_CLIENT_ID=${output(USER_POOL_CLIENT_OUTPUT)}`);
