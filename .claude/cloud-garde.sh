#!/bin/bash
# Garde-fou des sessions CLOUD seulement. Sur le Mac (CLAUDE_CODE_REMOTE absent), ne fait rien.
# Code de sortie 2 = action refusée. Garde-fou contre les erreurs, pas une protection absolue.
[ "${CLAUDE_CODE_REMOTE:-}" = "true" ] || exit 0
exec python3 -I -c '
import json, re, subprocess, sys

def refus(raison):
    sys.stderr.write("Refusé dans le cloud (essai) : " + raison + ". Ne pas contourner ; le noter dans le compte rendu.\n")
    sys.exit(2)

try:
    d = json.load(sys.stdin)
    outil = d["tool_name"]
    entree = d.get("tool_input") or {}
except Exception:
    refus("demande illisible")

if outil.startswith("mcp__"):
    if not outil.startswith("mcp__github__"):
        refus("aucun connecteur (vraies données) pendant un essai cloud")
    action = outil[len("mcp__github__"):]
    if re.match(r"(merge_pull_request|enable_pr_auto_merge|actions_run_trigger|delete_file)", action):
        refus("pas de fusion, pas de lancement de workflow, pas de suppression")
    if action in ("push_files", "create_or_update_file") and entree.get("branch") in (None, "", "main", "master"):
        refus("pas d écriture sur main")
    sys.exit(0)

if outil != "Bash":
    sys.exit(0)

cmd = entree.get("command", "")

def branche():
    try:
        return subprocess.run(["git", "branch", "--show-current"], cwd=d.get("cwd") or ".", capture_output=True, text=True, timeout=10).stdout.strip()
    except Exception:
        return ""

for m in re.finditer(r"\bgit\b(?:\s+-[Cc]\s+\S+)*\s+push\b([^;&|\n]*)", cmd):
    args = m.group(1).split()
    if any(a in ("--delete", "--mirror", "--all", "-d") or a.startswith("--force") or re.match(r"-[a-z]*f", a) or a.startswith("+") or a.startswith(":") for a in args):
        refus("pas de push forcé ni de suppression de branche")
    positions = [a for a in args if not a.startswith("-")]
    cibles = [p.split(":")[-1].replace("refs/heads/", "").strip(chr(34) + chr(39)) for p in positions[1:]]
    if any(c in ("main", "master") for c in cibles):
        refus("pas de push sur main")
    if (not cibles or "HEAD" in cibles) and branche() in ("main", "master", ""):
        refus("pas de push depuis main : créer d abord une branche")

interdits = [
    (r"\bgh\s+(pr\s+merge|workflow\s+run|release|secret|variable|repo\s+(delete|edit))\b", "fusion, workflow, secret ou réglage GitHub"),
    (r"\bgh\s+api\b[^;&|\n]*(/merge\b|/dispatches\b|/git/refs|/rulesets|/protection|/secrets|/contents/[^\n]*(PUT|DELETE))", "appel GitHub qui fusionne, publie ou règle"),
    (r"(^|[;&|]\s*|\bnpx\s+)firebase\s+(\S+\s+)*?(deploy|hosting:|functions:secrets)", "mise en ligne Firebase"),
    (r"(^|[;&|]\s*)gcloud\s", "accès Google"),
]
for motif, raison in interdits:
    if re.search(motif, cmd, re.M):
        refus(raison)
sys.exit(0)
'
