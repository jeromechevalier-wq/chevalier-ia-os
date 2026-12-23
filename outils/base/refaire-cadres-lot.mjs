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
//        [--pour-de-bon --confirmer <nom exact de la base> [--accepter-deplaces [--accepter-perdus] --essai <rapport de l'essai>]] [--environnement test]
//   node outils/base/refaire-cadres-lot.mjs … --defaire <rapport d'un lancement écrit> [--pour-de-bon --confirmer <nom exact de la base>]
// --environnement test : la base d'ESSAI de l'espace (secret de la porte de test) ; par défaut, la production.
// Sans --pour-de-bon : ESSAI (rien n'est écrit ; le rapport sert d'essai pour --accepter-…). L'essai montre, pour chaque facture qui a des déplacés ou des perdus, le cadre d'avant et
// le cadre proposé, ligne par ligne (terminal et rapport : `detail`, avec son `empreinte`, que l'écriture doit retrouver).
// --defaire : remet les cadres comme avant un lot (ses identifiants sont dans son rapport). EN VRAI, sur chaque facture du lot : archive TOUS les cadres actifs de la facture, puis
//   repose ceux d'avant le lot (copies, nouveaux identifiants) : voir --help. Essai par défaut (il annonce les mêmes nombres que l'écriture) ; --pour-de-bon --confirmer <base> pour écrire.
//   Une facture touchée depuis le lot n'est pas défaite (« deja_change », « facture_changee »).
// --help : l'aide, en clair (ce que fait chaque niveau, et ce que fait « défaire » pour chacun).
// Le journal de chaque facture écrite (refaire ET défaire) : qui = l'e-mail de --qui, lance_par = le même, demandee_par_ou = « script », le lot.
// Le rapport s'écrit AU FIL DE L'EAU (après chaque page, et à l'arrêt, même sur une erreur) ; il porte le LOT (identifiant de ce lancement, aussi dans le journal de chaque facture).
// --pour-de-bon : niveau « ajouter » : seuls les cadres GAGNÉS sont posés, aucun cadre existant ne bouge.
// --accepter-deplaces : niveau « deplacer » (gagnés + déplacés) ; --accepter-perdus (exige --accepter-deplaces) : niveau « tout » (les perdus sont archivés).
//   Tous deux exigent --essai : une facture absente de l'essai, ou dont les nombres ne sont plus ceux de l'essai, n'est pas écrite (« pas_dans_l_essai », « essai_perime »).
// Le terminal et le rapport : identifiants, mots d'état, nombres ; jamais un numéro, un nom, un libellé ni un montant. Le rapport finit par les TOTAUX.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { creerLecteurSecrets } from '../../functions/src/securite/secrets.js';
import { creerAccesBase, creerLecteurConfiguration, creerStockageGcs } from '../../functions/src/base/porte-base.js';
import { nomsSecretsPorte } from '../../functions/src/securite/environnements.js';
import { COMPTES_BASE } from '../../functions/src/base/acces-appel.js';
import { creerOuvreurCloudSql } from '../../functions/src/base/cloudsql.js';
import { SQL_MOTEUR } from '../../functions/src/base/factures-reperes-rattrapage.js';
import { facturesReperesInstalles } from '../../functions/src/base/factures-reperes.js';
import { refaireCadresFacture, defaireCadresFacture, nouveauLot, PAR_OU_DEMANDE, MESSAGES_REFAIRE } from '../../functions/src/base/factures-reperes-refaire.js';
import { lirePortee, choisirPage, refaireLot, totauxVides, texteRapport, lireRapportEssai, lireRapportLot, lireSuite, ligneDefaire, IDS_REFAIRE_MAX } from '../../functions/src/base/factures-reperes-refaire-lot.js';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);

