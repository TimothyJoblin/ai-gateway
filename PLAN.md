# AI gateway: build plan

## Goal

An internal mockup of an AI gateway that a company deploys into its own AWS account. Staff and apps call AI models through it with a gateway key. Admins decide which models each caller can use and how many tokens they get per period. Admins add, retire and swap models in one place. The gateway records token usage only. It never stores prompts or replies.

The repo is public-ready. Someone can clone it, run one deploy command, and get a working gateway in their account. Serving more than one company from one deployment is out of scope.

## What changes

The repo goes from empty to a deployable system with five parts:

1. A gateway Lambda function that speaks the Anthropic Messages API on `/anthropic/v1/messages` and the OpenAI Chat Completions API on `/openai/v1/chat/completions`, and streams replies.
2. An admin API Lambda function for callers, keys, models, grants and limits.
3. DynamoDB tables for callers, keys, models and usage counters. Provider API keys live in SSM Parameter Store as SecureString values.
4. A Cognito user pool for username and password sign-in, with an `admins` group.
5. A React admin web page on S3 behind CloudFront.

## Decisions

| Area | Choice | Why | Rejected |
|---|---|---|---|
| Language | TypeScript everywhere | One language for Lambda code, the web page and the infrastructure code | Python Lambda functions with a TypeScript web page, which means two toolchains |
| Infrastructure as code | AWS CDK in TypeScript, run with `npx cdk` | Same language and repo as the code. A cloner runs `pnpm deploy:aws` | Terraform, which is installed here but adds a second language. SAM, which handles the web page and Cognito poorly |
| Repo layout | pnpm workspace with `packages/core`, `apps/gateway`, `apps/admin-api`, `apps/web`, `infra` | `core` holds pure domain logic with no AWS imports, so it tests without the cloud | One package, which mixes the Lambda handlers with the domain rules |
| Gateway ingress | CloudFront in front of a Lambda function URL in `RESPONSE_STREAM` mode | Function URLs stream and allow 15 minute calls | API Gateway HTTP API, which buffers responses and cuts off at 30 seconds |
| API shape | One endpoint per provider format, passed through unchanged except `model` and auth | Existing SDKs work by changing the base URL. No translation layer to build | One OpenAI-shaped endpoint that translates to Claude, which is a big lossy layer |
| Edge lock | Function URL auth `NONE`, plus a secret header that CloudFront adds and the Lambda function checks | Only CloudFront holds the secret, and the SDKs need no change | CloudFront origin access control. AWS docs say a POST or PUT to a function URL through it must carry `x-amz-content-sha256`, which the Anthropic and OpenAI SDKs never send |
| Caller auth | Gateway key in `x-api-key` (what the Anthropic SDK sends) or `Authorization: Bearer` (what the OpenAI SDK sends). Store the SHA-256 hash and show the key once | Both SDKs work unmodified. A leaked table holds no usable keys | Cognito tokens for API calls, which apps can't easily hold |
| Staff sign-in | Cognito user pool with username and password, plus the `admins` group | You asked for it, and it's the AWS service for this | A custom login, which is a security liability |
| Usage store | DynamoDB `ADD` on one item per caller per period | One atomic update. Many Lambda functions running at once can't lose counts | S3 objects, which have no atomic increment |
| Limit check | Check before the call, add the real usage after it | Usage is only known when the reply ends | Reserving `max_tokens` up front, which adds complexity for a mockup |

### Data model

```ts
type CallerKind = "person" | "app";           // drives the icon in the UI
type Caller = {
  id: CallerId; kind: CallerKind; name: string;
  cognitoSub?: string;                         // people only
  ownerId?: CallerId;                          // apps only: the person responsible
  grants: AliasId[];                           // model aliases this caller may use
  limit: { tokens: number; period: "day" | "month" } | null;  // null = unlimited
  status: "active" | "suspended";
};

type ModelAlias = {                            // what callers put in "model"
  id: AliasId;                                 // e.g. "claude-standard"
  provider: "anthropic" | "openai";            // fixes which endpoint accepts it
  upstreamModel: string;                       // e.g. "claude-sonnet-5-5"
  status: "active" | "deprecated" | "retired"; // retired = rejected with a clear error
  replacedBy?: AliasId;                        // shown in the retired error message
};

type ApiKey = { hash: string; callerId: CallerId; prefix: string; createdAt: string; revokedAt?: string };
type UsageCounter = { callerId: CallerId; periodKey: string /* "2026-12" or "2026-12-22" */; input: number; output: number };
```

