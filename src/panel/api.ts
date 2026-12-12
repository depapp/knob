import { ALL_SITES, PERMISSIONS, SWITCHES, targetKey, type SettingValue } from "../settings/catalog";
import type { SettingsBackend } from "../settings/backend";
import type { GenerateRequest } from "../openui/prompt";

const API_URL: string = import.meta.env.VITE_API_URL ?? "/api/generate";

/** Reads what the model needs to know about Chrome before it answers. */
export async function snapshot(backend: SettingsBackend): Promise<Pick<GenerateRequest, "current" | "sites">> {
  const sites = await backend.sites();
  const active = sites.find((s) => s.active);
  const targets: [string, string][] = [
    ...PERMISSIONS.map((p): [string, string] => [p.id, ALL_SITES]),
    ...SWITCHES.map((s): [string, string] => [s.id, ALL_SITES]),
    ...(active ? PERMISSIONS.map((p): [string, string] => [p.id, active.host]) : []),
  ];
  const current: Record<string, SettingValue | null> = {};
  await Promise.all(
    targets.map(async ([id, site]) => {
      try {
        current[targetKey(id, site)] = (await backend.read(id, site)).value;
      } catch {
        current[targetKey(id, site)] = null;
      }
    }),
  );
  // Tab titles can name private documents, and hosts are enough to resolve a site.
  return { current, sites: sites.map((s) => ({ ...s, title: "" })) };
}

/** Strips the Gateway's `]]>openui:` envelope and any code fence, leaving plain OpenUI Lang. */
export function clean(text: string): string {
  const end = text.search(/^\]\]>openui:(?:end|scripts)/m);
  return (end < 0 ? text : text.slice(0, end))
    .split("\n")
    .filter((line) => !/^\s*(?:```|\]\]>)/.test(line))
    .join("\n")
    .replace(/\n?\]{1,2}$/, "")
    .trim();
}

export async function streamProgram(req: GenerateRequest, onText: (soFar: string) => void, signal: AbortSignal): Promise<string> {
  const res = await fetch(API_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(req),
    signal,
  });
  if (!res.ok || !res.body) {
    const detail = await res.text().catch(() => "");
    throw new Error(
      res.status === 402 ? "The Knob server is out of model credits." : res.status === 429 ? "Too many requests. Try again in a minute." : detail.slice(0, 200) || `The Knob server answered ${res.status}.`,
    );
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
    onText(clean(text));
  }
  return clean(text);
}
