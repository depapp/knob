import {
  action,
  createLibrary,
  defineComponent,
  reactive,
  useIsStreaming,
  useStateField,
  useTriggerAction,
} from "@openuidev/react-lang";
import { useState } from "react";
import { z } from "zod/v4";
import {
  ALL_SITES,
  PAGES,
  PERMISSIONS,
  SETTINGS,
  SWITCHES,
  VALUE_LABEL,
  normalizeSite,
  type PermissionValue,
} from "../settings/catalog";
import type { CleanupKind, CleanupSince } from "../settings/backend";
import { describeValue } from "../settings/session";
import { useRow, useSession } from "./context";

const ids = <T extends { id: string }>(defs: T[]) => defs.map((d) => d.id) as [string, ...string[]];

const permissionValue = z.enum(["allow", "block", "ask", "session_only"]);

function Was({ now, wanted }: { now: ReturnType<typeof useRow>; wanted: unknown }) {
  if (!now) return <span className="was was-loading">Reading…</span>;
  if (now.value === null) return <span className="was was-locked">Not available in this Chrome</span>;
  if (!now.editable) return <span className="was was-locked">Managed elsewhere, currently {describeValue(now.value)}</span>;
  if (now.value === wanted) return <span className="was was-same">Already {describeValue(now.value)}</span>;
  return (
    <span className="was was-change">
      Now {describeValue(now.value)} <b>→ {describeValue(wanted as PermissionValue | boolean)}</b>
    </span>
  );
}

// Chrome serves cached icons locally, so no hostname leaves the browser.
const inExtension = typeof chrome !== "undefined" && Boolean(chrome.runtime?.id);

