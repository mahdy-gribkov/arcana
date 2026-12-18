import { describe, it, expect } from "vitest";
import { COMMANDS, COMMAND_GROUPS, getCommandNames, getCliReference } from "./command-defs.js";

describe("command-defs", () => {
  describe("getCommandNames", () => {
    it("returns all command names as strings", () => {
      const names = getCommandNames();
      expect(names).toBeInstanceOf(Array);
      expect(names.length).toBeGreaterThan(20);
      expect(names).toContain("install");
      expect(names).toContain("search");
      expect(names).toContain("clean");
      expect(names).toContain("doctor");
    });

    it("contains no duplicates", () => {
      const names = getCommandNames();
      const unique = new Set(names);
      expect(unique.size).toBe(names.length);
    });
  });

  describe("groups", () => {
    it("every command belongs to a listed group and every group has commands", () => {
      for (const def of COMMANDS) expect(COMMAND_GROUPS).toContain(def.group);
      for (const group of COMMAND_GROUPS) expect(COMMANDS.some((c) => c.group === group)).toBe(true);
    });
  });

  describe("getCliReference", () => {
    it("returns newline-separated reference lines", () => {
      const ref = getCliReference();
      const lines = ref.split("\n");
      expect(lines.length).toBeGreaterThan(20);
      expect(lines[0]).toMatch(/^arcana /);
    });

    it("includes all command names", () => {
      const ref = getCliReference();
      const names = getCommandNames();
      for (const name of names) {
        expect(ref).toContain(`arcana ${name}`);
      }
    });
  });
});
