import { useCallback, useEffect, useState } from "react";

export function errorMessage(error: unknown): string {
  // A failed fetch is a TypeError whose message means nothing to an admin.
  if (error instanceof TypeError) {
    return "Could not reach the server. Check your connection and try again.";
  }
  return error instanceof Error ? error.message : String(error);
}

/** One write from a form or button: whether it is running, and how it failed. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const run = useCallback(async (action: () => Promise<void>) => {
    setBusy(true);
    setError(undefined);
    try {
      await action();
    } catch (failed) {
      setError(errorMessage(failed));
    } finally {
      setBusy(false);
    }
  }, []);

  return { busy, error, run };
}

export type Loaded<T> = {
  /** The last good answer. It stays on screen while a reload runs. */
  readonly data: T | undefined;
  readonly error: string | undefined;
  readonly reload: () => Promise<void>;
};

/** `load` must be stable, or this loads again on every render. */
export function useLoad<T>(load: () => Promise<T>): Loaded<T> {
  const [state, setState] = useState<{
    load?: () => Promise<T>;
    data?: T;
    error?: string;
  }>({});

  const reload = useCallback(async () => {
    try {
      const data = await load();
      setState({ load, data });
    } catch (failed) {
      setState((last) => ({ ...last, load, error: errorMessage(failed) }));
    }
  }, [load]);

  useEffect(() => {
    void reload();
  }, [reload]);

  // Never show one caller's answer while another's is loading.
  const current = state.load === load ? state : {};
  return { data: current.data, error: current.error, reload };
}
