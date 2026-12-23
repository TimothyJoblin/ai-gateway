import type { Provider } from "./types.js";

/** Where each provider's own SDK points by default, without a trailing slash. */
export const DEFAULT_BASE_URLS: Readonly<Record<Provider, string>> = {
  anthropic: "https://api.anthropic.com",
  openai: "https://api.openai.com/v1",
};
