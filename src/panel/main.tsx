import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { chromeBackend } from "../settings/chrome";
import { createMockBackend } from "../settings/mock";
import { Session } from "../settings/session";
import { App } from "./App";
import "./style.css";

const inChrome = typeof chrome !== "undefined" && Boolean(chrome.contentSettings);
const session = new Session(inChrome ? chromeBackend : createMockBackend());
document.documentElement.dataset.host = inChrome ? "extension" : "demo";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App session={session} demo={!inChrome} />
  </StrictMode>,
);
