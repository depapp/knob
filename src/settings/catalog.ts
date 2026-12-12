export type PermissionValue = "allow" | "block" | "ask" | "session_only";
export type SettingValue = boolean | PermissionValue;

export interface PermissionDef {
  kind: "permission";
  id: string;
  label: string;
  hint: string;
  values: PermissionValue[];
}

export interface SwitchDef {
  kind: "switch";
  id: string;
  label: string;
  hint: string;
  /** Path under chrome.privacy, or "tabs" for the mute control. */
  api: "services" | "websites" | "network" | "tabs";
  /** True when the switch can be scoped to one site. */
  perSite?: boolean;
}

export type SettingDef = PermissionDef | SwitchDef;

const ABA: PermissionValue[] = ["allow", "block", "ask"];
const AB: PermissionValue[] = ["allow", "block"];

export const PERMISSIONS: PermissionDef[] = [
  { kind: "permission", id: "notifications", label: "Notifications", hint: "Sites showing desktop notifications", values: ABA },
  { kind: "permission", id: "location", label: "Location", hint: "Sites reading where you are", values: ABA },
  { kind: "permission", id: "camera", label: "Camera", hint: "Sites using your camera", values: ABA },
  { kind: "permission", id: "microphone", label: "Microphone", hint: "Sites using your microphone", values: ABA },
  { kind: "permission", id: "popups", label: "Pop-ups and redirects", hint: "Sites opening new windows on their own", values: AB },
  { kind: "permission", id: "cookies", label: "Cookies", hint: "Sites saving data on this device", values: ["allow", "session_only", "block"] },
  { kind: "permission", id: "javascript", label: "JavaScript", hint: "Sites running scripts", values: AB },
  { kind: "permission", id: "images", label: "Images", hint: "Sites showing images", values: AB },
  { kind: "permission", id: "automaticDownloads", label: "Automatic downloads", hint: "Sites downloading several files in a row", values: ABA },
];

export const SWITCHES: SwitchDef[] = [
  { kind: "switch", id: "thirdPartyCookiesAllowed", api: "websites", label: "Third-party cookies", hint: "Let sites you are not visiting track you across the web" },
  { kind: "switch", id: "doNotTrackEnabled", api: "websites", label: "Send “Do Not Track”", hint: "Ask sites not to track you" },
  { kind: "switch", id: "hyperlinkAuditingEnabled", api: "websites", label: "Link click pings", hint: "Let links report your clicks to a third party" },
  { kind: "switch", id: "referrersEnabled", api: "websites", label: "Referrer headers", hint: "Tell a site which page you came from" },
  { kind: "switch", id: "topicsEnabled", api: "websites", label: "Ad topics", hint: "Let sites see topics Chrome infers from your history" },
  { kind: "switch", id: "fledgeEnabled", api: "websites", label: "Site-suggested ads", hint: "Let sites store ad interests in Chrome" },
  { kind: "switch", id: "adMeasurementEnabled", api: "websites", label: "Ad measurement", hint: "Let sites measure how their ads perform" },
  { kind: "switch", id: "safeBrowsingEnabled", api: "services", label: "Safe Browsing", hint: "Warn about dangerous sites and downloads" },
  { kind: "switch", id: "searchSuggestEnabled", api: "services", label: "Search suggestions", hint: "Send what you type in the address bar to your search engine" },
  { kind: "switch", id: "spellingServiceEnabled", api: "services", label: "Enhanced spell check", hint: "Send text you type to Google for spelling" },
  { kind: "switch", id: "translationServiceEnabled", api: "services", label: "Offer to translate", hint: "Offer translation for pages in other languages" },
  { kind: "switch", id: "passwordSavingEnabled", api: "services", label: "Offer to save passwords", hint: "Ask to save passwords when you sign in" },
  { kind: "switch", id: "autofillAddressEnabled", api: "services", label: "Autofill addresses", hint: "Fill in saved addresses in forms" },
  { kind: "switch", id: "autofillCreditCardEnabled", api: "services", label: "Autofill payment methods", hint: "Fill in saved cards in forms" },
  { kind: "switch", id: "alternateErrorPagesEnabled", api: "services", label: "Suggest pages on errors", hint: "Ask Google for similar pages when one fails to load" },
  { kind: "switch", id: "networkPredictionEnabled", api: "network", label: "Preload pages", hint: "Load pages Chrome thinks you might open next" },
  { kind: "switch", id: "muted", api: "tabs", perSite: true, label: "Mute tabs", hint: "Silence sound from open tabs" },
];

export const SETTINGS: Record<string, SettingDef> = Object.fromEntries(
  [...PERMISSIONS, ...SWITCHES].map((d) => [d.id, d]),
);

export const VALUE_LABEL: Record<PermissionValue, string> = {
  allow: "Allow",
  block: "Block",
  ask: "Ask",
  session_only: "Until I close Chrome",
};

/** Chrome pages for settings an extension is not allowed to change. */
export const PAGES: Record<string, { url: string; label: string }> = {
  searchEngine: { url: "chrome://settings/search", label: "Search engine" },
  passwords: { url: "chrome://password-manager/passwords", label: "Saved passwords" },
  appearance: { url: "chrome://settings/appearance", label: "Appearance and theme" },
  startup: { url: "chrome://settings/onStartup", label: "On startup" },
  downloads: { url: "chrome://settings/downloads", label: "Downloads" },
  languages: { url: "chrome://settings/languages", label: "Languages" },
  sync: { url: "chrome://settings/syncSetup", label: "Sync and Google services" },
  siteSettings: { url: "chrome://settings/content", label: "All site settings" },
  sound: { url: "chrome://settings/content/sound", label: "Sound" },
  ads: { url: "chrome://settings/adPrivacy", label: "Ad privacy" },
  security: { url: "chrome://settings/security", label: "Security" },
  performance: { url: "chrome://settings/performance", label: "Memory and energy saver" },
  accessibility: { url: "chrome://settings/accessibility", label: "Accessibility" },
  extensions: { url: "chrome://extensions", label: "Extensions" },
  shortcuts: { url: "chrome://extensions/shortcuts", label: "Keyboard shortcuts" },
  defaultBrowser: { url: "chrome://settings/defaultBrowser", label: "Default browser" },
  clearData: { url: "chrome://settings/clearBrowserData", label: "Delete browsing data" },
};

export const ALL_SITES = "*";

export interface Target {
  id: string;
  site: string;
}

export const targetKey = (id: string, site: string = ALL_SITES) => `${id}|${site || ALL_SITES}`;

/** Accepts "https://mail.google.com/x", "mail.google.com" or "*"; returns a bare host. */
export function normalizeSite(site: string | undefined | null): string {
  if (!site || site === ALL_SITES) return ALL_SITES;
  const s = site.trim().toLowerCase();
  try {
    return new URL(s.includes("://") ? s : `https://${s}`).hostname || ALL_SITES;
  } catch {
    return ALL_SITES;
  }
}
