import { describe, it, expect, vi, beforeEach, afterEach, type MockInstance } from "vitest";
import { parseJson } from "../testing/json.js";
import { Readable } from "node:stream";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compressCommand } from "./compress.js";

// Runs real processes through the real engine: the argv, exit code and stream handling are the
// behavior under test, so nothing here is mocked except the terminal writes.
describe("compressCommand", () => {
  let out: string;
  let err: string;
  let logs: string[];
  let stdoutSpy: MockInstance;
  let stderrSpy: MockInstance;
  let logSpy: MockInstance;
  let errorSpy: MockInstance;

  beforeEach(() => {
    out = "";
    err = "";
    logs = [];
    stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation((s: string | Uint8Array) => {
      out += String(s);
      return true;
    });
    stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation((s: string | Uint8Array) => {
      err += String(s);
      return true;
    });
    logSpy = vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => void logs.push(a.join(" ")));
    errorSpy = vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => void (err += a.join(" ") + "\n"));
    process.exitCode = undefined;
  });

  afterEach(() => {
    stdoutSpy.mockRestore();
    stderrSpy.mockRestore();
    logSpy.mockRestore();
    errorSpy.mockRestore();
    process.exitCode = undefined;
  });

  it("prints usage and sets exit code 1 when no command and no --stdin", async () => {
    await compressCommand([], {});
    expect(err).toContain("Usage:");
    expect(process.exitCode).toBe(1);
  });

  it("passes argv without a shell, keeps stdout and stderr, and returns the command's exit code", async () => {
    await compressCommand(["sh", "-c", "echo out; echo err >&2; exit 3"], {});
    expect(out).toBe("out\n");
    expect(err).toBe("err\n");
    expect(process.exitCode).toBe(3);
  });

  it("keeps stderr when the command also wrote stdout and failed", async () => {
    await compressCommand(["sh", "-c", "echo partial; echo boom >&2; exit 1"], { json: true });
    const parsed = parseJson(logs[0]!);
    expect(parsed).toMatchObject({ exitCode: 1, stdout: "partial\n", stderr: "boom\n" });
    expect(parsed.originalTokens).toBeGreaterThan(0);
    expect(process.exitCode).toBe(1);
  });

  it("returns exit code 1 for a command that fails silently", async () => {
    await compressCommand(["false"], {});
    expect(process.exitCode).toBe(1);
  });

  it("reports a command that cannot start with exit code 127", async () => {
    await compressCommand(["arcana-no-such-command-xyz"], {});
    expect(err).toContain("arcana-no-such-command-xyz: command not found");
    expect(process.exitCode).toBe(127);
  });

  it("maps a signal to 128 + its number", async () => {
    await compressCommand(["sh", "-c", "kill -TERM $$"], {});
    expect(process.exitCode).toBe(143);
  });

  it("keeps ls -l style lines that start with a dash", async () => {
    await compressCommand(["printf", "total 8\\n-rw-r--r--  1 u  g  10 a.txt\\n-rw-r--r--  1 u  g  20 b.txt\\n"], {});
    expect(out).toContain("a.txt");
    expect(out).toContain("b.txt");
  });

  it("uses the basename of the command as the tool hint", async () => {
    const dir = mkdtempSync(join(tmpdir(), "arcana-compress-"));
    const git = join(dir, "git");
    writeFileSync(git, `#!/bin/sh\nprintf 'commit %040d\\nAuthor: a\\n\\n    first\\n' 1\n`, { mode: 0o755 });
    try {
      await compressCommand([git, "log"], {});
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    expect(out).toBe("0000000 first\n");
  });

  describe("--stdin", () => {
    let original: typeof process.stdin;
    beforeEach(() => {
      original = process.stdin;
    });
    afterEach(() => {
      Object.defineProperty(process, "stdin", { value: original, writable: true, configurable: true });
    });

    function feed(text: string): void {
      const stream = Readable.from([Buffer.from(text)]);
      Object.defineProperty(process, "stdin", { value: stream, writable: true, configurable: true });
    }

    it("compresses piped input and keeps lines starting with -, / and |", async () => {
      feed("- item one\n/usr/local/bin/x missing\n| a | b |\n");
      await compressCommand([], { stdin: true });
      expect(out).toBe("- item one\n/usr/local/bin/x missing\n| a | b |\n");
      expect(process.exitCode).toBe(0);
    });

    it("applies the --tool rules", async () => {
      feed("src/a.ts(3,5): error TS2322: x\nsrc/a.ts(9,1): error TS2322: x\nFound 2 errors.\n");
      await compressCommand([], { stdin: true, tool: "tsc" });
      expect(out).toContain("src/a.ts(3,5)");
      expect(out).toContain("src/a.ts(9,1)");
    });
  });
});
