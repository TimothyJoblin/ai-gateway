# Deploy the gateway to AWS

This guide takes you from a new AWS account to a deployed gateway, a first admin user, and a streamed reply from a model. The first deploy takes about five minutes.

Every command runs from the root of the repository unless a step says otherwise.

## Before you start

Install these tools:

| Tool    | Version                                          | Check with       |
| ------- | ------------------------------------------------ | ---------------- |
| Git     | any recent version                               | `git --version`  |
| Node.js | 24 or later                                      | `node --version` |
| pnpm    | 11.18.0, from `packageManager` in `package.json` | `pnpm --version` |
| AWS CLI | v2                                               | `aws --version`  |

Corepack installs the pnpm version that the repository names. Node.js 24 includes Corepack. Later Node.js versions do not, so install it there with `npm install -g corepack`. Docker is optional. `pnpm check` uses it to run the DynamoDB tests and skips them when Docker is missing. The deploy does not need Docker.

You also need these accounts and keys:

- AWS credentials that can create IAM roles, Lambda functions, CloudFront distributions, DynamoDB tables, a Cognito user pool, an S3 bucket, a secret in Secrets Manager, and an API Gateway HTTP API. An administrator role in an account you control is the simplest choice.
- An API key from the [Anthropic Console](https://console.anthropic.com/), an API key from the [OpenAI platform](https://platform.openai.com/), or both. You can give a key to the deploy, as this guide does, or add it on the web page after the deploy.

You do not need Amazon Bedrock access. The gateway calls the Anthropic and OpenAI APIs directly.

### Sign in to AWS

Sign in with the method your company uses, for example `aws login`, `aws sso login`, or access keys from `aws configure`. Then confirm that the CLI sees the right account:

```sh
aws sts get-caller-identity
```

The output shows your account ID and the role you signed in as.

### Choose a region

Pick one AWS region for the whole gateway. Set it once in your shell:

```sh
export AWS_REGION=us-east-1
```

The deploy, `cdk bootstrap`, the SSM commands, and the `seed:aws`, `create-admin`, and `create-user` scripts all read `AWS_REGION`. If you do not set it, the deploy and the scripts use `ap-southeast-2`. To override the region for one command, pass `-c region=<region>` to `pnpm deploy:aws`, or `--region <region>` to a script.

CloudFront is global, so your users reach the gateway through its CloudFront URL wherever they are. The region decides where the Lambda functions and the tables run. Choose one near the Anthropic and OpenAI APIs, or near your users.

## Install and check the code

1. Clone the repository and install the dependencies:

   ```sh
   git clone <repo-url> ai-gateway
   cd ai-gateway
   corepack enable
   pnpm install --frozen-lockfile
   ```

2. Run the lint, type check, and tests:

   ```sh
   pnpm check
   ```

   The last lines show `Test Files ... passed`. Without Docker you also see `docker is not available: skipping DynamoDB Local tests`. That warning is expected.

3. Build the CloudFormation template without deploying it:

   ```sh
   pnpm --filter @gateway/infra exec cdk synth -q
   ```

   This command builds the web page, bundles both Lambda functions, and writes the template to `infra/cdk.out/`. It does not call AWS and needs no credentials. When it ends with no error, the code is ready to deploy.

To try the gateway on your machine before you deploy, see [Run the gateway on your machine](local.md).

## Bootstrap the AWS CDK

The AWS CDK needs a one-time setup in each account and region, called bootstrapping. It creates a CloudFormation stack named `CDKToolkit` with an S3 bucket for deploy files and the IAM roles that deploys use.

Skip this step if someone already bootstrapped this account and region. Otherwise run:

```sh
pnpm --filter @gateway/infra exec cdk bootstrap
```

The command bootstraps the account from `aws sts get-caller-identity` in the region from `AWS_REGION`. To name both, run `pnpm --filter @gateway/infra exec cdk bootstrap aws://<account-id>/<region>`.

## Store the provider keys

This section is optional. An admin can add keys on the **Models** page instead, as [Give access from the web page](#give-access-from-the-web-page) describes. Keys given to the deploy serve the models that have no saved key, including the ones that `pnpm seed:aws` makes.

The gateway reads each deploy-time key from an SSM Parameter Store SecureString when a Lambda instance starts. You create the parameter yourself, and the deploy only receives its name.

1. Read the key into a shell variable without echoing it:

   ```sh
   read -rs ANTHROPIC_KEY
   ```

   Paste the key and press Enter.

2. Store the key:

   ```sh
   aws ssm put-parameter \
   	--name /ai-gateway/anthropic-key \
   	--type SecureString \
   	--value "$ANTHROPIC_KEY"
   ```

   The output shows `"Version": 1`.

3. Repeat both steps for OpenAI with a variable such as `OPENAI_KEY` and the name `/ai-gateway/openai-key`.

Create each parameter in the region you deploy to. Use the default `aws/ssm` KMS key, so do not pass `--key-id`. The gateway's role can read the parameter, but it has no grant on a customer-managed KMS key.

The parameter names in this guide are examples. Any name works if you pass the same name to the deploy.

## Deploy the stack

Run the deploy with one `-c` flag for each provider you stored a key for, or with none:

```sh
pnpm deploy:aws \
	-c anthropicKeyParam=/ai-gateway/anthropic-key \
	-c openaiKeyParam=/ai-gateway/openai-key
```

`pnpm deploy:aws` runs `cdk deploy` on the `AiGateway` stack. It accepts these context flags:

| Flag                          | Effect                                                                   |
| ----------------------------- | ------------------------------------------------------------------------ |
| `-c anthropicKeyParam=<name>` | Sets the deploy-time Anthropic key to the key in SSM parameter `<name>`. |
| `-c openaiKeyParam=<name>`    | Sets the deploy-time OpenAI key to the key in SSM parameter `<name>`.    |
| `-c region=<region>`          | Deploys to `<region>`. Overrides `AWS_REGION`.                           |

Without a flag, a provider has no deploy-time key. A call to a model that needs one gets 503 with the code `provider_not_configured`. Models with a saved key work either way. Other `cdk deploy` options pass through, for example `--require-approval never`.

CDK lists the IAM changes and asks `Do you wish to deploy these changes (y/n)?`. Type `y`. The first deploy takes about five minutes.

When the deploy ends, CDK prints the stack outputs:

```
Outputs:
AiGateway.AdminApiUrl = https://<id>.execute-api.<region>.amazonaws.com
AiGateway.CallersTableName = AiGateway-Datacallers...
AiGateway.ConnectionsTableName = AiGateway-Dataconnections...
AiGateway.FunctionUrl = https://<id>.lambda-url.<region>.on.aws/
AiGateway.GatewayUrl = https://<gateway-id>.cloudfront.net
AiGateway.KeysTableName = AiGateway-Datakeys...
AiGateway.ModelsTableName = AiGateway-Datamodels...
AiGateway.UsageTableName = AiGateway-Datausage...
AiGateway.UserPoolClientId = <client-id>
AiGateway.UserPoolId = <region>_<id>
AiGateway.WebUrl = https://<web-id>.cloudfront.net
```

`GatewayUrl` is the address that your SDKs call. `WebUrl` is the admin web page. `FunctionUrl` answers 403 to every request, because only CloudFront holds the secret header. To print the outputs again, run:

```sh
aws cloudformation describe-stacks --stack-name AiGateway --query "Stacks[0].Outputs" --output table
```

## Get a first streamed reply

The fastest way to test the gateway is the seed script. It writes one model alias, one caller named "Seed person" that may use it, and one new gateway key. The caller has a limit of 100,000 tokens a day.

1. Seed the gateway:

   ```sh
   pnpm seed:aws
   ```

   The output looks like this:

   ```
   gateway key (shown once): gw_<key>
   model: claude-standard (anthropic)
   ANTHROPIC_BASE_URL=https://<gateway-id>.cloudfront.net/anthropic ANTHROPIC_API_KEY=<key>
   ```

   If you deployed only OpenAI, run `pnpm seed:aws --provider openai` instead. It makes the alias `gpt-standard`. The alias points at `claude-sonnet-5-5` or `gpt-5.2`. To point it at another model, add `--model <provider-model-name>`.

2. Call the gateway with streaming on:

   ```sh
   curl -N https://<gateway-id>.cloudfront.net/anthropic/v1/messages \
   	-H "x-api-key: gw_<key>" \
   	-H "anthropic-version: 2023-06-01" \
   	-H "content-type: application/json" \
   	-d '{"model":"claude-standard","max_tokens":256,"stream":true,"messages":[{"role":"user","content":"Say hello."}]}'
   ```

   The reply arrives as server-sent events, starting with `event: message_start` and ending with `event: message_stop`.

   For OpenAI, call `/openai/v1/chat/completions` with `Authorization: Bearer gw_<key>` and the model `gpt-standard`.

Each rerun of `pnpm seed:aws` makes one more key and keeps the earlier keys. When you have an admin user, you can revoke the seed keys on the web page.

## Create the first admin

1. Choose a password with at least 8 characters, including an uppercase letter, a lowercase letter, a digit, and a symbol. Cognito rejects a weaker password.

2. Create the admin user:

   ```sh
   ADMIN_PASSWORD='<password>' pnpm create-admin --username <name>
   ```

   Add `--name "<full name>"` to set the name that the web page shows. The script makes a Cognito user in the `admins` group and a person caller with no model access. The output ends with these lines:

   ```
   admin: <name> (caller admin-<sub>)
   WEB_URL=https://<web-id>.cloudfront.net
   ADMIN_API_URL=https://<id>.execute-api.<region>.amazonaws.com
   USER_POOL_CLIENT_ID=<client-id>
   ```

A rerun with the same username sets the password again and keeps the user's caller.

## Give access from the web page

1. Open `WebUrl` and sign in with the admin username and password. The page shows **Callers**, **Models**, and **My access**.

2. Add a model. On **Models**, click **Add model**.
   - In **Name callers use**, enter the alias that callers will send in `model`, for example `claude-standard`.
   - In **Upstream key**, choose a saved key, a key from the deploy, or **Add a new key**. A new key needs a **Key name**, an **API standard** (Anthropic Messages or OpenAI Chat Completions), the **API key**, and a **Base URL**. Keep the base URL that the form fills in, unless you use a proxy or a compatible vendor.
   - In **Upstream model**, enter the provider's own model name, for example `claude-sonnet-5-5`.

   Click **Add model**. The seed script already made `claude-standard` or `gpt-standard`. You can use that alias instead.

   The base URL follows each SDK's habit: `https://api.anthropic.com` for Anthropic, and `https://api.openai.com/v1` for OpenAI. The gateway adds `/v1/messages` or `/chat/completions`. It must use `https`, and the gateway does not follow redirects from it. To use another host, add a new key, because a saved key's base URL cannot change.

   To replace or remove a saved key, use **Upstream keys** on the same page. Calls switch to a replaced key within a minute. You cannot remove a key while a model that is not retired uses it.

3. Make a caller. On **Callers**, click **New caller**. Choose **Person** for a member of staff with a sign-in user, or **App** for a service. An app needs an owner, who must already be a person caller. Select the models in **Model access** and set a **Usage limit**. Click **Create person** or **Create app**.

4. Make a key. Click the caller to open its panel, then click **Create key**. Copy the key. The page shows it once.

To give yourself access, open your own caller on **Callers**, select models in **Model access**, and click **Save access**. Then make keys on **My access**.

## Point the SDKs at the gateway

The SDKs need two changes: the base URL and the API key. Use the gateway key as the API key, and use an alias as the model name.

| SDK       | Base URL                                        | Key header that the SDK sends |
| --------- | ----------------------------------------------- | ----------------------------- |
| Anthropic | `https://<gateway-id>.cloudfront.net/anthropic` | `x-api-key`                   |
| OpenAI    | `https://<gateway-id>.cloudfront.net/openai/v1` | `Authorization: Bearer`       |

The SDKs also read the base URL and the key from the environment. Set `ANTHROPIC_BASE_URL` and `ANTHROPIC_API_KEY`, or `OPENAI_BASE_URL` and `OPENAI_API_KEY`, and leave the client constructor empty.

The examples below read `GATEWAY_URL` and `GATEWAY_KEY` from the environment:

```sh
export GATEWAY_URL=https://<gateway-id>.cloudfront.net
export GATEWAY_KEY=gw_<key>
```

### Python

Install the SDKs with `pip install anthropic openai`.

```python
import os

import anthropic
import openai

client = anthropic.Anthropic(
	base_url=os.environ["GATEWAY_URL"] + "/anthropic",
	api_key=os.environ["GATEWAY_KEY"],
)
with client.messages.stream(
	model="claude-standard",
	max_tokens=256,
	messages=[{"role": "user", "content": "Say hello."}],
) as stream:
	for text in stream.text_stream:
		print(text, end="", flush=True)
print()

client = openai.OpenAI(
	base_url=os.environ["GATEWAY_URL"] + "/openai/v1",
	api_key=os.environ["GATEWAY_KEY"],
)
stream = client.chat.completions.create(
	model="gpt-standard",
	messages=[{"role": "user", "content": "Say hello."}],
	stream=True,
)
for chunk in stream:
	# The last chunk carries token usage and no choices.
	if chunk.choices:
		print(chunk.choices[0].delta.content or "", end="", flush=True)
print()
```

### TypeScript

Install the SDKs with `npm install @anthropic-ai/sdk openai`.

```ts
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";

const anthropic = new Anthropic({
  baseURL: `${process.env.GATEWAY_URL}/anthropic`,
  apiKey: process.env.GATEWAY_KEY,
});
const stream = anthropic.messages.stream({
  model: "claude-standard",
  max_tokens: 256,
  messages: [{ role: "user", content: "Say hello." }],
});
stream.on("text", (text) => process.stdout.write(text));
await stream.finalMessage();
console.log();

const openai = new OpenAI({
  baseURL: `${process.env.GATEWAY_URL}/openai/v1`,
  apiKey: process.env.GATEWAY_KEY,
});
const chunks = await openai.chat.completions.create({
  model: "gpt-standard",
  messages: [{ role: "user", content: "Say hello." }],
  stream: true,
});
for await (const chunk of chunks) {
  process.stdout.write(chunk.choices[0]?.delta?.content ?? "");
}
console.log();
```

A Claude alias works only on the Anthropic endpoint, and an OpenAI alias works only on the OpenAI endpoint. A call to the wrong endpoint gets 400 with a message that names the right one.

## Add staff users

Staff users sign in to the web page, see only **My access**, and make their own keys. They cannot create apps or change limits.

1. Create the user and their person caller:

   ```sh
   USER_PASSWORD='<password>' pnpm create-user --username <name> \
   	--caller --grant claude-standard --limit 100000 --period day
   ```

   The script accepts these options:

   | Option                             | Effect                                                                          |
   | ---------------------------------- | ------------------------------------------------------------------------------- |
   | `--username <name>`                | Required. The Cognito username.                                                 |
   | `--password <password>`            | The password. Use `USER_PASSWORD` instead to keep it out of your shell history. |
   | `--caller`                         | Also makes a person caller for the user.                                        |
   | `--name "<full name>"`             | The caller's name. The default is the username.                                 |
   | `--grant <alias>`                  | A model the caller may use. Repeat for more aliases. Needs `--caller`.          |
   | `--limit <tokens>`                 | The token limit. Without it the caller has no limit. Needs `--caller`.          |
   | `--period day` or `--period month` | The limit's period. The default is `month`.                                     |
   | `--region <region>`                | The stack's region. Overrides `AWS_REGION`.                                     |

   Without `--caller`, the user can sign in but cannot call the gateway. Add them on **Callers** with **New caller** and **Person**. The **Sign-in user** list shows the users that have no caller yet.

2. Send the user the `WEB_URL` from the output, their password, and the `GatewayUrl`. The page shows the endpoint paths but not the gateway's address.

To make an app that a staff member runs, create the app on **Callers** and choose that person as its **Owner**. The owner then makes and revokes the app's keys on **My access**. To change the owner, open the app's panel and click **Save owner**.

## Redeploy after a change

Pass the same `-c` flags on every deploy:

```sh
pnpm deploy:aws \
	-c anthropicKeyParam=/ai-gateway/anthropic-key \
	-c openaiKeyParam=/ai-gateway/openai-key
```

A deploy without a provider's flag removes that deploy-time key. The tables, users, callers, keys, saved upstream keys, and usage stay as they are.

To change a saved key, click **Replace key** on **Models**. No deploy is needed.

To change a deploy-time key, overwrite the parameter:

```sh
aws ssm put-parameter --name /ai-gateway/anthropic-key --type SecureString --overwrite --value "$ANTHROPIC_KEY"
```

The gateway reads the key when a Lambda instance starts. Instances that are already running keep the old key until Lambda replaces them, so keep the old key active at the provider for a while.

## Move to another region

A deployment lives in one region. To move it, deploy a second stack and remove the first one:

1. Set the new region with `export AWS_REGION=<new-region>`.
2. Bootstrap the new region.
3. Store the provider keys in the new region.
4. Deploy with the same `-c` flags.
5. Create the admin, the upstream keys, the models, the callers, and the gateway keys again. Nothing moves from the old stack.
6. Give your users the new `GatewayUrl` and `WebUrl`.
7. Tear down the old stack with `pnpm --filter @gateway/infra exec cdk destroy -c region=<old-region>`.

## Cost

Every resource bills per use except these:

- The Secrets Manager secret that holds the CloudFront header value. Secrets Manager bills each secret per month.
- Storage: the five DynamoDB tables with point-in-time recovery, the CloudWatch log groups (kept for one month), the web page in S3, and the deploy files in the `CDKToolkit` bucket.

Lambda, API Gateway, DynamoDB requests, and CloudFront bill per request, so they cost nothing while nobody calls the gateway. Cognito bills per monthly active user. Model calls bill to your Anthropic and OpenAI accounts at the providers' prices. Check the AWS pricing pages for your region for current rates.

## Tear down the gateway

1. Delete the stack:

   ```sh
   pnpm --filter @gateway/infra exec cdk destroy
   ```

   Type `y` to confirm. The command takes several minutes.

   The stack sets every resource that holds data to be deleted, not kept. This deletes all callers, keys, aliases, upstream key records, usage history, and Cognito users, and the point-in-time recovery backups go with the tables. Export anything you want to keep first.

2. Remove what the stack leaves behind:

   | Left behind                                                                                                                | Why                                                                                                                                                       | How to remove it                                                                                                                                                                                        |
   | -------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | The SSM parameters under `/AiGateway/connections/`, one for each key saved on the web page                                 | The admin function made them, not the stack.                                                                                                              | `aws ssm get-parameters-by-path --path /AiGateway/connections --query "Parameters[].Name"` lists them. Delete each with `aws ssm delete-parameter --name <name>`. Revoke the keys at the providers too. |
   | The SSM parameters with your provider keys                                                                                 | You made them outside the stack.                                                                                                                          | `aws ssm delete-parameter --name /ai-gateway/anthropic-key`, and the same for OpenAI. Revoke the keys at the providers too.                                                                             |
   | Log groups named `/aws/lambda/AiGateway-CustomS3AutoDeleteObjects...` and `/aws/lambda/AiGateway-CustomCDKBucketDeploy...` | Two CDK helper functions write their logs without a log group in the stack.                                                                               | `aws logs describe-log-groups --log-group-name-prefix /aws/lambda/AiGateway-` lists them. Delete each with `aws logs delete-log-group --log-group-name <name>`.                                         |
   | The `CDKToolkit` stack                                                                                                     | Bootstrapping made it, and other CDK apps in the account may use it.                                                                                      | Keep it if anything else uses CDK. Otherwise `aws cloudformation delete-stack --stack-name CDKToolkit`.                                                                                                 |
   | The bucket `cdk-<qualifier>-assets-<account-id>-<region>`                                                                  | The bootstrap template retains it, even when you delete `CDKToolkit`. It holds the Lambda bundles and the web page from each deploy, and no gateway data. | Empty it, including old object versions, then delete it in the S3 console.                                                                                                                              |

If something fails, see [Troubleshooting](troubleshooting.md).
