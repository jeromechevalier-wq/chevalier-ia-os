#!/usr/bin/env node
// AD1b (22/12/2026) : LANCER la relecture « dépôt seulement » d'une liste de factures déjà lues (pas un robot : une reprise ponctuelle, lancée depuis le Mac par Claude, avec l'accord du
// propriétaire). Elle AJOUTE la seule clé `depot` à l'analyse de chaque facture ; tout le reste (nom, SIRET, SIREN, lignes, montants) est recopié tel quel.
// Ce script est MINCE : il lit les arguments, ouvre les connexions et écrit le rapport. Toute la logique (ordre, plafond, arrêts, rapport, essai d'abord) est dans
// functions/src/base/relecture-depot-lot.js (testée), la relecture d'UNE facture dans functions/src/base/relecture-depot.js. Rien de propre à un espace ici (dépôt public).
//
// Prérequis : la MIGRATION de la relecture du dépôt (branche « relecture:depot » du cadenas des scans, repère relecture_depot() ; PAS ENCORE ÉCRITE, voir la PR AD1b) installée dans la base
// de l'espace ; un cloud-sql-proxy ouvert sur 127.0.0.1:<port> ; un compte Google (gcloud auth application-default) qui lit les secrets et le stockage du projet de l'espace.
// Connexions : la configuration de la porte (secret, comme le service de lecture), l'hôte remplacé par 127.0.0.1:<port> ; rôle `robot_lecture` ; la clé OpenRouter DE L'ESPACE lue dans
// Secret Manager (jamais affichée ni écrite) ; sans clé, seules les factures relues par le code avancent (les autres : refus « cle_absente », rien de payé).
//
// Utilisation :
//   1. ESSAI (toujours d'abord ; aucune écriture de métier ; les appels à l'IA sont payés et comptés dans le plafond) :
//      node outils/base/relire-depot-lot.mjs --projet <projet Google> --espace <identifiant> --port <port> --ids <fichier, un uuid par ligne> --qui <e-mail> --rapport <fichier HORS du dépôt>
//   2. POUR DE BON, sur EXACTEMENT les mêmes factures que l'essai :
//      ... --pour-de-bon --confirmer <nom exact de la base> --apres-essai <rapport de l'essai>
// Plafonds : 300 factures et 1 € par lancement (--plafond-eur peut seulement baisser). Le terminal ne montre que des ids, des résultats et des raisons ; le rapport a en plus le coût de chaque facture.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { creerLecteurSecrets } from '../../functions/src/securite/secrets.js';
import { creerAccesBase, creerLecteurConfiguration, creerStockageGcs } from '../../functions/src/base/porte-base.js';
import { creerOuvreurCloudSql } from '../../functions/src/base/cloudsql.js';
import { lireFacture, MODELE_LECTURE_FACTURES, MODELE_SECOURS_FACTURES } from '../../functions/src/base/lecture-factures/moteur.js';
import { creerClientIA } from '../../functions/src/base/lecture-factures/client-ia.js';
import { DELAIS_IA_ROUTINE, nomSecretLecture } from '../../functions/src/base/lecture-courrier.js';
import { relireDepot, ROBOT_DEPOT } from '../../functions/src/base/relecture-depot.js';
import { relireDepotLot, lireIds, texteRapportDepot, essaiCouvre, SQL_DEPENSE_DEPOT, COUT_INCONNU_EUR, PLAFOND_DEPOT_EUR, LOT_DEPOT_MAX, PHRASE_SANS_ESSAI } from '../../functions/src/base/relecture-depot-lot.js';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const option = (nom) => { const i = args.indexOf(nom); return i >= 0 ? args[i + 1] : undefined; };
const arret = (message) => { console.error(message); process.exit(2); };
const horsDepot = (f) => { const a = path.resolve(f); return a !== RACINE && !a.startsWith(`${RACINE}${path.sep}`); };

