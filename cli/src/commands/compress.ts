import { spawnSync } from "node:child_process";
import { constants } from "node:os";
import { basename } from "node:path";
import { compress, compressionStats } from "../compress/index.js";
import { printJson } from "../utils/ui.js";

const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;

interface RunResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

/**
 * Run argv directly (no shell, so quoting survives) with stdin inherited. The exit code is the
 * command's own; a signal maps to 128 + its number and a command that cannot start to 127.
 */
function run(command: string[]): RunResult {
  const r = spawnSync(command[0]!, command.slice(1), {
    encoding: "utf-8",
    stdio: ["inherit", "pipe", "pipe"],
    maxBuffer: MAX_OUTPUT_BYTES,
  });
  const stdout = r.stdout ?? "";
  const stderr = r.stderr ?? "";
  if (r.error) {
    const code = (r.error as NodeJS.ErrnoException).code;
    const reason = code === "ENOENT" ? "command not found" : r.error.message;
    return {
      stdout,
      stderr: `${stderr}arcana compress: ${command[0]}: ${reason}\n`,
      exitCode: code === "ENOENT" ? 127 : 1,
    };
  }
  if (r.signal) return { stdout, stderr, exitCode: 128 + (constants.signals[r.signal] ?? 0) };
  return { stdout, stderr, exitCode: r.status ?? 1 };
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf-8");
}

export async function compressCommand(
  command: string[],
  opts: { stdin?: boolean; tool?: string; json?: boolean },
): Promise<void> {
  let result: RunResult;
  if (opts.stdin) {
    result = { stdout: await readStdin(), stderr: "", exitCode: 0 };
  } else if (command.length > 0) {
    result = run(command);
  } else {
    console.error("Usage: arcana compress [options] <command> [args...]");
    console.error("       <command> | arcana compress --stdin --tool <name>");
    process.exitCode = 1;
    return;
  }

  const tool = opts.tool ?? (command[0] ? basename(command[0]) : "unknown");
  const stdout = result.stdout ? compress(result.stdout, tool) : "";
  const stderr = result.stderr ? compress(result.stderr, tool) : "";
  const stats = compressionStats(result.stdout + result.stderr, stdout + stderr);

  if (opts.json) {
    printJson({ ...stats, exitCode: result.exitCode, stdout, stderr });
  } else {
    process.stdout.write(stdout);
    process.stderr.write(stderr);
  }
  process.exitCode = result.exitCode;
}
