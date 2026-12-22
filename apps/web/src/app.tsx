import { Boxes, LogOut, Users } from "lucide-react";
import { useMemo, useState } from "react";
import { createApi } from "./api.js";
import { createSession, type Session } from "./auth.js";
import { Brand } from "./components/brand.js";
import { ErrorNote } from "./components/dialog.js";
import type { Config } from "./config.js";
import { useDirectory } from "./directory.js";
import { CallersPage } from "./pages/callers.js";
import { ModelsPage } from "./pages/models.js";
import { SignInPage } from "./pages/sign-in.js";
import { useRoute } from "./route.js";

export function App({ config }: { readonly config: Config }) {
  const [signedIn, setSignedIn] = useState<boolean>();
  const session = useMemo(() => createSession(config, setSignedIn), [config]);
  return (signedIn ?? session.idToken() !== undefined) ? (
    <Console config={config} session={session} />
  ) : (
    <SignInPage config={config} session={session} />
  );
}

const PAGES = [
  { page: "callers", label: "Callers", icon: Users },
  { page: "models", label: "Models", icon: Boxes },
] as const;

function Console({
  config,
  session,
}: {
  readonly config: Config;
  readonly session: Session;
}) {
  const api = useMemo(
    () => createApi(config.adminApiUrl, session),
    [config, session],
  );
  const directory = useDirectory(api);
  const route = useRoute();
  const { data, error, reload } = directory;

  return (
    <div className="shell">
      <nav className="rail" aria-label="Main">
        <Brand />
        <ul>
          {PAGES.map(({ page, label, icon: Icon }) => (
            <li key={page}>
              <a
                href={`#/${page}`}
                aria-current={route.page === page ? "page" : undefined}
              >
                <Icon size={18} aria-hidden="true" />
                {label}
              </a>
            </li>
          ))}
        </ul>
        <button type="button" className="rail-out" onClick={session.signOut}>
          <LogOut size={18} aria-hidden="true" />
          Sign out
        </button>
      </nav>
      <main>
        <ErrorNote message={error} />
        {data === undefined ? (
          error === undefined ? (
            <p className="loading">Loading callers and models…</p>
          ) : (
            <button type="button" className="button" onClick={reload}>
              Try again
            </button>
          )
        ) : route.page === "models" ? (
          <ModelsPage api={api} directory={data} reload={reload} />
        ) : (
          <CallersPage
            api={api}
            directory={data}
            reload={reload}
            selectedId={route.callerId}
          />
        )}
      </main>
    </div>
  );
}
