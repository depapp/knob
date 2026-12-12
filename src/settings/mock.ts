import { ALL_SITES, SETTINGS, targetKey, type SettingValue } from "./catalog";
import type { SettingsBackend, SiteInfo } from "./backend";

const DEFAULTS: Record<string, SettingValue> = {
  notifications: "ask", location: "ask", camera: "ask", microphone: "ask", popups: "block",
  cookies: "allow", javascript: "allow", images: "allow", automaticDownloads: "ask",
  thirdPartyCookiesAllowed: true, doNotTrackEnabled: false, hyperlinkAuditingEnabled: true,
  referrersEnabled: true, topicsEnabled: true, fledgeEnabled: true, adMeasurementEnabled: true,
  safeBrowsingEnabled: true, searchSuggestEnabled: true, spellingServiceEnabled: false,
  translationServiceEnabled: true, passwordSavingEnabled: true, autofillAddressEnabled: true,
  autofillCreditCardEnabled: true, alternateErrorPagesEnabled: true, networkPredictionEnabled: true,
  muted: false,
};

const DEMO_SITES: SiteInfo[] = [
  { host: "mail.google.com", title: "Inbox (3) - Gmail", active: false },
  { host: "www.youtube.com", title: "YouTube", active: true },
  { host: "news.ycombinator.com", title: "Hacker News", active: false },
  { host: "meet.google.com", title: "Weekly sync - Google Meet", active: false },
  { host: "www.reddit.com", title: "Reddit", active: false },
];

/** In-memory Chrome stand-in for the web demo and tests. */
export function createMockBackend(initial: Record<string, SettingValue> = {}, sites = DEMO_SITES): SettingsBackend & { log: string[] } {
  const values = new Map<string, SettingValue>(Object.entries(initial));
  const kv = new Map<string, unknown>();
  const log: string[] = [];
  return {
    log,
    async read(id, site) {
      if (!SETTINGS[id]) return { value: null, editable: false };
      const value = values.get(targetKey(id, site)) ?? values.get(targetKey(id, ALL_SITES)) ?? DEFAULTS[id];
      return { value, editable: true };
    },
    async write(id, site, value) {
      if (!SETTINGS[id]) throw new Error(`Unknown setting ${id}`);
      values.set(targetKey(id, site), value);
      if (id === "muted" && site === ALL_SITES) for (const s of sites) values.set(targetKey(id, s.host), value);
      log.push(`${targetKey(id, site)}=${value}`);
    },
    async sites() {
      return sites;
    },
    async cleanup(kinds, since, site) {
      log.push(`cleanup ${kinds.join("+")} ${since} ${site}`);
    },
    async open(url) {
      log.push(`open ${url}`);
      if (typeof window !== "undefined" && /^https?:/.test(url)) window.open(url, "_blank");
    },
    store: {
      async get(key, fallback) {
        if (typeof localStorage !== "undefined") {
          const raw = localStorage.getItem(`knob:${key}`);
          return raw ? JSON.parse(raw) : fallback;
        }
        return (kv.get(key) as typeof fallback) ?? fallback;
      },
      async set(key, value) {
        if (typeof localStorage !== "undefined") localStorage.setItem(`knob:${key}`, JSON.stringify(value));
        else kv.set(key, value);
      },
    },
  };
}
