// What the live checks share: environment, reporting, sign-in and requests.
import {
  CognitoIdentityProviderClient,
  InitiateAuthCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import type { z } from "zod";

export function env(name: string, fallback?: string): string {
  const value = process.env[name] || fallback;
  if (!value) throw new Error(`missing environment variable ${name}`);
  return value;
}

export function check(ok: boolean, message: string): asserts ok {
  if (!ok) throw new Error(message);
}

export async function step<T>(name: string, run: () => Promise<T>): Promise<T> {
  try {
    const value = await run();
    console.log(`PASS  ${name}`);
    return value;
  } catch (error) {
    console.log(`FAIL  ${name}`);
    throw error;
  }
}

export async function accessToken(
  region: string,
  clientId: string,
  username: string,
  password: string,
): Promise<string> {
  const { AuthenticationResult } = await new CognitoIdentityProviderClient({
    region,
  }).send(
    new InitiateAuthCommand({
      ClientId: clientId,
      AuthFlow: "USER_PASSWORD_AUTH",
      AuthParameters: { USERNAME: username, PASSWORD: password },
    }),
  );
  const access = AuthenticationResult?.AccessToken;
  check(access !== undefined, "Cognito returned no access token");
  return access;
}

export function apiClient(baseUrl: string, token: string) {
  const send = (method: string, path: string, body?: unknown) =>
    fetch(`${baseUrl.replace(/\/$/, "")}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  /** A request that must succeed, parsed. */
  const call = async <T>(
    schema: z.ZodType<T>,
    method: string,
    path: string,
    body?: unknown,
  ): Promise<T> => {
    const response = await send(method, path, body);
    const text = await response.text();
    check(
      response.ok,
      `${method} ${path} answered ${response.status}: ${text.slice(0, 500)}`,
    );
    return schema.parse(JSON.parse(text));
  };

  return { send, call };
}
