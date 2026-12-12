import { Renderer, mergeStatements } from "@openuidev/react-lang";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { SessionContext } from "../openui/context";
import { library } from "../openui/library";
import { describeChange, type Receipt, type Session } from "../settings/session";
import { snapshot, streamProgram } from "./api";

interface Mode {
  id: string;
  name: string;
  program: string;
  state: Record<string, unknown>;
}

const SUGGESTIONS = [
  "Stop every site asking for notifications, except Gmail",
  "I'm on public Wi-Fi",
  "I'm about to share my screen",
  "Stop sites tracking me across the web",
  "Mute everything except this tab",
  "Sign me out of this site and forget it",
];

const titleOf = (program: string) => /root\s*=\s*Screen\(\s*"((?:[^"\\]|\\.)*)"/.exec(program)?.[1] ?? "Settings";

function Logo() {
  return (
    <svg className="logo" viewBox="0 0 32 32" aria-hidden>
      <circle cx="16" cy="16" r="13" fill="currentColor" />
      <rect x="14.5" y="5" width="3" height="10" rx="1.5" fill="var(--bg)" />
    </svg>
  );
}

function ago(at: number) {
  const m = Math.round((Date.now() - at) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
}

export function App({ session, demo }: { session: Session; demo: boolean }) {
  const snap = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
  const [program, setProgram] = useState<string | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [intent, setIntent] = useState("");
  const [asked, setAsked] = useState("");
  const [generation, setGeneration] = useState(0);
  const [initialState, setInitialState] = useState<Record<string, unknown> | undefined>();
  const [modes, setModes] = useState<Mode[]>([]);
  const [history, setHistory] = useState<Receipt[]>([]);
  const [showSource, setShowSource] = useState(false);
  const [showChanges, setShowChanges] = useState(false);
  const [savedAs, setSavedAs] = useState<string | null>(null);
  const uiState = useRef<Record<string, unknown>>({});
  const abort = useRef<AbortController | null>(null);

  const reload = useCallback(async () => {
    setModes(await session.backend.store.get<Mode[]>("modes", []));
    setHistory(await session.history());
  }, [session]);

  useEffect(() => void reload(), [reload]);

  const show = (next: string | null, state?: Record<string, unknown>) => {
    session.clear();
    uiState.current = state ?? {};
    setInitialState(state);
    setGeneration((g) => g + 1);
    setProgram(next);
    setSavedAs(null);
    setShowChanges(false);
  };

  const ask = async (text: string, refine: boolean) => {
    const wanted = text.trim();
    if (!wanted || streaming) return;
    const base = refine && program ? program : undefined;
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setError(null);
    setAsked(wanted);
    setIntent("");
    setStreaming(true);
    if (!base) show("");
    else setSavedAs(null);
    try {
      const context = await snapshot(session.backend);
      const merge = (text: string) => (base ? mergeStatements(base, text) : text);
      const final = await streamProgram({ intent: wanted, program: base, ...context }, (text) => setProgram(merge(text)), controller.signal);
      setProgram(merge(final));
      if (base) {
        // Remount so re-declared $variables take their new defaults.
        uiState.current = {};
        setInitialState(undefined);
        setGeneration((g) => g + 1);
      }
    } catch (e) {
      if (controller.signal.aborted) return;
      setError(e instanceof Error ? e.message : "Something went wrong.");
      if (!base) setProgram(null);
    } finally {
      if (abort.current === controller) setStreaming(false);
    }
  };

  const home = () => {
    abort.current?.abort();
    setStreaming(false);
    setError(null);
    show(null);
    void reload();
  };

  const apply = async () => {
    await session.apply(titleOf(program ?? ""));
    setShowChanges(false);
    void reload();
  };

  const undo = async (receipt: Receipt) => {
    await session.undo(receipt);
    void reload();
  };

  const saveMode = async () => {
    if (!program) return;
    const name = titleOf(program);
    const next = [{ id: String(Date.now()), name, program, state: uiState.current }, ...modes.filter((m) => m.name !== name)].slice(0, 12);
    await session.backend.store.set("modes", next);
    setModes(next);
    setSavedAs(name);
  };

  const removeMode = async (id: string) => {
    const next = modes.filter((m) => m.id !== id);
    await session.backend.store.set("modes", next);
    setModes(next);
  };

  const onScreen = program !== null;
  const pending = snap.pending;

  return (
    <SessionContext.Provider value={session}>
      <div className="app">
        <header className="bar">
          {onScreen ? (
            <button type="button" className="icon-btn" onClick={home} aria-label="Back">
              ←
            </button>
          ) : (
            <Logo />
          )}
          <span className="brand">{onScreen ? asked || "Knob" : "Knob"}</span>
          {onScreen && (
            <button type="button" className={`icon-btn ${showSource ? "active" : ""}`} onClick={() => setShowSource((v) => !v)} aria-label="Show OpenUI Lang" title="Show the OpenUI Lang behind this screen">
              {"</>"}
            </button>
          )}
          {demo && <span className="demo-tag" title="This page uses a pretend Chrome. Install the extension to change real settings.">Demo</span>}
        </header>

        {!onScreen && (
          <main className="home">
            <h1>What do you want from Chrome?</h1>
            <p className="lede">Say it in your own words. You get the exact settings, already set, to review and apply.</p>
            <Ask value={intent} onChange={setIntent} onSubmit={() => ask(intent, false)} placeholder="Stop sites asking for my location…" busy={streaming} autoFocus />
            {error && <p className="error">{error}</p>}
            <div className="chips">
              {SUGGESTIONS.map((s) => (
                <button type="button" key={s} className="chip" onClick={() => ask(s, false)}>
                  {s}
                </button>
              ))}
            </div>

            {modes.length > 0 && (
              <section className="list">
                <h2>Your modes</h2>
                {modes.map((m) => (
                  <div className="list-item" key={m.id}>
                    <button type="button" className="list-main" onClick={() => { setAsked(m.name); show(m.program, m.state); }}>
                      <span className="list-title">{m.name}</span>
                      <span className="list-sub">Open, review and apply</span>
                    </button>
                    <button type="button" className="icon-btn" onClick={() => removeMode(m.id)} aria-label={`Remove ${m.name}`}>×</button>
                  </div>
                ))}
              </section>
            )}

            {history.length > 0 && (
              <section className="list">
                <h2>Recent changes</h2>
                {history.slice(0, 5).map((r) => (
                  <div className="list-item" key={r.at}>
                    <div className="list-main static">
                      <span className="list-title">{r.title}</span>
                      <span className="list-sub">
                        {r.changes.length} {r.changes.length === 1 ? "change" : "changes"} · {ago(r.at)}
                      </span>
                    </div>
                    <button type="button" className="btn btn-ghost" disabled={snap.busy} onClick={() => undo(r)}>Undo</button>
                  </div>
                ))}
              </section>
            )}
          </main>
        )}

        {onScreen && (
          <>
            <main className="stage">
              {program === "" && <Skeleton />}
              <Renderer
                key={generation}
                response={program}
                library={library}
                isStreaming={streaming}
                initialState={initialState}
                onStateUpdate={(s) => { uiState.current = s; setSavedAs(null); }}
              />
              {showSource && (
                <pre className="source" aria-label="OpenUI Lang source">
                  {program || "…"}
                  {streaming && <span className="caret" />}
                </pre>
              )}
              {error && <p className="error">{error}</p>}
            </main>

            <footer className="dock">
              {showChanges && pending.length > 0 && (
                <ul className="changes">
                  {pending.map((c) => (
                    <li key={`${c.id}|${c.site}`}>{describeChange(c)}</li>
                  ))}
                </ul>
              )}
              {snap.error && <p className="error">{snap.error}</p>}
              <div className="dock-row">
                {streaming ? (
                  <span className="status"><span className="spinner" /> Setting things up…</span>
                ) : pending.length > 0 ? (
                  <>
                    <button type="button" className="status link" onClick={() => setShowChanges((v) => !v)} aria-expanded={showChanges}>
                      {pending.length} {pending.length === 1 ? "change" : "changes"} to Chrome {showChanges ? "▾" : "▸"}
                    </button>
                    <button type="button" className="btn btn-primary" disabled={snap.busy} onClick={apply}>
                      {snap.busy ? "Applying…" : "Apply"}
                    </button>
                  </>
                ) : snap.lastReceipt ? (
                  <>
                    <span className="status ok">✓ Applied {snap.lastReceipt.changes.length} {snap.lastReceipt.changes.length === 1 ? "change" : "changes"}</span>
                    <button type="button" className="btn btn-outline" disabled={snap.busy} onClick={() => undo(snap.lastReceipt!)}>Undo</button>
                  </>
                ) : (
                  <span className="status">{Object.keys(snap.rows).length ? "Chrome already matches this screen" : "Nothing to apply"}</span>
                )}
                {!streaming && Object.keys(snap.rows).length > 0 && (
                  <button type="button" className="btn btn-ghost" onClick={saveMode} disabled={savedAs !== null} title="Keep this screen as a mode you can reopen">
                    {savedAs ? "Saved" : "Save mode"}
                  </button>
                )}
              </div>
              <Ask value={intent} onChange={setIntent} onSubmit={() => ask(intent, true)} placeholder="Adjust it: “also block location”" busy={streaming} compact />
            </footer>
          </>
        )}
      </div>
    </SessionContext.Provider>
  );
}

function Ask(props: { value: string; onChange: (v: string) => void; onSubmit: () => void; placeholder: string; busy: boolean; compact?: boolean; autoFocus?: boolean }) {
  return (
    <form
      className={`ask ${props.compact ? "compact" : ""}`}
      onSubmit={(e) => {
        e.preventDefault();
        props.onSubmit();
      }}
    >
      <textarea
        value={props.value}
        rows={props.compact ? 1 : 3}
        placeholder={props.placeholder}
        autoFocus={props.autoFocus}
        aria-label="What do you want from Chrome?"
        onChange={(e) => props.onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            props.onSubmit();
          }
        }}
      />
      <button type="submit" className="send" disabled={props.busy || !props.value.trim()} aria-label="Go">
        ↑
      </button>
    </form>
  );
}

function Skeleton() {
  return (
    <div className="skeleton" aria-hidden>
      <div className="sk sk-title" />
      <div className="sk sk-line" />
      <div className="sk sk-card" />
    </div>
  );
}
