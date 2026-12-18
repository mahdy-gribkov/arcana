import { registerRule } from "../engine.js";

/** Drop ANSI colour codes so the patterns below see the text a person sees. */
function plain(line: string): string {
  return line.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "");
}

export function isVitestOutput(lines: string[]): boolean {
  return lines.some((l) => /Test Files\s+\d+|Tests\s+\d+\s+(passed|failed)[^,]*\(\d+\)/.test(plain(l)));
}

/**
 * Vitest: the summary, every failed test line with its "→ message", and the whole failure report
 * (the "Failed Tests" and "Unhandled Errors" sections: assertion, expected/received diff, file:line
 * and code frame). Passing tests and separator rules are dropped.
 */
export function compressVitest(lines: string[]): string[] {
  const failures: string[] = [];
  const report: string[] = [];
  const summary: string[] = [];
  let inReport = false;
  let afterFailedTest = false;

  for (const line of lines) {
    const text = plain(line).trim();
    if (/^⎯+\s*(Failed Tests|Failed Suites|Unhandled Errors?)\b/.test(text)) {
      inReport = true;
      report.push(line);
      continue;
    }
    if (/^(Test Files|Tests|Duration|Start at|Errors)\s/.test(text)) {
      inReport = false;
      summary.push(line);
      continue;
    }
    if (inReport) {
      if (text !== "" && !/^⎯+(\[\d+\/\d+\])?⎯*$/.test(text)) report.push(line);
      continue;
    }
    if (/^[×✗]\s/.test(text) || /^FAIL\s/.test(text) || /^❯\s.*\(\d+ tests? \|.*failed/.test(text)) {
      failures.push(line);
      afterFailedTest = /^[×✗]/.test(text);
      continue;
    }
    if (afterFailedTest && /^→\s/.test(text)) {
      failures.push(line);
      continue;
    }
    afterFailedTest = false;
    // Output without a report section (a reporter that prints assertions inline) keeps them.
    if (/^(AssertionError|Error|TypeError|ReferenceError|Expected|Received|expect\()/.test(text)) report.push(line);
  }

  const kept = [...failures, ...report, ...summary];
  return kept.length > 0 ? kept : lines;
}

export function isJestOutput(lines: string[]): boolean {
  return lines.some((l) => /^(Test Suites|Tests):\s/.test(plain(l).trim()));
}

/**
 * Jest: every FAIL file, every "●" failure with its full block (message, Expected/Received, code
 * frame, first stack frames outside node_modules) and the summary. PASS lines are dropped.
 */
export function compressJest(lines: string[]): string[] {
  const kept: string[] = [];
  const summary: string[] = [];
  let inFailure = false;

  for (const line of lines) {
    const text = plain(line).trim();
    if (/^(Test Suites|Tests|Snapshots|Time):/.test(text)) {
      inFailure = false;
      summary.push(line);
    } else if (/^(FAIL|PASS)\s/.test(text)) {
      inFailure = false;
      if (text.startsWith("FAIL")) kept.push(line);
    } else if (text.startsWith("●")) {
      inFailure = true;
      kept.push(line);
    } else if (inFailure && text !== "" && !/^at .*node_modules/.test(text)) {
      kept.push(line);
    }
  }

  const all = [...kept, ...summary];
  return all.length > 0 ? all : lines;
}

registerRule({
  name: "vitest",
  tools: ["vitest"],
  compress(lines: string[]): string[] {
    return isVitestOutput(lines) ? compressVitest(lines) : lines;
  },
});

registerRule({
  name: "jest",
  tools: ["jest"],
  compress(lines: string[]): string[] {
    return isJestOutput(lines) ? compressJest(lines) : lines;
  },
});

registerRule({
  name: "pytest",
  tools: ["pytest", "python"],
  compress(lines: string[]): string[] {
    const isPytest = lines.some((l) => /passed|failed|error/.test(l) && /=+/.test(l));
    if (!isPytest) return lines;

    const result: string[] = [];
    for (const line of lines) {
      const trimmed = line.trim();
      // Keep summary line
      if (/^=+.*=+$/.test(trimmed) && /(passed|failed|error|warning)/.test(trimmed)) {
        result.push(line);
      }
      // Keep FAILED markers
      else if (/^FAILED/.test(trimmed)) {
        result.push(line);
      }
      // Keep short test results section
      else if (/^(ERRORS|FAILURES|SHORT TEST SUMMARY)/.test(trimmed)) {
        result.push(line);
      }
    }

    return result.length > 0 ? result : lines;
  },
});

registerRule({
  name: "go-test",
  tools: ["go"],
  compress(lines: string[]): string[] {
    const isGoTest = lines.some((l) => /^(ok|FAIL|---)\s/.test(l.trim()));
    if (!isGoTest) return lines;

    // Keep package results, each "--- FAIL" with the indented messages under it (t.Error output),
    // file:line messages printed before it under -v, and panics with their go source frames.
    const result: string[] = [];
    let underFail = false;
    for (const line of lines) {
      const trimmed = line.trim();
      if (/^(ok|FAIL)(\s|$)/.test(trimmed) || /^--- FAIL/.test(trimmed)) {
        result.push(line);
        underFail = /^--- FAIL/.test(trimmed);
      } else if (underFail && /^\s+\S/.test(line) && !/^--- (PASS|SKIP)/.test(trimmed)) {
        result.push(line);
      } else {
        underFail = false;
        if (/^\s+\S+_test\.go:\d+:/.test(line) || /^panic:/.test(trimmed) || /^\S+\.go:\d+/.test(trimmed)) {
          result.push(line);
        }
      }
    }

    return result.length > 0 ? result : lines;
  },
});
