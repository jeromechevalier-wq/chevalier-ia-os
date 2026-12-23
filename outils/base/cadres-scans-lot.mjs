#!/usr/bin/env node
// Les CADRES JAUNES DES SCANS d'un espace, depuis le Mac (23/12/2026, accord écrit du propriétaire : toutes les factures non rejetées, scans compris, avec l'IA ; ajouts seulement).
// Script MINCE : arguments, connexions, rapport. Toute la logique est dans functions/src/base/cadres-scans-lot.js, testée. Rien de propre à un espace ici (dépôt public).
//
// Prérequis : comme refaire-cadres-lot.mjs (cloud-sql-proxy sur 127.0.0.1:<port>, compte Google de l'administrateur) ; la clé d'IA de l'espace est lue dans son coffre, jamais affichée.
// ORDRE : relire les lignes D'ABORD (relire-scans-lot.mjs --tous-fournisseurs), les cadres ENSUITE : une ligne qui porte un cadre n'est plus relue.
//
//   node outils/base/cadres-scans-lot.mjs --projet <projet Google> --espace <identifiant> --port <port> --qui <e-mail> --rapport <fichier NEUF hors du dépôt> [--environnement test]
//        [--ids <fichier, un uuid par ligne>] [--part 1/4] [--sauf <ancien rapport>]… [--lignes-seulement]
//     (rien de plus)                  COMPTER : gratuit, rien d'écrit ; combien de scans à faire, combien d'appels au plus.
//     --essai --plafond-eur <€> [--nombre 10]     ESSAI PAYANT : les coûts sont rangés, aucun cadre ; les places sont dans le rapport.
//     --pour-de-bon --confirmer <nom exact de la base> --apres-essai <rapport>… --plafond-eur <€>     range l'essai sans le repayer, puis paie et range le reste.
//     --effacer-essai [--pour-de-bon --confirmer <base>]     retire les cadres d'un ancien essai fait à l'écran (« Surligner les anciennes factures ») ; sans --pour-de-bon, annonce seulement.
// Reprendre un essai arrêté : relancer --essai avec --sauf <rapport arrêté> et un nouveau rapport, puis donner les DEUX à --apres-essai. Un essai de cette commande ne pose aucun cadre : rien à effacer.
// Les PDF à texte : refaire-cadres-lot.mjs --tout-l-espace (le code seul, gratuit).
// --plafond-eur : la dépense d'IA TOTALE des cadres dans la base (avant ce lancement compris), 10 au plus. C'est le vrai frein. --appels : appels de CE lancement (1 000 par défaut).
// --part 1/4 … 4/4 : quatre lancements côte à côte, sans facture commune, un rapport chacun. --sauf : ne repaie pas ce qu'un ancien rapport a déjà fait lire à l'IA.
// --lignes-seulement : seuls les cadres des lignes du tableau (ni numéro, ni date, ni totaux, ni bon, ni chantier) ; à donner à l'essai et au pour de bon.
// Un fichier que l'IA a déjà lu (ici ou à la réception, cadres-scans-reception.js) ressert sans être repayé. RATTRAPER une facture dont l'appel a échoué à la réception : cette commande, avec --ids.
// Défaire un pour de bon : refaire-cadres-lot.mjs --defaire <son rapport>.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { creerLecteurSecrets } from '../../functions/src/securite/secrets.js';
import { nomPourNommer } from '../../functions/src/securite/nom-espace.js';
import { nomsSecretsPorte } from '../../functions/src/securite/environnements.js';
import { creerAccesBase, creerLecteurConfiguration, creerStockageGcs } from '../../functions/src/base/porte-base.js';
import { COMPTES_BASE } from '../../functions/src/base/acces-appel.js';
import { creerOuvreurCloudSql } from '../../functions/src/base/cloudsql.js';
import { creerClientIA } from '../../functions/src/base/lecture-factures/client-ia.js';
import { DELAI_RANGEES_SCAN_MS } from '../../functions/src/base/lecture-factures/ocr.js';
import { MOTIF_ECO } from '../../functions/src/base/lecture-factures/eco-contribution.js';
import { nomSecretLecture } from '../../functions/src/base/lecture-courrier.js';
import { creerMarquesAppels } from '../../functions/src/base/cadres-scans-marques.js';
import { ROBOT_REFAIRE, nouveauLot, PAR_OU_DEMANDE } from '../../functions/src/base/factures-reperes-refaire.js';
import { partDe } from '../../functions/src/base/relecture-scan-lot.js';
import { raisonPasPret, encadrerScan, encadrerScansLot, effacerEssaiEcran, lireEssaiCadres, dejaPayees, SQL_A_ENCADRER, SQL_DEPENSE_CADRES, COUT_PRUDENT_EUR, PLAFOND_CADRES_MAX_EUR, APPELS_DEFAUT, ESSAI_NOMBRE, LOT_CADRES_MAX } from '../../functions/src/base/cadres-scans-lot.js';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const options = (nom) => args.flatMap((a, i) => (a === nom ? [args[i + 1] ?? ''] : []));
const option = (nom) => options(nom)[0];
const arret = (message) => { console.error(message); process.exit(2); };

