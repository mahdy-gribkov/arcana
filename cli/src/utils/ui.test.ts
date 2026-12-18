import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import {
  ui,
  bannerLines,
  table,
  getErrorHint,
  printErrorWithHint,
  suggest,
  errorAndExit,
  noopSpinner,
  resolveColorLevel,
  forcedLevel,
  terminalLevel,
  useAsciiGlyphs,
  createPalette,
  glyphSet,
  printSuccess,
  printInfo,
  printWarning,
  printError,
  spinner,
  TAGLINE,
  printJson,
} from "./ui.js";

describe("ui formatting", () => {
  it("brand returns non-empty string", () => {
    expect(ui.brand("test").length).toBeGreaterThan(0);
  });

  it("success returns non-empty string", () => {
    expect(ui.success("ok").length).toBeGreaterThan(0);
  });

  it("error returns non-empty string", () => {
    expect(ui.error("bad").length).toBeGreaterThan(0);
  });

  it("warn returns non-empty string", () => {
    expect(ui.warn("caution").length).toBeGreaterThan(0);
  });

  it("dim returns non-empty string", () => {
    expect(ui.dim("faded").length).toBeGreaterThan(0);
  });

  it("bold returns non-empty string", () => {
    expect(ui.bold("strong").length).toBeGreaterThan(0);
  });

  it("accent returns non-empty string", () => {
    expect(ui.accent("colored").length).toBeGreaterThan(0);
  });
});

describe("bannerLines", () => {
  it("is two lines: mark, sporesec, arcana, version; then the one tagline", () => {
    const lines = bannerLines("5.2.0").filter((l) => l.trim());
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/sporesec {2}arcana 5\.2\.0$/);
    expect(lines[1]!.trim()).toBe(TAGLINE);
  });
});

describe("resolveColorLevel (the one color switch)", () => {
  it("NO_COLOR wins over everything", () => {
    expect(resolveColorLevel({ NO_COLOR: "1", FORCE_COLOR: "3" }, true, 3)).toBe(0);
  });
  it("empty NO_COLOR is ignored (no-color.org)", () => {
    expect(resolveColorLevel({ NO_COLOR: "" }, true, 2)).toBe(2);
  });
  it("FORCE_COLOR sets its own level even when piped or dumb", () => {
    expect(resolveColorLevel({ FORCE_COLOR: "1", TERM: "dumb" }, false, 1)).toBe(1);
    expect(resolveColorLevel({ FORCE_COLOR: "3" }, false, 0)).toBe(3);
    expect(resolveColorLevel({ FORCE_COLOR: "0" }, true, 3)).toBe(0);
  });
  it("TERM=dumb and a non-TTY stream turn color off", () => {
    expect(resolveColorLevel({ TERM: "dumb" }, true, 3)).toBe(0);
    expect(resolveColorLevel({}, false, 3)).toBe(0);
  });
  it("otherwise the detected level", () => {
    expect(resolveColorLevel({ TERM: "xterm-256color" }, true, 2)).toBe(2);
  });
});

describe("forcedLevel and terminalLevel", () => {
  it("reads FORCE_COLOR values", () => {
    expect(forcedLevel("0")).toBe(0);
    expect(forcedLevel("false")).toBe(0);
    expect(forcedLevel("")).toBe(1);
    expect(forcedLevel("true")).toBe(1);
    expect(forcedLevel("1")).toBe(1);
    expect(forcedLevel("2")).toBe(2);
    expect(forcedLevel("3")).toBe(3);
    expect(forcedLevel("16m")).toBe(3);
  });
  it("maps a TTY's color depth and gives a pipe no color", () => {
    const tty = (depth: number) => ({ isTTY: true, getColorDepth: () => depth }) as unknown as NodeJS.WriteStream;
    expect(terminalLevel(tty(24), {})).toBe(3);
    expect(terminalLevel(tty(8), {})).toBe(2);
    expect(terminalLevel(tty(4), {})).toBe(1);
    expect(terminalLevel(tty(1), {})).toBe(0);
    expect(terminalLevel({ isTTY: false } as unknown as NodeJS.WriteStream, {})).toBe(0);
    expect(terminalLevel({ isTTY: true } as unknown as NodeJS.WriteStream, {})).toBe(0);
  });
});

describe("useAsciiGlyphs", () => {
  it("legacy Windows console and the Linux VT get ASCII", () => {
    expect(useAsciiGlyphs({}, "win32")).toBe(true);
    expect(useAsciiGlyphs({ WT_SESSION: "x" }, "win32")).toBe(false);
    expect(useAsciiGlyphs({ TERM: "linux" }, "linux")).toBe(true);
    expect(useAsciiGlyphs({ TERM: "xterm" }, "darwin")).toBe(false);
  });
  it("glyphSet maps both sets", () => {
    expect(glyphSet(true)).toMatchObject({ ok: "ok", fail: "x", info: "-" });
    expect(glyphSet(false)).toMatchObject({ ok: "\u2713", fail: "\u2717", info: "\u00b7" });
  });
});

