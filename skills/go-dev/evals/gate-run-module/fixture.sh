#!/usr/bin/env bash
set -euo pipefail
printf 'module example.com/fixture\n\ngo 1.22\n' > go.mod
cat > main.go <<'GO'
package main

import "fmt"

func main() {
	fmt.Printf("%d\n", "not a number")
}
GO
