# Writing up a TypeScript review

Open with one line per gate (type check, lint, dead-code check, tests) marked PASS, FAIL or MISS. After it, list only the findings no
tool can make; a compiler or lint error is already reported by its gate line. Sort findings by how much harm they do, not by file order.

Each finding uses the same four lines:

```
<file>:<line> | <the rule broken, a few words>
Impact: <what goes wrong for a user, an operator or the next person to change this, one sentence>
Change: <the fix, one sentence or one line of code> (effort: <minutes>)
Basis: <the checklist entry or guide section>
```

Group the findings under three headings:

- **Blocking**: must change before merge.
- **Preferences**: wording, ordering and other matters of taste. Mention each kind once and never block on one.
- **Found nearby**: problems outside this change with a separate cause. Name each one, say which layer owns the fix, and put it in the
  plan or an issue. Being outside the change means a separate commit, not a reason to drop it.

Start the write-up with one or two lines on what the change does well. End with a single verdict line: ready to merge, ready after the
blocking fixes, or needs another review round. Name any gate that did not run, so a partial run is never reported as green.
