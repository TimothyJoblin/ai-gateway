# Run the gateway on your machine

You can run the gateway on localhost with a fake provider. This needs no AWS account and no provider keys. It is the fastest way to see a streamed reply and to try the SDKs.

The local gateway keeps its callers, keys, and usage in memory. It loses them when it stops. It loads one caller and two model aliases from `apps/gateway/dev/seed.json` at start.

## Start the fake provider and the gateway

First, install the dependencies as [Deploy the gateway to AWS](deploy.md#install-and-check-the-code) describes.

1. In one terminal, start the fake provider:

   ```sh
   pnpm dev:fake-provider
   ```

   It prints `fake provider listening on http://localhost:8788`. It speaks the Anthropic and OpenAI formats, streams a fixed reply, and reports fixed token counts.

2. In a second terminal, start the gateway:

   ```sh
   pnpm dev:gateway
   ```

   It prints a new gateway key each time it starts:

   ```
   gateway listening on http://localhost:8787
   dev gateway key (shown once): gw_<key>
   models: claude-standard (anthropic), gpt-standard (openai)
   ```

3. In a third terminal, call the gateway:

   ```sh
   curl -N http://localhost:8787/anthropic/v1/messages \
   	-H "x-api-key: gw_<key>" \
   	-H "anthropic-version: 2023-06-01" \
   	-H "content-type: application/json" \
   	-d '{"model":"claude-standard","max_tokens":64,"stream":true,"messages":[{"role":"user","content":"Say hello."}]}'
   ```

   The reply streams as server-sent events with the text `Hello from fake`.

The SDK examples in [Point the SDKs at the gateway](deploy.md#point-the-sdks-at-the-gateway) work here too. Set `GATEWAY_URL=http://localhost:8787` and `GATEWAY_KEY` to the key that the gateway printed.

## Change the local setup

These environment variables change the local setup:

| Variable                                  | Read by                  | Effect                                                                                                                                           |
| ----------------------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `PORT`                                    | both                     | The port to listen on. The defaults are 8787 for the gateway and 8788 for the fake provider. The gateway always calls the fake provider on 8788. |
| `FAKE_CHUNK_DELAY_MS`                     | `pnpm dev:fake-provider` | A pause between streamed chunks, so you can watch a reply arrive in parts. The default is 0.                                                     |
| `ANTHROPIC_BASE_URL`, `ANTHROPIC_API_KEY` | `pnpm dev:gateway`       | Sends Anthropic calls to a real upstream instead of the fake provider.                                                                           |
| `OPENAI_BASE_URL`, `OPENAI_API_KEY`       | `pnpm dev:gateway`       | Sends OpenAI calls to a real upstream instead of the fake provider.                                                                              |

For example, this command sends Claude calls to Anthropic and keeps OpenAI calls on the fake provider:

```sh
ANTHROPIC_BASE_URL=https://api.anthropic.com ANTHROPIC_API_KEY=<anthropic-key> pnpm dev:gateway
```

The base URL follows each SDK's habit. The Anthropic one has no `/v1`, and the OpenAI one ends in it, as in `https://api.openai.com/v1`. The gateway adds `/v1/messages` or `/chat/completions`. The local gateway has no saved upstream keys, because those are added through the admin API of a deployed stack. The `claude-standard` alias points at `claude-sonnet-5-5`. To use another model, edit `upstreamModel` in `apps/gateway/dev/seed.json` and restart the gateway.

## Run the DynamoDB tests

`pnpm check` runs the storage tests against DynamoDB Local in Docker. The tests start and stop the container themselves. Without Docker they are skipped with a warning. The local gateway does not use DynamoDB Local.

## Run the web page against a deployed stack

The web page needs Cognito and the admin API, so it runs against a deployed stack. Take the values from the stack outputs:

```sh
AWS_REGION=<region> \
ADMIN_API_URL=<AdminApiUrl> \
USER_POOL_ID=<UserPoolId> \
USER_POOL_CLIENT_ID=<UserPoolClientId> \
pnpm --filter @gateway/web dev
```

Open `http://localhost:5173`. The admin API accepts requests from this origin, so the port is fixed. If port 5173 is busy, the command fails instead of moving to another port.
