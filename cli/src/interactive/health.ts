import * as p from "@clack/prompts";
import chalk from "chalk";
import { runDoctorChecks } from "../commands/doctor.js";
import { handleCancel } from "./helpers.js";

export async function checkHealth(): Promise<void> {
  while (true) {
    const checks = runDoctorChecks();

    p.log.step(chalk.bold("Environment Health Check"));

    for (const check of checks) {
      const icon =
        check.status === "pass" ? chalk.green("OK") : check.status === "warn" ? chalk.yellow("!!") : chalk.red("XX");
      p.log.info(`${icon}  ${chalk.bold(check.name)}: ${check.message}`);
      if (check.fix) p.log.info(chalk.dim(`    Fix: ${check.fix}`));
    }

    const fails = checks.filter((c) => c.status === "fail").length;
    const warns = checks.filter((c) => c.status === "warn").length;

    if (fails > 0) {
      p.log.error(`${fails} issue${fails > 1 ? "s" : ""} found`);
    } else if (warns > 0) {
      p.log.warn(`${warns} warning${warns > 1 ? "s" : ""}`);
    } else {
      p.log.success("All checks passed");
      return;
    }

    // Only fixes that are arcana commands are offered; the rest (git identity, installing Node) stay advice.
    const fixChecks = checks.filter((c) => c.fixArgs && c.status !== "pass");
    if (fixChecks.length === 0) return;

    const fixAction = await p.select({
      message: "Run a fix?",
      options: [
        ...fixChecks.map((c, i) => ({ value: String(i), label: c.fix!, hint: c.name })),
        { value: "__recheck", label: "Re-check now" },
        { value: "__back", label: "Back to menu" },
      ],
    });
    handleCancel(fixAction);

    if (fixAction === "__back") return;
    if (fixAction === "__recheck") continue;

    const args = fixChecks[Number(fixAction)]!.fixArgs!;
    p.log.info(chalk.dim(`Running: arcana ${args.join(" ")}`));
    try {
      // Re-run this CLI's own entry script with an argv array: no shell, so no name is ever interpreted.
      const { execFileSync } = await import("node:child_process");
      execFileSync(process.execPath, [process.argv[1]!, ...args], { stdio: "inherit" });
    } catch {
      // The child already printed its error through the inherited stdio; the loop re-checks either way.
    }
    // Loop continues, re-runs checks automatically
  }
}
