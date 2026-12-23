import type { Provider } from "@gateway/core";

type ProviderText = {
  readonly name: string;
  /** The API a key for this provider speaks. */
  readonly standard: string;
  /** The gateway path that its SDK calls. */
  readonly endpoint: string;
};

export const PROVIDERS: Readonly<Record<Provider, ProviderText>> = {
  anthropic: {
    name: "Anthropic",
    standard: "Anthropic Messages",
    endpoint: "/anthropic/v1/messages",
  },
  openai: {
    name: "OpenAI",
    standard: "OpenAI Chat Completions",
    endpoint: "/openai/v1/chat/completions",
  },
};
