#!/usr/bin/env node

import { run } from "./cli.js";

process.on("SIGINT", () => {
  console.log();
  process.exit(130);
});

await run(process.argv);
