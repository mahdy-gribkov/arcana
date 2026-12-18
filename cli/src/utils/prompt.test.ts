import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const clack = vi.hoisted(() => ({
  confirm: vi.fn(async () => true as boolean | symbol),
  text: vi.fn(async () => "typed" as string | symbol),
  isCancel: vi.fn((v: unknown) => typeof v === "symbol"),
  spinner: vi.fn(() => ({ start: vi.fn(), message: vi.fn(), stop: vi.fn() })),
  log: { step: vi.fn() },
}));
vi.mock("@clack/prompts", () => clack);

const { confirm, text, isInteractive, spinner } = await import("./prompt.js");

const original = { stdin: process.stdin.isTTY, stdout: process.stdout.isTTY };
function setTTY(stdin: boolean | undefined, stdout: boolean | undefined): void {
  Object.defineProperty(process.stdin, "isTTY", { value: stdin, configurable: true, writable: true });
  Object.defineProperty(process.stdout, "isTTY", { value: stdout, configurable: true, writable: true });
}

beforeEach(() => vi.clearAllMocks());
afterEach(() => setTTY(original.stdin, original.stdout));

describe("isInteractive", () => {
  it("needs a terminal on both stdin and stdout", () => {
    setTTY(true, true);
    expect(isInteractive()).toBe(true);
    setTTY(undefined, true);
    expect(isInteractive()).toBe(false);
    setTTY(true, undefined);
    expect(isInteractive()).toBe(false);
  });
});

describe("confirm", () => {
  it("fails fast with exit code 2 and the flag hint when there is no terminal, without drawing a prompt", async () => {
    setTTY(undefined, true);
    await expect(confirm("Uninstall x?", { hint: "Pass --yes to confirm." })).rejects.toMatchObject({
      code: "NO_TTY",
      exitCode: 2,
      message: "Uninstall x? needs an answer, but no interactive terminal is attached",
      hint: "Pass --yes to confirm.",
    });
    expect(clack.confirm).not.toHaveBeenCalled();
  });

  it("with --yes takes the default answer without a terminal", async () => {
    setTTY(undefined, undefined);
    expect(await confirm("Go?", { yes: true, hint: "" })).toBe(true);
    expect(await confirm("Hook?", { yes: true, initialValue: false, hint: "" })).toBe(false);
    expect(clack.confirm).not.toHaveBeenCalled();
  });

  it("asks in a terminal; cancel answers no", async () => {
    setTTY(true, true);
    expect(await confirm("Go?", { hint: "" })).toBe(true);
    clack.confirm.mockResolvedValueOnce(Symbol("cancel"));
    expect(await confirm("Go?", { hint: "" })).toBe(false);
  });
});

describe("text", () => {
  const validate = (v: string): string | undefined => (v.length < 3 ? "Too short" : undefined);

  it("uses the flag value without asking, and rejects an invalid one with exit code 2", async () => {
    setTTY(undefined, undefined);
    expect(await text("Description", { value: "abcd", validate, hint: "" })).toBe("abcd");
    await expect(text("Description", { value: "a", validate, hint: "" })).rejects.toMatchObject({
      exitCode: 2,
      message: "Description: Too short",
    });
    expect(clack.text).not.toHaveBeenCalled();
  });

  it("fails fast without a terminal", async () => {
    setTTY(true, undefined);
    await expect(text("Description", { validate, hint: "Pass --description." })).rejects.toMatchObject({
      code: "NO_TTY",
    });
  });

  it("asks in a terminal; cancel returns null", async () => {
    setTTY(true, true);
    expect(await text("Description", { validate, hint: "" })).toBe("typed");
    clack.text.mockResolvedValueOnce(Symbol("cancel"));
    expect(await text("Description", { validate, hint: "" })).toBeNull();
  });
});

describe("spinner", () => {
  it("animates only when stdout is a terminal", () => {
    setTTY(undefined, true);
    spinner();
    expect(clack.spinner).toHaveBeenCalledTimes(1);
  });

  it("writes no frames to a pipe: only each step's final message, as one line", () => {
    setTTY(true, undefined);
    const s = spinner();
    s.start("Installing x...");
    s.message("Installing y...");
    s.stop("Done");
    expect(clack.spinner).not.toHaveBeenCalled();
    expect(clack.log.step).toHaveBeenCalledTimes(1);
    expect(clack.log.step).toHaveBeenCalledWith("Done");
  });
});
