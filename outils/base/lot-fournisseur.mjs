#!/usr/bin/env node
// C3 (22/12/2026) : UN LOT « relire par le code, puis refaire les cadres (niveau ajouter) » de 10 factures au plus d'UN fournisseur qui a sa règle de lecture.
// Ce script est MINCE : il lit les arguments, ouvre les connexions et écrit le rapport. La logique (découpe, jugement « recul » par contenu, ordre relire → cadres, arrêts, totaux,
// rapport) est dans functions/src/base/lot-fournisseur.js (testée) ; UNE facture : relireParCode (relecture-facture.js) et refaireCadresFacture (factures-reperes-refaire.js).
// GRATUIT : le code seul ; le client d'IA reste une porte fermée ; une réponse d'IA constatée arrête le lot. Rien de propre à un espace ici (dépôt public).
// Il est appelé par outils/base/lot-fournisseur.sh (tunnel, verrou, sauvegarde, dernière ligne) ; on peut aussi l'appeler seul, tunnel déjà ouvert.
//
// Utilisation :
//   node outils/base/lot-fournisseur.mjs --projet <projet Google> --espace <identifiant> --port <port du proxy> --qui <e-mail> --rapport <fichier HORS du dépôt> \
//        ( --regle <clé de la règle du code> | --fournisseur <uuid> ) [--lot N] [--exclues <fichier, un uuid par ligne>] [--environnement test]
//        [--pour-de-bon --confirmer <nom exact de la base> --essai <rapport de l'essai de CE lot>]
//   --commit <sha> : le commit de la copie du code (écrit dans le rapport). --liste : (avec --regle ou --fournisseur) le nombre de factures et de lots, rien d'autre.
// Sans --pour-de-bon : ESSAI (rien n'est écrit ni journalisé). L'écriture exige le rapport de l'essai du même lot : seules les factures PRÊTES à l'essai sont relues, et seulement si
// l'essai d'aujourd'hui redit la même chose sans recul ; les cadres se posent au niveau « ajouter » (aucun cadre existant ne bouge).
// Les factures SANS fournisseur rattaché ne sont jamais prises (elles relèvent du regroupement des fournisseurs) : le nombre est dit, rien n'est écrit pour elles.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { creerLecteurSecrets } from '../../functions/src/securite/secrets.js';
import { creerAccesFirestore } from '../../functions/src/coeur/donnees.js';
import { lireIdentiteAchats } from '../../functions/src/coeur/config.js';
import { identiteDestinataire } from '../../functions/partage/achats-identite.js';
import { creerAccesBase, creerLecteurConfiguration, creerStockageGcs } from '../../functions/src/base/porte-base.js';
import { nomsSecretsPorte } from '../../functions/src/securite/environnements.js';
import { COMPTES_BASE } from '../../functions/src/base/acces-appel.js';
import { creerOuvreurCloudSql } from '../../functions/src/base/cloudsql.js';
import { lireFacture } from '../../functions/src/base/lecture-factures/moteur.js';
import { REGLES_FOURNISSEURS } from '../../functions/src/base/lecture-factures/fournisseurs/index.js';
import { relireParCode, relectureCodeInstallee, SQL_141_INSTALLEE } from '../../functions/src/base/relecture-facture.js';
import { versionRegles } from '../../functions/src/base/version-regles-lecture.js';
import { avecIbansConnus } from '../../functions/src/base/ibans-regles-lecture.js';
import { refaireCadresFacture, nouveauLot, PAR_OU_DEMANDE } from '../../functions/src/base/factures-reperes-refaire.js';
import { ROBOT_RELECTURE_CODE, ROUTINE_RELECTURE_CODE, PAR_OU_LOT, lireIdsCode } from '../../functions/src/base/relecture-code-lot.js';
import { enchainerLot, lotNumero, lirePretes, texteRapportLot, resumeLot, TAILLE_LOT, SQL_FACTURES_DU_LOT, SQL_HORS_LOT, SQL_ECARTS_CARNETS } from '../../functions/src/base/lot-fournisseur.js';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const option = (nom) => { const i = args.indexOf(nom); return i >= 0 ? args[i + 1] : undefined; };
// Toute sortie anticipée finit par la DERNIÈRE ligne du lot (le script shell la recopie telle quelle).
const arret = (etape, message) => { console.log(`LOT_ARRET étape ${etape} : ${message}`); process.exit(2); };
// Une erreur non attrapée (base, réseau, stockage) : une dernière ligne propre, jamais une pile qui montrerait du contenu.
for (const evenement of ['uncaughtException', 'unhandledRejection']) {
  process.on(evenement, (e) => { console.log(`LOT_ARRET étape 2 : erreur inattendue (${String(e?.code ?? e?.name ?? 'inconnue').replace(/[^A-Za-z0-9_]/g, '_').slice(0, 40)})`); process.exit(1); });
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const projet = option('--projet'); const espaceArg = option('--espace'); const port = Number(option('--port'));
const qui = String(option('--qui') ?? '').trim().toLowerCase(); const fichierRapport = option('--rapport');
const cle = option('--regle'); const fournisseur = option('--fournisseur')?.toLowerCase(); const numero = Number(option('--lot') ?? 1);
const pourDeBon = args.includes('--pour-de-bon'); const confirmer = option('--confirmer'); const fichierEssai = option('--essai');
const commit = option('--commit') ?? 'inconnu'; const liste = args.includes('--liste'); const fichierExclues = option('--exclues'); const environnement = option('--environnement') ?? 'production';
if (!['production', 'test'].includes(environnement)) arret(1, '--environnement : production (par défaut) ou test');
if (!projet || !/^[a-z][a-z0-9-]{4,29}$/.test(projet)) arret(1, 'donne --projet <projet Google de l\'espace>');
if (!espaceArg || !/^[a-z0-9-]{3,40}$/.test(espaceArg)) arret(1, 'donne --espace <identifiant de l\'espace>');
if (!Number.isInteger(port) || port < 1024 || port > 65535) arret(1, 'donne --port <port du tunnel local>');
if (!COMPTES_BASE.includes(qui)) arret(1, '--qui : réservé à l\'administrateur de la base');
if ((cle === undefined) === (fournisseur === undefined)) arret(1, 'donne UNE portée : --regle <clé> ou --fournisseur <uuid>');
if (fournisseur !== undefined && !UUID.test(fournisseur)) arret(1, '--fournisseur : un identifiant (uuid)');
if (!Number.isInteger(numero) || numero < 1) arret(1, '--lot : un nombre (1, 2, 3…)');
if (!liste && !fichierRapport) arret(1, 'donne --rapport <fichier hors du dépôt>');
const rapportAbsolu = fichierRapport ? path.resolve(fichierRapport) : null;
if (rapportAbsolu && (rapportAbsolu === RACINE || rapportAbsolu.startsWith(`${RACINE}${path.sep}`))) arret(1, 'le rapport ne s\'écrit jamais dans le dépôt (public)');
if (pourDeBon && (!confirmer || !fichierEssai)) arret(1, '--pour-de-bon exige --confirmer <nom exact de la base> et --essai <rapport de l\'essai de ce lot>');
if (!pourDeBon && (confirmer || fichierEssai)) arret(1, '--confirmer et --essai ne servent qu\'avec --pour-de-bon');
let sirens = [];
if (cle !== undefined) {
  const regle = REGLES_FOURNISSEURS.find((r) => r.id === cle);
  if (!regle) arret(1, `aucune règle « ${String(cle).replace(/[^a-z0-9-]/g, '')} » dans ce code`);
  sirens = [...(regle.sirens ?? [])].map(String);
  if (!sirens.length) arret(1, 'cette règle n\'a pas de SIREN : donne --fournisseur <uuid>');
}
let exclues = new Set();
if (fichierExclues !== undefined) {
  const lus = lireIdsCode(fs.readFileSync(fichierExclues, 'utf8'));
  if (lus.erreur) arret(1, `--exclues : ${lus.erreur}`);
  exclues = new Set(lus.ids);
}
let pretes = null; let idsEssai = null; let deCote = new Map();
if (fichierEssai) {
  const e = lirePretes(fs.readFileSync(fichierEssai, 'utf8'));
  if (e.erreur) arret(1, e.erreur);
  ({ pretes, deCote } = e); idsEssai = e.ids;
}

const lireSecret = creerLecteurSecrets({ projet });
let config;
try { config = await creerLecteurConfiguration({ lireSecret, nomSecret: nomsSecretsPorte(environnement).porte })(); } catch { arret(1, 'configuration de la base illisible, rien n\'a été lu'); }
if (config.espace !== espaceArg) arret(1, 'cet espace n\'est pas celui de la configuration lue');
if (pourDeBon && confirmer !== config.base) arret(1, '--confirmer ne donne pas le nom exact de la base');
const ouvrirConnexion = creerOuvreurCloudSql({ connecteur: async () => class { async getOptions() { return { host: '127.0.0.1', port }; } close() {} } });
const acces = creerAccesBase({ ouvrirConnexion });
if (!(await relectureCodeInstallee(acces, config, ROUTINE_RELECTURE_CODE))) arret(1, 'la relecture par le code (migration 140) n\'est pas installée dans cette base');
// La migration 141 (une ligne touchée par une personne est gardée) : LUE dans la base, jamais déclarée à la main. Sans elle, une facture qui porte un geste reste gardée entière.
const avec141 = await acces.dansTransaction(config, ROUTINE_RELECTURE_CODE, true, async (cx) => (await cx.interroger(SQL_141_INSTALLEE)).rows[0]?.installee_141 === true).catch(() => false);

// La portée : les factures RATTACHÉES au fournisseur (ou aux fournisseurs qui portent les SIREN de la règle), dans un ordre stable.
const lues = await acces.dansTransaction(config, ROUTINE_RELECTURE_CODE, true, async (cx) => (await cx.interroger(SQL_FACTURES_DU_LOT, [fournisseur ?? null, sirens])).rows)
  .catch(() => arret(2, 'lecture des factures du fournisseur refusée par la base'));
const sansFournisseur = lues.filter((r) => r.rattachee !== true).length;
const tous = lues.filter((r) => r.rattachee === true).map((r) => String(r.id).toLowerCase());
const decoupe = lotNumero(tous.filter((x) => !exclues.has(x)), numero);
const lot = { regle: cle ?? 'fournisseur', numero, total: decoupe.total ?? 0 };
console.log(`Migration 141 (ligne touchée gardée) : ${avec141 ? 'installée' : 'absente'} ; factures rattachées : ${tous.length} (${exclues.size ? `${tous.filter((x) => exclues.has(x)).length} mise(s) de côté à la main, ` : ''}${Math.ceil(tous.filter((x) => !exclues.has(x)).length / TAILLE_LOT)} lot(s) de ${TAILLE_LOT}) ; sans fournisseur rattaché, non prises : ${sansFournisseur}.`);
if (liste) { console.log(`LOT_OK ${lot.regle} : ${tous.length} facture(s), ${Math.ceil(tous.length / TAILLE_LOT)} lot(s) (lecture seule, rien écrit)`); process.exit(0); }
if (decoupe.erreur === 'vide') { console.log(`LOT_OK ${lot.regle} : aucune facture rattachée, rien à faire`); process.exit(0); }
if (decoupe.erreur) arret(2, decoupe.erreur === 'lot_absent' ? `ce fournisseur n'a que ${decoupe.total} lot(s)` : 'numéro de lot invalide');
if (idsEssai && (idsEssai.length !== decoupe.ids.length || idsEssai.some((x) => !decoupe.ids.includes(x)))) arret(2, 'le lot a changé depuis l\'essai : refais l\'essai');

const donnees = creerAccesFirestore({ projectId: projet });
const stockage = creerStockageGcs();
let espace = null;
try { const { fiche, ancien } = await lireIdentiteAchats(donnees); const i = identiteDestinataire(fiche, ancien); espace = i ? { siren: i.siren ?? null, siret: i.siret ?? null, noms: [...(i.noms ?? []), ...(i.alias ?? [])] } : null; } catch { espace = null; }
// Comme la porte de l'écran (relecture-code-lot.js) : les IBAN connus dans la base, pour les fournisseurs reconnus par « IBAN et phrase » (un IBAN différent : la règle ne tranche pas).
console.log(`Identité de l'entreprise (Réglages › Identité légale) : ${espace?.siren ? 'lue' : 'absente : certaines règles poseront moins de cadres ou ne reconnaîtront pas le fournisseur'}.`);
espace = avecIbansConnus(espace, { acces, config, robot: ROBOT_RELECTURE_CODE });
const version = await versionRegles();
const lotRelecture = pourDeBon ? nouveauLot(PAR_OU_LOT) : null;
const lotCadres = pourDeBon ? nouveauLot(PAR_OU_DEMANDE.script) : null;
// Le compteur des lectures faites par une IA : le client donné à la lecture est une porte fermée qui lève toujours ; une lecture qui se dit « ia » veut dire qu'une IA a répondu
// (un vrai client branché par erreur) : le lot s'arrête.
let reponsesIa = 0;
const lireSansIa = (o) => lireFacture({ ...o, client: { completer: async () => { throw new Error('sans IA'); } } }).then((r) => {
  if (r && [r, ...(r.autres ?? [])].some((d) => d?.scan?.extraction?.lecture === 'ia')) reponsesIa += 1;
  return r;
});

console.log(`${pourDeBon ? 'POUR DE BON' : 'ESSAI (rien ne sera écrit)'} : lot ${numero}/${lot.total}, ${decoupe.ids.length} facture(s), version des règles ${version}.`);
const sortie = await enchainerLot({
  // --fournisseur <uuid> : une facture dont la lecture du jour ne reconnaît AUCUNE règle de fournisseur est mise de côté (ni relecture, ni cadre).
  ids: decoupe.ids, essai: !pourDeBon, pretes, deCote, exigerRegle: fournisseur !== undefined, appelsIa: () => reponsesIa, journal: (l) => console.log(l),
  releverHorsLot: async () => ({
    ...(await acces.dansTransaction(config, ROBOT_RELECTURE_CODE, true, async (cx) => (await cx.interroger(SQL_HORS_LOT, [decoupe.ids])).rows[0])),
    ...(await acces.dansTransaction(config, ROUTINE_RELECTURE_CODE, true, async (cx) => (await cx.interroger(SQL_ECARTS_CARNETS)).rows[0])),
  }),
  relire: (factureId, { essai }) => relireParCode({ lireFacture: lireSansIa, acces, robot: ROBOT_RELECTURE_CODE, routine: ROUTINE_RELECTURE_CODE, config, factureId, qui, parOu: PAR_OU_LOT,
    stockage, espace, versionRegles: version, ecrire: !essai, lot: essai ? null : lotRelecture, detail: essai }),
  refaire: (factureId, { niveau }) => refaireCadresFacture({ acces, config, stockage, factureId, niveau, qui, parOu: PAR_OU_DEMANDE.script, lot: niveau === 'essai' ? null : lotCadres }),
});
fs.writeFileSync(rapportAbsolu, texteRapportLot(sortie, { lot, versionRegles: version, commit }), { mode: 0o600 });
for (const l of resumeLot(sortie, lot)) console.log(l);
process.exit(sortie.arret === 'arret' ? 1 : 0);
