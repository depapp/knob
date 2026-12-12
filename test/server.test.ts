import { describe, expect, it } from "vitest";
import { allow, parseRequest } from "../server/generate";

describe("allow", () => {
  it("limits one caller per minute without affecting others", () => {
    const t = 1_000_000;
    for (let i = 0; i < 3; i++) expect(allow("1.1.1.1", t + i, 3)).toBe(true);
    expect(allow("1.1.1.1", t + 10, 3)).toBe(false);
    expect(allow("2.2.2.2", t + 10, 3)).toBe(true);
    expect(allow("1.1.1.1", t + 60_001, 3)).toBe(true);
  });
});

describe("parseRequest", () => {
  it("rejects an empty intent", () => {
    expect(() => parseRequest({ intent: "  " })).toThrow();
  });
});
