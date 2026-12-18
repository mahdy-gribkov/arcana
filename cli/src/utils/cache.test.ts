import type { Stats } from "node:fs";
import { describe, it, expect, vi, beforeEach, afterEach, type MockedObject } from "vitest";

// Mock modules at top level
vi.mock("node:os", () => ({
  homedir: vi.fn(() => "/tmp/test-home"),
}));

const fsMock = vi.hoisted(() => ({
  existsSync: vi.fn<(path: string) => boolean>(),
  mkdirSync: vi.fn<(path: string, options?: { recursive?: boolean }) => void>(),
  readFileSync: vi.fn<(path: string, encoding?: string) => string>(),
  statSync: vi.fn<(path: string) => Partial<Stats>>(),
  unlinkSync: vi.fn<(path: string) => void>(),
}));
vi.mock("node:fs", () => fsMock);

vi.mock("./atomic.js", () => ({
  atomicWriteSync: vi.fn(),
}));

describe("cache", () => {
  let mockAtomic: MockedObject<typeof import("./atomic.js")>;

  beforeEach(async () => {
    vi.resetModules();
    mockAtomic = vi.mocked(await import("./atomic.js"));
  });

  afterEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  describe("readCache", () => {
    it("should return null when file does not exist", async () => {
      fsMock.existsSync.mockReturnValue(false);
      const { readCache } = await import("./cache.js");
      const result = readCache("test-key");
      expect(result).toBeNull();
      expect(fsMock.existsSync).toHaveBeenCalledWith(expect.stringContaining("test-key.json"));
    });

    it("should return null when cache is expired", async () => {
      vi.useFakeTimers();
      const now = Date.now();
      vi.setSystemTime(now);

      fsMock.existsSync.mockReturnValue(true);
      fsMock.statSync.mockReturnValue({
        mtimeMs: now - 2 * 60 * 60 * 1000, // 2 hours ago
      });

      const { readCache } = await import("./cache.js");
      const result = readCache("test-key", 60 * 60 * 1000); // 1 hour TTL

      expect(result).toBeNull();
    });

    it("should return parsed data when valid and not expired", async () => {
      vi.useFakeTimers();
      const now = Date.now();
      vi.setSystemTime(now);

      const testData = { foo: "bar", count: 42 };
      fsMock.existsSync.mockReturnValue(true);
      fsMock.statSync.mockReturnValue({
        mtimeMs: now - 30 * 60 * 1000, // 30 minutes ago
      });
      fsMock.readFileSync.mockReturnValue(JSON.stringify(testData));

      const { readCache } = await import("./cache.js");
      const result = readCache("test-key", 60 * 60 * 1000); // 1 hour TTL

      expect(result).toEqual(testData);
    });

    it("should use default TTL of 24 hours (CACHE_MAX_AGE_MS)", async () => {
      vi.useFakeTimers();
      const now = Date.now();
      vi.setSystemTime(now);

      const testData = { data: "test" };
      fsMock.existsSync.mockReturnValue(true);
      // 23 hours ago should still be valid with 24h TTL
      fsMock.statSync.mockReturnValue({
        mtimeMs: now - 23 * 60 * 60 * 1000,
      });
      fsMock.readFileSync.mockReturnValue(JSON.stringify(testData));

      const { readCache } = await import("./cache.js");
      const result = readCache("test-key");

      expect(result).toEqual(testData);
    });

    it("should expire after 24 hours with default TTL", async () => {
      vi.useFakeTimers();
      const now = Date.now();
      vi.setSystemTime(now);

      fsMock.existsSync.mockReturnValue(true);
      // 25 hours ago should be expired with 24h TTL
      fsMock.statSync.mockReturnValue({
        mtimeMs: now - 25 * 60 * 60 * 1000,
      });
      fsMock.readFileSync.mockReturnValue(JSON.stringify({ data: "stale" }));

      const { readCache } = await import("./cache.js");
      const result = readCache("test-key");

      expect(result).toBeNull();
    });

    it("should import CACHE_MAX_AGE_MS from constants", async () => {
      const { CACHE_MAX_AGE_MS } = await import("../constants.js");
      expect(CACHE_MAX_AGE_MS).toBe(24 * 60 * 60 * 1000);
    });

    it("should return null on read error", async () => {
      fsMock.existsSync.mockReturnValue(true);
      fsMock.statSync.mockImplementation(() => {
        throw new Error("Read error");
      });

      const { readCache } = await import("./cache.js");
      const result = readCache("test-key");

      expect(result).toBeNull();
    });

    it("should return null for invalid JSON", async () => {
      vi.useFakeTimers();
      const now = Date.now();
      vi.setSystemTime(now);

      fsMock.existsSync.mockReturnValue(true);
      fsMock.statSync.mockReturnValue({ mtimeMs: now - 1000 });
      fsMock.readFileSync.mockReturnValue("not valid json");

      const { readCache } = await import("./cache.js");
      const result = readCache("test-key");

      expect(result).toBeNull();
    });

    it("should handle complex data types", async () => {
      vi.useFakeTimers();
      const now = Date.now();
      vi.setSystemTime(now);

      const testData = {
        array: [1, 2, 3],
        nested: { a: { b: { c: "deep" } } },
        null: null,
        bool: true,
      };
      fsMock.existsSync.mockReturnValue(true);
      fsMock.statSync.mockReturnValue({ mtimeMs: now - 1000 });
      fsMock.readFileSync.mockReturnValue(JSON.stringify(testData));

      const { readCache } = await import("./cache.js");
      const result = readCache("test-key");

      expect(result).toEqual(testData);
    });
  });

  describe("writeCache", () => {
    it("should create cache directory if not exists", async () => {
      fsMock.existsSync.mockReturnValue(false);
      const { writeCache } = await import("./cache.js");

      writeCache("test-key", { data: "test" });

      expect(fsMock.mkdirSync).toHaveBeenCalledWith(expect.stringContaining("cache"), { recursive: true, mode: 0o700 });
    });

    it("should write JSON via atomicWriteSync", async () => {
      fsMock.existsSync.mockReturnValue(true);
      const testData = { foo: "bar", count: 42 };

      const { writeCache } = await import("./cache.js");
      writeCache("test-key", testData);

      expect(mockAtomic.atomicWriteSync).toHaveBeenCalledWith(
        expect.stringContaining("test-key.json"),
        JSON.stringify(testData, null, 2) + "\n",
      );
    });

    it("should handle complex data types", async () => {
      fsMock.existsSync.mockReturnValue(true);
      const testData = {
        array: [1, 2, 3],
        nested: { a: { b: { c: "deep" } } },
      };

      const { writeCache } = await import("./cache.js");
      writeCache("test-key", testData);

      expect(mockAtomic.atomicWriteSync).toHaveBeenCalledWith(
        expect.stringContaining("test-key.json"),
        expect.stringContaining('"array"'),
      );
    });

    it("should not throw on write error", async () => {
      fsMock.existsSync.mockReturnValue(true);
      mockAtomic.atomicWriteSync.mockImplementation(() => {
        throw new Error("Disk full");
      });

      const { writeCache } = await import("./cache.js");
      expect(() => writeCache("test-key", { data: "test" })).not.toThrow();
    });

    it("should not throw on mkdir error", async () => {
      fsMock.existsSync.mockReturnValue(false);
      fsMock.mkdirSync.mockImplementation(() => {
        throw new Error("Permission denied");
      });

      const { writeCache } = await import("./cache.js");
      expect(() => writeCache("test-key", { data: "test" })).not.toThrow();
    });
  });

  describe("clearCacheFile", () => {
    it("should delete file if exists", async () => {
      fsMock.existsSync.mockReturnValue(true);
      const { clearCacheFile } = await import("./cache.js");

      clearCacheFile("test-key");

      expect(fsMock.unlinkSync).toHaveBeenCalledWith(expect.stringContaining("test-key.json"));
    });

    it("should do nothing if file does not exist", async () => {
      fsMock.existsSync.mockReturnValue(false);
      const { clearCacheFile } = await import("./cache.js");

      clearCacheFile("test-key");

      expect(fsMock.unlinkSync).not.toHaveBeenCalled();
    });

    it("should not throw on delete error", async () => {
      fsMock.existsSync.mockReturnValue(true);
      fsMock.unlinkSync.mockImplementation(() => {
        throw new Error("Permission denied");
      });

      const { clearCacheFile } = await import("./cache.js");
      expect(() => clearCacheFile("test-key")).not.toThrow();
    });
  });
});
