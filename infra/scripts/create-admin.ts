// Creates or updates an admin user in the deployed stack.
//
//   ADMIN_PASSWORD=... pnpm create-admin --username ann [--name "Ann Lee"]
import { parseArgs } from "node:util";
import { CognitoIdentityProviderClient } from "@aws-sdk/client-cognito-identity-provider";
import {
  ADMIN_URL_OUTPUT,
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
    name: { type: "string" },
  },
});
const { region, username } = values;
const password = values.password ?? process.env.ADMIN_PASSWORD;
if (!username) throw new Error("--username is required");
if (!password) throw new Error("set ADMIN_PASSWORD or pass --password");

const { output, store } = await readStack(region);
const { callerId } = await createUser(
  {
    cognito: new CognitoIdentityProviderClient({ region }),
    store,
    userPoolId: output(USER_POOL_OUTPUT),
  },
  {
    username,
    password,
    admin: true,
    person: { name: values.name ?? username, grants: [], limit: null },
  },
);

console.log(`admin: ${username} (caller ${callerId})`);
console.log(`WEB_URL=${output(WEB_URL_OUTPUT)}`);
console.log(`ADMIN_API_URL=${output(ADMIN_URL_OUTPUT)}`);
console.log(`USER_POOL_CLIENT_ID=${output(USER_POOL_CLIENT_OUTPUT)}`);
