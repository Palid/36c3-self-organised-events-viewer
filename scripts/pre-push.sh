#!/usr/bin/env bash
# Runs the pre-push gates in order and keeps their combined output in node_modules/.cache/pre-push.log.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
log="$root/node_modules/.cache/pre-push.log"
mkdir -p "$(dirname "$log")"
printf 'pre-push %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" >"$log"

status=0
for task in typecheck test:unit knip; do
	printf '\n== %s ==\n' "$task" >>"$log"
	code=0
	(cd "$root" && bun run "$task") >>"$log" 2>&1 || code=$?
	if [ "$code" -ne 0 ]; then
		printf 'pre-push: %s failed (exit %s); full log: %s\n' "$task" "$code" "$log" >&2
		[ "$status" -ne 0 ] || status="$code"
	fi
done

exit "$status"
