import { ALL_SITES, SETTINGS, VALUE_LABEL, normalizeSite, targetKey, type SettingValue } from "./catalog";
import type { Reading, SettingsBackend } from "./backend";

export interface Row {
  id: string;
  site: string;
  /** The mounted row that last reported, so a stale unmount cannot drop its replacement. */
  owner?: unknown;
  /** What the screen currently shows. */
  wanted: SettingValue;
}

export interface Change {
  id: string;
  site: string;
  from: SettingValue;
  to: SettingValue;
}

export interface Receipt {
  at: number;
  title: string;
  changes: Change[];
}

export interface Snapshot {
  rows: Record<string, Row>;
  live: Record<string, Reading>;
  pending: Change[];
  busy: boolean;
  error: string | null;
  lastReceipt: Receipt | null;
}

const HISTORY_KEY = "history";

/**
 * Holds what the generated screen wants, what Chrome actually has, and the
 * difference between the two. Apply writes the difference; undo writes it back.
 */
export class Session {
  private rows = new Map<string, Row>();
  private live = new Map<string, Reading>();
  private listeners = new Set<() => void>();
  private snap: Snapshot = { rows: {}, live: {}, pending: [], busy: false, error: null, lastReceipt: null };
  private busy = false;
  private error: string | null = null;
  private lastReceipt: Receipt | null = null;

  constructor(readonly backend: SettingsBackend) {}

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getSnapshot = () => this.snap;

  private emit() {
    const differs = (key: string, row: Row) => {
      const now = this.live.get(key);
      return Boolean(now && now.editable && now.value !== null && now.value !== row.wanted);
    };
    const pending: Change[] = [];
    for (const [key, row] of this.rows) {
      const now = this.live.get(key);
      if (!now || !now.editable || now.value === null) continue;
      // A site that only matches because it inherits the default needs its own rule once the default moves.
      const defaultRow = row.site === ALL_SITES ? undefined : this.rows.get(targetKey(row.id, ALL_SITES));
      const inherited = Boolean(defaultRow && defaultRow.wanted !== row.wanted && differs(targetKey(row.id, ALL_SITES), defaultRow));
      if (now.value !== row.wanted || inherited) pending.push({ id: row.id, site: row.site, from: now.value, to: row.wanted });
    }
    this.snap = {
      rows: Object.fromEntries(this.rows),
      live: Object.fromEntries(this.live),
      pending,
      busy: this.busy,
      error: this.error,
      lastReceipt: this.lastReceipt,
    };
    for (const fn of this.listeners) fn();
  }

  /** A setting row on screen reports the value it shows. */
  want(id: string, rawSite: string, wanted: SettingValue, owner?: unknown) {
    const site = normalizeSite(rawSite);
    const key = targetKey(id, site);
    const prev = this.rows.get(key);
    this.rows.set(key, { id, site, wanted, owner });
    if (prev?.wanted === wanted) return;
    if (!this.live.has(key)) void this.refresh(id, site);
    // An every-tab reading leaves out sites that have their own row.
    if (!prev && site !== ALL_SITES && this.rows.has(targetKey(id, ALL_SITES))) void this.refresh(id, ALL_SITES);
    this.emit();
  }

  forget(id: string, rawSite: string, owner?: unknown) {
    const key = targetKey(id, normalizeSite(rawSite));
    if (this.rows.get(key)?.owner !== owner) return;
    this.rows.delete(key);
    const site = normalizeSite(rawSite);
    if (site !== ALL_SITES && this.rows.has(targetKey(id, ALL_SITES))) void this.refresh(id, ALL_SITES);
    this.emit();
  }

  /** Drops every row, for a new screen. */
  clear() {
    this.rows.clear();
    this.live.clear();
    this.error = null;
    this.lastReceipt = null;
    this.emit();
  }

  async refresh(id: string, site: string) {
    try {
      const except = site === ALL_SITES ? [...this.rows.values()].filter((r) => r.id === id && r.site !== ALL_SITES).map((r) => r.site) : [];
      this.live.set(targetKey(id, site), await this.backend.read(id, site, except));
    } catch {
      this.live.set(targetKey(id, site), { value: null, editable: false });
    }
    this.emit();
  }

  async refreshAll() {
    await Promise.all([...this.rows.values()].map((r) => this.refresh(r.id, r.site)));
  }

  private async write(changes: Change[], pick: (c: Change) => SettingValue) {
    // Site rules after defaults, so "block everywhere, allow Gmail" ends with Gmail allowed.
    const ordered = [...changes].sort((a, b) => Number(a.site !== "*") - Number(b.site !== "*"));
    const done: Change[] = [];
    for (const c of ordered) {
      try {
        await this.backend.write(c.id, c.site, pick(c));
        done.push(c);
      } catch (e) {
        this.error = `${SETTINGS[c.id]?.label ?? c.id}: ${e instanceof Error ? e.message : String(e)}`;
      }
    }
    for (const c of ordered) await this.refresh(c.id, c.site);
    return done;
  }

  async apply(title: string): Promise<Receipt | null> {
    if (this.busy || this.snap.pending.length === 0) return null;
    this.busy = true;
    this.error = null;
    this.emit();
    const changes = await this.write(this.snap.pending, (c) => c.to);
    const receipt: Receipt | null = changes.length ? { at: Date.now(), title, changes } : null;
    if (receipt) {
      const history = await this.history();
      await this.backend.store.set(HISTORY_KEY, [receipt, ...history].slice(0, 20));
    }
    this.lastReceipt = receipt;
    this.busy = false;
    this.emit();
    return receipt;
  }

  async undo(receipt: Receipt) {
    if (this.busy) return;
    this.busy = true;
    this.error = null;
    this.emit();
    await this.write(receipt.changes, (c) => c.from);
    const history = await this.history();
    await this.backend.store.set(HISTORY_KEY, history.filter((r) => r.at !== receipt.at));
    if (this.lastReceipt?.at === receipt.at) this.lastReceipt = null;
    this.busy = false;
    this.emit();
  }

  history() {
    return this.backend.store.get<Receipt[]>(HISTORY_KEY, []);
  }
}

export function describeValue(value: SettingValue | null): string {
  if (value === null) return "Unavailable";
  if (typeof value === "boolean") return value ? "On" : "Off";
  return VALUE_LABEL[value];
}

export function describeChange(c: Change): string {
  const def = SETTINGS[c.id];
  const where = c.site === "*" ? "" : ` on ${c.site}`;
  return `${def?.label ?? c.id}${where}: ${describeValue(c.from)} → ${describeValue(c.to)}`;
}
