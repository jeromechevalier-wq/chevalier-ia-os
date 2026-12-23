#!/usr/bin/env node
// C3d (23/12/2026) : LANCER la relecture de scans déjà rangés avec la consigne de leur fournisseur (pas un robot : une reprise ponctuelle, lancée depuis le Mac, avec l'accord écrit du propriétaire).
// Ce script est MINCE : il lit les arguments, ouvre les connexions et écrit le rapport. Toute la logique (modes, plafond total, arrêts, essai d'abord, rapport) est dans
// functions/src/base/relecture-scan-lot.js (testée), la relecture d'UNE facture dans functions/src/base/relecture-facture.js. Rien de propre à un espace ni à un fournisseur ici (dépôt public).
//
// Prérequis : la migration 140 dans la base de l'espace ; un cloud-sql-proxy ouvert sur 127.0.0.1:<port> ; un compte Google (gcloud auth application-default) qui lit les secrets, Firestore et le
// stockage du projet de l'espace ; le dépôt local à jour (le lanceur tourne avec SON code). La clé de l'IA est celle de l'espace, lue dans Secret Manager, jamais affichée ni écrite.
//
// Utilisation, dans cet ordre :
//   node outils/base/relire-scans-lot.mjs --projet <projet Google> --espace <identifiant> --port <port> --ids <fichier, un uuid par ligne, 50 au plus> --qui <e-mail> --rapport <fichier HORS du dépôt>
//   1. COMPTER (sans option de plus) : gratuit, aucun appel, aucune écriture.
//   2. --essai : PAYANT ; rien d'écrit sur les factures (seules les lignes de coût). Chaque lecture est rangée dans le dossier <rapport>.lectures/ (données de facture : hors du dépôt, lisible par toi seul).
//   3. --pour-de-bon --confirmer <nom exact de la base> --apres-essai <rapport de l'essai> : GRATUIT ; écrit les lectures rangées par l'essai (la liste peut être plus courte). Les règles de lecture ou
//      la facture ont changé depuis, ou le dossier des lectures manque : refusée, il faut un nouvel essai.
// TOUS LES FOURNISSEURS (23/12/2026, accord écrit du propriétaire) : --tous-fournisseurs. Tout scan non rejeté, avec ou sans consigne de fournisseur ; jamais une facture touchée par une personne.
//   --ids devient facultatif : sans lui, les factures sont choisies dans la base (compter, essai) ou dans l'essai (pour de bon : seulement celles où il y a quelque chose à écrire).
//   1 000 par lancement ; plafond total de 5 € dans la base. --part 1/4 : un quart des factures (plusieurs lancements côte à côte, un rapport chacun).
//   --sauf <rapport d'essai> (répétable) : ne repaie pas les factures déjà lues par cet essai. --apres-essai est répétable (un essai fait en plusieurs parts).
//   À lancer AVANT les cadres (outils/base/cadres-scans-lot.mjs) : une facture dont les lignes portent un cadre n'est pas relue (sauf une facture de situation à qui il manque « déjà facturé » :
//   ses lignes et ses cadres restent, la ligne à retirer s'ajoute).
//   --bons-seulement (avec --tous-fournisseurs et --ids, à l'essai ET au pour de bon) : ne range que les BONS de livraison ; aucune ligne ni aucun cadre ne change, même sur une facture qui a des cadres.
// RÉEMPLOI (23/12/2026) : --essai --tous-fournisseurs --ids <fichier> --reprendre <rapport d'un essai PAYÉ> (répétable) : GRATUIT, aucune clé lue, aucun appel. Les lectures déjà payées repassent par
//   les règles d'aujourd'hui ; un nouveau rapport d'essai est écrit, que le pour de bon prend comme un autre. Seulement ce qui garde les lignes rangées : « déjà facturé », --bons-seulement, ou des
//   lignes complétées (quantité ou prix vide, prix avant remise, écotaxe déjà comprise). Jamais une ligne remplacée par une ancienne lecture.
// --plafond-eur <montant> : peut seulement BAISSER le plafond total de 2 € (essais et lancements précédents compris). --avec-acceptees : jamais sans un accord écrit du propriétaire.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { creerLecteurSecrets } from '../../functions/src/securite/secrets.js';
import { creerAccesFirestore } from '../../functions/src/coeur/donnees.js';
import { lireIdentiteAchats } from '../../functions/src/coeur/config.js';
import { identiteDestinataire } from '../../functions/partage/achats-identite.js';
import { creerAccesBase, creerLecteurConfiguration, creerStockageGcs } from '../../functions/src/base/porte-base.js';
import { creerOuvreurCloudSql } from '../../functions/src/base/cloudsql.js';
import { lireFacture, MODELE_LECTURE_FACTURES, MODELE_SECOURS_FACTURES } from '../../functions/src/base/lecture-factures/moteur.js';
import { creerClientIA } from '../../functions/src/base/lecture-factures/client-ia.js';
import { DELAIS_IA_ROUTINE, nomSecretLecture } from '../../functions/src/base/lecture-courrier.js';
import { relireParCode, relectureCodeInstallee, ROUTINE_PAR_DEFAUT } from '../../functions/src/base/relecture-facture.js';
import { versionRegles, VERSION_INCONNUE } from '../../functions/src/base/version-regles-lecture.js';
import { voieEcriture, nouveauLot } from '../../functions/src/base/factures-reperes-refaire.js';
import {
  relireScansLot, iaPourScan, modeDemande, empreintesEssai, essaiCouvreScans, texteRapportScans, lireIds, ROBOT_SCANS, SQL_DEPENSE_SCANS, SQL_MOYENNE_SCANS, COUT_INCONNU_EUR, LOT_SCANS_MAX,
  LOT_TOUS_MAX, SQL_SCANS_CANDIDATS, plafondMaxScans, partDe, dejaVuesEssai, aEcrireEssai, PHRASE_SANS_ESSAI_SCANS,
} from '../../functions/src/base/relecture-scan-lot.js';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const option = (nom) => { const i = args.indexOf(nom); return i >= 0 ? args[i + 1] ?? '' : undefined; };
const options = (nom) => args.flatMap((a, i) => (a === nom ? [args[i + 1] ?? ''] : []));
const arret = (message) => { console.error(message); process.exit(2); };