const projet = option('--projet'); const espaceArg = option('--espace'); const port = Number(option('--port')); const environnement = option('--environnement') ?? 'production';
const qui = String(option('--qui') ?? '').trim().toLowerCase(); const fichierRapport = option('--rapport'); const part = option('--part'); const confirmer = option('--confirmer');
if (args.includes('--essai') && args.includes('--pour-de-bon')) arret('--essai et --pour-de-bon ne vont pas ensemble.');
const mode = args.includes('--pour-de-bon') ? 'pour_de_bon' : args.includes('--essai') ? 'essai' : 'compter';
const effacer = args.includes('--effacer-essai'); const lignesSeulement = args.includes('--lignes-seulement');
if (effacer && (args.includes('--essai') || ['--ids', '--part', '--sauf', '--apres-essai', '--plafond-eur', '--lignes-seulement'].some((o) => args.includes(o)))) arret('--effacer-essai ne va qu\'avec --pour-de-bon --confirmer <base>.');
const plafondEur = Number(option('--plafond-eur')); const appelsMax = option('--appels') === undefined ? APPELS_DEFAUT : Number(option('--appels'));
const nombre = option('--nombre') === undefined ? ESSAI_NOMBRE : Number(option('--nombre'));
if (!['production', 'test'].includes(environnement)) arret('--environnement : production (par défaut) ou test.');
if (!projet || !/^[a-z][a-z0-9-]{4,29}$/.test(projet)) arret('Donne --projet <projet Google de l\'espace>.');
if (!espaceArg) arret('Donne --espace <identifiant de l\'espace>.');
if (!Number.isInteger(port) || port < 1024 || port > 65535) arret('Donne --port <port du cloud-sql-proxy local>.');
if (!COMPTES_BASE.includes(qui)) arret('--qui : réservé à l\'administrateur (un compte administrateur de la base) : rien n\'a été lu.');
if (!fichierRapport) arret('Donne --rapport <fichier hors du dépôt>.');
const rapportAbsolu = path.resolve(fichierRapport);
if (rapportAbsolu === RACINE || rapportAbsolu.startsWith(`${RACINE}${path.sep}`)) arret('Le rapport ne s\'écrit jamais dans le dépôt (public) : choisis un fichier ailleurs.');
if (fs.existsSync(rapportAbsolu)) arret('Ce fichier de rapport existe déjà : choisis un autre nom.');
if (partDe([], part) === null) arret('--part : par exemple 1/4 (de 1/1 à 9/9).');
if (!effacer && mode !== 'compter' && !(plafondEur > 0 && plafondEur <= PLAFOND_CADRES_MAX_EUR)) arret(`Donne --plafond-eur <montant>, ${PLAFOND_CADRES_MAX_EUR} € au plus par espace.`);
if (!(Number.isInteger(appelsMax) && appelsMax > 0)) arret('--appels : un nombre entier, par exemple 500.');
if (!(Number.isInteger(nombre) && nombre > 0)) arret('--nombre : un nombre de scans, par exemple 10.');
if (mode === 'pour_de_bon' && !confirmer) arret('--pour-de-bon exige --confirmer <nom exact de la base>.');
if (!effacer && mode === 'pour_de_bon' && !option('--apres-essai')) arret('--pour-de-bon exige --apres-essai <rapport de l\'essai>.');
if (mode !== 'pour_de_bon' && (confirmer || option('--apres-essai'))) arret('--confirmer et --apres-essai ne servent qu\'avec --pour-de-bon.');
const essais = new Map();
for (const f of options('--apres-essai')) { const e = lireEssaiCadres(fs.readFileSync(f, 'utf8')); if (e.erreur) arret(e.erreur); for (const [k, v] of e.essais) essais.set(k, v); }
const sauf = new Set();
for (const f of options('--sauf')) { const v = dejaPayees(fs.readFileSync(f, 'utf8')); if (!v) arret(`--sauf : ${f} n'est pas un rapport des cadres des scans.`); for (const id of v) sauf.add(id); }
let ids = null;
if (option('--ids') !== undefined) {
  ids = [...new Set(fs.readFileSync(option('--ids'), 'utf8').split(/\r?\n/).map((l) => l.trim().toLowerCase()).filter(Boolean))];
  if (ids.some((x) => !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(x))) arret('--ids : un identifiant de facture par ligne. Rien n\'a été lu.');
}

