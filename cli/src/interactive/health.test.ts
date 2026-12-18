import { describe, it, expect, vi, beforeEach } from "vitest";
import type { DoctorCheck } from "../types.js";

const mocks = vi.hoisted(() => ({
  checks: [] as DoctorCheck[],
  select: vi.fn(),
  execFileSync: vi.fn(),
  execSync: vi.fn(),
}));

vi.mock("@clack/prompts", () => ({
  select: mocks.select,
  isCancel: () => false,
  cancel: vi.fn(),
  log: { step: vi.fn(), info: vi.fn(), error: vi.fn(), warn: vi.fn(), success: vi.fn() },
}));
vi.mock("node:child_process", () => ({ execFileSync: mocks.execFileSync, execSync: mocks.execSync }));
vi.mock("../commands/doctor.js", () => ({ runDoctorChecks: () => mocks.checks }));

const { checkHealth } = await import("./health.js");

beforeEach(() => {
  mocks.select.mockReset();
  mocks.execFileSync.mockReset();
  mocks.execSync.mockReset();
});

describe("checkHealth fix menu", () => {
  it("offers only arcana fixes and runs the chosen one as an argv array, never through a shell", async () => {
    mocks.checks = [
      {
        name: "Git config",
        status: "warn",
        message: "Git identity not set: user.name",
        fix: 'Set it yourself: git config --global user.name "<your name>"',
      },
      {
        name: "Skill health",
        status: "warn",
        message: "1/1 skills have issues",
        fix: "Run: arcana uninstall a-skill",
        fixArgs: ["uninstall", "a-skill"],
      },
    ];
    mocks.select.mockResolvedValueOnce("0").mockResolvedValueOnce("__back");

    await checkHealth();

    const offered = (mocks.select.mock.calls[0]![0] as { options: { label: string }[] }).options.map((o) => o.label);
    expect(offered).toEqual(["Run: arcana uninstall a-skill", "Re-check now", "Back to menu"]);
    expect(mocks.execFileSync).toHaveBeenCalledWith(process.execPath, [process.argv[1], "uninstall", "a-skill"], {
      stdio: "inherit",
    });
    expect(mocks.execSync).not.toHaveBeenCalled();
  });

  it("returns without a menu when no fix is runnable", async () => {
    mocks.checks = [{ name: "Node.js", status: "fail", message: "old", fix: "Install Node.js 18 or later" }];
    await checkHealth();
    expect(mocks.select).not.toHaveBeenCalled();
    expect(mocks.execFileSync).not.toHaveBeenCalled();
  });
});
