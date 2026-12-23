import type { UsageResponse } from "@gateway/admin-api/contract";
import type { Caller, Connection, ModelAlias } from "@gateway/core";
import { useCallback, useEffect, useState } from "react";
import type { Api } from "./api.js";
import { useLoad } from "./hooks.js";

export type Directory = {
  readonly callers: readonly Caller[];
  readonly models: readonly ModelAlias[];
  readonly connections: readonly Connection[];
};

/** Every caller, model alias and upstream key. */
export function useDirectory(api: Api) {
  return useLoad<Directory>(
    useCallback(async () => {
      const [{ callers }, { models }, { connections }] = await Promise.all([
        api.listCallers(),
        api.listModels(),
        api.listConnections(),
      ]);
      return { callers, models, connections };
    }, [api]),
  );
}

export type UsageState = UsageResponse | "failed" | undefined;

// A new AWS account may run only ten functions at once.
const AT_ONCE = 4;

/** Usage for each caller, filled in as the answers arrive. */
export function useUsage(api: Api, callers: readonly Caller[]) {
  const [usage, setUsage] = useState<ReadonlyMap<string, UsageState>>(
    new Map(),
  );

  useEffect(() => {
    let stale = false;
    const queue = callers.map((caller) => caller.id);
    const worker = async () => {
      for (let id = queue.shift(); id && !stale; id = queue.shift()) {
        const result = await api.getUsage(id).catch(() => "failed" as const);
        const key = id;
        if (!stale) setUsage((last) => new Map(last).set(key, result));
      }
    };
    for (let i = 0; i < AT_ONCE; i++) void worker();
    return () => {
      stale = true;
    };
  }, [api, callers]);

  return usage;
}
