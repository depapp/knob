import OpenAI from "openai";
import { generateSystemPrompt } from "@openuidev/lang-core";
import spec from "../src/openui/spec.json" with { type: "json" };
import { EXAMPLES, INSTRUCTIONS, buildUserMessage, type GenerateRequest } from "../src/openui/prompt";

const MAX_INTENT = 400;

export function parseRequest(body: unknown): GenerateRequest {
  const b = (body ?? {}) as Partial<GenerateRequest>;
  if (typeof b.intent !== "string" || !b.intent.trim()) throw new Error("intent is required");
  return {
    intent: b.intent.slice(0, MAX_INTENT),
    current: typeof b.current === "object" && b.current ? b.current : {},
    sites: Array.isArray(b.sites) ? b.sites.slice(0, 25) : [],
    program: typeof b.program === "string" ? b.program.slice(0, 8000) : undefined,
  };
}

export const systemPrompt = () =>
  generateSystemPrompt({
    cloud: true,
    library: spec as never,
    promptOptions: { examples: EXAMPLES },
    instructions: INSTRUCTIONS,
  });

/** Streams OpenUI Lang for one request as plain text. */
export function generate(req: GenerateRequest, signal?: AbortSignal): ReadableStream<Uint8Array> {
  const apiKey = process.env.THESYS_API_KEY;
  const encoder = new TextEncoder();
  return new ReadableStream({
    async start(controller) {
      try {
        if (!apiKey) throw new Error("THESYS_API_KEY is not set on the server");
        const gateway = new OpenAI({ apiKey, baseURL: process.env.KNOB_BASE_URL ?? "https://api.thesys.dev/v1" });
        const completion = await gateway.chat.completions.create(
          {
            model: process.env.KNOB_MODEL ?? "google/gemini-3.6-flash-free",
            messages: [
              { role: "system", content: systemPrompt() },
              { role: "user", content: buildUserMessage(req) },
            ],
            stream: true,
          },
          { signal },
        );
        for await (const chunk of completion) {
          const text = chunk.choices[0]?.delta?.content;
          if (text) controller.enqueue(encoder.encode(text));
        }
        controller.close();
      } catch (e) {
        controller.error(e);
      }
    },
  });
}

export const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

/** Fetch-style handler shared by the Vercel function and the local dev server. */
export async function handle(request: Request): Promise<Response> {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405, headers: CORS });
  let req: GenerateRequest;
  try {
    req = parseRequest(await request.json());
  } catch (e) {
    return new Response(e instanceof Error ? e.message : "Bad request", { status: 400, headers: CORS });
  }
  if (!process.env.THESYS_API_KEY) return new Response("The server has no Gateway key", { status: 503, headers: CORS });
  // Pull the first chunk before answering so upstream failures become a real status code.
  const reader = generate(req, request.signal).getReader();
  let first: ReadableStreamReadResult<Uint8Array>;
  try {
    first = await reader.read();
  } catch (e) {
    const message = e instanceof Error ? e.message : "Generation failed";
    return new Response(message, { status: /credits|balance/i.test(message) ? 402 : 502, headers: CORS });
  }
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      if (first.value) controller.enqueue(first.value);
      if (first.done) controller.close();
    },
    async pull(controller) {
      try {
        const { value, done } = await reader.read();
        if (value) controller.enqueue(value);
        if (done) controller.close();
      } catch (e) {
        controller.error(e);
      }
    },
    cancel: () => reader.cancel(),
  });
  return new Response(body, {
    headers: { ...CORS, "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" },
  });
}
