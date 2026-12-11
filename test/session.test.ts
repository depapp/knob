import { describe, expect, it } from "vitest";
import { createMockBackend } from "../src/settings/mock";
import { Session } from "../src/settings/session";

const settle = () => new Promise((r) => setTimeout(r, 0));

describe("Session", () => {
  it("only lists rows that differ from Chrome", async () => {
    const session = new Session(createMockBackend());
    session.want("notifications", "*", "block");
    session.want("popups", "*", "block");
    await settle();
    expect(session.getSnapshot().pending).toEqual([{ id: "notifications", site: "*", from: "ask", to: "block" }]);
  });

  it("applies defaults before site rules, then undoes both", async () => {
    const backend = createMockBackend();
    const session = new Session(backend);
    session.want("notifications", "https://mail.google.com/mail", "allow");
    session.want("notifications", "*", "block");
    await settle();
    const receipt = await session.apply("Quiet");
    expect(backend.log).toEqual(["notifications|*=block", "notifications|mail.google.com=allow"]);
    expect(session.getSnapshot().pending).toEqual([]);
    expect(await session.history()).toHaveLength(1);

    await session.undo(receipt!);
    expect((await backend.read("notifications", "*")).value).toBe("ask");
    expect((await backend.read("notifications", "mail.google.com")).value).toBe("ask");
    expect(await session.history()).toHaveLength(0);
  });

  it("keeps going and reports when one write fails", async () => {
    const backend = createMockBackend();
    const write = backend.write;
    backend.write = async (id, site, value) => {
      if (id === "doNotTrackEnabled") throw new Error("refused");
      return write(id, site, value);
    };
    const session = new Session(backend);
    session.want("doNotTrackEnabled", "*", true);
    session.want("thirdPartyCookiesAllowed", "*", false);
    await settle();
    const receipt = await session.apply("Private");
    expect(receipt!.changes.map((c) => c.id)).toEqual(["thirdPartyCookiesAllowed"]);
    expect(session.getSnapshot().error).toContain("refused");
    expect(session.getSnapshot().pending.map((c) => c.id)).toEqual(["doNotTrackEnabled"]);
  });
});

describe("Session with inherited values", () => {
  it("writes an exception that only matched by inheriting the old default", async () => {
    const backend = createMockBackend();
    await backend.write("notifications", "*", "allow");
    backend.log.length = 0;
    const session = new Session(backend);
    session.want("notifications", "*", "block");
    session.want("notifications", "mail.google.com", "allow");
    await settle();
    await session.apply("Quiet");
    expect(backend.log).toEqual(["notifications|*=block", "notifications|mail.google.com=allow"]);
  });

  it("re-reads Chrome for a new screen", async () => {
    const backend = createMockBackend();
    const session = new Session(backend);
    session.want("notifications", "*", "block");
    await settle();
    session.clear();
    await backend.write("notifications", "*", "block");
    session.want("notifications", "*", "block");
    await settle();
    expect(session.getSnapshot().pending).toEqual([]);
  });
});
