import { createContext, useContext, useEffect, useSyncExternalStore } from "react";
import { normalizeSite, targetKey, type SettingValue } from "../settings/catalog";
import type { Session } from "../settings/session";

export const SessionContext = createContext<Session | null>(null);

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error("SessionContext is missing");
  return session;
}

export function useSnapshot() {
  const session = useSession();
  return useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
}

/** Registers a row with the session and returns what Chrome has for it right now. */
export function useRow(id: string, site: string, wanted: SettingValue | undefined) {
  const session = useSession();
  const snap = useSnapshot();
  const host = normalizeSite(site);
  useEffect(() => {
    if (wanted !== undefined) session.want(id, host, wanted);
  }, [session, id, host, wanted]);
  useEffect(() => () => session.forget(id, host), [session, id, host]);
  return snap.live[targetKey(id, host)];
}