const projet = option('--projet'); const espaceArg = option('--espace'); const port = Number(option('--port'));
const fichierIds = option('--ids'); const qui = String(option('--qui') ?? '').trim().toLowerCase(); const fichierRapport = option('--rapport');
const plafond = option('--plafond-eur') === undefined ? PLAFOND_DEPOT_EUR : Number(option('--plafond-eur'));
const pourDeBon = args.includes('--pour-de-bon'); const confirmer = option('--confirmer'); const apresEssai = option('--apres-essai');
if (!projet || !/^[a-z][a-z0-9-]{4,29}$/.test(projet)) arret('Donne --projet <projet Google de l\'espace>.');
if (!espaceArg) arret('Donne --espace <identifiant de l\'espace>.');
if (!Number.isInteger(port) || port < 1024 || port > 65535) arret('Donne --port <port du cloud-sql-proxy local>.');
if (!fichierIds) arret('Donne --ids <fichier, un identifiant de facture par ligne>.');
if (!qui.includes('@')) arret('Donne --qui <e-mail de la personne qui lance> (il est rangé dans le journal de chaque facture écrite).');
if (!fichierRapport) arret('Donne --rapport <fichier hors du dépôt>.');
if (!horsDepot(fichierRapport)) arret('Le rapport ne s\'écrit jamais dans le dépôt (public) : choisis un fichier ailleurs.');
if (!(plafond > 0 && plafond <= PLAFOND_DEPOT_EUR)) arret(`--plafond-eur : un montant entre 0 et ${PLAFOND_DEPOT_EUR} €.`);
if (pourDeBon && (!confirmer || !apresEssai)) arret('--pour-de-bon exige --confirmer <nom exact de la base> et --apres-essai <rapport de l\'essai>.');
if (!pourDeBon && (confirmer || apresEssai)) arret('--confirmer et --apres-essai ne servent qu\'avec --pour-de-bon.');
const lus = lireIds(fs.readFileSync(fichierIds, 'utf8'));
if (lus.erreur) arret(lus.erreur);
if (lus.ids.length > LOT_DEPOT_MAX) arret(`${LOT_DEPOT_MAX} factures au plus par lancement.`);
if (pourDeBon && !essaiCouvre(fs.readFileSync(apresEssai, 'utf8'), lus.ids)) arret(PHRASE_SANS_ESSAI);

const lireSecret = creerLecteurSecrets({ projet });
let config;
try { config = await creerLecteurConfiguration({ lireSecret })(); } catch { arret('Configuration de la base illisible : rien n\'a été lu.'); }
if (config.espace !== espaceArg) arret('Cet espace n\'est pas celui de la configuration lue : rien n\'a été lu.');
if (pourDeBon && confirmer !== config.base) arret('--confirmer ne donne pas le nom exact de la base : rien n\'a été lu.');
const ouvrirConnexion = creerOuvreurCloudSql({ connecteur: async () => class { async getOptions() { return { host: '127.0.0.1', port }; } close() {} } });
const acces = creerAccesBase({ ouvrirConnexion });
const stockage = creerStockageGcs();
// La clé de l'IA est celle de L'ESPACE (secret de lecture de cet espace) ; absente : le chemin par l'IA est refusé facture par facture, le chemin par le code avance.
const cle = String((await lireSecret(nomSecretLecture(config.espace)).catch(() => '')) ?? '').trim();
const client = cle ? creerClientIA({ cle }) : null;
if (!client) console.log('Clé de lecture de l\'espace absente : seules les factures relues par le code avanceront.');

const rapport = await relireDepotLot({
  ids: lus.ids,
  essai: !pourDeBon,
  plafondEur: plafond,
  journal: (ligne) => console.log(ligne),
  depense: () => acces.dansTransaction(config, ROBOT_DEPOT, true, async (cx) => Number((await cx.interroger(SQL_DEPENSE_DEPOT, [COUT_INCONNU_EUR])).rows[0]?.total) || 0),
  relire: ({ factureId }) => relireDepot({ lireFacture, acces, robot: ROBOT_DEPOT, config, factureId, demandeePar: qui, stockage, client,
    modele: MODELE_LECTURE_FACTURES, modeleSecours: MODELE_SECOURS_FACTURES, delais: DELAIS_IA_ROUTINE, essai: !pourDeBon }),
});
fs.writeFileSync(path.resolve(fichierRapport), texteRapportDepot(rapport), { mode: 0o600 });
console.log(`Rapport écrit : ${path.resolve(fichierRapport)}`);
process.exit(['fin', 'vide'].includes(rapport.arret) ? 0 : 1);
