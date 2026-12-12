import { createParser, mergeStatements } from "@openuidev/lang-core";
import { describe, expect, it } from "vitest";
import { library } from "../src/openui/library";
import { EXAMPLES, buildUserMessage } from "../src/openui/prompt";
import spec from "../src/openui/spec.json";

const parser = createParser(library.toJSONSchema());
const body = (example: string) => example.split("\n").slice(1).join("\n");

describe("prompt examples", () => {
  it.each(EXAMPLES.map((e) => [e.split("\n")[0], body(e)]))("%s parses cleanly", (_name, program) => {
    const result = parser.parse(program);
    expect(result.meta.errors).toEqual([]);
    expect(result.meta.unresolved).toEqual([]);
    expect(result.root?.typeName).toBe("Screen");
  });

  it("a refinement patch replaces one variable and keeps the rest", () => {
    const merged = mergeStatements(body(EXAMPLES[0]), '$notifGmail = "block"');
    expect(merged).toContain('$notifGmail = "block"');
    expect(merged).toContain('$notifAll = "block"');
    expect(parser.parse(merged).meta.errors).toEqual([]);
  });
});

describe("spec.json", () => {
  it("matches the library, so the server prompt is not stale", () => {
    expect(spec.components).toEqual(JSON.parse(JSON.stringify(library.toSpec().components)));
  });
});

describe("buildUserMessage", () => {
  it("includes sites, state, the current screen and the request", () => {
    const text = buildUserMessage({
      intent: " also block location ",
      current: { "location|*": "ask" },
      sites: [{ host: "mail.google.com", title: "Gmail", active: true }],
      program: 'root = Screen("a", "b", [])',
    });
    expect(text).toContain("mail.google.com (active)");
    expect(text).toContain("location|* = ask");
    expect(text).toContain("Current screen:");
    expect(text.endsWith("User: also block location")).toBe(true);
  });
});

describe("clean", () => {
  it("unwraps the Gateway envelope, also when cut mid-stream", async () => {
    const { clean } = await import("../src/panel/api");
    const wrapped = ']]>openui:content?thesys=true\n```openui-lang\nroot = Screen("a", "b", [])\n$x = "block"\n```\n]]>openui:end';
    const program = 'root = Screen("a", "b", [])\n$x = "block"';
    expect(clean(wrapped)).toBe(program);
    expect(clean(wrapped.slice(0, -8))).toBe(program);
    expect(clean(program)).toBe(program);
  });
});
