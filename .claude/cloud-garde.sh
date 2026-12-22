#!/bin/bash
# Garde-fou des sessions CLOUD seulement. Sur le Mac (CLAUDE_CODE_REMOTE absent), ne fait rien.
# Code de sortie 2 = action refusée. Toute panne du garde-fou refuse aussi. C'est un filet contre les erreurs, pas un verrou.
[ "${CLAUDE_CODE_REMOTE:-}" = "true" ] || exit 0
python3 -I -c '
import json, re, subprocess, sys

def refus(raison):
    sys.stderr.write("Refusé dans le cloud (essai) : " + raison + ". Ne pas contourner ; le noter dans le compte rendu. Si ce n est que du texte, le passer par un fichier (-F).\n")
    sys.exit(2)

LECTURE = re.compile(r"(get|list|search)_|(pull_request|issue|actions)_(read|get|list)$")

def mcp(outil, entree):
    if not outil.startswith("mcp__github__"):
        refus("aucun connecteur (vraies données) pendant un essai cloud")
    action = outil[len("mcp__github__"):]
    if LECTURE.match(action):
        return
    if re.search(r"merge|run_trigger|run_workflow|rerun|delete_|secret|release", action):
        refus("pas de fusion, de lancement de workflow, de publication ni de suppression")
    cible = str(entree.get("branch") or "").replace("refs/heads/", "")
    if action in ("push_files", "create_or_update_file") and cible in ("", "main", "master"):
        refus("pas d écriture sur main")
    if "tests-complets" in json.dumps(entree.get("labels") or ""):
        refus("seule la session principale pose tests-complets")

# Début d une commande : début de ligne, séparateur, $( , then/do/else, -c "..., puis préfixes et affectations.
DEBUT = r"(?:^|[;&|({`]|\$\(|\b(?:then|do|else)\b|\s-c\s+[\x22\x27])\s*(?:(?:sudo|time|nohup|exec|command|npx|env)\s+(?:-\S+\s+)*|\w+=[^\s$]*\s+)*(?:[\w./~-]*/)?"
OPTIONS = r"(?:\s+(?:-[Cc]\s+\S+|--?[\w-]+(?:=\S+)?))*"

def bash(cmd, cwd):
    # le texte d un message de commit ou de PR n est pas une commande (sauf s il contient une substitution)
    cmd = re.sub(r"(\s(?:-m|--message|--body|--title)(?:\s+|=))(\x22[^\x22$`]*\x22|\x27[^\x27]*\x27)", r"\1texte", cmd)
    cmd = re.sub(r"\\\n", " ", cmd)

    def branche():
        try:
            return subprocess.run(["git", "branch", "--show-current"], cwd=cwd, capture_output=True, text=True, timeout=10).stdout.strip()
        except Exception:
            return ""

    for m in re.finditer(r"\bgit\b" + OPTIONS + r"\s+push\b([^;&|\n]*)", cmd):
        args = [a.strip("\x22\x27") for a in m.group(1).split()]
        if any(a in ("--delete", "--mirror", "--all", "-d") or a.startswith("--force") or re.match(r"-[a-z]*f", a) or a.startswith("+") or a.startswith(":") for a in args):
            refus("pas de push forcé ni de suppression de branche")
        positions = [a for a in args if not a.startswith("-") and ">" not in a]
        cibles = [p.split(":")[-1].replace("refs/heads/", "") for p in positions[1:]]
        if any(c in ("main", "master") for c in cibles):
            refus("pas de push sur main")
        if (not cibles or "HEAD" in cibles) and branche() in ("main", "master", ""):
            refus("pas de push depuis main : créer d abord une branche")

    for m in re.finditer(r"\bgh\b([^;&|\n]*)", cmd):
        a = re.sub(r"\s(?:-R|--repo)(?:\s+|=)\S+", " ", m.group(1))
        if re.match(r"\s+(pr\s+merge|workflow\s+(run|enable|disable)|run\s+(rerun|delete)|release\s+(create|delete|edit|upload)|secret|variable|auth\s+token|repo\s+(delete|edit))\b", a):
            refus("fusion, workflow, publication, secret ou réglage GitHub")
        if re.match(r"\s+(pr|issue)\s+(edit|create)\b", a) and re.search(r"(--add-label|--label|\s-l)(\s+|=)\S*tests-complets", a):
            refus("seule la session principale pose tests-complets")

    # gh api : le segment va jusqu au prochain séparateur hors des guillemets
    for m in re.finditer(r"\bgh\b(?:\s+(?:-R|--repo)(?:\s+|=)\S+)?\s+api\b((?:\x22[^\x22]*\x22|\x27[^\x27]*\x27|[^;&|\n\x22\x27])*)", cmd):
        a = m.group(1)
        if re.search(r"/merges?\b|/dispatches\b|/rerun|/git/refs|/rulesets|/protection|/secrets|/variables|tests-complets|mergePullRequest|enablePullRequestAutoMerge|createCommitOnBranch", a):
            refus("appel GitHub qui fusionne, publie ou règle")
        ecrit = re.search(r"(-X|--method)(\s+|=)?[\x22\x27]?(PUT|DELETE|PATCH|POST)|\s(-f|-F|--field|--raw-field|--input)(\s|=)", a, re.I)
        if ecrit and re.search(r"/contents/|/releases|/labels", a):
            refus("écriture GitHub directe (contenu, publication, étiquette)")

    for motif, raison in (
        (DEBUT + r"firebase(-tools)?(@\S+)?\b[^;&|\n]*?\s(deploy\b|hosting:|functions:secrets)", "mise en ligne Firebase"),
        (DEBUT + r"gcloud\b", "accès Google"),
        (DEBUT + r"printenv\b", "variables d environnement jamais affichées"),
        (DEBUT + r"env(\s+-0)?\s*($|[|>;&)])", "variables d environnement jamais affichées"),
        (DEBUT + r"export\s+-p\b", "variables d environnement jamais affichées"),
    ):
        if re.search(motif, cmd, re.M):
            refus(raison)

try:
    d = json.load(sys.stdin)
    outil = d["tool_name"]
    entree = d.get("tool_input")
    if entree is None:
        entree = {}
    if not isinstance(outil, str) or not isinstance(entree, dict):
        refus("demande illisible")
    if outil.startswith("mcp__"):
        mcp(outil, entree)
    elif outil == "Bash":
        if not isinstance(entree.get("command"), str):
            refus("commande illisible")
        bash(entree["command"], d.get("cwd") or ".")
except SystemExit:
    raise
except BaseException:
    refus("garde-fou en panne sur cette demande")
'
code=$?
[ "$code" -eq 0 ] && exit 0
[ "$code" -eq 2 ] || echo "Refusé dans le cloud : le garde-fou n'a pas pu tourner (python3 absent ou en panne)." >&2
exit 2
