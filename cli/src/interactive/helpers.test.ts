import { describe, it, expect, vi, beforeEach } from "vitest";

const cancel = vi.fn();
let cancelled = false;
vi.mock("@clack/prompts", () => ({ cancel, isCancel: () => cancelled }));
const clearProviderCache = vi.fn();
vi.mock("../registry.js", () => ({ clearProviderCache }));

const helpers = await import("./helpers.js");
const handleCancel: typeof helpers.handleCancel = helpers.handleCancel;
const { truncate, buildMenuOptions } = helpers;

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

  it("buildMenuOptions leads with Get Started for a new user and with Your skills otherwise", () => {
    const fresh = buildMenuOptions(0).map((o) => o.value);
    expect(fresh[0]).toBe("setup");
    expect(fresh.filter((v) => v === "setup")).toHaveLength(1);
    const returning = buildMenuOptions(4);
    expect(returning[0]).toMatchObject({ value: "installed", hint: "4 installed, manage & update" });
    expect(returning.map((o) => o.value)).toContain("setup");
    expect(returning.at(-1)!.value).toBe("exit");
  });
});
