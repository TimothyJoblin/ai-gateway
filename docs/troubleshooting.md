# Troubleshooting

Each entry starts with what you see, then gives the cause and the fix. Most entries come from failures seen while building and deploying the gateway.

## AWS credentials and region

### A command fails with an expired token or no credentials

You see one of these messages:

- `ExpiredToken: The security token included in the request is expired`
- `CredentialsProviderError: Could not load credentials from any providers`
- `Unable to resolve AWS account to use`

Sessions from `aws login` and `aws sso login` expire. Sign in again, then check the session:

```sh
aws sts get-caller-identity
```

A long `cdk deploy` can outlive a short session. Sign in again just before you deploy.

### A script says the stack does not exist

`pnpm seed:aws`, `pnpm create-admin`, or `pnpm create-user` fails with `Stack with id AiGateway does not exist`, or with `stack AiGateway in <region> has no output ...`.

The script looked in another region. The scripts read `AWS_REGION` and use `ap-southeast-2` when it is not set. Set `AWS_REGION` to the region you deployed to, or pass `--region <region>` to the script.

### The deploy asks for bootstrapping

`pnpm deploy:aws` fails with `Has the environment been bootstrapped? Please run 'cdk bootstrap'`.

Bootstrap the account and region, as [Bootstrap the AWS CDK](deploy.md#bootstrap-the-aws-cdk) describes. Each region needs its own bootstrap. If `AWS_REGION` was not set when you bootstrapped, CDK used the region from your AWS profile, and the deploy uses `ap-southeast-2`. Set `AWS_REGION` and run both commands again.

### The deploy waits for an answer in CI

`cdk deploy` asks you to confirm IAM changes, and a CI job cannot answer. Add `--require-approval never` to `pnpm deploy:aws`.

### The deploy rejects the Lambda runtime

The functions run on the `nodejs26.x` runtime on ARM64. If CloudFormation reports that the runtime is not supported, the region does not offer it yet. Deploy to another region.

## Calls to the gateway

The gateway answers its own errors in the format of the endpoint you called. An error from the provider passes through in the provider's own words. If it quotes the upstream key, the gateway replaces the key with `[redacted]`. The message tells you which one answered.

| Status and code               | Message from the gateway                                    | Cause and fix                                                                                                                                                                                                     |
| ----------------------------- | ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 401 `bad_key`                 | `Invalid gateway key`                                       | The key is wrong, or you sent a provider key to the gateway. Send a gateway key that starts with `gw_`.                                                                                                           |
| 401 `revoked_key`             | `This gateway key has been revoked`                         | Make a new key.                                                                                                                                                                                                   |
| 403 `suspended`               | `This caller is suspended`                                  | An admin reactivates the caller in its panel on **Callers**.                                                                                                                                                      |
| 403 `no_grant`                | `This caller has no access to model <alias>`                | An admin adds the alias to the caller's **Model access**.                                                                                                                                                         |
| 404 `unknown_model`           | `Unknown model <alias>`                                     | The `model` field must name an alias from the **Models** page, not a provider's model name.                                                                                                                       |
| 404 `retired`                 | `Model <alias> is retired, use <other-alias>`               | Change `model` to the alias that the message names.                                                                                                                                                               |
| 400 `wrong_endpoint`          | `Model <alias> is served on <path>`                         | You sent a Claude alias to the OpenAI endpoint, or the reverse. Call the path that the message names.                                                                                                             |
| 429 `over_limit`              | `Token limit reached for this period`                       | The caller used their tokens for the day or month. The `retry-after` header gives the seconds until the period resets. An admin can raise the limit.                                                              |
| 502 `upstream_unavailable`    | `The upstream provider could not be reached`                | The function could not connect to the provider, or the provider answered with a redirect. Try again, and check the status page and the base URL.                                                                  |
| 503 `provider_not_configured` | `The <provider> provider is not configured on this gateway` | The model uses the deploy-time key and there is none. On **Models**, click **Repoint** and choose a saved key, or deploy again with `-c anthropicKeyParam` or `-c openaiKeyParam`. Every deploy needs every flag. |
| 503 `provider_not_configured` | `The upstream key for this model is missing. ...`           | The model's saved key is gone from SSM. On **Models**, click **Replace key**, or repoint the model to another key.                                                                                                |

### The response is `{"error":"forbidden"}` with 403

You called `FunctionUrl` instead of `GatewayUrl`. Only CloudFront sends the secret header that the function checks. Use the `GatewayUrl` output.

### Every call fails with 500 or 502 right after a deploy

The function reads the deploy-time keys from SSM when it starts. When that read fails, every call fails. Common causes:

- The parameter name in the `-c` flag does not match the parameter.
- The parameter is in another region.
- The parameter is encrypted with a customer-managed KMS key. Store it again with the default `aws/ssm` key.

Read the function's log to find the error:

```sh
aws logs describe-log-groups --log-group-name-prefix AiGateway-GatewayLogs --query "logGroups[].logGroupName"
aws logs tail <log-group-name> --since 15m
```

The log holds one JSON line per call, with the caller, the alias, the status, and the token counts. It never holds prompts or replies.

### The provider answers 401 or 403

The error is in the provider's own words, for example Anthropic's `invalid x-api-key`. The key is wrong or revoked. For a saved key, click **Replace key** on **Models**, and allow a minute. For a deploy-time key, overwrite the parameter, as [Redeploy after a change](deploy.md#redeploy-after-a-change) describes. Running instances keep the old deploy-time key until Lambda replaces them.

### The provider answers 404 for the model

The alias points at a model name that the provider does not know, or one that your provider account cannot use. On **Models**, click **Repoint** and enter the provider's exact model name. `pnpm seed:aws` points its alias at `claude-sonnet-5-5` or `gpt-5.2`. Use `--model` to choose another.

### A long non-streaming call fails with 504 after two minutes

CloudFront waits at most 120 seconds for the function to answer. A non-streaming call to a slow model can take longer. Turn on streaming, which sends the first event within seconds. A longer CloudFront timeout needs an AWS quota increase and a change to `readTimeout` in `infra/lib/edge.ts`.

### Usage goes past the limit

The gateway checks the limit before a call and counts the tokens after the reply ends. One call can take a caller past their limit. The next call gets 429.

## Amazon Bedrock

### You do not need Bedrock access

The gateway calls the Anthropic and OpenAI APIs, or APIs compatible with them, with your own keys. Bedrock is not an upstream yet. A new AWS account often has a Bedrock quota of zero tokens a day and gets `AccessDenied` on Claude models, even after the model agreement shows as available. That does not affect the gateway.

## Sign-in and the web page

### Creating a user fails with a password error

`pnpm create-admin` or `pnpm create-user` fails with `InvalidPasswordException: Password did not conform with policy`. The password needs at least 8 characters, with an uppercase letter, a lowercase letter, a digit, and a symbol.

### A staff user sees "Not set up yet"

The user can sign in but has no person caller. The page shows their user ID. An admin adds them on **Callers** with **New caller**, **Person**, and their name in the **Sign-in user** list. To avoid this, pass `--caller` to `pnpm create-user`.

### A staff user sees "Not available"

The user opened an admin address. Staff see only **My access**.

### Staff cannot find the gateway address

The web page shows the endpoint paths but not the gateway's address. Send staff the `GatewayUrl` output.

### Local `vite dev` fails to start

`pnpm --filter @gateway/web dev` uses port 5173 only, because the admin API accepts requests from `http://localhost:5173`. Stop the program that holds the port and start it again.
