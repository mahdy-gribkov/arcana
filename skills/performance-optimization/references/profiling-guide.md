# Profiling guide

How to run the tools. What to change once you have the numbers is in `web-vitals.md` and `backend.md`.

## Contents
- Field data
- Lighthouse
- DevTools Performance panel
- DevTools Memory panel
- Node.js CPU profiles
- Node.js heap snapshots
- Quick checklist

## Field data

Lab runs vary with the machine; real users decide Core Web Vitals. Sources: the Chrome UX Report (CrUX, through PageSpeed Insights or
the CrUX API) for public sites with enough traffic, and your own RUM with the `web-vitals` library:

```ts
import { onCLS, onINP, onLCP } from 'web-vitals/attribution'

function send(metric: { name: string; value: number; id: string }) {
  navigator.sendBeacon('/api/vitals', JSON.stringify(metric))
}
onLCP(send)
onINP(send)
onCLS(send)
```

The `attribution` build reports the element and the phase behind each value, which points at the fix.

## Lighthouse

```bash
npx lighthouse https://example.com --output=json --output-path=report.json --preset=desktop
npx lighthouse https://example.com --output=html --output-path=report.html   # mobile emulation is the default
```

- Run against a production build, never the dev server.
- Run three to five times and take the median; one run is noise.
- Lighthouse CI (`@lhci/cli`) with assertions in the pipeline turns a score into a regression gate.

## DevTools Performance panel

1. Open DevTools, Performance panel, enable CPU throttling (4x or the calibrated mobile preset) and network throttling.
2. Record, perform the slow action, stop.
3. Read the Insights sidebar: LCP breakdown, INP interactions, layout shifts with their culprits, render-blocking requests.
4. In the Main track, long tasks (over 50 ms) carry a red corner. Click one and read the bottom-up tab for the function that costs most.

## DevTools Memory panel

1. Take a heap snapshot (snapshot 1).
2. Do the suspected leaking action several times (open and close the dialog, navigate away and back).
3. Force garbage collection (the trash icon), then take snapshot 2.
4. Select snapshot 2, choose the Comparison view, and sort by size delta.
5. Search for `Detached` to find DOM nodes removed from the page but still referenced from JavaScript.
6. Select an object and read the Retainers panel: it shows the chain of references that keeps it alive.

## Node.js CPU profiles

```bash
node --cpu-prof --cpu-prof-dir=./profiles dist/server.js
# exercise the slow endpoint, then stop the process (Ctrl+C); open the .cpuprofile in Chrome DevTools > Performance
node --inspect dist/server.js
# open chrome://inspect, attach, and record from the Performance panel while sending requests
```

Load the endpoint with a load generator (`npx autocannon -c 50 -d 30 http://localhost:3000/slow`) while profiling, so the hot path
dominates the profile.

## Node.js heap snapshots

```bash
# Write a snapshot when the process receives a signal (Linux and macOS)
node --heapsnapshot-signal=SIGUSR2 dist/server.js
kill -USR2 <pid>     # writes a Heap.*.heapsnapshot file to the working directory

# Or from code, behind an admin-only trigger
node -e "console.log(require('node:v8').writeHeapSnapshot())"
```

Take one snapshot after warm-up and one after the memory has grown, then compare them in DevTools as above. Writing a snapshot pauses
the process and needs memory about the size of the heap; do it on one instance taken out of the load balancer, never on all of them.

## Quick checklist

1. [ ] Baseline recorded: field p75 for the page, or p50, p95 and p99 latency for the endpoint.
2. [ ] Lighthouse median of several runs on a production build.
3. [ ] The LCP element and its delay breakdown identified.
4. [ ] Long tasks behind the slowest interaction identified.
5. [ ] Network waterfall checked for sequential requests that could run in parallel.
6. [ ] Static assets served with `immutable` caching and hashed names.
7. [ ] For a leak: two heap snapshots compared and the retainer chain named.
8. [ ] After the fix: the same measurement repeated and the delta recorded.