/** L'aide (--help), en français simple : ce que fait chaque niveau, et ce que fait « défaire » pour chacun (22/12/2026 : l'aide ne le disait pas). */
export const AIDE = `Refaire les cadres jaunes des factures (le code seul, aucune IA, gratuit).

Utilisation :
  node outils/base/refaire-cadres-lot.mjs --projet <projet Google> --espace <identifiant> --port <port du proxy> --qui <e-mail> --rapport <fichier hors du dépôt>
       ( --ids <fichier> | --fournisseur <uuid> | --tout-l-espace ) [--limite N] [--lignes-seulement]
       [--pour-de-bon --confirmer <nom exact de la base> [--accepter-deplaces [--accepter-perdus] --essai <rapport de l'essai>]] [--environnement test]
  node outils/base/refaire-cadres-lot.mjs ... --defaire <rapport d'un lancement écrit> [--pour-de-bon --confirmer <nom exact de la base>]

Les niveaux :
  essai (sans --pour-de-bon) : rien n'est écrit ; le rapport dit, facture par facture, les cadres gagnés, identiques, déplacés et perdus.
  ajouter (--pour-de-bon) : pose seulement les cadres GAGNÉS ; aucun cadre existant ne bouge.
  deplacer (--accepter-deplaces) : pose les gagnés et remplace les cadres déplacés (l'ancien est archivé). Exige --essai.
  tout (--accepter-perdus) : refait la liste entière (tous les cadres de la facture sont archivés puis reposés, les perdus restent archivés). Exige --essai.

--lignes-seulement : seuls les cadres des LIGNES du tableau sont comparés et posés (ni numéro, ni date, ni totaux, ni bon, ni chantier).
  À donner à l'essai ET au lancement. Refusé avec --accepter-perdus, qui refait tous les cadres.
Un numéro de facture corrigé : c'est le numéro corrigé qui est cherché dans le PDF ; introuvable, aucun cadre du numéro.

Défaire un lot (--defaire <rapport du lot>), ce qui se passe VRAIMENT sur chaque facture du lot :
  La base ARCHIVE TOUS les cadres actifs de la facture, puis REPOSE ceux d'avant le lot. Les cadres reposés sont des COPIES (mêmes places,
  NOUVEAUX identifiants) ; rien n'est supprimé, l'historique garde tout.
  - lot « ajouter » : tous les cadres de la facture sont archivés ; tous sont reposés sauf ceux que le lot a posés.
  - lot « deplacer » : tous archivés ; reposés : ceux que le lot n'a pas touchés, et les anciens cadres que le lot avait remplacés.
  - lot « tout » : tous archivés ; reposés : les cadres d'avant le lot (y compris les perdus que le lot avait archivés).
  Un cadre dont la ligne a été remplacée depuis ne se repose pas (compté « sans ligne »).
  L'essai du défaire (sans --pour-de-bon) annonce les mêmes nombres que l'écriture : archivés (tous), reposés, dont posés par le lot,
  dont archivés par le lot, recréés à l'identique. Une facture changée depuis le lot n'est pas défaite (« deja_change », « facture_changee »).

Le journal de chaque facture écrite (refaire et défaire) : qui = l'e-mail donné par --qui, par où = « script », et le lot.
`;
if (args.includes('--help') || args.includes('-h')) { console.log(AIDE); process.exit(0); }
const option = (nom) => { const i = args.indexOf(nom); return i >= 0 ? args[i + 1] : undefined; };
const arret = (message) => { console.error(message); process.exit(2); };

const projet = option('--projet'); const espaceArg = option('--espace'); const port = Number(option('--port'));
const qui = String(option('--qui') ?? '').trim().toLowerCase(); const fichierRapport = option('--rapport');
const pourDeBon = args.includes('--pour-de-bon'); const confirmer = option('--confirmer');
const deplacer = args.includes('--accepter-deplaces'); const perdus = args.includes('--accepter-perdus'); const fichierEssai = option('--essai');
const limite = option('--limite') === undefined ? Infinity : Number(option('--limite'));
const environnement = option('--environnement') ?? 'production'; const fichierLot = option('--defaire');
if (!['production', 'test'].includes(environnement)) arret('--environnement : production (par défaut) ou test (la base d\'essai de l\'espace).');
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
if (fichierLot !== undefined && (deplacer || perdus || fichierEssai || option('--limite') !== undefined)) arret('--defaire ne se combine qu\'avec --pour-de-bon --confirmer <base>.');
if ((deplacer || perdus) && !fichierEssai) arret('--accepter-deplaces et --accepter-perdus exigent --essai <rapport de l\'essai>.');
if (!(deplacer || perdus) && fichierEssai) arret('--essai ne sert qu\'avec --accepter-deplaces.');
const lignesSeulement = args.includes('--lignes-seulement');
if (lignesSeulement && (perdus || fichierLot !== undefined)) arret('--lignes-seulement ne va ni avec --accepter-perdus (il refait tous les cadres), ni avec --defaire.');
const niveau = !pourDeBon ? 'essai' : perdus ? 'tout' : deplacer ? 'deplacer' : 'ajouter';

