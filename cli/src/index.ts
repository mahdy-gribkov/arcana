#!/usr/bin/env node

import { run } from "./cli.js";

// Ctrl+C ends the line on stderr: stdout carries JSON-RPC under `arcana mcp` and JSON under --json.
process.on("SIGINT", () => {
  process.stderr.write("\n");
  process.exit(130);
});

await run(process.argv);
