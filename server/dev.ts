import { createServer } from "node:http";
import { Readable } from "node:stream";
import { CORS, handle } from "./generate";
import { EXAMPLES } from "../src/openui/prompt";

const port = Number(process.env.PORT ?? 8787);

/** KNOB_FIXTURE=1 replays a sample program slowly, for working on the UI without a key. */
function fixture(intent: string): Response {
  const pick = /wifi|public|cafe/i.test(intent) ? 1 : /search/i.test(intent) ? 2 : 0;
  const program = EXAMPLES[pick].split("\n").slice(1).join("\n");
  const encoder = new TextEncoder();
  let i = 0;
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (i >= program.length) return controller.close();
      await new Promise((r) => setTimeout(r, 25));
      controller.enqueue(encoder.encode(program.slice(i, (i += 12))));
    },
  });
  return new Response(body, { headers: { ...CORS, "Content-Type": "text/plain; charset=utf-8" } });
}

createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const raw = Buffer.concat(chunks);
  const request = new Request(`http://localhost:${port}${req.url}`, {
    method: req.method,
    // The socket address is the only caller identity this server can trust.
    headers: { ...(req.headers as Record<string, string>), "x-real-ip": req.socket.remoteAddress ?? "unknown" },
    body: req.method === "POST" ? raw : undefined,
  });
  const response =
    process.env.KNOB_FIXTURE && req.method === "POST"
      ? fixture(String(JSON.parse(raw.toString() || "{}").intent ?? ""))
      : await handle(request);
  res.writeHead(response.status, Object.fromEntries(response.headers));
  if (response.body) Readable.fromWeb(response.body as never).pipe(res);
  else res.end();
}).listen(port, () => console.log(`Knob API on http://localhost:${port}/api/generate`));
