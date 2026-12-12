import { ALL_SITES, SETTINGS, type PermissionValue, type SettingValue } from "./catalog";
import { SINCE_MS, type SettingsBackend, type SiteInfo } from "./backend";

const hostOf = (url?: string) => {
  try {
    const u = new URL(url ?? "");
    return u.protocol.startsWith("http") ? u.hostname : "";
  } catch {
    return "";
  }
};

const contentSetting = (id: string) =>
  (chrome.contentSettings as unknown as Record<string, chrome.contentSettings.ContentSetting<PermissionValue>>)[id];

const privacySetting = (api: string, id: string) =>
  (chrome.privacy as unknown as Record<string, Record<string, chrome.types.ChromeSetting<boolean> | undefined>>)[api]?.[id];

async function tabsFor(site: string) {
  const tabs = await chrome.tabs.query({});
  return tabs.filter((t) => t.id != null && (site === ALL_SITES ? hostOf(t.url) !== "" : hostOf(t.url) === site));
}

const MUTED_KEY = "mutedByKnob";
const RULES_KEY = "contentRules";
type Rule = { base: PermissionValue; now: PermissionValue };
const BASE_KEY = "privacyBase";

export const chromeBackend: SettingsBackend = {
  async read(id, site, except = []) {
    const def = SETTINGS[id];
    if (!def) return { value: null, editable: false };
    if (def.kind === "permission") {
      // An unmatched host returns the default rule.
      const primaryUrl = site === ALL_SITES ? "https://knob-default.invalid/" : `https://${site}/`;
      const { setting } = await contentSetting(id).get({ primaryUrl });
      return { value: setting, editable: true };
    }
    if (def.api === "tabs") {
      const tabs = (await tabsFor(site)).filter((t) => site !== ALL_SITES || !except.includes(hostOf(t.url)));
      return { value: tabs.length > 0 && tabs.every((t) => t.mutedInfo?.muted), editable: tabs.length > 0 };
    }
    const setting = privacySetting(def.api, id);
    if (!setting) return { value: null, editable: false };
    const { value, levelOfControl } = await setting.get({});
    return {
      value,
      editable: levelOfControl === "controllable_by_this_extension" || levelOfControl === "controlled_by_this_extension",
    };
  },

  async write(id, site, value: SettingValue) {
    const def = SETTINGS[id];
    if (!def) throw new Error(`Unknown setting ${id}`);
    if (def.kind === "permission") {
      const setting = contentSetting(id);
      const rules = await this.store.get<Record<string, Record<string, Rule>>>(RULES_KEY, {});
      const mine = (rules[id] ??= {});
      if (!mine[site]) {
        const seen = (await this.read(id, site)).value as PermissionValue;
        const all = mine[ALL_SITES];
        // A site still following a default Knob already changed started at that default's starting value.
        mine[site] = { base: all && seen === all.now ? all.base : seen, now: seen };
      }
      mine[site].now = value as PermissionValue;
      const set = (target: string, to: PermissionValue) =>
        setting.set({ primaryPattern: target === ALL_SITES ? "<all_urls>" : `*://${target}/*`, setting: to });
      if (Object.values(mine).every((r) => r.now === r.base)) {
        // Chrome cannot remove one rule, so hand the setting back once every rule is at its starting value.
        await setting.clear({});
        delete rules[id];
        for (const [target, rule] of Object.entries(mine)) {
          if ((await this.read(id, target)).value === rule.base) continue;
          await set(target, rule.base);
          (rules[id] ??= {})[target] = rule;
        }
      } else {
        await set(site, value as PermissionValue);
      }
      await this.store.set(RULES_KEY, rules);
      return;
    }
    if (def.api === "tabs") {
      const mute = value === true;
      const tabs = await tabsFor(site);
      // Unmuting everything only touches the tabs Knob muted, so tabs the user muted stay muted.
      const ours = new Set(await this.store.get<number[]>(MUTED_KEY, []));
      const blanket = site === ALL_SITES && ours.size > 0;
      const targets = mute ? tabs.filter((t) => !t.mutedInfo?.muted) : tabs.filter((t) => !blanket || ours.has(t.id!));
      const results = await Promise.allSettled(targets.map((t) => chrome.tabs.update(t.id!, { muted: mute })));
      targets.forEach((t, i) => {
        if (results[i].status !== "fulfilled") return;
        if (mute) ours.add(t.id!);
        else ours.delete(t.id!);
      });
      await this.store.set(MUTED_KEY, [...ours]);
      if (targets.length > 0 && results.every((r) => r.status === "rejected")) throw new Error("Chrome refused to change these tabs");
      return;
    }
    const setting = privacySetting(def.api, id);
    if (!setting) throw new Error(`${def.label} is not available in this version of Chrome`);
    // Writing back the value Chrome had before Knob took control hands the setting back instead of overriding it.
    const base = await this.store.get<Record<string, boolean>>(BASE_KEY, {});
    const now = await setting.get({});
    if (now.levelOfControl === "controllable_by_this_extension") base[id] = now.value;
    if (base[id] === (value === true)) {
      await setting.clear({});
      delete base[id];
      // The user may have changed the setting underneath since; then an override is still needed.
      if ((await setting.get({})).value !== (value === true)) await setting.set({ value: value === true });
    } else {
      await setting.set({ value: value === true });
    }
    await this.store.set(BASE_KEY, base);
  },

  async sites() {
    const tabs = await chrome.tabs.query({});
    const seen = new Map<string, SiteInfo>();
    for (const t of tabs) {
      const host = hostOf(t.url);
      if (!host) continue;
      const prev = seen.get(host);
      const active = Boolean(t.active && t.lastAccessed && t.lastAccessed >= Math.max(...tabs.map((x) => (x.active ? (x.lastAccessed ?? 0) : 0))));
      if (!prev) seen.set(host, { host, title: t.title ?? host, active });
      else if (active) prev.active = true;
    }
    return [...seen.values()];
  },

  async cleanup(kinds, since, site) {
    const data: chrome.browsingData.DataTypeSet = {};
    if (kinds.includes("cache")) data.cache = true;
    if (kinds.includes("cookies")) Object.assign(data, { cookies: true, localStorage: true, indexedDB: true, serviceWorkers: true, cacheStorage: true });
    if (site !== ALL_SITES) {
      // Chrome only supports per-origin removal for site storage, and only for all time.
      delete data.cache;
      if (kinds.includes("cache")) data.cacheStorage = true;
      await chrome.browsingData.remove({ origins: [`https://${site}`, `http://${site}`] }, data);
      return;
    }
    if (kinds.includes("history")) data.history = true;
    if (kinds.includes("downloads")) data.downloads = true;
    const span = SINCE_MS[since];
    await chrome.browsingData.remove({ since: Number.isFinite(span) ? Date.now() - span : 0 }, data);
  },

  async open(url) {
    await chrome.tabs.create({ url });
  },

  store: {
    async get(key, fallback) {
      const got = await chrome.storage.local.get(key);
      return (got[key] ?? fallback) as typeof fallback;
    },
    async set(key, value) {
      await chrome.storage.local.set({ [key]: value });
    },
  },
};