// La portée : une seule.
const portees = [option('--ids') !== undefined, option('--fournisseur') !== undefined, args.includes('--tout-l-espace'), fichierLot !== undefined].filter(Boolean).length;
if (portees !== 1) arret('Donne UNE portée : --ids <fichier> | --fournisseur <uuid> | --tout-l-espace (ou --defaire <rapport d\'un lot>).');
let demande;
let aDefaire = null;
if (fichierLot !== undefined) {
  const d = lireRapportLot(fs.readFileSync(fichierLot, 'utf8'));
  if (d.erreur) arret(d.erreur);
  aDefaire = d;
} else if (option('--ids') !== undefined) {
  const lignes = fs.readFileSync(option('--ids'), 'utf8').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lignes.length > IDS_REFAIRE_MAX) arret(`${lignes.length} identifiants : ${IDS_REFAIRE_MAX} au plus par fichier.`);
  demande = { ids: lignes };
} else if (option('--fournisseur') !== undefined) demande = { fournisseur_id: option('--fournisseur') };
else demande = { tout_l_espace: true };
const p = aDefaire ? { portee: { genre: 'lot' } } : lirePortee(demande);
if (p.erreur) arret(`Portée invalide (${p.erreur}) : rien n'a été lu.`);

// La personne qui lance : un administrateur de la base seulement (comme la porte et l'assistant), contrôlé AVANT toute connexion.
if (!COMPTES_BASE.includes(qui)) arret('--qui : réservé à l\'administrateur (un compte administrateur de la base) : rien n\'a été lu.');

let attendus = null;
if (fichierEssai) {
  const e = lireRapportEssai(fs.readFileSync(fichierEssai, 'utf8'));
  if (e.erreur) arret(e.erreur);
  attendus = e.attendus;
}

const lireSecret = creerLecteurSecrets({ projet });
let config;
try { config = await creerLecteurConfiguration({ lireSecret, nomSecret: nomsSecretsPorte(environnement).porte })(); } catch { arret('Configuration de la base illisible : rien n\'a été lu.'); }
if (config.espace !== espaceArg) arret('Cet espace n\'est pas celui de la configuration lue : rien n\'a été lu.');
if (pourDeBon && confirmer !== config.base) arret('--confirmer ne donne pas le nom exact de la base : rien n\'a été lu.');
// Le connecteur Cloud SQL est remplacé par le proxy local : même pool, mêmes types, mêmes réglages de transaction que le service.
const ouvrirConnexion = creerOuvreurCloudSql({ connecteur: async () => class { async getOptions() { return { host: '127.0.0.1', port }; } close() {} } });
const acces = creerAccesBase({ ouvrirConnexion });
const stockage = creerStockageGcs();
const lecteur = { voie: 'navigateur', utilisateur: qui };   // la sélection seulement, en lecture seule
const lot = nouveauLot(PAR_OU_DEMANDE.script);
const totaux = totauxVides();
const lignes = [];
let fin = 'en_cours'; let reprendre = null; let codeErreur = null;
const ecrireRapport = () => fs.writeFileSync(rapportAbsolu, texteRapport({
  quoi: aDefaire ? 'cadres remis comme avant un lot' : 'cadres refaits', essai: aDefaire ? !pourDeBon : niveau === 'essai', niveau: aDefaire ? 'defaire' : niveau, lignes_seulement: lignesSeulement, portee: p.portee, lot,
  ...(aDefaire ? { lot_defait: aDefaire.lot } : {}), lignes, totaux, arret: fin, reprendre_a: reprendre, code: codeErreur }), { mode: 0o600 });

console.log(`Refaire les cadres (${environnement}) : ${aDefaire ? `DÉFAIRE le lot ${aDefaire.lot} (${aDefaire.factures.length} facture(s)), ${pourDeBon ? 'POUR DE BON' : 'ESSAI (rien n\'est écrit)'}`
  : niveau === 'essai' ? 'ESSAI (rien n\'est écrit)' : `POUR DE BON, niveau « ${niveau} »`}${lignesSeulement ? ', LIGNES seulement' : ''}, portée « ${p.portee.genre} ». Lot : ${lot}`);