Callers name an alias, never a real model. "Upgrade everyone to the newer model" means repointing `upstreamModel` on one alias. "Move this group to a different model" is a bulk grant change. A Claude alias called on the OpenAI endpoint gets a 400 error that names the right endpoint.

## Pull requests in landing order

```
PR0 scaffold
 └─ PR1 core domain
     ├─ PR2 local gateway + fake provider ─┐
     └─ PR3 DynamoDB storage ──────────────┴─ PR4a AWS deploy ─┬─ PR4b Bedrock
                                                               └─ PR5 admin API ─ PR6 admin web (review-gated) ─ PR7 staff self-service (review-gated) ─ PR8 deploy guide
```

PR2 and PR3 are independent and both branch from PR1. Every other PR waits on the one before it. Each PR is built in its own git worktree.

| PR | Files it may touch |
|---|---|
| PR0 | root config, `.github/workflows/`, empty package folders |
| PR1 | `packages/core/**` |
| PR2 | `apps/gateway/**`, `tools/fake-provider/**` |
| PR3 | `packages/storage/**` |
| PR4a | `infra/**`, `apps/gateway/**`, root config |
| PR4b | `apps/gateway/**`, `infra/**` |
| PR5 | `apps/admin-api/**`, `packages/core/**`, `packages/storage/**`, `apps/gateway/src/contract.ts`, `infra/**`, root config |
| PR6 | `apps/web/**`, `infra/**`, `apps/admin-api/src/**`, root config |
| PR7 | `apps/web/**`, `apps/admin-api/**`, `packages/core/**`, `infra/**`, root config |
| PR8 | `README.md`, `docs/**`, `infra/lib/config.ts`, `PLAN.md` |

---

### PR0: scaffold

- [ ] Depends on: nothing
- [ ] Files: root `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `biome.json`, `vitest.config.ts`, `.github/workflows/ci.yml`, `.gitignore`, `LICENSE`
- [ ] Change: `git init`, a pnpm workspace with TypeScript strict mode, Biome for lint and format, Vitest, and CI that runs lint, typecheck and test
- [ ] Result: `pnpm check` runs lint, typecheck and test, and passes on an empty workspace
- [ ] Unit: a single placeholder test passes, and CI fails when the test is changed to fail
- [ ] Live: `pnpm check` exits 0 locally. The CI run on the pushed branch is green
- [ ] Perf: n/a, no runtime code

### PR1: core domain

- [ ] Depends on: PR0
- [ ] Files: `packages/core/src/{types,authorize,periods,aliases,usage}.ts` and their tests
- [ ] Change: the types above plus pure functions. `authorize(caller, key, alias, endpoint, usage, now)` returns `Allowed` or one `Denied` reason from a closed list: `bad_key`, `revoked_key`, `suspended`, `no_grant`, `wrong_endpoint`, `retired`, `over_limit`. `periodKey(limit, now)` computes resets in UTC. `parseUsage` reads token counts from both providers' final responses and stream events
- [ ] Result: every gateway rule lives in one tested package with no AWS imports
- [ ] Unit: a table test covers each `Denied` reason and the allowed path. Period tests cover month and day rollover, including Dec 31 to Jan 1. Usage parser tests use recorded Anthropic `message_start`/`message_delta` events and the OpenAI final chunk sent with `stream_options.include_usage`
- [ ] Live: n/a, a library with no runtime yet. PR2 checks it end to end
- [ ] Perf: n/a

### PR2: local gateway and fake provider

- [ ] Depends on: PR1
- [ ] Files: `apps/gateway/src/{handler,anthropic,openai,stream}.ts`, `tools/fake-provider/server.ts`, an in-memory store
- [ ] Change: the gateway handler as a plain `Request → Response` function. It authorizes, swaps the alias for `upstreamModel`, forwards the call and streams the reply back. It counts tokens as the stream passes through, then records usage. For OpenAI streaming calls it sets `stream_options.include_usage` and passes the final usage chunk through. It never logs request or reply bodies. The fake provider speaks both formats, streams, and reports fixed usage. It's the lever that lets every later check run without real keys
- [ ] Result: `pnpm dev:gateway` runs the gateway on localhost against the fake provider or the real providers
- [ ] Unit: handler tests against the fake provider cover streaming and non-streaming calls for each format, each denial returning the provider's error shape, and usage matching the fake's fixed counts
- [ ] Live: with the `run` skill, the official `@anthropic-ai/sdk` and `openai` SDKs point at `http://localhost:8787/anthropic` and `/openai` with a gateway key. Pass when both stream a reply, the stored counter equals the reported usage, and a caller with `limit.tokens = 1` gets the next call denied with `over_limit`. With real provider keys in env, repeat once against each real provider
- [ ] Perf: n/a here. The deployed path is measured in PR4a

