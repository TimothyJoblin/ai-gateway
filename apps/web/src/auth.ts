// Cognito sign-in over plain fetch. The password travels to Cognito over TLS.
// SRP would keep it off the wire, and a mockup does without that.
import { z } from "zod";
import type { Config } from "./config.js";

export type Tokens = {
  readonly idToken: string;
  readonly refreshToken: string;
};

export type SignInResult =
  | { readonly kind: "signed-in"; readonly tokens: Tokens }
  | {
      readonly kind: "new-password";
      readonly username: string;
      readonly session: string;
    };

export class CognitoError extends Error {
  override readonly name = "CognitoError";
  readonly type: string;

  constructor(type: string, message: string) {
    super(message);
    this.type = type;
  }
}

const reply = z.object({
  AuthenticationResult: z
    .object({ IdToken: z.string(), RefreshToken: z.string().optional() })
    .optional(),
  ChallengeName: z.string().optional(),
  Session: z.string().optional(),
});

const failure = z.object({
  __type: z.string(),
  message: z.string().optional(),
});

async function cognito(config: Config, action: string, body: object) {
  const response = await fetch(
    `https://cognito-idp.${config.region}.amazonaws.com/`,
    {
      method: "POST",
      headers: {
        "content-type": "application/x-amz-json-1.1",
        "x-amz-target": `AWSCognitoIdentityProviderService.${action}`,
      },
      body: JSON.stringify({ ClientId: config.userPoolClientId, ...body }),
    },
  );
  const json: unknown = await response.json();
  if (!response.ok) {
    const { __type, message } = failure.parse(json);
    throw new CognitoError(__type, message ?? __type);
  }
  return reply.parse(json);
}

function signedIn(
  result: z.infer<typeof reply>,
  username: string,
): SignInResult {
  const { AuthenticationResult: auth, ChallengeName, Session } = result;
  if (auth?.RefreshToken !== undefined) {
    return {
      kind: "signed-in",
      tokens: { idToken: auth.IdToken, refreshToken: auth.RefreshToken },
    };
  }
  if (ChallengeName === "NEW_PASSWORD_REQUIRED" && Session !== undefined) {
    return { kind: "new-password", username, session: Session };
  }
  throw new Error(
    `This page cannot finish the ${ChallengeName ?? "unknown"} sign-in step`,
  );
}

export async function signIn(
  config: Config,
  username: string,
  password: string,
): Promise<SignInResult> {
  const result = await cognito(config, "InitiateAuth", {
    AuthFlow: "USER_PASSWORD_AUTH",
    AuthParameters: { USERNAME: username, PASSWORD: password },
  });
  return signedIn(result, username);
}

export async function setNewPassword(
  config: Config,
  challenge: { readonly username: string; readonly session: string },
  password: string,
): Promise<SignInResult> {
  const result = await cognito(config, "RespondToAuthChallenge", {
    ChallengeName: "NEW_PASSWORD_REQUIRED",
    Session: challenge.session,
    ChallengeResponses: {
      USERNAME: challenge.username,
      NEW_PASSWORD: password,
    },
  });
  return signedIn(result, challenge.username);
}

const ADMIN_GROUP =
  "admins" satisfies typeof import("@gateway/admin-api/contract").ADMIN_GROUP;

const idClaims = z.object({
  "cognito:groups": z.array(z.string()).optional(),
});

/**
 * Whether to show the admin pages. It only reads the token, which proves
 * nothing. The API checks the group on every admin call.
 */
export function isAdmin(idToken: string | undefined): boolean {
  const payload = idToken?.split(".")[1];
  if (payload === undefined) return false;
  try {
    const json: unknown = JSON.parse(
      atob(payload.replaceAll("-", "+").replaceAll("_", "/")),
    );
    return (
      idClaims
        .safeParse(json)
        .data?.["cognito:groups"]?.includes(ADMIN_GROUP) ?? false
    );
  } catch {
    return false;
  }
}

const STORAGE_KEY = "gateway-admin.tokens";
const stored = z.object({ idToken: z.string(), refreshToken: z.string() });

export type Session = {
  idToken(): string | undefined;
  signedIn(tokens: Tokens): void;
  /** Gets a new ID token. False means the person must sign in again. */
  refresh(): Promise<boolean>;
  signOut(): void;
};

/** Tokens live in `sessionStorage`, so closing the tab signs out. */
export function createSession(
  config: Config,
  onChange: (signedIn: boolean) => void,
): Session {
  const read = (): Tokens | undefined => {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (raw === null) return undefined;
    return stored.safeParse(JSON.parse(raw)).data;
  };
  const write = (tokens: Tokens) =>
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(tokens));
  const signOut = () => {
    sessionStorage.removeItem(STORAGE_KEY);
    onChange(false);
  };

  const exchange = async (): Promise<boolean> => {
    const tokens = read();
    if (tokens === undefined) return false;
    try {
      const { AuthenticationResult } = await cognito(config, "InitiateAuth", {
        AuthFlow: "REFRESH_TOKEN_AUTH",
        AuthParameters: { REFRESH_TOKEN: tokens.refreshToken },
      });
      if (AuthenticationResult === undefined) return false;
      // Signing out while this was in flight wins.
      if (read() === undefined) return false;
      write({ ...tokens, idToken: AuthenticationResult.IdToken });
      return true;
    } catch (error) {
      if (error instanceof CognitoError) return false;
      throw error;
    }
  };

  // Many requests can fail at once. They share one refresh.
  let pending: Promise<boolean> | undefined;

  return {
    idToken: () => read()?.idToken,
    signedIn(tokens) {
      write(tokens);
      onChange(true);
    },
    refresh() {
      pending ??= exchange().finally(() => {
        pending = undefined;
      });
      return pending;
    },
    signOut,
  };
}
