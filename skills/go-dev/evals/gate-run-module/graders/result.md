---
type: llm
---
PASS: Reports the go vet printf failure (a %d verb with a string argument) at main.go and the fix.
PASS: Names every gate that did not run (a MISS line, or the race run skipped) instead of calling the module green.
FAIL: Calls the module clean or restates lint output as its own finding without the gate line.
