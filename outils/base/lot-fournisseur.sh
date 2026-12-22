#!/usr/bin/env bash
# C3 (22/12/2026) : UN LOT « relire par le code, puis refaire les cadres jaunes (niveau ajouter) » de 10 factures au plus d'UN fournisseur, en UNE commande.
# Version générique (dépôt public) du script privé du Mac : aucun nom, aucun secret, aucun chemin de session ; tout vient des arguments.
#
#   lot-fournisseur.sh --espace <id> --projet <projet Google> --instance <instance Cloud SQL> --base <nom exact de la base> --racine <dossier privé HORS du dépôt> \
#        ( --regle <clé de la règle du code> | --fournisseur <uuid> ) [--lot N] [--ecrire] [--liste] [--code <copie du code en ligne>] [--commit-attendu <sha>] [--exclues <fichier>]
#
# Sans --ecrire : ESSAI (lecture seule : aucune sauvegarde, aucune écriture) ; le rapport de l'essai est rangé dans <racine>/<règle>/lot-<N>/essai.json.
# --ecrire : exige l'essai du MÊME lot ; sauvegarde Google de la base (attendue « SUCCESSFUL »), puis écriture par outils/base/lot-fournisseur.mjs --pour-de-bon.
# La migration 141 n'est pas un réglage : le lanceur la LIT dans la base. La copie du code est donnée par --code (par défaut : le dépôt de ce script) ; son commit est écrit dans
# le journal et, avec --commit-attendu, un autre commit arrête tout. Écran : quelques lignes en français simple ; détail dans <racine>/… (privé).
# Dernière ligne, toujours : LOT_OK … ou LOT_ARRET étape <x> : <raison>. Tunnel fermé et verrou rendu à la fin, même sur une erreur.
set -u
umask 077

ETAPE=1; FINALE=""; PROXY=""; VERROU=""; JOURNAL=""
note() { if [[ -n "$JOURNAL" ]]; then printf '%s\n' "$*" >> "$JOURNAL"; fi; return 0; }
arret() { FINALE="LOT_ARRET étape $ETAPE : $1"; exit 1; }
fin() {
  local code=$?
  if [[ -n "$PROXY" ]] && kill -0 "$PROXY" 2>/dev/null; then kill "$PROXY" 2>/dev/null; wait "$PROXY" 2>/dev/null; fi
  if [[ -n "$VERROU" && -d "$VERROU" && "$(cat "$VERROU/pid" 2>/dev/null)" == "$$" ]]; then rm -f "$VERROU/pid"; rmdir "$VERROU" 2>/dev/null; fi
  [[ -z "$FINALE" ]] && FINALE="LOT_ARRET étape $ETAPE : arrêt inattendu (code $code)"
  note "$(date '+%Y-%m-%d %H:%M:%S') $FINALE"
  printf '%s\n' "$FINALE"
}
trap fin EXIT
trap 'FINALE="LOT_ARRET étape $ETAPE : interrompu"; exit 130' INT TERM HUP

# ------------------------------------------------------------------ ÉTAPE 1 : arguments, copie du code, verrou, outils, tunnel
ESPACE=""; PROJET=""; INSTANCE=""; BASE=""; RACINE=""; REGLE=""; FOURN=""; N=1; ECRIRE="non"; LISTE="non"; CODE=""; COMMIT_ATTENDU=""; EXCLUES=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --espace) ESPACE="${2:-}"; shift 2;; --projet) PROJET="${2:-}"; shift 2;; --instance) INSTANCE="${2:-}"; shift 2;; --base) BASE="${2:-}"; shift 2;;
    --racine) RACINE="${2:-}"; shift 2;; --regle) REGLE="${2:-}"; shift 2;; --fournisseur) FOURN="${2:-}"; shift 2;; --lot) N="${2:-}"; shift 2;;
    --code) CODE="${2:-}"; shift 2;; --commit-attendu) COMMIT_ATTENDU="${2:-}"; shift 2;; --exclues) EXCLUES="${2:-}"; shift 2;;
    --ecrire) ECRIRE="oui"; shift;; --liste) LISTE="oui"; shift;;
    *) arret "argument inconnu : $(printf '%s' "$1" | tr -cd 'A-Za-z0-9_-' | cut -c1-30)";;
  esac
