import { z } from "zod";

const config = z.object({
  region: z.string().min(1),
  userPoolId: z.string().min(1),
  userPoolClientId: z.string().min(1),
  adminApiUrl: z.url(),
});

export type Config = z.infer<typeof config>;

/** Reads the settings the deploy wrote next to the page. */
export async function loadConfig(): Promise<Config> {
  const response = await fetch("/config.json", { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`/config.json answered ${response.status}`);
  }
  return config.parse(await response.json());
}
