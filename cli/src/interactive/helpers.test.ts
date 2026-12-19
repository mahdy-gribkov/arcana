import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const cancel = vi.fn();
const select = vi.fn(() => Promise.resolve("back"));
let cancelled = false;
let ci = false;
vi.mock("@clack/prompts", () => ({ cancel, select, isCancel: () => cancelled, isCI: () => ci }));
const clearProviderCache = vi.fn();
vi.mock("../registry.js", () => ({ clearProviderCache }));
let interactive = false;
vi.mock("../utils/prompt.js", () => ({ isInteractive: () => interactive }));

const helpers = await import("./helpers.js");
const handleCancel: typeof helpers.handleCancel = helpers.handleCancel;
const {
  truncate,
  buildMenuOptions,
  summarizeInstalled,
  statusLine,
  notArcanaWarning,
  redrawsInPlace,
  enterScreen,
  leaveScreen,
  screen,
  pause,
} = helpers;

const ALT_ON = "\x1b[?1049h";
const ALT_OFF = "\x1b[?1049l";
const CLEAR = "\x1b[H\x1b[2J";

describe("interactive helpers", () => {
  beforeEach(() => {
    cancelled = false;
    vi.clearAllMocks();
  });

  it("handleCancel exits 0 and clears the provider cache only on cancel", () => {
    const exit = vi.spyOn(process, "exit").mockImplementation(() => undefined as never);
    handleCancel("value");
    expect(exit).not.toHaveBeenCalled();
    cancelled = true;
    handleCancel(Symbol("cancel"));
    expect(clearProviderCache).toHaveBeenCalled();
    expect(cancel).toHaveBeenCalledWith("Goodbye.");
    expect(exit).toHaveBeenCalledWith(0);
    exit.mockRestore();
  });

  it("truncate adds an ellipsis past the limit", () => {
    expect(truncate("abcdef", 3)).toBe("abc...");
    expect(truncate("abc", 3)).toBe("abc");
  });

  it("buildMenuOptions leads with Get Started until Arcana installed a skill, and lists other tools' folders", () => {
    const fresh = buildMenuOptions({ total: 0, managed: 0, inCatalog: 0, unmanaged: 0 }).map((o) => o.value);
    expect(fresh[0]).toBe("setup");
    expect(fresh).not.toContain("installed");
    expect(fresh.filter((v) => v === "setup")).toHaveLength(1);

    const foreignOnly = buildMenuOptions({ total: 15, managed: 0, inCatalog: 0, unmanaged: 15 });
    expect(foreignOnly.map((o) => o.value).slice(0, 2)).toEqual(["setup", "installed"]);
    expect(foreignOnly[1]!.hint).toBe("0 installed, 15 from other tools, manage & update");

    const returning = buildMenuOptions({ total: 4, managed: 4, inCatalog: 4, unmanaged: 0 });
    expect(returning[0]).toMatchObject({ value: "installed", hint: "4 installed, manage & update" });
    expect(returning.map((o) => o.value)).toContain("setup");
    expect(returning.at(-1)!.value).toBe("exit");
  });
});

describe("installed count line", () => {
  const catalog = new Set(["ts-dev", "go-dev", "testing"]);
  const managed = new Set(["ts-dev", "pdf"]);

  it("counts only folders with Arcana meta, split by the default provider's catalog", () => {
    const names = ["paradev-10x", "paradev-page", "pdf", "ts-dev"];
    const s = summarizeInstalled(names, (n) => managed.has(n), catalog);
    expect(s).toEqual({ total: 4, managed: 2, inCatalog: 1, unmanaged: 2 });
    expect(statusLine(s, catalog.size, "arcana")).toBe(
      "1/3 arcana skills installed, 1 from other providers | 2 not installed by Arcana",
    );
  });

  it("the owner's case: 15 folders another tool installed are not counted as installed skills", () => {
    const names = Array.from({ length: 15 }, (_, i) => `paradev-${i}`);
    const s = summarizeInstalled(names, () => false, catalog);
    expect(statusLine(s, 22, "arcana")).toBe("0/22 arcana skills installed | 15 not installed by Arcana");
  });

  it("an empty catalog says so instead of a ratio", () => {
    const s = summarizeInstalled(["ts-dev"], () => true, new Set());
    expect(statusLine(s, 0, "arcana")).toBe("1 installed | arcana catalog unavailable (offline?)");
  });

  it("notArcanaWarning names the folders and the backup", () => {
    expect(notArcanaWarning(["a"])).toMatch(/^Arcana did not install a .*this folder.*A backup is kept\.$/);
    expect(notArcanaWarning(["a", "b"])).toContain("a, b");
    expect(notArcanaWarning(["a", "b"])).toContain("these folders");
  });
});

describe("in-place screens", () => {
  let writes: string[];
  let logs: string[];
  beforeEach(() => {
    writes = [];
    logs = [];
    vi.spyOn(process.stdout, "write").mockImplementation((chunk: string | Uint8Array) => {
      writes.push(String(chunk));
      return true;
    });
    vi.spyOn(console, "log").mockImplementation((line: string) => void logs.push(line));
    vi.clearAllMocks();
  });
  afterEach(() => {
    leaveScreen();
    interactive = false;
    ci = false;
    vi.restoreAllMocks();
  });

  it("redraws in place only with a terminal on both ends and outside CI", () => {
    interactive = false;
    expect(redrawsInPlace()).toBe(false);
    interactive = true;
    expect(redrawsInPlace()).toBe(true);
    ci = true;
    expect(redrawsInPlace()).toBe(false);
  });

  it("without a terminal: no alternate screen, no clear, no pause; the header still prints", async () => {
    enterScreen();
    screen(["Your skills", "Other"]);
    await pause();
    expect(writes).toEqual([]);
    expect(select).not.toHaveBeenCalled();
    expect(logs.join("\n")).toContain("Your skills > Other");
  });

  it("on a terminal: enters the alternate screen once, clears before each header, pauses, and leaves once", async () => {
    interactive = true;
    const exitListeners = process.listenerCount("exit");
    enterScreen();
    enterScreen();
    expect(writes).toEqual([ALT_ON]);
    expect(process.listenerCount("exit")).toBe(exitListeners + 1);

    screen([]);
    screen(["Browse", "Security"]);
    expect(writes.filter((w) => w === CLEAR)).toHaveLength(2);
    expect(logs.at(-1)).toContain("Browse > Security");
    expect(logs.at(-2)).toContain("sporesec");

    await pause();
    expect(select).toHaveBeenCalledWith(expect.objectContaining({ message: "Press Enter to go back" }));

    leaveScreen();
    leaveScreen();
    expect(writes.filter((w) => w === ALT_OFF)).toHaveLength(1);
    expect(process.listenerCount("exit")).toBe(exitListeners);
  });

  it("cancel leaves the alternate screen before printing Goodbye", () => {
    interactive = true;
    enterScreen();
    vi.spyOn(process, "exit").mockImplementation(() => undefined as never);
    cancel.mockImplementation(() => writes.push("<goodbye>"));
    cancelled = true;
    handleCancel(Symbol("cancel"));
    expect(writes.slice(-2)).toEqual([ALT_OFF, "<goodbye>"]);
    cancelled = false;
  });
});