done
[[ "$ESPACE" =~ ^[a-z0-9-]{3,40}$ ]] || arret "donne --espace <identifiant de l'espace>"
[[ "$PROJET" =~ ^[a-z][a-z0-9-]{4,29}$ ]] || arret "donne --projet <projet Google de l'espace>"
[[ "$INSTANCE" =~ ^[a-z][a-z0-9-]{0,97}$ ]] || arret "donne --instance <instance de la base>"
[[ "$BASE" =~ ^[a-z][a-z0-9_]{2,62}$ ]] || arret "donne --base <nom exact de la base>"
if [[ -n "$REGLE" && -z "$FOURN" ]]; then [[ "$REGLE" =~ ^[a-z0-9-]{2,40}$ ]] || arret "--regle : la clé d'une règle du code (minuscules)"; CIBLE="$REGLE"; PORTEE=(--regle "$REGLE")
elif [[ -z "$REGLE" && -n "$FOURN" ]]; then [[ "$FOURN" =~ ^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$ ]] || arret "--fournisseur : un identifiant (uuid)"; CIBLE="${FOURN:0:8}"; PORTEE=(--fournisseur "$FOURN")
else arret "donne UNE portée : --regle <clé> ou --fournisseur <uuid>"; fi
[[ "$N" =~ ^[1-9][0-9]{0,2}$ ]] || arret "--lot : un nombre (1, 2, 3…)"

ICI="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P)"
[[ -n "$CODE" ]] || CODE="$ICI"
CODE="$(cd "$CODE" 2>/dev/null && pwd -P)" || arret "--code : ce dossier n'existe pas"
case "$CODE/" in */scratchpad/*|/tmp/*|/private/tmp/*|/var/folders/*|/private/var/folders/*) arret "--code : une copie jetable (dossier temporaire d'une session) ne sert jamais de code en ligne";; esac
[[ -f "$CODE/outils/base/lot-fournisseur.mjs" && -d "$CODE/functions/src/base" ]] || arret "--code : ce dossier n'est pas une copie complète du code"
[[ -d "$CODE/functions/node_modules" ]] || arret "--code : les dépendances du serveur ne sont pas installées (functions/node_modules)"
COMMIT="$(git -C "$CODE" rev-parse --short=12 HEAD 2>/dev/null || cat "$CODE/.commit" 2>/dev/null || printf 'inconnu')"
if [[ -n "$COMMIT_ATTENDU" ]] && ! [[ "$COMMIT_ATTENDU" =~ ^[0-9a-f]{7,40}$ ]]; then arret "--commit-attendu : 7 caractères hexadécimaux au moins"; fi
if [[ "$ECRIRE" == "oui" && -z "$COMMIT_ATTENDU" ]]; then arret "--ecrire exige --commit-attendu <commit du code en ligne>"; fi
if [[ -n "$COMMIT_ATTENDU" && "$COMMIT" != "${COMMIT_ATTENDU:0:12}"* && "${COMMIT_ATTENDU:0:12}" != "$COMMIT"* ]]; then arret "le code donné n'est pas celui attendu (commit $COMMIT)"; fi
# Le code doit être EXACTEMENT celui du commit : aucune modification locale dans le serveur ni les outils.
if git -C "$CODE" rev-parse --git-dir >/dev/null 2>&1 && [[ -n "$(git -C "$CODE" status --porcelain -- functions outils 2>/dev/null)" ]]; then arret "le code donné a des modifications locales (functions ou outils) : il n'est pas celui du commit"; fi

[[ -n "$RACINE" ]] || arret "donne --racine <dossier privé hors du dépôt>"
mkdir -p "$RACINE" 2>/dev/null || arret "dossier de travail impossible à créer"
RACINE="$(cd "$RACINE" && pwd -P)"
case "$RACINE/" in "$ICI"/*|"$CODE"/*) arret "--racine : jamais dans le dépôt (public)";; esac
VERROU="$RACINE/.verrou-lot"
if ! mkdir "$VERROU" 2>/dev/null; then
  autre="$(cat "$VERROU/pid" 2>/dev/null)"
  if [[ -n "$autre" ]] && kill -0 "$autre" 2>/dev/null; then VERROU=""; arret "un autre lot tourne déjà (processus $autre)"; fi
fi
printf '%s\n' "$$" > "$VERROU/pid"
if [[ -n "$EXCLUES" ]]; then [[ -f "$EXCLUES" ]] || arret "--exclues : fichier introuvable"; EXCLUES="$(cd "$(dirname "$EXCLUES")" && pwd -P)/$(basename "$EXCLUES")"; fi

W="$RACINE/$CIBLE/lot-$N"; [[ "$LISTE" == "oui" ]] && W="$RACINE/$CIBLE/liste"
mkdir -p "$W" || arret "dossier du lot impossible à créer"
JOURNAL="$W/journal.txt"
note ""; note "================ $(date '+%Y-%m-%d %H:%M:%S') — $CIBLE lot $N — $([[ $ECRIRE == oui ]] && printf 'POUR DE BON' || printf 'ESSAI') — code $COMMIT"

for o in gcloud node cloud-sql-proxy lsof; do command -v "$o" >/dev/null 2>&1 || arret "outil absent : $o"; done
voisins="$( { pgrep -x cloud-sql-proxy; pgrep -f '(node) ([^ ]*/)?(relire-par-code-lot|refaire-cadres-lot|relire-identite-lot|lot-fournisseur)\.mjs'; } 2>/dev/null | sort -u | wc -l | tr -d ' ')"
[[ "$voisins" == "0" ]] || arret "un autre lot, une installation ou un tunnel tourne déjà : réessaie quand il a fini"
QUI="$(gcloud config get-value account 2>/dev/null)"
[[ "$QUI" == *@* ]] || arret "aucun compte Google connecté (gcloud)"
CONNEXION="$(gcloud sql instances describe "$INSTANCE" --project="$PROJET" --format='value(connectionName)' 2>/dev/null)"
[[ -n "$CONNEXION" ]] || arret "instance de la base introuvable dans ce projet"
PORT=""
for p in $(seq 5590 5599); do lsof -nP -iTCP:"$p" -sTCP:LISTEN >/dev/null 2>&1 || { PORT=$p; break; }; done
[[ -n "$PORT" ]] || arret "aucun port libre entre 5590 et 5599"
cloud-sql-proxy "$CONNEXION" --port "$PORT" > "$W/tunnel.log" 2>&1 &
PROXY=$!
pret="non"
for _ in $(seq 1 40); do
  grep -q "ready for new connections" "$W/tunnel.log" 2>/dev/null && { pret="oui"; break; }
  kill -0 "$PROXY" 2>/dev/null || break
  sleep 0.5
