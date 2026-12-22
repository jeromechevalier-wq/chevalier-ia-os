#!/usr/bin/env node
// B6a (22/12/2026) : LANCER « refaire les cadres » sur une liste, un fournisseur entier ou l'espace entier, depuis le Mac (pas un robot : une reprise lancée par la session principale,
// avec l'accord du propriétaire). Ce script est MINCE : il lit les arguments, ouvre les connexions et écrit le rapport. Toute la logique est dans
// functions/src/base/factures-reperes-refaire-lot.js (portée, ordre, pages, arrêts, totaux, rapport) et functions/src/base/factures-reperes-refaire.js (UNE facture), testés.
// Rien de propre à un espace n'est écrit ici (dépôt public) : tout vient des arguments. GRATUIT : le code seul, aucune IA, aucune clé d'IA lue.
//
// Prérequis : la migration 127 installée dans la base de l'espace (et 133, 134) ; un cloud-sql-proxy ouvert sur 127.0.0.1:<port> vers l'instance de l'espace ; un compte Google
// (gcloud auth application-default) qui lit le secret de la porte et le stockage du projet de l'espace.
// Connexions : la configuration de la porte (Secret Manager), l'hôte remplacé par 127.0.0.1:<port>. La sélection des factures se lit sous la voie de l'écran au nom de --qui (lecture seule) ;
// chaque facture se lit et s'écrit sous la voie de la lecture des factures (`robot_lecture`), avec --qui et « par où » = script dans le journal métier de la facture.
//
// Utilisation :
//   node outils/base/refaire-cadres-lot.mjs --projet <projet Google> --espace <identifiant> --port <port du proxy> --qui <e-mail> --rapport <fichier HORS du dépôt> \
//        ( --ids <fichier, un uuid par ligne> | --fournisseur <uuid> | --tout-l-espace ) [--limite N]
//        [--pour-de-bon --confirmer <nom exact de la base> [--accepter-deplaces [--accepter-perdus] --essai <rapport de l'essai>]]
// Sans --pour-de-bon : ESSAI (rien n'est écrit ; le rapport sert d'essai pour --accepter-…).
// --pour-de-bon : niveau « ajouter » : seuls les cadres GAGNÉS sont posés, aucun cadre existant ne bouge.
// --accepter-deplaces : niveau « deplacer » (gagnés + déplacés) ; --accepter-perdus (exige --accepter-deplaces) : niveau « tout » (les perdus sont archivés).
//   Tous deux exigent --essai : une facture absente de l'essai, ou dont les nombres ne sont plus ceux de l'essai, n'est pas écrite (« pas_dans_l_essai », « essai_perime »).
// Le terminal et le rapport : identifiants, mots d'état, nombres ; jamais un numéro, un nom, un libellé ni un montant. Le rapport finit par les TOTAUX.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { creerLecteurSecrets } from '../../functions/src/securite/secrets.js';
import { creerAccesBase, creerLecteurConfiguration, creerStockageGcs } from '../../functions/src/base/porte-base.js';
import { creerOuvreurCloudSql } from '../../functions/src/base/cloudsql.js';
import { SQL_MOTEUR } from '../../functions/src/base/factures-reperes-rattrapage.js';
import { facturesReperesInstalles } from '../../functions/src/base/factures-reperes.js';
import { refaireCadresFacture, PAR_OU_DEMANDE, MESSAGES_REFAIRE } from '../../functions/src/base/factures-reperes-refaire.js';
import { lirePortee, choisirPage, refaireLot, totauxVides, texteRapport, lireRapportEssai, lireSuite, IDS_REFAIRE_MAX } from '../../functions/src/base/factures-reperes-refaire-lot.js';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const option = (nom) => { const i = args.indexOf(nom); return i >= 0 ? args[i + 1] : undefined; };
const arret = (message) => { console.error(message); process.exit(2); };