function SiteChip({ site }: { site: string }) {
  const host = normalizeSite(site);
  if (host === ALL_SITES) return null;
  return (
    <span className="site-chip">
      {inExtension && <img src={chrome.runtime.getURL(`/_favicon/?pageUrl=${encodeURIComponent(`https://${host}/`)}&size=32`)} alt="" width={14} height={14} />}
      {host}
    </span>
  );
}

const Permission = defineComponent({
  name: "Permission",
  description:
    'One site permission, for one site or as the default for all sites. Bind `value` to a $variable holding the value this screen should set. `site` is a bare host such as "mail.google.com", or "*" for the default.',
  props: z.object({
    setting: z.enum(ids(PERMISSIONS)),
    site: z.string(),
    value: reactive(permissionValue),
    label: z.string().optional().describe("Short row title. Omit to use the setting name."),
  }),
  component: ({ props }) => {
    const def = SETTINGS[props.setting];
    const field = useStateField(`${props.setting}|${props.site}`, props.value);
    const wanted = field.value;
    const now = useRow(props.setting, props.site, wanted);
    const streaming = useIsStreaming();
    if (!def || def.kind !== "permission") return null;
    const locked = streaming || (now ? !now.editable : false);
    const changed = Boolean(now?.editable && now.value !== wanted);
    return (
      <div className={`row ${changed ? "row-changed" : ""}`}>
        <div className="row-text">
          <div className="row-title">
            {props.label ?? def.label}
            <SiteChip site={props.site} />
          </div>
          <Was now={now} wanted={wanted} />
        </div>
        <div className="segmented" role="radiogroup" aria-label={props.label ?? def.label}>
          {def.values.map((v) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={wanted === v}
              disabled={locked}
              className={`${wanted === v ? "on" : ""} v-${v}`}
              onClick={() => field.setValue(v)}
            >
              {v === "session_only" ? "Session" : VALUE_LABEL[v]}
            </button>
          ))}
        </div>
      </div>
    );
  },
});

const Switch = defineComponent({
  name: "Switch",
  description:
    'One on/off Chrome setting. Bind `value` to a $variable holding true or false, the state this screen should set. Only "muted" takes a `site`.',
  props: z.object({
    setting: z.enum(ids(SWITCHES)),
    value: reactive(z.boolean()),
    label: z.string().optional().describe("Short row title. Omit to use the setting name."),
    site: z.string().optional().describe('Host for "muted", or "*" for every tab.'),
  }),
  component: ({ props }) => {
    const def = SETTINGS[props.setting];
    const site = props.site ?? ALL_SITES;
    const field = useStateField(`${props.setting}|${site}`, props.value);
    const wanted = field.value === true;
    const now = useRow(props.setting, site, wanted);
    const streaming = useIsStreaming();
    if (!def || def.kind !== "switch") return null;
    const locked = streaming || (now ? !now.editable : false);
    const changed = Boolean(now?.editable && now.value !== wanted);
    return (
      <div className={`row ${changed ? "row-changed" : ""}`}>
        <div className="row-text">
          <div className="row-title">
            {props.label ?? def.label}
            <SiteChip site={site} />
          </div>
          <div className="row-hint">{def.hint}</div>
          <Was now={now} wanted={wanted} />
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={wanted}
          aria-label={props.label ?? def.label}
          disabled={locked}
          className={`switch ${wanted ? "on" : ""}`}
          onClick={() => field.setValue(!wanted)}
        >
          <span />
        </button>
      </div>
    );
  },
});

const SINCE_LABEL: Record<CleanupSince, string> = { hour: "last hour", day: "last 24 hours", week: "last 7 days", all: "all time" };
const KIND_LABEL: Record<CleanupKind, string> = { cache: "cached files", cookies: "cookies and site data", history: "history", downloads: "download list" };

const Cleanup = defineComponent({
  name: "Cleanup",
  description:
    'A one-off delete of browsing data. It runs only when the user presses its button and cannot be undone. With a `site`, only "cookies" and "cache" apply and the range is always all time.',
  props: z.object({
    kinds: z.array(z.enum(["cache", "cookies", "history", "downloads"])),
    since: z.enum(["hour", "day", "week", "all"]),
    site: z.string().optional().describe('Bare host, or omit for every site.'),
    label: z.string().optional(),
  }),
  component: ({ props }) => {
    const session = useSession();
    const streaming = useIsStreaming();
    const [state, setState] = useState<"idle" | "confirm" | "busy" | "done" | "error">("idle");
    const site = normalizeSite(props.site);
    const kinds = (props.kinds ?? []).filter((k) => site === ALL_SITES || k === "cache" || k === "cookies");
    const what = kinds.map((k) => KIND_LABEL[k]).join(", ");
    const range = site === ALL_SITES ? SINCE_LABEL[props.since] ?? "all time" : "all time";
    const run = async () => {
      setState("busy");
      try {
        await session.backend.cleanup(kinds, props.since, site);
        setState("done");
      } catch {
        setState("error");
      }
    };
    return (
      <div className="row row-cleanup">
        <div className="row-text">
          <div className="row-title">
            {props.label ?? "Delete browsing data"}
            <SiteChip site={site} />
          </div>
          <div className="row-hint">
            Deletes {what || "nothing"} from {range}
            {site !== ALL_SITES && kinds.includes("cookies") ? ", including cookies shared with the rest of its domain" : ""}. This can’t be undone.
          </div>
        </div>
        {state === "done" ? (
          <span className="done">Deleted</span>
        ) : state === "confirm" ? (
          <span className="confirm">
            <button type="button" className="btn btn-danger" onClick={run}>Delete</button>
            <button type="button" className="btn btn-ghost" onClick={() => setState("idle")}>Cancel</button>
          </span>
        ) : (
          <button type="button" className="btn btn-outline" disabled={streaming || state === "busy" || kinds.length === 0} onClick={() => setState("confirm")}>
            {state === "busy" ? "Deleting…" : state === "error" ? "Try again" : "Delete…"}
          </button>
        )}
      </div>
    );
  },
});

const DeepLink = defineComponent({
  name: "DeepLink",
  description:
    "A link to the Chrome page for something an extension is not allowed to change. Say in `reason` exactly what to change there.",
  props: z.object({
    page: z.enum(Object.keys(PAGES) as [string, ...string[]]),
    reason: z.string(),
  }),
  component: ({ props }) => {
    const session = useSession();
    const page = PAGES[props.page];
    if (!page) return null;
    return (
      <button type="button" className="row row-link" onClick={() => void session.backend.open(page.url)}>
        <div className="row-text">
          <div className="row-title">{page.label}</div>
          <div className="row-hint">{props.reason}</div>
        </div>
        <span className="arrow" aria-hidden>↗</span>
      </button>
    );
  },
});

const Note = defineComponent({
  name: "Note",
  description: "One short sentence of context or warning. Use sparingly.",
  props: z.object({
    text: z.string(),
    tone: z.enum(["info", "warning"]).optional(),
  }),
  component: ({ props }) => <p className={`note note-${props.tone ?? "info"}`}>{props.text}</p>,
});

const Preset = defineComponent({
  name: "Preset",
  description:
    "A button that moves several rows at once without applying anything. Give it Action([@Set($a, ...), @Set($b, ...)]).",
  props: z.object({
    label: z.string(),
    action: action(),
  }),
  component: ({ props }) => {
    const trigger = useTriggerAction();
    const streaming = useIsStreaming();
    return (
      <button type="button" className="chip" disabled={streaming} onClick={() => void trigger(props.label, undefined, props.action)}>
        {props.label}
      </button>
    );
  },
});

const Presets = defineComponent({
  name: "Presets",
  description: "A row of 2 to 4 Preset buttons, for requests where the user may want a stricter or looser version.",
  props: z.object({ items: z.array(Preset.ref) }),
  component: ({ props, renderNode }) => <div className="presets">{renderNode(props.items)}</div>,
});

const rowUnion = z.union([Permission.ref, Switch.ref, Cleanup.ref, DeepLink.ref, Note.ref]);

const Group = defineComponent({
  name: "Group",
  description: "A titled card of related rows.",
  props: z.object({
    title: z.string(),
    rows: z.array(rowUnion),
  }),
  component: ({ props, renderNode }) => (
    <section className="group">
      <h2>{props.title}</h2>
      <div className="group-rows">{renderNode(props.rows)}</div>
    </section>
  ),
});

const Screen = defineComponent({
  name: "Screen",
  description:
    "The whole answer: a settings screen. `title` names the outcome in 2 to 5 words. `summary` is one sentence saying what applying it will do.",
  props: z.object({
    title: z.string(),
    summary: z.string(),
    sections: z.array(z.union([Group.ref, Presets.ref, Note.ref, DeepLink.ref, Cleanup.ref])),
  }),
  component: ({ props, renderNode }) => (
    <article className="screen">
      <header>
        <h1>{props.title}</h1>
        <p>{props.summary}</p>
      </header>
      {renderNode(props.sections)}
    </article>
  ),
});

export const library = createLibrary({
  root: "Screen",
  components: [Screen, Group, Permission, Switch, Presets, Preset, Cleanup, DeepLink, Note],
});
