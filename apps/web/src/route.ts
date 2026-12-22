import { useSyncExternalStore } from "react";

export type Route =
  | { readonly page: "callers"; readonly callerId?: string }
  | { readonly page: "models" };

export function parseRoute(hash: string): Route {
  const [page, id] = hash.replace(/^#\/?/, "").split("/");
  if (page === "models") return { page: "models" };
  return page === "callers" && id
    ? { page: "callers", callerId: decodeURIComponent(id) }
    : { page: "callers" };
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