const projet = option('--projet'); const espaceArg = option('--espace'); const port = Number(option('--port'));
const fichierIds = option('--ids'); const qui = String(option('--qui') ?? '').trim().toLowerCase(); const fichierRapport = option('--rapport');
const confirmer = option('--confirmer'); const apresEssai = option('--apres-essai'); const plafondEur = option('--plafond-eur'); const avecAcceptees = args.includes('--avec-acceptees');
const tous = args.includes('--tous-fournisseurs'); const part = option('--part'); const sauf = options('--sauf'); const bonsSeulement = args.includes('--bons-seulement');
const reemploi = args.includes('--reprendre'); const source = reemploi ? '--reprendre' : '--apres-essai';
const { mode, erreur } = modeDemande({ tous, reprendre: option('--reprendre'), essai: args.includes('--essai'), pourDeBon: args.includes('--pour-de-bon'), confirmer, apresEssai, plafondEur });
if (erreur) arret(erreur);
if (!projet || !/^[a-z][a-z0-9-]{4,29}$/.test(projet)) arret('Donne --projet <projet Google de l\'espace>.');
if (!espaceArg) arret('Donne --espace <identifiant de l\'espace>.');
if (!Number.isInteger(port) || port < 1024 || port > 65535) arret('Donne --port <port du cloud-sql-proxy local>.');
if (!tous && (part !== undefined || sauf.length)) arret('--part et --sauf ne servent qu\'avec --tous-fournisseurs.');
if (tous && avecAcceptees) arret('--avec-acceptees ne sert pas avec --tous-fournisseurs : toutes les factures non rejetées en font partie.');
if (bonsSeulement && (!tous || !fichierIds)) arret('--bons-seulement demande --tous-fournisseurs et --ids <fichier>.');
if (reemploi && !fichierIds) arret('--reprendre demande --ids <fichier>.');
if (partDe([], part) === null) arret('--part : par exemple 1/4 (de 1/1 à 9/9).');
if (sauf.length && mode === 'pour_de_bon') arret('--sauf ne sert qu\'à compter ou à essayer.');
if (!fichierIds && !tous) arret('Donne --ids <fichier, un identifiant de facture par ligne>.');
try { voieEcriture(qui); } catch { arret('Donne --qui <e-mail de la personne qui lance> (il est rangé dans la fiche d\'enquête de chaque facture).'); }
if (!fichierRapport) arret('Donne --rapport <fichier hors du dépôt>.');
const rapportAbsolu = path.resolve(fichierRapport);
if (rapportAbsolu === RACINE || rapportAbsolu.startsWith(`${RACINE}${path.sep}`)) arret('Le rapport ne s\'écrit jamais dans le dépôt (public) : choisis un fichier ailleurs.');
if (fs.existsSync(rapportAbsolu)) arret('Ce fichier de rapport existe déjà : choisis un autre nom (un rapport d\'essai ne s\'écrase pas).');
const dossierLectures = (rapport) => `${path.resolve(rapport)}.lectures`;
if (mode === 'essai' && fs.existsSync(dossierLectures(rapportAbsolu))) arret('Le dossier des lectures de ce rapport existe déjà : choisis un autre nom de rapport.');
const reprend = mode === 'pour_de_bon' || reemploi;
const essais = reprend ? options(source).map((f) => fs.readFileSync(f, 'utf8')) : [];
if (essais.length > 1 && !tous) arret('--apres-essai : un seul rapport (plusieurs seulement avec --tous-fournisseurs).');
const empreintes = reprend ? new Map(essais.flatMap((t) => [...empreintesEssai(t)])) : null;
const lotMax = tous ? LOT_TOUS_MAX : LOT_SCANS_MAX;
const tropDe = (n) => arret(`${n} factures : ${lotMax} au plus par lancement. Rien n'a été lu.`);
let ids = null;   // null : à choisir dans la base, plus bas (tous les fournisseurs, sans --ids)
if (fichierIds) {
  const lus = lireIds(fs.readFileSync(fichierIds, 'utf8'));
  if (lus.erreur) arret(lus.erreur);
  ids = lus.ids;
} else if (mode === 'pour_de_bon') {
  ids = [...new Set(essais.flatMap(aEcrireEssai))].filter((id) => empreintes.has(id));
  if (!ids.length) arret('Aucune facture à écrire dans cet essai : rien n\'a été lu.');
}
const dejaVues = new Set(sauf.flatMap((f) => { const v = dejaVuesEssai(fs.readFileSync(f, 'utf8')); if (!v.length) arret(`--sauf : ${f} n'est pas un rapport d'essai, ou il est vide.`); return v; }));
const choisir = (liste) => partDe(liste, part).filter((id) => !dejaVues.has(id.toLowerCase()));
if (ids) { ids = choisir(ids); if (ids.length > lotMax) tropDe(ids.length); }
if (reprend && !essaiCouvreScans(empreintes, ids)) arret(PHRASE_SANS_ESSAI_SCANS);

