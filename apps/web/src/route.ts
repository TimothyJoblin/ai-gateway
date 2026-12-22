import { useSyncExternalStore } from "react";

export type Route =
  /** No page named. What it shows depends on who signed in. */
  | { readonly page: "home" }
  | { readonly page: "me" }
  | { readonly page: "callers"; readonly callerId?: string }
  | { readonly page: "models" };

export function parseRoute(hash: string): Route {
  const [page, id] = hash.replace(/^#\/?/, "").split("/");
  if (page === "me" || page === "models") return { page };
  if (page !== "callers") return { page: "home" };
  return id ? { page, callerId: decodeURIComponent(id) } : { page };
}

export function callerHref(id: string): string {
  return `#/callers/${encodeURIComponent(id)}`;
}

function subscribe(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

export function useRoute(): Route {
  return parseRoute(
    useSyncExternalStore(subscribe, () => window.location.hash),
  );
}