### PR3: DynamoDB storage

- [ ] Depends on: PR1
- [ ] Files: `packages/storage/src/{tables,callers,keys,models,usage}.ts`, tests
- [ ] Change: repositories behind the same interface as PR2's in-memory store. The usage counter uses `UpdateItem` with `ADD input :i, output :o`
- [ ] Result: the gateway can switch from memory to DynamoDB with a config change
- [ ] Unit: repository tests run against DynamoDB Local in Docker
- [ ] Live: a script fires 1,000 concurrent `addUsage(caller, 1, 1)` calls at DynamoDB Local. Pass when the counter reads exactly 1,000/1,000
- [ ] Perf: n/a, measured deployed in PR4a

### PR4a: AWS deploy

PR4 is split in two. PR4a deploys the gateway with the provider APIs as upstreams. PR4b adds Bedrock.

- [ ] Depends on: PR2, PR3
- [ ] Files: `infra/bin/app.ts`, `infra/lib/{data,auth,gateway,edge,stack}.ts`, `infra/scripts/seed.ts`, `apps/gateway/src/{lambda,lambda-stream,origin}.ts`
- [ ] Change: one CDK stack with the DynamoDB tables, the Cognito pool, the gateway Lambda function URL with streaming, and CloudFront. A provider is on only when its key parameter is named at deploy time, and a call to one that is off gets 503 `provider_not_configured`
- [ ] Dropped: the spike that tried origin access control first. The docs already rule it out for SDK POST calls (see Edge lock in Decisions), so the secret header is the design
- [x] Result: `pnpm deploy:aws` creates a working gateway. **Pause for the operator before the first deploy to their account**. Deployed to ap-southeast-2 on 2026-12-22 in 271 s, on the `nodejs26.x` runtime
- [ ] Operator steps: run `pnpm --filter @gateway/infra exec cdk bootstrap` once. Create a SecureString with `aws ssm put-parameter`. Run `pnpm deploy:aws -c anthropicKeyParam=<name>` (or `openaiKeyParam`), then `pnpm seed:aws` (add `--provider openai` for an OpenAI alias). Pass the same `-c` flags on every later deploy, or that provider turns off
- [ ] Unit: CDK assertion tests check the function URL is `RESPONSE_STREAM`, the tables have point-in-time recovery, CloudFront adds the secret header, and the function's environment holds no secret. Handler tests cover the 403 without the header, the 503, and usage stored before the Lambda invocation ends
- [x] Live: both SDKs call the CloudFront URL with a seeded caller and key. Pass when both stream real replies, usage lands in DynamoDB, and a call to the function URL that skips CloudFront is rejected. Search CloudWatch Logs for a unique word sent in a prompt. Pass when it's absent
  - Result 2026-12-22, Anthropic SDK only (no OpenAI key yet): `create` and `stream` both answered from `claude-haiku-5-5`. The function URL without the header returned 403. The canary word had 0 hits in the log group. After 33 gateway calls the usage item read exactly 628/155, the sum of the replies' own usage. `apps/gateway/scripts/live-check.ts` reruns the SDK and perf parts