const lireSecret = creerLecteurSecrets({ projet });
let config;
try { config = await creerLecteurConfiguration({ lireSecret })(); } catch { arret('Configuration de la base illisible : rien n\'a été lu.'); }
if (config.espace !== espaceArg) arret('Cet espace n\'est pas celui de la configuration lue : rien n\'a été lu.');
if (mode === 'pour_de_bon' && confirmer !== config.base) arret('--confirmer ne donne pas le nom exact de la base : rien n\'a été lu.');
const version = await versionRegles();
if (version === VERSION_INCONNUE) arret('Version des règles de lecture illisible : rien n\'a été lu.');
const ouvrirConnexion = creerOuvreurCloudSql({ connecteur: async () => class { async getOptions() { return { host: '127.0.0.1', port }; } close() {} } });
const acces = creerAccesBase({ ouvrirConnexion });
const donnees = creerAccesFirestore({ projectId: projet });
const stockage = creerStockageGcs();
const lot = mode === 'pour_de_bon' ? nouveauLot('lot') : null;
const unNombre = (sql, valeurs, colonne) => acces.dansTransaction(config, ROBOT_SCANS, true, async (cx) => (await cx.interroger(sql, valeurs)).rows[0]?.[colonne] ?? null);

if (!ids) {
  ids = choisir((await acces.dansTransaction(config, ROBOT_SCANS, true, async (cx) => (await cx.interroger(SQL_SCANS_CANDIDATS)).rows)).map((r) => r.id));
  if (ids.length > lotMax) tropDe(ids.length);
  console.log(`${ids.length} facture(s) candidate(s) choisie(s) dans la base.`);
}
// Les lectures de l'essai : une par facture. Un pour de bon après plusieurs essais prend celle de l'essai dont l'empreinte compte (le dernier donné, comme `empreintes`).
const rangerLecture = (id, lecture) => { const d = dossierLectures(rapportAbsolu); fs.mkdirSync(d, { recursive: true, mode: 0o700 }); fs.writeFileSync(path.join(d, `${id.toLowerCase()}.json`), JSON.stringify(lecture), { mode: 0o600, flag: 'wx' }); };
const lireLecture = (id) => {
  const i = essais.findLastIndex((t) => empreintesEssai(t).has(id.toLowerCase()));
  const f = i < 0 ? null : path.join(dossierLectures(options(source)[i]), `${id.toLowerCase()}.json`);
  if (!f || !fs.existsSync(f)) return null;
  try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; }
};
let commence = false;   // le premier jet refuse d'écraser un fichier ; les suivants complètent le même rapport
const ecrireRapport = (r) => { fs.writeFileSync(rapportAbsolu, texteRapportScans(r, { versionRegles: version }), { mode: 0o600, flag: commence ? 'w' : 'wx' }); commence = true; };

