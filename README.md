# AI gateway

A gateway that you deploy into your own AWS account. Your staff and your apps call Claude and OpenAI models through it with a gateway key. The gateway meters token use per caller and stops a caller at their limit.

The gateway is a mockup. It is built to show the design and to be read, and it has not been hardened for production traffic. [Known limits](#known-limits) lists the gaps.

## What it stores

The gateway stores these records in DynamoDB:

- Callers. A caller is a person or an app, with the models it may use and its token limit.
- Gateway keys, as SHA-256 hashes. A key is shown once, when it is made.
- Model aliases. A caller names an alias such as `claude-standard`, and the gateway maps it to a real model.
- Upstream keys added on the web page: a name, an API standard, a base URL, and the last four characters of the key. The key itself is not in DynamoDB.
- Usage counters, with input and output tokens per caller per day or month.

It never stores prompts or replies, and it never writes them to its logs. Your provider API keys stay in SSM Parameter Store as SecureString values.

## How the parts connect

```mermaid
flowchart LR
	sdk["Anthropic or OpenAI SDK"] --> gcf["CloudFront<br/>(gateway)"]
	gcf -- "secret header" --> fn["Gateway Lambda<br/>(streaming function URL)"]
	fn --> anthropic["Anthropic API<br/>or compatible"]
	fn --> openai["OpenAI API<br/>or compatible"]
	fn --> ddb[("DynamoDB<br/>callers, keys, models,<br/>connections, usage")]
	fn -. "reads" .-> ssm["SSM SecureString<br/>provider keys"]

	browser["Admin web page"] --> wcf["CloudFront<br/>(web)"] --> s3["S3 bucket"]
	browser --> cognito["Cognito user pool"]
	browser -- "JWT" --> api["API Gateway HTTP API"] --> admin["Admin Lambda"] --> ddb
	admin -- "writes, never reads" --> ssm
```

The gateway accepts calls only from its own CloudFront distribution. CloudFront adds a secret header to each request, and the function rejects a request without it with 403.

## Features

- Two endpoints that speak the providers' own formats: the Anthropic Messages API at `/anthropic/v1/messages` and the OpenAI Chat Completions API at `/openai/v1/chat/completions`. The official SDKs work after you change the base URL and the key.
- Streamed replies, through a Lambda function URL in `RESPONSE_STREAM` mode.
- Token limits per caller, per day or per month. A caller over the limit gets 429.
- Models added on the web page. Give the name that callers use, the provider's model name, and an upstream API key for the Anthropic Messages or OpenAI Chat Completions standard.
- Model aliases. Callers send the alias, and you choose the model and key behind it. To move every caller to a newer model or another key, repoint one alias. An alias goes from active to deprecated to retired, and a retired alias returns an error that names its replacement. You can delete an alias once it is retired.
- An admin web page to manage callers, gateway keys, model access, limits, aliases, and upstream keys.
- A **My access** page where staff see their usage and make their own keys. Staff also make keys for the apps they own. Only admins can create an app.
- Sign-in with a Cognito username and password. Users in the `admins` group run the gateway.

## Deploy it

You need Node.js 24 or later, pnpm 11, the AWS CLI v2, AWS credentials, and an Anthropic or OpenAI API key. On Node.js 25 or later, install Corepack first with `npm install -g corepack`. [Deploy the gateway to AWS](docs/deploy.md) explains each step. The short version:

```sh
git clone <repo-url> ai-gateway && cd ai-gateway
corepack enable && pnpm install --frozen-lockfile
export AWS_REGION=<region>

pnpm --filter @gateway/infra exec cdk bootstrap
read -rs ANTHROPIC_KEY
aws ssm put-parameter --name /ai-gateway/anthropic-key --type SecureString --value "$ANTHROPIC_KEY"

pnpm deploy:aws -c anthropicKeyParam=/ai-gateway/anthropic-key
pnpm seed:aws
```

`pnpm seed:aws` prints a gateway key and the model alias `claude-standard`. Call the gateway with them:

```sh
curl -N https://<gateway-domain>/anthropic/v1/messages \
	-H "x-api-key: <gateway-key>" \
	-H "anthropic-version: 2023-06-01" \
	-H "content-type: application/json" \
	-d '{"model":"claude-standard","max_tokens":256,"stream":true,"messages":[{"role":"user","content":"Say hello."}]}'
```

Then make your first admin with `ADMIN_PASSWORD='<password>' pnpm create-admin --username <name>` and sign in at the `WebUrl` that the command prints.

## Documentation

- [Deploy the gateway to AWS](docs/deploy.md): from a new AWS account to an admin user and a streamed reply, plus SDK setup, staff users, redeploys, cost, and teardown.
- [Run the gateway on your machine](docs/local.md): the gateway and a fake provider on localhost, with no AWS account and no provider keys.
- [Troubleshooting](docs/troubleshooting.md): failures seen while building and deploying the gateway, with their fixes.
- [PLAN.md](PLAN.md): the build plan, with every design decision and the reasons for it.

## Known limits

- One call can take a caller past their limit. The gateway checks the limit before a call and counts the tokens after the reply.
- CloudFront waits at most 120 seconds for each part of a reply. A non-streaming call that takes longer than that to answer gets 504. A streamed call sends events from its start, so it fails only if the provider goes silent for 120 seconds.
- Amazon Bedrock is not an upstream yet. The gateway calls the Anthropic and OpenAI APIs, or APIs compatible with them, with your own keys.
- The OpenAI Responses API (`/v1/responses`) is not supported.
- Lists in the admin API, and every request to **My access**, scan whole DynamoDB tables. The design has not been measured with many callers.
- Suspending a person does not stop the keys of the apps they own. Suspend each app as well.
- One deployment serves one company.

## License

MIT. See [LICENSE](LICENSE).
