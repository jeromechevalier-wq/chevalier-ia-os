#!/usr/bin/env node
// Trésorerie, PR 10 : le PROGRAMME DE LECTURE du classeur du client. Il lit le classeur Excel (.xlsx) avec un plan de lecture, fabrique deux fichiers : le LOT de reprise (lignes propres,
// que l'écran Réglages > Trésorerie > « Reprise du classeur » fait vérifier puis reprendre) et la LISTE À RELIRE (un fichier tableur : tout ce qui n'a pas été repris, avec la raison).
// Il ne parle à aucune base ni à aucun réseau, n'écrit que les deux fichiers de sortie, et REFUSE de les écrire dans le dépôt (ils contiennent des noms et des montants : dépôt public).
// Rejouable : le même classeur donne le même lot (même empreinte) ; la base ne reprend jamais deux fois la même ligne. Le jour J : relancer avec le classeur à jour.
//
// Utilisation : node scripts/tresorerie-reprise.js --classeur <classeur.xlsx> --plan <plan.json> --sortie <dossier hors dépôt> [--attendu-a-payer 1234,56] [--attendu-a-recevoir 789,00] [--aujourdhui AAAA-MM-JJ]
// Le plan de lecture (JSON, jamais dans le dépôt) : voir functions/src/base/tresorerie-reprise.js (validerPlan) et le brief 10 du dossier de la spec.
import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync, chmodSync } from 'node:fs';
import { resolve, join, relative, isAbsolute, dirname, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { lireClasseurReprise, preparerReprise, validerPlan, listeARelireEnCsv, euroSaisiEnCentimes, enEuros, identifiantReprise, validerLot, LotInvalide, ErreurReprise } from '../functions/src/base/tresorerie-reprise.js';

const RACINE = resolve(fileURLToPath(new URL('..', import.meta.url)));
const OCTETS_MAX = 40 * 1024 * 1024;        // le CLASSEUR lu (le programme tourne sur l'ordinateur)
const OCTETS_LOT_MAX = 6 * 1024 * 1024;     // le LOT produit : la même limite que l'écran qui le choisit (js/modules/tresorerie/logique-reprise.js, OCTETS_FICHIER_MAX), sous les 10 Mo de la porte

export function lireArguments(argv) {
  const a = {};
  const noms = { '--classeur': 'classeur', '--plan': 'plan', '--sortie': 'sortie', '--attendu-a-payer': 'aPayer', '--attendu-a-recevoir': 'aRecevoir', '--aujourdhui': 'aujourdhui' };
  for (let i = 0; i < argv.length; i += 2) {
    const cle = noms[argv[i]];
    if (!cle || typeof argv[i + 1] !== 'string' || argv[i + 1].startsWith('--')) throw new ErreurReprise('arguments', `Argument inconnu ou sans valeur : ${String(argv[i]).slice(0, 40)}`);
    a[cle] = argv[i + 1];
  }
  for (const obligatoire of ['classeur', 'plan', 'sortie']) if (!a[obligatoire]) throw new ErreurReprise('arguments', `Il manque --${obligatoire === 'classeur' ? 'classeur' : obligatoire}.`);
  if ((a.aPayer === undefined) !== (a.aRecevoir === undefined)) throw new ErreurReprise('arguments', 'Donne les DEUX totaux attendus (--attendu-a-payer et --attendu-a-recevoir), ou aucun.');
  return a;
}

/** Vrai si `chemin` est dans le dépôt, ou dans n'importe quel dossier suivi par git (la sortie contient des noms et des montants : jamais dans un dépôt, public ou non). */
export function dansLeDepot(chemin) {
  const r = relative(RACINE, resolve(chemin));
  if (r === '' || (!r.startsWith('..') && !isAbsolute(r))) return true;
  let dossier = resolve(chemin);
  while (!existsSync(dossier) && dirname(dossier) !== dossier) dossier = dirname(dossier);
  const g = spawnSync('git', ['-C', dossier, 'rev-parse', '--is-inside-work-tree'], { encoding: 'utf8' });
  return g.status === 0 && g.stdout.trim() === 'true';
}

export function aujourdhuiParis(maintenant = new Date()) {
  return new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(maintenant);
}

export function executer(argv, { maintenant = new Date(), ecrire = writeFileSync } = {}) {
  const a = lireArguments(argv);
  if (dansLeDepot(a.sortie)) throw new ErreurReprise('sortie_dans_le_depot', 'La sortie doit être HORS du dépôt (elle contient des noms et des montants).');
  for (const f of [a.classeur, a.plan]) if (!existsSync(f) || !statSync(f).isFile()) throw new ErreurReprise('fichier_absent', `Fichier introuvable : ${f.split(sep).at(-1)}`);
  if (statSync(a.classeur).size > OCTETS_MAX) throw new ErreurReprise('classeur_trop_gros', 'Ce classeur pèse plus de 40 Mo : je ne le lis pas.');
  let plan;
  try { plan = JSON.parse(readFileSync(a.plan, 'utf8')); } catch { throw new ErreurReprise('plan_invalide', 'Le plan de lecture n’est pas un fichier JSON valide.'); }
  validerPlan(plan);
  let attendu = null;
  if (a.aPayer !== undefined) {
    const p = euroSaisiEnCentimes(a.aPayer); const r = euroSaisiEnCentimes(a.aRecevoir);
    if (p === null || r === null) throw new ErreurReprise('arguments', 'Un total attendu n’est pas un montant (exemple : 1234,56).');
    attendu = { a_payer: p, a_recevoir: r };
  }
  const aujourdhui = a.aujourdhui ?? aujourdhuiParis(maintenant);
  const lu = lireClasseurReprise(readFileSync(a.classeur), plan);
  const { lot, aRelire, rapport } = preparerReprise(lu, plan, { aujourdhui, attendu });
  // Le lot est RELU comme le fera le serveur : un lot que la porte refuserait n'est pas écrit, et la raison est dite (jamais un échec muet à l'écran).
  try { validerLot(lot); } catch (e) { if (e instanceof LotInvalide) throw new ErreurReprise('lot_invalide', `Le lot n’est pas repris : ${e.raison}`); throw e; }
  const contenuLot = `${JSON.stringify(lot)}\n`;
  if (Buffer.byteLength(contenuLot) > OCTETS_LOT_MAX) throw new ErreurReprise('lot_trop_gros', 'Le lot dépasse 6 Mo : l’écran ne l’acceptera pas. Reprends en deux fois (annee_debut du plan).');
  const dossier = resolve(a.sortie);
  mkdirSync(dossier, { recursive: true });
  const fichierLot = join(dossier, 'reprise-lot.json');
  const fichierListe = join(dossier, 'a-relire.csv');
  ecrire(fichierLot, contenuLot, { mode: 0o600 });
  ecrire(fichierListe, listeARelireEnCsv(aRelire), { mode: 0o600 });
  for (const f of [fichierLot, fichierListe]) { try { if (existsSync(f)) chmodSync(f, 0o600); } catch { /* le mode n'est qu'une précaution de plus */ } }   // `mode` ne joue pas sur un fichier qui existait déjà
  return { lot, aRelire, rapport, fichierLot, fichierListe };
}

/** Le résumé affiché : des nombres seulement (jamais un nom de société ni un numéro de facture). */
export function resume({ lot, aRelire, rapport, fichierLot, fichierListe }) {
  const p = rapport.preuve;
  const lignes = [
    `Lignes reprises : ${lot.totaux.nb} (dont ${lot.totaux.nb_payees} déjà payées).`,
    `À payer : ${enEuros(lot.totaux.a_payer)} € · À recevoir : ${enEuros(lot.totaux.a_recevoir)} € · Délégation : ${enEuros(lot.totaux.delegation)} €.`,
    `À relire : ${aRelire.length} ligne(s) (${aRelire.filter((x) => x.gravite === 'a_completer').length} à compléter, ${aRelire.filter((x) => x.gravite === 'a_verifier').length} à vérifier).`,
  ];
  if (p.statut === 'non_comparee') lignes.push('Preuve : aucun total attendu donné, rien n’a été comparé (--attendu-a-payer et --attendu-a-recevoir).');
  else if (p.statut === 'ok') lignes.push('Preuve : le total non payé repris est celui du classeur, à l’euro près.');
  else if (p.statut === 'ecart') lignes.push(`Preuve : ÉCART (à payer ${enEuros(p.ecarts.a_payer)} €, à recevoir ${enEuros(p.ecarts.a_recevoir)} €). Ne reprends pas avant de l’avoir compris.`);
  else lignes.push(`Preuve INCOMPLÈTE : ${p.laisse_de_cote.nb} ligne(s) non payée(s) restent à compléter dans la liste à relire.`);
  lignes.push(`Reprise nommée ${identifiantReprise(lot.empreinte)}. L’écran dira combien de lignes seront réellement nouvelles et la phrase à recopier.`, `Lot : ${fichierLot}`, `Liste à relire : ${fichierListe}`);
  return lignes.join('\n');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    console.log(resume(executer(process.argv.slice(2))));
  } catch (e) {
    console.error(e instanceof ErreurReprise ? e.message : 'La lecture du classeur a échoué.');
    process.exit(1);
  }
}