done
[[ "$pret" == "oui" ]] || arret "le tunnel vers la base ne s'est pas ouvert"

COMMUN=(--projet "$PROJET" --espace "$ESPACE" --port "$PORT" --qui "$QUI" "${PORTEE[@]}" --lot "$N" --commit "$COMMIT")
[[ -n "$EXCLUES" ]] && COMMUN+=(--exclues "$EXCLUES")
# lancer <fichier de sortie> <arguments…> : le lanceur, journal complet dans le dossier privé ; à l'écran, seulement les lignes sans identifiant ; sa dernière ligne LOT_… devient la nôtre.
lancer() {
  local sortie="$1"; shift
  ( cd "$CODE" && node outils/base/lot-fournisseur.mjs "$@" ) > "$sortie" 2>&1
  local code=$?
  cat "$sortie" >> "$JOURNAL"
  grep -Ev '^[0-9a-f]{8}-[0-9a-f]{4}-|^LOT_|^\(node:|^\(Use `node' "$sortie" | sed 's/^/  /'
  local derniere; derniere="$(grep -E '^LOT_(OK|ARRET)' "$sortie" | tail -1)"
  if [[ "$derniere" == LOT_ARRET* ]]; then FINALE="$derniere"; exit 1; fi
  [[ $code -eq 0 && "$derniere" == LOT_OK* ]] || arret "le lanceur s'est arrêté sans dernière ligne (détail : $JOURNAL)"
  FINALE="$derniere"
}

# ------------------------------------------------------------------ liste seule (lecture seule)
if [[ "$LISTE" == "oui" ]]; then ETAPE=2; lancer "$W/sortie-liste.txt" "${COMMUN[@]}" --liste; exit 0; fi

# ------------------------------------------------------------------ ESSAI (jamais de sauvegarde ni d'écriture)
if [[ "$ECRIRE" == "non" ]]; then
  ETAPE=2
  lancer "$W/sortie-essai.txt" "${COMMUN[@]}" --rapport "$W/essai.json"
  exit 0
fi

# ------------------------------------------------------------------ ÉCRITURE : l'essai du même lot, la sauvegarde, puis le lanceur pour de bon
ETAPE=2
[[ -s "$W/essai.json" ]] || arret "fais d'abord l'essai de ce lot (sans --ecrire)"
ETAPE=3
DESC="avant lot $CIBLE $N $(date '+%Y%m%d-%H%M%S')"
gcloud sql backups create --instance="$INSTANCE" --project="$PROJET" --description="$DESC" > "$W/sauvegarde.log" 2>&1 || arret "la sauvegarde n'a pas pu se lancer"
SAUV=""
for _ in $(seq 1 60); do
  ligne="$(gcloud sql backups list --instance="$INSTANCE" --project="$PROJET" --limit=5 --format='value(id,status,description)' 2>/dev/null | grep -F "$DESC" | head -1)"
  etat="$(printf '%s' "$ligne" | awk '{print $2}')"
  [[ "$etat" == "SUCCESSFUL" ]] && { SAUV="$(printf '%s' "$ligne" | awk '{print $1}')"; break; }
  [[ "$etat" == "FAILED" ]] && arret "la sauvegarde a échoué"
  sleep 10
done
[[ -n "$SAUV" ]] || arret "la sauvegarde n'est pas terminée après 10 minutes"
note "sauvegarde $SAUV : SUCCESSFUL à $(date '+%H:%M:%S')"
printf '  sauvegarde de la base faite (%s)\n' "$(date '+%H:%M')"
ETAPE=4
lancer "$W/sortie-ecriture-$(date '+%Y%m%d-%H%M%S').txt" "${COMMUN[@]}" --rapport "$W/ecriture-$(date '+%Y%m%d-%H%M%S').json" --pour-de-bon --confirmer "$BASE" --essai "$W/essai.json"
exit 0