const rapport = await relireScansLot({
  ids, mode, empreintes, avecAcceptees, tous, reemploi, rangerLecture, lireLecture, auFil: ecrireRapport,
  plafondEur: plafondEur === undefined ? plafondMaxScans(tous) : Number(plafondEur),
  journal: (ligne) => console.log(ligne),
  installee: () => relectureCodeInstallee(acces, config, ROUTINE_PAR_DEFAUT),
  depense: () => unNombre(SQL_DEPENSE_SCANS, [COUT_INCONNU_EUR], 'total'),
  moyenne: () => unNombre(SQL_MOYENNE_SCANS, [], 'moyenne'),
  identiteEspace: async () => { const { fiche, ancien } = await lireIdentiteAchats(donnees); const i = identiteDestinataire(fiche, ancien); return i?.siren ? { siren: i.siren, siret: i.siret ?? null, noms: [...(i.noms ?? []), ...(i.alias ?? [])] } : null; },
  clientPour: async () => { const cle = String((await lireSecret(nomSecretLecture(config.espace))) ?? '').trim(); return cle ? creerClientIA({ cle }) : null; },
  relire: ({ factureId, client, identite, empreinteAttendue, lectureEssai }) => relireParCode({ lireFacture, acces, robot: ROBOT_SCANS, routine: ROUTINE_PAR_DEFAUT, config, factureId, qui, parOu: 'lot', stockage, espace: identite,
    versionRegles: version, ecrire: mode === 'pour_de_bon', lot,
    ia: iaPourScan({ mode, client, modele: MODELE_LECTURE_FACTURES, modeleSecours: MODELE_SECOURS_FACTURES, delais: DELAIS_IA_ROUTINE, avecAcceptees, tousFournisseurs: tous, bonsSeulement, reemploi, empreinteAttendue, lectureEssai }) }),
});
ecrireRapport(rapport);
console.log(`Rapport écrit : ${rapportAbsolu}`);
process.exit(['fin', 'vide'].includes(rapport.arret) ? 0 : 1);
