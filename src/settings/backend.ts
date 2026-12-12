import type { SettingValue } from "./catalog";

export interface SiteInfo {
  host: string;
  title: string;
  active: boolean;
}

export type CleanupKind = "cache" | "cookies" | "history" | "downloads";
export type CleanupSince = "hour" | "day" | "week" | "all";

export interface Reading {
  value: SettingValue | null;
  /** False when policy or another extension owns the setting. */
  editable: boolean;
}

export interface SettingsBackend {
  /** `except` lists hosts that have their own row, so an every-tab reading leaves them out. */
  read(id: string, site: string, except?: string[]): Promise<Reading>;
  write(id: string, site: string, value: SettingValue): Promise<void>;
  sites(): Promise<SiteInfo[]>;
  cleanup(kinds: CleanupKind[], since: CleanupSince, site: string): Promise<void>;
  open(url: string): Promise<void>;
  store: {
    get<T>(key: string, fallback: T): Promise<T>;
    set(key: string, value: unknown): Promise<void>;
  };
}

export const SINCE_MS: Record<CleanupSince, number> = {
  hour: 3600e3,
  day: 86400e3,
  week: 7 * 86400e3,
  all: Number.POSITIVE_INFINITY,
};
