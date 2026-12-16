#!/usr/bin/env node
// 111 : LANCER la relecture d'identité d'une liste de factures « À valider » sans SIREN (pas un robot : une reprise ponctuelle, lancée depuis le Mac par Claude, avec l'accord ÉCRIT de Jérôme).
// Ce script est MINCE : il lit les arguments, ouvre les connexions et écrit le rapport. Toute la logique (ordre, plafond, arrêts, rapport) est dans functions/src/base/relecture-identite-lot.js
// (testée), la relecture d'UNE facture dans functions/src/base/relecture-identite.js. Rien de propre à un espace n'est écrit ici (dépôt public) : tout vient des arguments.
//
// Prérequis : la migration 111 installée dans la base de l'espace ; un cloud-sql-proxy ouvert sur 127.0.0.1:<port> vers l'instance de l'espace ; un compte Google (gcloud auth
// application-default) qui lit les secrets, Firestore et le stockage du projet de l'espace.
// Connexions : la configuration de la porte (secret de Secret Manager, comme le service de lecture), l'hôte remplacé par 127.0.0.1:<port> ; rôle `robot_lecture` ; la clé OpenRouter de l'espace lue
// dans Secret Manager, jamais affichée ni écrite ; l'identité de l'espace lue dans Firestore, comme le service (lireIdentiteAchats + identiteDestinataire), JAMAIS tapée en argument.
//
// Utilisation :
//   node outils/base/relire-identite-lot.mjs --projet <projet Google de l'espace> --espace <identifiant> --port <port du proxy> --ids <fichier, un uuid par ligne> \
//        --qui <e-mail de la personne qui lance> --rapport <fichier HORS du dépôt> [--plafond-eur 1] [--pour-de-bon --confirmer <nom exact de la base>]
// Sans --pour-de-bon : ESSAI (les appels à l'IA sont payés et comptés dans le plafond ; aucune écriture de métier). Un essai n'est pas une promesse : le pour de bon relit et repaie.
// Le terminal ne montre que des ids, des raisons et des SIREN ; le rapport (fichier) a en plus le coût de chaque facture.
// Limites connues (à savoir avant de lancer) :
//   - le plafond peut être DÉPASSÉ d'une facture au plus (2 à 3 appels : lecture, secours, contrôle) : il est vérifié avant chaque facture, jamais pendant ;
//   - les coûts sont notés par `noterCouts` AVANT l'écriture de la facture, un appel après l'autre ; un coût déjà noté (même référence, erreur 23505) est ignoré, jamais compté deux fois ;
//   - le retour arrière d'une facture (scripts/111-revenir-facture.sql) devient IMPOSSIBLE dès qu'elle est décidée, archivée ou corrigée à la main : le faire juste après le lot ;
//   - ce retour suppose que le compte d'administration qui le lance est membre de `robot_reflets` (le scan « reprise:relecture-identite » passe par la branche de ce rôle, comme 089).
// Retour arrière d'une facture écrite : outils/base/scripts/111-revenir-facture.sql ; d'un lot : la boucle de son en-tête, sur les lignes « ecrite » du rapport.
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
import { relireIdentite, ROBOT_IDENTITE } from '../../functions/src/base/relecture-identite.js';
import { relireIdentiteLot, lireIds, texteRapport, SQL_DEPENSE_IDENTITE, COUT_INCONNU_EUR, PLAFOND_IDENTITE_EUR } from '../../functions/src/base/relecture-identite-lot.js';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const option = (nom) => { const i = args.indexOf(nom); return i >= 0 ? args[i + 1] : undefined; };
const arret = (message) => { console.error(message); process.exit(2); };