- [x] Perf: metric is the gateway's added time to first token. Probe is 30 warm streaming calls through the gateway and 30 direct to the provider, same prompt, interleaved. Measure the direct baseline first. Fail when the p95 added time is over 300 ms. Report cold-start time on its own line
  - Result 2026-12-22, Haiku 5.5 from WSL in Sydney, 30 rounds: direct p50 607 ms, p95 727 ms. Gateway p50 653 ms, p95 760 ms. Added p50 43 ms, p95 147 ms, so it passes. The added time is the CloudFront hop plus four DynamoDB reads before the upstream call. Cold start: 466 ms init, one sample

### PR4b: Bedrock as the Claude upstream

- [ ] Depends on: PR4a
- [ ] Files: `apps/gateway/**`, `infra/**`
- [ ] Change: Claude calls go to Amazon Bedrock under the function's IAM role
- [ ] Design and checks: to be written when the PR starts

### PR5: admin API

PR5 does not need Bedrock, so it branches from PR4a and does not wait on PR4b.

- [ ] Depends on: PR4a
- [ ] Files: `apps/admin-api/{src,scripts}/**`, `packages/core/src/admin.ts`, `packages/storage/src/{admin-reads,admin-writes,dynamo-store,tables}.ts`, `apps/gateway/src/contract.ts`, `infra/lib/{admin,app-function,auth,config,create-admin,gateway,stack}.ts`, `infra/scripts/{create-admin,seed,stack-outputs}.ts`, root config
- [x] Change: an API Gateway HTTP API with a Cognito JWT authorizer on every route. The authorizer proves the token. The function checks for the `admins` group, because an HTTP API cannot. Endpoints cover callers (list, create a person or app, suspend, set a limit, edit grants), keys (list, create, which returns the key once, and revoke), model aliases (list, create, repoint, deprecate, retire with `replacedBy`), bulk grant moves and usage per caller per period. The app client also allows `USER_PASSWORD_AUTH`, so scripts and curl can sign in. CORS allowed any origin until PR6 narrowed it
- [x] Rules: an alias goes active, deprecated, retired, one step at a time and never back. Retiring needs a `replacedBy` alias of the same provider that is not retired
- [x] Lists use a DynamoDB Scan. That is fine for a mockup and would not be for a large deployment
- [x] Writes are whole-item puts and the last writer wins. Two admins who edit the same caller at once can lose one edit. A bulk move that fails partway is finished by sending it again
- [x] Result: everything the admin page needs, callable with curl
- [ ] Operator steps: run `pnpm deploy:aws` with the same `-c` flags as before. Run `ADMIN_PASSWORD=... pnpm create-admin --username <name>`. It prints `ADMIN_API_URL` and `USER_POOL_CLIENT_ID`
- [x] Unit: core transition and move rules. Handler tests for each endpoint, including a token without `admins` getting 403 and bad input getting 400. CDK assertions that every route has the JWT authorizer and the client allows `USER_PASSWORD_AUTH`
- [x] Live: `apps/admin-api/scripts/live-check.ts` signs in as an admin, creates an app caller and a key, calls the gateway with that key, repoints its alias to a different upstream model and calls again. Pass when the second reply's `model` field shows the new upstream model, and when a retired alias returns an error naming `replacedBy`
  - Result 2026-12-22 in ap-southeast-2: all 12 steps passed. The gateway answered from `claude-haiku-5-5`, then from `claude-sonnet-5-5` after the repoint. The retired alias's error named its replacement, and usage counted both replies. A signed-in user outside `admins` got 403, and a call with no token got 401 from the authorizer
  - 2026-12-22: passed against a local stack only (the synthesized function bundle, DynamoDB Local, the fake provider, stand-ins for Cognito and API Gateway). Not yet run against AWS
- [ ] Perf: n/a, an admin path with low traffic

### PR6: admin web page (waits for operator review)

