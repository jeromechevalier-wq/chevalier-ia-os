#!/usr/bin/env node
// Avant toute mise en ligne chez un client (code ou migration) : le passage ENTIER des tests de la base est-il vert pour ce commit ?
//   node scripts/base-complete-verte.mjs [<commit>]     (sans commit : HEAD) ; sortie 0 = oui, 1 = non ou impossible à savoir.
// Une PR ne joue qu'une sélection de ces tests (outils/base/choisir-tests.js) : ce contrôle ne regarde donc QUE les passages entiers joués sur main
// (workflow « Base » : push et lancement à la main ; « Tests de nuit » : son job « Nuit base / Base »). Il compte pour ce commit si outils/base/ y est
// identique (fichiers .md à part), et c'est le DERNIER passage terminé qui décide : une nuit rouge après un push vert bloque.
// Pas de passage : https://github.com/<dépôt>/actions/workflows/base.yml > « Run workflow » sur main (environ 6 minutes).
// Lecture seule, par gh (déjà connecté sur le Mac, jeton du workflow sur GitHub). Aucun secret.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// passages : [{ fini, resultat, commit, lien }] pour les commits où outils/base/ est identique. Fonction pure, testée hors réseau.
export function verdict(passages) {
  const finis = passages.filter((p) => p.fini && p.resultat && !['cancelled', 'skipped'].includes(p.resultat)).sort((a, b) => (a.fini < b.fini ? 1 : -1));
  if (finis.length === 0) return { ok: false, message: 'Aucun passage ENTIER des tests de la base trouvé pour cet état de outils/base/.' };
  const d = finis[0];
  if (d.resultat !== 'success') return { ok: false, message: `Le dernier passage ENTIER des tests de la base est ROUGE (${d.fini}) : ${d.lien}` };
  return { ok: true, message: `Passage ENTIER des tests de la base vert (${d.fini}, commit ${d.commit.slice(0, 9)}) : ${d.lien}` };
}

function main() {
  const lancer = (outil, args) => execFileSync(outil, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const commit = lancer('git', ['rev-parse', '--verify', `${process.argv[2] || 'HEAD'}^{commit}`]);
  const depot = process.env.GITHUB_REPOSITORY || lancer('gh', ['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner']);
  const api = (chemin) => JSON.parse(lancer('gh', ['api', `repos/${depot}/${chemin}`]));
  const connus = new Map();
  const memeBase = (sha) => {
    if (!connus.has(sha)) {
      let pareil = false;
      try { pareil = lancer('git', ['diff', '--name-only', sha, commit, '--', 'outils/base', ':(exclude,glob)outils/base/**/*.md']) === ''; } catch { /* commit absent d'ici : ne compte pas */ }
      connus.set(sha, pareil);
    }
    return connus.get(sha);
  };
  const passages = [];
  for (const r of api('actions/workflows/base.yml/runs?branch=main&status=completed&per_page=100').workflow_runs) {
    if (['push', 'workflow_dispatch'].includes(r.event) && memeBase(r.head_sha)) passages.push({ fini: r.updated_at, resultat: r.conclusion, commit: r.head_sha, lien: r.html_url });
  }
  for (const r of api('actions/workflows/tests-nuit.yml/runs?branch=main&status=completed&per_page=20').workflow_runs) {
    if (!memeBase(r.head_sha)) continue;
    const job = api(`actions/runs/${r.id}/jobs?per_page=100`).jobs.find((j) => j.name === 'Nuit base / Base');
    if (job) passages.push({ fini: job.completed_at, resultat: job.conclusion, commit: r.head_sha, lien: r.html_url });
  }
  const v = verdict(passages);
  console.log(v.message);
  if (!v.ok) console.log(`Mise en ligne REFUSÉE. Lancer (ou relancer) le passage entier : https://github.com/${depot}/actions/workflows/base.yml, « Run workflow » sur main ; attendre le vert.`);
  return v.ok ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try { process.exitCode = main(); } catch (e) { console.error(`Impossible de vérifier les tests de la base : ${e.stderr || e.message}`); process.exitCode = 1; }
}