const projet = option('--projet'); const espaceArg = option('--espace'); const port = Number(option('--port'));
const fichierIds = option('--ids'); const qui = String(option('--qui') ?? '').trim().toLowerCase(); const fichierRapport = option('--rapport');
const plafond = option('--plafond-eur') === undefined ? PLAFOND_IDENTITE_EUR : Number(option('--plafond-eur'));
const pourDeBon = args.includes('--pour-de-bon'); const confirmer = option('--confirmer');
if (!projet || !/^[a-z][a-z0-9-]{4,29}$/.test(projet)) arret('Donne --projet <projet Google de l\'espace>.');
if (!espaceArg) arret('Donne --espace <identifiant de l\'espace>.');
if (!Number.isInteger(port) || port < 1024 || port > 65535) arret('Donne --port <port du cloud-sql-proxy local>.');
if (!fichierIds) arret('Donne --ids <fichier, un identifiant de facture par ligne>.');
if (!qui.includes('@')) arret('Donne --qui <e-mail de la personne qui lance> (il est rangé dans le journal de chaque facture écrite).');
if (!fichierRapport) arret('Donne --rapport <fichier hors du dépôt>.');
const rapportAbsolu = path.resolve(fichierRapport);
if (rapportAbsolu === RACINE || rapportAbsolu.startsWith(`${RACINE}${path.sep}`)) arret('Le rapport ne s\'écrit jamais dans le dépôt (public) : choisis un fichier ailleurs.');
if (!(plafond > 0 && plafond <= 20)) arret('--plafond-eur : un montant entre 0 et 20 €.');
if (pourDeBon && !confirmer) arret('--pour-de-bon exige --confirmer <nom exact de la base>.');
if (!pourDeBon && confirmer) arret('--confirmer ne sert qu\'avec --pour-de-bon.');
const lus = lireIds(fs.readFileSync(fichierIds, 'utf8'));
if (lus.erreur) arret(lus.erreur);

const lireSecret = creerLecteurSecrets({ projet });
let config;
try { config = await creerLecteurConfiguration({ lireSecret })(); } catch { arret('Configuration de la base illisible : rien n\'a été lu.'); }
if (config.espace !== espaceArg) arret('Cet espace n\'est pas celui de la configuration lue : rien n\'a été lu.');
if (pourDeBon && confirmer !== config.base) arret('--confirmer ne donne pas le nom exact de la base : rien n\'a été lu.');
// Le connecteur Cloud SQL est remplacé par le proxy local : même pool, mêmes types, mêmes réglages de transaction que le service.
const ouvrirConnexion = creerOuvreurCloudSql({ connecteur: async () => class { async getOptions() { return { host: '127.0.0.1', port }; } close() {} } });
const acces = creerAccesBase({ ouvrirConnexion });
const donnees = creerAccesFirestore({ projectId: projet });
const stockage = creerStockageGcs();

const rapport = await relireIdentiteLot({
  ids: lus.ids,
  essai: !pourDeBon,
  plafondEur: plafond,
  journal: (ligne) => console.log(ligne),
  identiteEspace: async () => { const { fiche, ancien } = await lireIdentiteAchats(donnees); const i = identiteDestinataire(fiche, ancien); return i?.siren ? i : null; },
  clientPour: async () => { const cle = String((await lireSecret(nomSecretLecture(config.espace))) ?? '').trim(); if (!cle) throw new Error('clé vide'); return creerClientIA({ cle }); },
  depense: () => acces.dansTransaction(config, ROBOT_IDENTITE, true, async (cx) => Number((await cx.interroger(SQL_DEPENSE_IDENTITE, [COUT_INCONNU_EUR])).rows[0]?.total) || 0),
  relire: ({ factureId, client, identite }) => relireIdentite({ lireFacture, acces, robot: ROBOT_IDENTITE, config, factureId, demandeePar: qui, stockage, identite, client,
    modele: MODELE_LECTURE_FACTURES, modeleSecours: MODELE_SECOURS_FACTURES, delais: DELAIS_IA_ROUTINE, essai: !pourDeBon }),
});
fs.writeFileSync(rapportAbsolu, texteRapport(rapport), { mode: 0o600 });
console.log(`Rapport écrit : ${rapportAbsolu}`);
process.exit(['fin', 'vide'].includes(rapport.arret) ? 0 : 1);
