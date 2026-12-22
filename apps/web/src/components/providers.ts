import type { Provider } from "@gateway/core";

/** Each provider's name and the gateway path its SDK calls. */
export const PROVIDERS: Readonly<
  Record<Provider, { readonly name: string; readonly endpoint: string }>
> = {
  anthropic: { name: "Anthropic", endpoint: "/anthropic/v1/messages" },
  openai: { name: "OpenAI", endpoint: "/openai/v1/chat/completions" },
};