describe("createPalette", () => {
  it("level 0 adds no escape codes", () => {
    const p = createPalette(0);
    for (const paint of Object.values(p)) expect(paint("x")).toBe("x");
  });
  it("truecolor uses the design-system hex, 256 the index, 16 the ANSI name", () => {
    expect(createPalette(3).brand("x")).toContain("38;2;181;230;85");
    expect(createPalette(2).brand("x")).toContain("38;5;149");
    expect(createPalette(1).brand("x")).toContain("\x1b[32m");
    expect(createPalette(1).error("x")).toContain("\x1b[31m");
    expect(createPalette(2).accent("x")).toContain("38;5;189");
  });
  it("a nested color re-opens the outer one", () => {
    const p = createPalette(3);
    expect(p.brand(`a ${p.accent("b")} c`)).toBe(
      "\x1b[38;2;181;230;85ma \x1b[38;2;220;207;248mb\x1b[39m\x1b[38;2;181;230;85m c\x1b[39m",
    );
    expect(createPalette(1).bold("x")).toBe("\x1b[1mx\x1b[22m");
  });
  it("success words are ANSI green at every level, never lime text", () => {
    expect(createPalette(3).success("x")).toContain("\x1b[32m");
  });
});

describe("message lines", () => {
  let out: string[];
  let err: string[];
  beforeEach(() => {
    out = [];
    err = [];
    vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => void out.push(a.join(" ")));
    vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => void err.push(a.join(" ")));
  });
  afterAll(() => vi.restoreAllMocks());

  it("success and info go to stdout with their glyph", () => {
    printSuccess("Installed 3 skills");
    printInfo("checking");
    expect(out[0]).toMatch(/^ {2}\S+ Installed 3 skills$/);
    expect(out[1]).toMatch(/^ {2}\S+ checking$/);
  });

  it("warning and error go to stderr with lowercase labels and a hint line", () => {
    printWarning("go-dev is 14 KB over the budget", "arcana curate --budget 50");
    printError('skill "go-dvv" not found', "did you mean go-dev?");
    printError("no hint");
    expect(err).toContain("  ! warning: go-dev is 14 KB over the budget");
    expect(err).toContain("    hint: arcana curate --budget 50");
    expect(err.some((l) => /error: skill "go-dvv" not found$/.test(l))).toBe(true);
    expect(err).toContain("    hint: did you mean go-dev?");
    expect(out).toEqual([]);
  });
});

describe("printJson", () => {
  it("one line when piped, indented with indent or on a terminal", () => {
    const out: string[] = [];
    const log = vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => void out.push(a.join(" ")));
    const tty = process.stdout.isTTY;
    Object.defineProperty(process.stdout, "isTTY", { value: false, configurable: true, writable: true });
    try {
      printJson({ a: 1 });
      printJson({ a: 1 }, { indent: true });
      Object.defineProperty(process.stdout, "isTTY", { value: true, configurable: true, writable: true });
      printJson({ a: 1 });
    } finally {
      Object.defineProperty(process.stdout, "isTTY", { value: tty, configurable: true, writable: true });
      log.mockRestore();
    }
    expect(out).toEqual(['{"a":1}', '{\n  "a": 1\n}', '{\n  "a": 1\n}']);
  });
});

describe("spinner", () => {
  it("returns an ora spinner with brand-painted frames", () => {
    const s = spinner("working");
    expect(s.text).toBe("working");
    expect(s.spinner.frames.length).toBeGreaterThan(0);
  });
});

describe("noopSpinner", () => {
  it("returns object with all spinner methods", () => {
    const s = noopSpinner();
    expect(typeof s.start).toBe("function");
    expect(typeof s.stop).toBe("function");
    expect(typeof s.succeed).toBe("function");
    expect(typeof s.info).toBe("function");
    expect(typeof s.fail).toBe("function");
    s.start();
    s.stop();
    s.succeed("done");
    s.info("info");
    s.fail("failed");
  });
});

describe("table", () => {
  let logs: string[];
  const orig = console.log;

  beforeEach(() => {
    logs = [];
    console.log = (...args: unknown[]) => logs.push(args.join(" "));
  });

  afterAll(() => {
    console.log = orig;
  });

  it("prints nothing for empty rows", () => {
    table([]);
    expect(logs.length).toBe(0);
  });

  it("prints rows with padding", () => {
    table([
      ["Name", "Version"],
      ["skill-a", "1.0.0"],
      ["skill-b", "2.0.0"],
    ]);
    expect(logs.length).toBe(3);
    expect(logs[0]!).toContain("Name");
    expect(logs[1]!).toContain("skill-a");
  });

  it("handles single-column tables", () => {
    table([["Only"]]);
    expect(logs.length).toBe(1);
  });
});