- [ ] Depends on: PR5
- [x] Files: `apps/web/**` (React + Vite), `apps/admin-api/src/{contract,responses,callers,models,errors}.ts`, `infra/lib/{web,admin,stack,config}.ts`, `infra/cdk.json`, `infra/scripts/create-admin.ts`, root config
- [x] Change: Cognito sign-in with a set-password step. A Callers page where people and apps differ by icon shape and a written kind, with filters by kind and status, a usage meter against the limit, limit and model access edits, suspend, and key create and revoke. A Models page that shows each alias wired to its upstream model, with create, repoint, deprecate, retire with a replacement, and a bulk move that says how many callers move
- [x] Hosting: a private S3 bucket behind its own CloudFront distribution with origin access control. The gateway distribution is unchanged. The stack outputs `WebUrl`
- [x] Config: the page reads `/config.json`, which the deploy writes. `infra/cdk.json` builds the page before every synth and deploy
- [x] CORS: the admin API now allows only the web page's URL and `http://localhost:5173`
- [x] Sign-in uses `USER_PASSWORD_AUTH` over plain `fetch`. SRP would keep the password off the wire. It was skipped for a mockup. The ID and refresh tokens sit in `sessionStorage`, so script injected into the page could read them
- [x] Types: the admin API contract exports its request and response types, and the web page uses them
- [x] A person is created from their Cognito `sub`. PR7 replaced pasting it with a list of users
- [x] The callers list asks for usage once per caller, four at a time. That suits a mockup and not a large deployment
- [x] Local dev: `ADMIN_API_URL=... USER_POOL_ID=... USER_POOL_CLIENT_ID=... pnpm --filter @gateway/web dev`
- [x] Result: an admin runs the gateway from a browser. Creating a Cognito user still happens outside the page
- [x] Unit: component tests for the usage bar and the alias status badge. Client tests for the token refresh and the new password challenge. CDK assertions for the closed bucket, origin access control and the CORS origins
- [x] Operator steps: run `pnpm deploy:aws` with the same `-c` flags as before, then open `WebUrl`. Deployed 2026-12-22 in 281 s
- [x] Live, from `vite dev` in headless Chromium against the deployed admin API and gateway (2026-12-22): signed in, created a person and an app, saw each icon, created a key, called the gateway with it from a script and reloaded. The usage meter read the script's 753 tokens. Also drove limit and access edits, suspend, revoke, the alias lifecycle, a bulk move, a real token refresh and sign out
- [x] Live on the deployed page (2026-12-22): `/` and a deep link both return 200, and `/config.json` holds the deployed values. An admin API preflight from the page's origin is allowed, and one from another origin gets no `Access-Control-Allow-Origin`. In headless Chromium the admin signed in, all callers and the models page loaded, there were no console errors, and the side rail stayed full height after scrolling. The `NEW_PASSWORD_REQUIRED` form still has only its client test
- [ ] Perf: n/a for a mockup admin page
- [x] Operator review before merge. Approved from screenshots on 2026-12-22

### PR7: staff self-service (waits for operator review)

- [ ] Depends on: PR6
- [x] Files: `apps/web/src/{me,components,pages}/**`, `apps/web/src/{api,app,auth,route}.ts*`, `apps/admin-api/{src,scripts}/**`, `infra/lib/{admin,create-user}.ts`, `infra/scripts/{create-user,create-admin}.ts`, root config
- [x] Change: the same HTTP API serves `/me`. It needs a sign-in but not the `admins` group. Every other route still needs the group. The check is deny by default, so a new route is closed unless it is under `/me`
- [x] Identity: the token's `sub` picks the person caller. A user with none gets 403 `no_caller` with their `sub`, to send to an admin. `POST /callers` now refuses a second person for one `sub`
- [x] Ownership: `findOwned` in `apps/admin-api/src/me.ts` is the one rule. A person reaches their own caller and the apps they own. Anything else is 404, so other ids do not leak
- [x] Routes: `GET /me`, `GET|POST /me/keys`, `DELETE /me/keys/:prefix`, `GET /me/apps`, `GET|POST /me/apps/:id/keys`, `DELETE /me/apps/:id/keys/:prefix`. A suspended person or app gets no new key (409). Revoking still works
- [x] Apps: only admins create them. Each app has its own limit, so staff who could make apps could raise their own limit. An app has one owner. Admins can change the owner in the app's side panel, for example when someone leaves. Staff see the apps they own, with usage, and create, list and revoke their keys
- [x] Admin side: `GET /users` lists the Cognito users, and the new person form picks from it. The admin function may call `cognito-idp:ListUsers` on this pool only
- [x] Web: a "My access" page. Admins see it as a third page. Staff see only it. An admin address opened by staff shows "Not available"
- [x] Result: admins no longer hand out keys by hand

