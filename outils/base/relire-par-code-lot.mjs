#!/usr/bin/env node
// B6b (migration 140) : LANCER la relecture PAR LE CODE d'une liste de factures, d'un fournisseur ou de tout l'espace (pas un robot : une reprise ponctuelle, lancée depuis le Mac,
// avec l'accord ÉCRIT de Jérôme). Gratuit : aucun appel à une IA. ESSAI par défaut (rien d'écrit, rien journalisé).
// Ce script est MINCE : il lit les arguments, ouvre les connexions et écrit le rapport. La logique (une facture après l'autre, arrêt à la première erreur inattendue, totaux) est dans
// functions/src/base/relecture-code-lot.js (testée), la relecture d'UNE facture dans functions/src/base/relecture-facture.js (relireParCode). Rien de propre à un espace ici (dépôt public).
//
// Prérequis : la migration 140 installée dans la base de l'espace ; un cloud-sql-proxy ouvert sur 127.0.0.1:<port> vers l'instance de l'espace ; un compte Google (gcloud auth
// application-default) qui lit les secrets, Firestore et le stockage du projet de l'espace.
//
// Utilisation :
//   node outils/base/relire-par-code-lot.mjs --projet <projet Google> --espace <identifiant> --port <port du proxy> --qui <e-mail de la personne qui lance> --rapport <fichier HORS du dépôt> \
//        (--ids <fichier, un uuid par ligne> | --fournisseur <uuid> | --tout-l-espace) [--pour-de-bon --confirmer <nom exact de la base>]
//        [--detail <dossier HORS du dépôt>]   (B6c : avec --ids d'UNE facture, en essai : écrit la fiche d'enquête PRÉVUE de cette facture dans ce dossier ; elle porte le contenu de la facture)
// Le terminal et le rapport ne montrent que des identifiants, des mots de résultat, des raisons et des totaux : jamais un numéro, un nom ni un montant. RIEN sur les négociations.
// Le rapport n'est PAS l'historique : chaque facture relue pour de bon a sa fiche d'enquête dans la base (vue v_relectures_code), qui dit tout ce que dit le rapport, et plus.
// Lire l'enquête d'une facture : select * from public.v_relectures_code where facture_id = '<uuid>' order by quand desc;   (sous le rôle porte)
// Les factures à reprendre à la main : select * from public.v_relectures_code_a_reprendre;
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { creerLecteurSecrets } from '../../functions/src/securite/secrets.js';
import { creerAccesFirestore } from '../../functions/src/coeur/donnees.js';
import { lireIdentiteAchats } from '../../functions/src/coeur/config.js';
import { identiteDestinataire } from '../../functions/partage/achats-identite.js';
import { creerAccesBase, creerLecteurConfiguration, creerStockageGcs } from '../../functions/src/base/porte-base.js';
import { creerOuvreurCloudSql } from '../../functions/src/base/cloudsql.js';
import { lireFacture } from '../../functions/src/base/lecture-factures/moteur.js';
import { relireParCode, relectureCodeInstallee } from '../../functions/src/base/relecture-facture.js';
import { versionRegles } from '../../functions/src/base/version-regles-lecture.js';
import { voieEcriture, nouveauLot } from '../../functions/src/base/factures-reperes-refaire.js';
import { lireIdsCode, relireLotParCode, texteRapportCode, raisonRefusDetail, SQL_PORTEE, ROBOT_RELECTURE_CODE, ROUTINE_RELECTURE_CODE, PAR_OU_LOT, LOT_CODE_MAX } from '../../functions/src/base/relecture-code-lot.js';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const option = (nom) => { const i = args.indexOf(nom); return i >= 0 ? args[i + 1] : undefined; };
const arret = (message) => { console.error(message); process.exit(2); };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const projet = option('--projet'); const espaceArg = option('--espace'); const port = Number(option('--port'));
const qui = String(option('--qui') ?? '').trim().toLowerCase(); const fichierRapport = option('--rapport');
const fichierIds = option('--ids'); const fournisseur = option('--fournisseur'); const toutLEspace = args.includes('--tout-l-espace');
const pourDeBon = args.includes('--pour-de-bon'); const confirmer = option('--confirmer');
if (!projet || !/^[a-z][a-z0-9-]{4,29}$/.test(projet)) arret('Donne --projet <projet Google de l\'espace>.');
if (!espaceArg) arret('Donne --espace <identifiant de l\'espace>.');
if (!Number.isInteger(port) || port < 1024 || port > 65535) arret('Donne --port <port du cloud-sql-proxy local>.');
try { voieEcriture(qui); } catch { arret('Donne --qui <e-mail de la personne qui lance> (il est rangé dans la fiche d\'enquête de chaque facture).'); }
if (!fichierRapport) arret('Donne --rapport <fichier hors du dépôt>.');
if ([fichierIds !== undefined, fournisseur !== undefined, toutLEspace].filter(Boolean).length !== 1) arret('Donne UNE portée : --ids <fichier> OU --fournisseur <uuid> OU --tout-l-espace.');
if (fournisseur !== undefined && !UUID.test(fournisseur)) arret('--fournisseur : un identifiant (uuid).');
const rapportAbsolu = path.resolve(fichierRapport);
if (rapportAbsolu === RACINE || rapportAbsolu.startsWith(`${RACINE}${path.sep}`)) arret('Le rapport ne s\'écrit jamais dans le dépôt (public) : choisis un fichier ailleurs.');
if (pourDeBon && !confirmer) arret('--pour-de-bon exige --confirmer <nom exact de la base>.');
if (!pourDeBon && confirmer) arret('--confirmer ne sert qu\'avec --pour-de-bon.');
let idsDonnes = null;
if (fichierIds !== undefined) {
  const lus = lireIdsCode(fs.readFileSync(fichierIds, 'utf8'));
  if (lus.erreur) arret(lus.erreur);
  idsDonnes = lus.ids;
}
// B6c : --detail <dossier> : l'essai DÉTAILLÉ d'UNE facture (--ids d'un seul identifiant, jamais --pour-de-bon). La fiche d'enquête PRÉVUE est écrite dans ce dossier, HORS du
// dépôt (elle porte le contenu de la facture : numéro, fournisseur, lignes, montants). Rien n'est écrit dans la base. Sans --detail : le rapport, sans contenu de facture.
const dossierDetail = option('--detail');
const refusDetail = raisonRefusDetail({ dossier: typeof dossierDetail === 'string' && !dossierDetail.startsWith('--') ? path.resolve(dossierDetail) : dossierDetail,
  demande: args.includes('--detail'), racine: RACINE, pourDeBon, ids: idsDonnes, sep: path.sep });
