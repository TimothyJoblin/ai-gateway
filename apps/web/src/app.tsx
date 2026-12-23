import { Boxes, CircleUser, LogOut, Users } from "lucide-react";
import { useMemo, useState } from "react";
import { type Api, createApi } from "./api.js";
import { createSession, isAdmin, type Session } from "./auth.js";
import { Brand } from "./components/brand.js";
import { ErrorNote } from "./components/dialog.js";
import type { Config } from "./config.js";
import { useDirectory } from "./directory.js";
import { MePage } from "./me/page.js";
import { CallersPage } from "./pages/callers.js";
import { ModelsPage } from "./pages/models.js";
import { SignInPage } from "./pages/sign-in.js";
import { type Route, useRoute } from "./route.js";

export function App({ config }: { readonly config: Config }) {
  const [signedIn, setSignedIn] = useState<boolean>();
  const session = useMemo(() => createSession(config, setSignedIn), [config]);
  return (signedIn ?? session.idToken() !== undefined) ? (
    <Console config={config} session={session} />
  ) : (
    <SignInPage config={config} session={session} />
  );
}

const MY_ACCESS = { page: "me", label: "My access", icon: CircleUser };

const ADMIN_PAGES = [
  { page: "callers", label: "Callers", icon: Users },
  { page: "models", label: "Models", icon: Boxes },
  MY_ACCESS,
];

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
  const route = useRoute();
  // Read on each render, so a refreshed token with new groups takes effect.
  const admin = isAdmin(session.idToken());
  const home = admin ? "callers" : "me";
  const page = route.page === "home" ? home : route.page;

  return (
    <div className="shell">
      <nav className="rail" aria-label="Main">
        <Brand />
        <ul>
          {(admin ? ADMIN_PAGES : [MY_ACCESS]).map((item) => (
            <li key={item.page}>
              <a
                href={`#/${item.page}`}
                aria-current={page === item.page ? "page" : undefined}
              >
                <item.icon size={18} aria-hidden="true" />
                {item.label}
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
        {page === "me" ? (
          <MePage api={api} />
        ) : admin ? (
          <AdminPages api={api} route={route} />
        ) : (
          <NotAvailable />
        )}
      </main>
    </div>
  );
}

function AdminPages({
  api,
  route,
}: {
  readonly api: Api;
  readonly route: Route;
}) {
  const { data, error, reload } = useDirectory(api);
  return (
    <>
      <ErrorNote message={error} />
      {data === undefined ? (
        error === undefined ? (
          <p className="loading">Loading callers, models and keys…</p>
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
          selectedId={route.page === "callers" ? route.callerId : undefined}
        />
      )}
    </>
  );
}

function NotAvailable() {
  return (
    <section className="me">
      <h1>Not available</h1>
      <p>This page is for gateway admins.</p>
      <p>
        <a href="#/me">Go to My access</a>
      </p>
    </section>
  );
}
