import { type FormEvent, useState } from "react";
import {
  CognitoError,
  type Session,
  type SignInResult,
  setNewPassword,
  signIn,
} from "../auth.js";
import { Brand } from "../components/brand.js";
import { ErrorNote } from "../components/dialog.js";
import type { Config } from "../config.js";
import { useAction } from "../hooks.js";

type Challenge = Extract<SignInResult, { kind: "new-password" }>;

export function SignInPage({
  config,
  session,
}: {
  readonly config: Config;
  readonly session: Session;
}) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [fresh, setFresh] = useState("");
  const [challenge, setChallenge] = useState<Challenge>();
  const { busy, error, run } = useAction();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const result = await (challenge === undefined
        ? signIn(config, username, password)
        : setNewPassword(config, challenge, fresh)
      ).catch((failed) => {
        // Cognito's own words for a wrong password, without its type name.
        if (failed instanceof CognitoError) throw new Error(failed.message);
        throw failed;
      });
      if (result.kind === "signed-in") session.signedIn(result.tokens);
      else setChallenge(result);
    });
  };

  return (
    <div className="sign-in">
      <form className="sign-in-card" onSubmit={submit}>
        <Brand />
        {challenge === undefined ? (
          <>
            <h1>Sign in</h1>
            <label className="field">
              Username
              <input
                autoComplete="username"
                autoCapitalize="none"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            </label>
            <label className="field">
              Password
              <input
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
          </>
        ) : (
          <>
            <h1>Set a new password</h1>
            <p className="hint">
              Your temporary password works once. Choose your own to finish
              signing in.
            </p>
            <label className="field">
              New password
              <input
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                value={fresh}
                onChange={(e) => setFresh(e.target.value)}
              />
            </label>
          </>
        )}
        <ErrorNote message={error} />
        <button
          type="submit"
          className="button button-primary button-wide"
          disabled={busy}
        >
          {challenge === undefined ? "Sign in" : "Set password and sign in"}
        </button>
      </form>
    </div>
  );
}