describe("getErrorHint", () => {
  it("returns network hint for ECONNREFUSED", () => {
    const err = new Error("connect ECONNREFUSED 127.0.0.1:443");
    expect(getErrorHint(err)).toContain("internet connection");
  });

  it("returns network hint for ETIMEDOUT", () => {
    expect(getErrorHint(new Error("connect ETIMEDOUT"))).toContain("internet connection");
  });

  it("returns network hint for ENOTFOUND", () => {
    expect(getErrorHint(new Error("getaddrinfo ENOTFOUND"))).toContain("internet connection");
  });

  it("returns network hint for ENETUNREACH", () => {
    expect(getErrorHint(new Error("ENETUNREACH"))).toContain("internet connection");
  });

  it("returns network hint for EAI_AGAIN", () => {
    expect(getErrorHint(new Error("EAI_AGAIN"))).toContain("internet connection");
  });

  it("returns 404 hint", () => {
    expect(getErrorHint(new Error("HTTP 404 Not Found"))).toContain("search");
  });

  it("returns undefined for random error", () => {
    expect(getErrorHint(new Error("something went wrong"))).toBeUndefined();
  });

  it("returns undefined for non-Error", () => {
    expect(getErrorHint("string")).toBeUndefined();
    expect(getErrorHint(null)).toBeUndefined();
  });
});

describe("printErrorWithHint", () => {
  let errorLogs: string[];
  const origError = console.error;

  beforeEach(() => {
    errorLogs = [];
    console.error = (...args: unknown[]) => errorLogs.push(args.join(" "));
  });

  afterAll(() => {
    console.error = origError;
  });

  it("prints message when showMessage is true", () => {
    printErrorWithHint(new Error("test error"), true);
    expect(errorLogs.some((l) => l.includes("test error"))).toBe(true);
  });

  it("prints hint for network error", () => {
    printErrorWithHint(new Error("connect ECONNREFUSED"));
    expect(errorLogs.some((l) => l.includes("hint: check your internet connection"))).toBe(true);
  });

  it("prints retry advice for transient HTTP errors", () => {
    printErrorWithHint(new Error("Server returned 503"), true);
    expect(errorLogs.some((l) => l.includes("error: Server returned 503"))).toBe(true);
    expect(errorLogs.some((l) => l.includes("try again in a moment"))).toBe(true);
  });

  it("does not print retry for non-transient errors", () => {
    printErrorWithHint(new Error("permission denied"));
    expect(errorLogs).toEqual([]);
  });

  it("handles non-Error gracefully", () => {
    printErrorWithHint("string error");
    // Should not throw
  });
});

describe("suggest", () => {
  let logs: string[];
  const orig = console.log;

  beforeEach(() => {
    logs = [];
    console.log = (...args: unknown[]) => logs.push(args.join(" "));
  });

  afterAll(() => {
    console.log = orig;
  });

  it("prints a muted next step on a TTY", () => {
    const origTTY = process.stdout.isTTY;
    Object.defineProperty(process.stdout, "isTTY", { value: true, writable: true });
    suggest("arcana list");
    Object.defineProperty(process.stdout, "isTTY", { value: origTTY, writable: true });
    expect(logs[0]).toContain("next:");
    expect(logs[0]).toContain("arcana list");
  });

  it("does nothing when not TTY", () => {
    const origTTY = process.stdout.isTTY;
    Object.defineProperty(process.stdout, "isTTY", { value: false, writable: true });
    suggest("try this");
    expect(logs.length).toBe(0);
    Object.defineProperty(process.stdout, "isTTY", { value: origTTY, writable: true });
  });
});

describe("errorAndExit", () => {
  it("exits with error message", () => {
    const mockExit = vi.spyOn(process, "exit").mockImplementation(() => {
      throw new Error("exit");
    });
    const errorLogs: string[] = [];
    const origError = console.error;
    console.error = (...args: unknown[]) => errorLogs.push(args.join(" "));

    expect(() => errorAndExit("test failure")).toThrow("exit");
    expect(errorLogs.some((l) => l.includes("test failure"))).toBe(true);
    expect(errorLogs.some((l) => l.includes("doctor"))).toBe(true);

    console.error = origError;
    mockExit.mockRestore();
  });

  it("uses custom hint when provided", () => {
    const mockExit = vi.spyOn(process, "exit").mockImplementation(() => {
      throw new Error("exit");
    });
    const errorLogs: string[] = [];
    const origError = console.error;
    console.error = (...args: unknown[]) => errorLogs.push(args.join(" "));

    expect(() => errorAndExit("test failure", "custom hint")).toThrow("exit");
    expect(errorLogs.some((l) => l.includes("custom hint"))).toBe(true);

    console.error = origError;
    mockExit.mockRestore();
  });
});