const projet = option('--projet'); const espaceArg = option('--espace'); const port = Number(option('--port'));
const qui = String(option('--qui') ?? '').trim().toLowerCase(); const fichierRapport = option('--rapport');
const pourDeBon = args.includes('--pour-de-bon'); const confirmer = option('--confirmer');
const deplacer = args.includes('--accepter-deplaces'); const perdus = args.includes('--accepter-perdus'); const fichierEssai = option('--essai');
const limite = option('--limite') === undefined ? Infinity : Number(option('--limite'));
if (!projet || !/^[a-z][a-z0-9-]{4,29}$/.test(projet)) arret('Donne --projet <projet Google de l\'espace>.');
if (!espaceArg) arret('Donne --espace <identifiant de l\'espace>.');
if (!Number.isInteger(port) || port < 1024 || port > 65535) arret('Donne --port <port du cloud-sql-proxy local>.');
if (!qui.includes('@')) arret('Donne --qui <e-mail de la personne qui lance> (il est rangé dans le journal de chaque facture écrite).');
if (!fichierRapport) arret('Donne --rapport <fichier hors du dépôt>.');
const rapportAbsolu = path.resolve(fichierRapport);
if (rapportAbsolu === RACINE || rapportAbsolu.startsWith(`${RACINE}${path.sep}`)) arret('Le rapport ne s\'écrit jamais dans le dépôt (public) : choisis un fichier ailleurs.');
if (!(limite > 0)) arret('--limite : un nombre de factures, par exemple 50.');
if (pourDeBon && !confirmer) arret('--pour-de-bon exige --confirmer <nom exact de la base>.');
if (!pourDeBon && (confirmer || deplacer || perdus)) arret('--confirmer, --accepter-deplaces et --accepter-perdus ne servent qu\'avec --pour-de-bon.');
if (perdus && !deplacer) arret('--accepter-perdus exige --accepter-deplaces.');
if ((deplacer || perdus) && !fichierEssai) arret('--accepter-deplaces et --accepter-perdus exigent --essai <rapport de l\'essai>.');
if (!(deplacer || perdus) && fichierEssai) arret('--essai ne sert qu\'avec --accepter-deplaces.');
const niveau = !pourDeBon ? 'essai' : perdus ? 'tout' : deplacer ? 'deplacer' : 'ajouter';

// La portée : une seule.
const portees = [option('--ids') !== undefined, option('--fournisseur') !== undefined, args.includes('--tout-l-espace')].filter(Boolean).length;
if (portees !== 1) arret('Donne UNE portée : --ids <fichier> | --fournisseur <uuid> | --tout-l-espace.');
let demande;
if (option('--ids') !== undefined) {
  const lignes = fs.readFileSync(option('--ids'), 'utf8').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lignes.length > IDS_REFAIRE_MAX) arret(`${lignes.length} identifiants : ${IDS_REFAIRE_MAX} au plus par fichier.`);
  demande = { ids: lignes };
} else if (option('--fournisseur') !== undefined) demande = { fournisseur_id: option('--fournisseur') };
else demande = { tout_l_espace: true };
const p = lirePortee(demande);
if (p.erreur) arret(`Portée invalide (${p.erreur}) : rien n'a été lu.`);

let attendus = null;
if (fichierEssai) {
  const e = lireRapportEssai(fs.readFileSync(fichierEssai, 'utf8'));
  if (e.erreur) arret(e.erreur);
  attendus = e.attendus;
}

const lireSecret = creerLecteurSecrets({ projet });
let config;
try { config = await creerLecteurConfiguration({ lireSecret })(); } catch { arret('Configuration de la base illisible : rien n\'a été lu.'); }
if (config.espace !== espaceArg) arret('Cet espace n\'est pas celui de la configuration lue : rien n\'a été lu.');
if (pourDeBon && confirmer !== config.base) arret('--confirmer ne donne pas le nom exact de la base : rien n\'a été lu.');
// Le connecteur Cloud SQL est remplacé par le proxy local : même pool, mêmes types, mêmes réglages de transaction que le service.
const ouvrirConnexion = creerOuvreurCloudSql({ connecteur: async () => class { async getOptions() { return { host: '127.0.0.1', port }; } close() {} } });
const acces = creerAccesBase({ ouvrirConnexion });
const stockage = creerStockageGcs();
const lecteur = { voie: 'navigateur', utilisateur: qui };   // la sélection seulement, en lecture seule
const lot = `script:${new Date().toISOString()}`;

