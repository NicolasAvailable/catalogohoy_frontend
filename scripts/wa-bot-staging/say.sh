#!/bin/bash
# uso: say.sh "texto" [outfile]
S="${WA_STAGING_SECRET:?exporta WA_STAGING_SECRET}"
curl -s -m 150 https://yvkurjivijnhliofmfmj.supabase.co/functions/v1/wa-store-bot-staging \
  -H "x-staging-secret: $S" -H "Content-Type: application/json" \
  --data "$(python3 -c 'import json,sys;print(json.dumps({"text":sys.argv[1]}))' "$1")" > "${2:-/tmp/e2e/last.json}"
python3 - "${2:-/tmp/e2e/last.json}" <<'PY'
import json,sys
d=json.load(open(sys.argv[1]))
print("REPLY:", d.get("reply") or d)
for t in d.get("tools",[]): print("  tool:", t["name"], json.dumps(t.get("input"),ensure_ascii=False)[:200], "->", str(t.get("output"))[:250])
for c in d.get("captured",[]): print("  captured:", c.get("kind"), c.get("type") or json.dumps(c.get("body"),ensure_ascii=False)[:150])
PY