try {
  ecrireRapport();
  if (aDefaire) {
    // Défaire : une facture après l'autre, dans l'ordre du rapport ; arrêt à la première erreur inattendue.
    for (const f of aDefaire.factures) {
      let r;
      try {
        r = await defaireCadresFacture({ acces, config, factureId: f.facture_id, poses: f.poses, archivesIds: f.archives_ids, ecrire: pourDeBon, qui, parOu: PAR_OU_DEMANDE.script, lot, lotDefait: aDefaire.lot });
      } catch (e) { codeErreur = String(e?.code ?? e?.name ?? 'inconnue').replace(/[^A-Za-z0-9_]/g, '_').slice(0, 40); reprendre = f.facture_id; fin = 'erreur'; break; }
      lignes.push({ facture_id: f.facture_id, ...r });
      totaux.factures_vues += 1;
      if (r.lecture === 'defaite') totaux.ecrites += 1; else if (r.lecture === 'essai_defaire') totaux.a_ecrire += 1; else if (r.lecture === 'rien_a_faire') totaux.rien_a_faire += 1; else totaux.refusees += 1;
      totaux.notes += Number(r.notes) || 0; totaux.archives += Number(r.archives) || 0;
      console.log(ligneDefaire(f.facture_id, r));
      ecrireRapport();
    }
    if (fin === 'en_cours') fin = 'fin';
  } else {
    let suite = null; let vues = 0;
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
          return refaireCadresFacture({ acces, config, stockage, factureId, niveau, attendu: attendus ? attendus.get(factureId) : null, qui, parOu: PAR_OU_DEMANDE.script, lot, lignesSeulement });
        },
      });
      if (motLot) { console.log(MESSAGES_REFAIRE[motLot]); fin = motLot; break; }
      lignes.push(...r.lignes);
      for (const k of Object.keys(totaux)) totaux[k] += r.totaux[k];
      vues += r.lignes.length;
      ecrireRapport();   // au fil de l'eau : après chaque page
      if (r.arret === 'vide') { if (!lignes.length) console.log(MESSAGES_REFAIRE.vide); fin = lignes.length ? 'fin' : 'vide'; break; }
      if (r.arret === 'erreur') { fin = 'erreur'; reprendre = r.reprendre_a; codeErreur = r.code ?? null; break; }
      suite = r.suite;
      if (!suite) { fin = 'fin'; break; }
      if (Number.isFinite(limite) && vues >= limite) { fin = 'limite'; break; }
    }
  }
} catch (e) {
  fin = 'erreur';
  codeErreur = String(e?.code ?? e?.name ?? 'inconnue').replace(/[^A-Za-z0-9_]/g, '_').slice(0, 40);
  console.error(`Erreur inattendue (${codeErreur}) : le lancement s'arrête.`);
} finally {
  ecrireRapport();   // toujours, même sur une erreur : ce qui a été fait reste écrit
}
const t = totaux;
console.log(`Totaux : ${t.factures_vues} facture(s) vue(s), ${t.ecrites} écrite(s), ${t.a_ecrire} à écrire (essai), ${t.sans_pdf_lisible} sans PDF lisible, ${t.refusees} refusée(s), `
  + `${t.non_traitees} non traitée(s), ${t.erreurs} erreur(s) ; `
  + `cadres avant ${t.cadres_avant}, gagnés ${t.gagnes}, déplacés ${t.deplaces_meme_rangee} (même rangée) + ${t.deplaces_autre_rangee} (autre rangée), perdus ${t.perdus}, après ${t.cadres_apres} ; `
  + `dates et totaux gagnés ${t.champs_gagnes ?? 0}, numéros à vérifier ${t.numeros_a_verifier ?? 0}.`);
console.log(`Arrêt : ${fin}${reprendre ? ` (reprendre à ${reprendre})` : ''}. Lot : ${lot}. Rapport écrit : ${rapportAbsolu}`);
process.exit(['fin', 'vide', 'limite'].includes(fin) ? 0 : 1);