if (refusDetail) arret(refusDetail);
const detailAbsolu = dossierDetail ? path.resolve(dossierDetail) : null;
if (detailAbsolu && !(fs.existsSync(detailAbsolu) && fs.statSync(detailAbsolu).isDirectory())) arret('--detail : ce dossier n\'existe pas (crée-le d\'abord, hors du dépôt).');

const lireSecret = creerLecteurSecrets({ projet });
let config;
try { config = await creerLecteurConfiguration({ lireSecret })(); } catch { arret('Configuration de la base illisible : rien n\'a été lu.'); }
if (config.espace !== espaceArg) arret('Cet espace n\'est pas celui de la configuration lue : rien n\'a été lu.');
if (pourDeBon && confirmer !== config.base) arret('--confirmer ne donne pas le nom exact de la base : rien n\'a été lu.');
const ouvrirConnexion = creerOuvreurCloudSql({ connecteur: async () => class { async getOptions() { return { host: '127.0.0.1', port }; } close() {} } });
const acces = creerAccesBase({ ouvrirConnexion });
if (!(await relectureCodeInstallee(acces, config, ROUTINE_RELECTURE_CODE))) arret('La migration 140 n\'est pas installée dans cette base : rien n\'a été lu.');
const donnees = creerAccesFirestore({ projectId: projet });
const stockage = creerStockageGcs();
let espace = null;
try { const { fiche, ancien } = await lireIdentiteAchats(donnees); const i = identiteDestinataire(fiche, ancien); espace = i ? { siren: i.siren ?? null, siret: i.siret ?? null, noms: [...(i.noms ?? []), ...(i.alias ?? [])] } : null; } catch { espace = null; }

// La portée : les identifiants donnés, ou tous ceux du fournisseur / de l'espace (lus sous la porte, voie routine, par paquets).
let ids = idsDonnes;
if (!ids) {
  ids = [];
  let suite = null;
  for (;;) {
    const rows = await acces.dansTransaction(config, ROUTINE_RELECTURE_CODE, true, async (cx) => (await cx.interroger(SQL_PORTEE, [fournisseur ?? null, suite, 500])).rows);
    ids.push(...rows.map((r) => String(r.id)));
    if (rows.length < 500) break;
    suite = ids[ids.length - 1];
    if (ids.length > LOT_CODE_MAX) arret(`Plus de ${LOT_CODE_MAX} factures : découpe par fournisseur. Rien n'a été lu.`);
  }
}
const version = await versionRegles();
const lot = pourDeBon ? nouveauLot(PAR_OU_LOT) : null;   // même forme que la PR 1303
console.log(`${pourDeBon ? 'POUR DE BON' : 'ESSAI (rien ne sera écrit)'} : ${ids.length} facture(s), version des règles ${version}.`);
const rapport = await relireLotParCode({
  ids, essai: !pourDeBon, journal: (ligne) => console.log(ligne),
  relireUne: (factureId) => relireParCode({ lireFacture, acces, robot: ROBOT_RELECTURE_CODE, routine: ROUTINE_RELECTURE_CODE, config, factureId, qui, parOu: PAR_OU_LOT, stockage, espace,
    versionRegles: version, ecrire: pourDeBon, lot, detail: Boolean(detailAbsolu) }).then((r) => {
    if (detailAbsolu && r.fiche_prevue) {
      const fichier = path.join(detailAbsolu, `fiche-prevue-${factureId}.json`);
      fs.writeFileSync(fichier, `${JSON.stringify({ factureId, resultat: r.resultat, raisons: r.raisons, signalements: r.signalements, ...r.fiche_prevue }, null, 2)}\n`, { mode: 0o600 });
      console.log(`Fiche prévue écrite : ${fichier}`);
    }
    return r;
  }),
});
fs.writeFileSync(rapportAbsolu, texteRapportCode(rapport, { versionRegles: version }), { mode: 0o600 });
console.log(`Rapport écrit : ${rapportAbsolu}`);
process.exit(['fin', 'vide'].includes(rapport.arret) ? 0 : 1);