Trade-offs, accepted for a mockup:

- Suspending a person stops their own keys and their new keys. Keys their apps already have keep working. Suspend each app as well
- Nobody can delete an app
- A new owner does not revoke the app's keys. The old owner may still hold one. The new owner revokes it and makes a new one
- The page shows the endpoint paths but not the gateway's URL. Staff need the URL from an admin
- Every `/me` request scans the callers table

Operator steps:

1. Run `pnpm deploy:aws` with the same `-c` flags as before. It is needed for `/me`, `/users` and the new page
2. Make a staff user with `USER_PASSWORD=... pnpm create-user --username <name> --caller --grant <alias> --limit 100000 --period day`. Without `--caller`, add the person on the Callers page
3. Optional live check: create an app owned by the staff user on the Callers page, then run `apps/admin-api/scripts/me-live-check.ts`. Its header lists the variables

Checks:

- [x] Unit: staff cannot create an app, the ownership rule, the owner change, every `/me` route against another person's ids, admin routes refusing staff, the `ListUsers` grant
- [x] Live against a local stack (2026-12-22): the synthesized admin bundle, DynamoDB Local, the fake provider and stand-ins for Cognito and the JWT authorizer. `create-user`, `me-live-check.ts` and `live-check.ts` passed. In headless Chromium a staff user made keys for themselves and for an app an admin made, called the gateway and saw usage move. A revoked key was refused. Staff got 403 from `/callers`. An admin added a person from the user picker
- [x] Live on AWS (2026-12-22, deployed in 43 s): `pnpm create-user` made `staff-test` with a person caller, and the admin API made an app it owns. `me-live-check.ts` passed all 11 steps. Staff read their access, made a key, called the gateway, and saw usage move by the reply's tokens. They made a key for their app. `POST /me/apps` answered 404, another caller's id was not found, and admin routes refused them. On the deployed page, staff saw only My access with no New app button, an admin URL showed Not available, and there were no console errors
- [ ] Perf: n/a
- [x] Operator review before merge. Approved on 2026-12-22, with apps made admin-only and owner changes added at review

### PR8: deploy guide

- [ ] Depends on: PR7
- [x] Files: `README.md`, `docs/{deploy,local,troubleshooting}.md`, `infra/lib/config.ts`, `PLAN.md`
- [x] Change: a guide that starts at a fresh AWS account and ends at a first admin user and a streamed reply. It covers prerequisites, `cdk bootstrap`, provider keys in SSM, `pnpm deploy:aws`, `seed:aws`, `create-admin`, the web page, pointing each SDK at the gateway, staff users, redeploys, regions, cost, and teardown. `docs/local.md` covers the local gateway, and `docs/troubleshooting.md` collects the failures recorded here
- [x] Region: the deploy and the scripts used `ap-southeast-2` whatever the operator set. They now read `AWS_REGION` first, and `-c region` and `--region` still win
- [ ] Result: a stranger can deploy it from the README alone
- [ ] Unit: n/a
- [ ] Live: a fresh subagent follows only the README in a clean AWS account or region. Pass when it reaches a streamed reply through the gateway without reading the source
- [ ] Perf: n/a

## Not proven yet

- Whether the OpenAI SDK's `Authorization` header reaches the function through CloudFront's `AllViewerExceptHostHeader` policy (inferred from AWS docs, untested).
- A non-streaming reply that takes over 120 seconds to start gets a 504 from CloudFront. A longer wait needs a quota increase.
- Bedrock. The operator's account gets AccessDenied on Claude and a zero daily token quota on Amazon Nova, even after the Haiku 5.5 agreement showed AVAILABLE. PR4b waits on an AWS Support answer.
- The OpenAI Responses API (`/v1/responses`). It's left out of the first version, and newer OpenAI tools may need it. It would be a follow-up after PR2.
- One call can push a caller past their limit, because tokens are counted after the reply. That's accepted for a mockup.