console.log(`Refaire les cadres : ${niveau === 'essai' ? 'ESSAI (rien n\'est écrit)' : `POUR DE BON, niveau « ${niveau} »`}, portée « ${p.portee.genre} ».`);
const totaux = totauxVides();
const lignes = [];
let suite = null; let fin = 'fin'; let reprendre = null; let vues = 0;
for (;;) {
  const sd = lireSuite(suite).suite;
  let motLot = null;
  const r = await refaireLot({
    suiteDepart: suite,
    journal: (l) => console.log(l),
    choisir: async () => acces.dansTransaction(config, lecteur, true, async (cx) => {
      if ((await cx.interroger(SQL_MOTEUR)).rows[0]?.moteur !== 'notre_code') { motLot = 'moteur_n8n'; return { ids: [], suite: null, reste: 0 }; }
      if (!(await facturesReperesInstalles(cx))) { motLot = 'table_absente'; return { ids: [], suite: null, reste: 0 }; }
      const page = await choisirPage(cx, p.portee, sd);
      const place = Number.isFinite(limite) ? Math.max(0, limite - vues) : page.ids.length;
      return place >= page.ids.length ? page : { ids: page.ids.slice(0, place), cles: page.cles.slice(0, place), suite: page.cles[place - 1] ?? null, reste: page.reste + page.ids.length - place };
    }),
    faire: async (factureId) => {
      if (attendus && !attendus.has(factureId)) return { lecture: 'pas_dans_l_essai' };
      return refaireCadresFacture({ acces, config, stockage, factureId, niveau, attendu: attendus ? attendus.get(factureId) : null, qui, parOu: PAR_OU_DEMANDE.script, lot });
    },
  });
  if (motLot) { console.log(MESSAGES_REFAIRE[motLot]); fin = motLot; break; }
  lignes.push(...r.lignes);
  for (const k of Object.keys(totaux)) totaux[k] += r.totaux[k];
  vues += r.lignes.length;
  if (r.arret === 'vide') { if (!lignes.length) console.log(MESSAGES_REFAIRE.vide); fin = lignes.length ? 'fin' : 'vide'; break; }
  if (r.arret === 'erreur') { fin = 'erreur'; reprendre = r.reprendre_a; break; }
  suite = r.suite;
  if (!suite) break;
  if (Number.isFinite(limite) && vues >= limite) { fin = 'limite'; break; }
}
fs.writeFileSync(rapportAbsolu, texteRapport({ essai: niveau === 'essai', niveau, portee: p.portee, lignes, totaux, arret: fin, reprendre_a: reprendre }), { mode: 0o600 });
const t = totaux;
console.log(`Totaux : ${t.factures_vues} facture(s) vue(s), ${t.ecrites} écrite(s), ${t.a_ecrire} à écrire (essai), ${t.sans_pdf_lisible} sans PDF lisible, ${t.refusees} refusée(s), ${t.erreurs} erreur(s) ; `
  + `cadres avant ${t.cadres_avant}, gagnés ${t.gagnes}, déplacés ${t.deplaces_meme_rangee} (même rangée) + ${t.deplaces_autre_rangee} (autre rangée), perdus ${t.perdus}, après ${t.cadres_apres}.`);
console.log(`Arrêt : ${fin}${reprendre ? ` (reprendre à ${reprendre})` : ''}. Rapport écrit : ${rapportAbsolu}`);
process.exit(['fin', 'vide', 'limite'].includes(fin) ? 0 : 1);