const lireSecret = creerLecteurSecrets({ projet });
let config;
try { config = await creerLecteurConfiguration({ lireSecret, nomSecret: nomsSecretsPorte(environnement).porte })(); } catch { arret('Configuration de la base illisible : rien n\'a été lu.'); }
if (config.espace !== espaceArg) arret('Cet espace n\'est pas celui de la configuration lue : rien n\'a été lu.');
if (mode === 'pour_de_bon' && confirmer !== config.base) arret('--confirmer ne donne pas le nom exact de la base : rien n\'a été lu.');
const acces = creerAccesBase({ ouvrirConnexion: creerOuvreurCloudSql({ connecteur: async () => class { async getOptions() { return { host: '127.0.0.1', port }; } close() {} } }) });
const stockage = creerStockageGcs();
const lire = (travail) => acces.dansTransaction(config, ROBOT_REFAIRE, true, travail);

const pasPret = await raisonPasPret({ acces, config });
if (pasPret) arret(`${pasPret} Rien n'a été lancé.`);
const lot = mode === 'pour_de_bon' ? nouveauLot(PAR_OU_DEMANDE.script) : null;
let commence = false;
const ecrireRapport = (r) => { fs.writeFileSync(rapportAbsolu, `${JSON.stringify(r, null, 1)}\n`, { mode: 0o600, flag: commence ? 'w' : 'wx' }); commence = true; };
if (effacer) {
  const r = await effacerEssaiEcran({ acces, config, ecrire: mode === 'pour_de_bon', qui, lot: lot ?? nouveauLot(PAR_OU_DEMANDE.script), journal: (l) => console.log(l), auFil: ecrireRapport });
  console.log(`${mode === 'pour_de_bon' ? 'Effacé' : 'À effacer (rien n\'est écrit)'} : ${r.totaux.cadres} cadre(s) sur ${r.totaux.effacees} facture(s) ; ${r.totaux.laissees} laissée(s) telles quelles. Rapport : ${rapportAbsolu}`);
  process.exit(0);
}
const aFaire = (await lire(async (cx) => (await cx.interroger(SQL_A_ENCADRER, [MOTIF_ECO])).rows)).map((x) => x.id);
// Les factures de l'essai sont gardées même citées par --sauf : elles ne se repaient pas.
ids = partDe(ids ?? aFaire, part).filter((id) => essais.has(id) || !sauf.has(id));
if (ids.length > LOT_CADRES_MAX) arret(`${ids.length} factures : ${LOT_CADRES_MAX} au plus par lancement. Rien n'a été lancé.`);
let client = null;
if (mode !== 'compter') {
  let cle = '';
  try { cle = String((await lireSecret(nomSecretLecture(config.espace))) ?? '').trim(); } catch { cle = ''; }
  if (!cle) arret('La clé d\'IA de cet espace n\'est pas réglée : rien n\'a été lancé.');
  client = creerClientIA({ cle, delaiMs: DELAI_RANGEES_SCAN_MS });
}
console.log(`Cadres des scans (${environnement}), ${mode}${lignesSeulement ? ', LIGNES seulement' : ''} : ${ids.length} facture(s) avec au moins une ligne sans cadre.${lot ? ` Lot : ${lot}` : ''}`);
const rapport = await encadrerScansLot({ ids, mode, plafondEur, appelsMax, essais, lot, journal: (l) => console.log(l), auFil: ecrireRapport, scansMax: mode === 'essai' && option('--ids') === undefined ? nombre : Infinity,   // un PDF à texte ne compte pas : il ne coûte rien
 
  depense: () => lire(async (cx) => (await cx.interroger(SQL_DEPENSE_CADRES, [COUT_PRUDENT_EUR])).rows[0]?.total),
  encadrer: ({ factureId, permis, essai }) => encadrerScan({ acces, config, stockage, factureId, mode, qui, lot, client, permis, essai, lignesSeulement, marques: creerMarquesAppels({ stockage, bucket: config.bucket }), reprendrePerdus: true, source: `${nomPourNommer(String(config.espace)) ?? config.espace} - achats` }) });
const t = rapport.totaux;
console.log(`Vues ${t.factures_vues}, pas vues ${t.non_vues}, appels ${t.appels}, cadres ${t.cadres}, lignes sans cadre ${t.lignes_sans_cadre_avant} -> ${t.lignes_sans_cadre} ; ${Object.entries(t.par_mot).map(([k, v]) => `${k} ${v}`).join(', ')}.`);
if (rapport.estimation) console.log(`Au plus ${rapport.estimation.appels_au_plus} appel(s), environ ${rapport.estimation.cout_eur_au_plus} € au plus.`);
console.log(`Dépense d'IA des cadres dans la base : ${t.depense_espace_eur === null ? 'illisible' : `${Math.round(t.depense_espace_eur * 100) / 100} €`}. Arrêt : ${rapport.arret}. Rapport : ${rapportAbsolu}`);
process.exit(['fin', 'vide', 'nombre'].includes(rapport.arret) ? 0 : 1);
