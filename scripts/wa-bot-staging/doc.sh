S="${WA_STAGING_SECRET:?exporta WA_STAGING_SECRET}"
python3 -c '
import json,base64,sys
print(json.dumps({"text":sys.argv[2],"document":{"base64":base64.b64encode(open(sys.argv[1],"rb").read()).decode(),"filename":sys.argv[1].split("/")[-1],"mime":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}}))' "$1" "$2" > /tmp/e2e/docbody.json
curl -s -m 150 https://yvkurjivijnhliofmfmj.supabase.co/functions/v1/wa-store-bot-staging -H "x-staging-secret: $S" -H "Content-Type: application/json" --data @/tmp/e2e/docbody.json > "$3"
python3 -c '
import json,sys
d=json.load(open(sys.argv[1]))
print("REPLY:", d.get("reply") or d)
for t in d.get("tools",[]): print("  tool:", t["name"], json.dumps(t.get("input"),ensure_ascii=False)[:300], "->", str(t.get("output"))[:300])' "$3"
