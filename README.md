# Knob

https://github.com/user-attachments/assets/614ed99e-a245-431d-aa42-cce00157afdc

**Chrome settings by intent.** Say what you want from Chrome and get the exact settings, already set. Review them, press Apply once, undo any time.

Built with [OpenUI](https://www.openui.com) for the [Burn The Chat](https://www.burnthechat.com) buildathon (Application track).

**Try it:** [knob.web.id](https://knob.web.id/) is the same panel with a pretend Chrome behind it. Install the extension to change real settings.

> "Stop every site asking for notifications, except Gmail"
>
> Knob answers with a screen, not a paragraph: two rows, "Every other site: Block" and "Gmail: Allow", each showing what Chrome has now and what it will change to.

## What it does

- **Reads your real settings.** Every row shows Chrome's current value next to the value Knob proposes, so you see exactly what will change before anything does.
- **The answer is the screen.** No chat transcript. The model writes OpenUI Lang, and it streams into toggles you can still adjust.
- **One Apply, one Undo.** Changes are written together, and every applied change can be reverted from the same screen or later from "Recent changes".
- **Adjust in place.** "Also block location" patches the screen you are looking at instead of starting over.
- **Modes.** Save a screen ("Public Wi-Fi", "Presenting") and reopen it without a model call.
- **Honest about limits.** Chrome doesn't let extensions change some things, such as the search engine or saved passwords. For those, Knob links to the exact Chrome page and says what to press.

It covers site permissions (notifications, location, camera, microphone, pop-ups, cookies, JavaScript, images, automatic downloads), privacy and tracking, autofill and password prompts, tab muting, and deleting browsing data.

## How OpenUI is used

| OpenUI feature | Where |
| --- | --- |
| Custom component library (`defineComponent`, `createLibrary`) | [`src/openui/library.tsx`](src/openui/library.tsx): `Screen`, `Group`, `Permission`, `Switch`, `Presets`, `Preset`, `Cleanup`, `DeepLink`, `Note` |
| Streaming `Renderer` | [`src/panel/App.tsx`](src/panel/App.tsx): the screen fills in row by row as the model writes |
| Reactive `$variables` (`reactive`, `useStateField`) | Every row's value is a `$variable`, so flipping a toggle updates the pending changes with no model call |
| Actions (`@Set` in `Action([...])`) | `Preset` buttons move several rows at once ("Strict", "Keep autofill") |
| Incremental editing (`mergeStatements`) | Follow-up requests return a patch of only the changed statements |
| Persisted state (`onStateUpdate`, `initialState`) | Saved modes reopen with your own adjustments |
| OpenUI Gateway (`generateSystemPrompt({ cloud: true })`) | [`server/generate.ts`](server/generate.ts) |

Press `</>` in the panel to watch the OpenUI Lang behind any screen.

## Install the extension

```bash
npm install
VITE_API_URL=https://knob.web.id/api/generate npm run build
```

Then open `chrome://extensions`, turn on **Developer mode**, press **Load unpacked** and pick the `dist` folder. Click the Knob icon to open the side panel.

Settings an extension sets stay in effect while the extension is installed. Removing Knob returns them to what Chrome had.

## Run it locally

```bash
npm install
THESYS_API_KEY=sk-th-... npm run api   # model server on :8787
npm run dev                            # web demo on :5173
```

The web demo is the same panel with a pretend Chrome behind it, so you can try it without installing anything. `KNOB_FIXTURE=1 npm run api` replays sample screens without a key.

| Variable | Used by | Meaning |
| --- | --- | --- |
| `THESYS_API_KEY` | server | OpenUI Gateway key. It never reaches the extension. |
| `KNOB_MODEL` | server | Gateway model id. Default `google/gemini-3.6-flash-free`, which the Gateway free plan includes. |
| `KNOB_RATE_LIMIT` | server | Requests allowed per minute from one address. Default `12`. |
| `VITE_API_URL` | build | Where the panel sends requests. Default `/api/generate`. |

## How it fits together

```
side panel (React)                         server
  intent + current Chrome state  ───────▶  OpenUI Gateway
  Renderer  ◀──── OpenUI Lang, streamed ───┘
     │ rows report the value they show
     ▼
  Session: wanted vs. live  ──▶  pending changes ──▶ Apply / Undo
     ▼
  chrome.contentSettings · chrome.privacy · chrome.tabs · chrome.browsingData
```

## Checks

```bash
npm test          # session logic, prompt examples parse against the library
npm run typecheck
```
