# Writing up a Go review

Open with the `go-check` summary: one line per gate with PASS, FAIL, MISS or WARN. After it, list only the findings a tool cannot make.
A lint or vet complaint is already reported by its gate line, so do not repeat it as prose. Sort findings by how much harm they do,
not by file order.

Each finding uses the same four lines:

```
<file>:<line> | <the rule broken, a few words>
Impact: <what goes wrong for a caller or an operator, one sentence>
Change: <the fix, one sentence or one line of code> (effort: <minutes>)
Basis: <the checklist entry or style guide section>
```

After the findings, two short lists:

- **Preferences**: matters of taste such as receiver names or comment wording. Mention each kind once, not at every occurrence, and
  never block a merge on one.
- **Found nearby**: problems outside this change with a separate cause. Name each one, say which layer owns the fix, and put it in the
  plan or an issue. Being outside the change means a separate commit, not a reason to drop it.

End with a single verdict line: ready to merge, ready after the listed fixes, or needs another review round. Name any gate that did not
run (MISS, or race skipped for lack of cgo), so a partial run is never reported as green.
