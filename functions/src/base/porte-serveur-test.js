// Porte de la base de TEST (serveur de test, PR 2, 06/12/2026, spec « environnement-test » B, C3, C5, C7, C13) : le gestionnaire de `basePorteTest`, servi par la réécriture « /base-porte/ »
// du site de test. Ce n'est PAS la porte de production avec un autre nom : un SEUL fichier la fabrique, avec ses propres secrets (noms de securite/environnements.js), son propre lecteur de secrets,
// son propre connecteur Cloud SQL et ses propres services : rien de ce qui sert la production n'est partagé. `index.js` ne fait que la déclarer (et la brancher sur le compte de service de test).
//  - Achats et Courrier seulement (J5) ; la lecture automatique des factures par l'IA N'EST PAS branchée (`serviceLecture: null`) : elle appellerait l'IA avec la clé de production ;
//    « + Facture » est branché (`serviceAjout`, 26/12/2026) : le PDF est rangé et la fiche créée, sans lecture (l'écran le dit) ;
//  - la clé n8n de test (secret propre) est lue comme celle de production ; absente ou trop courte, la voie n8n reste fermée (C5) ;
//  - `espace_badge` (facultatif, secret de TEST seulement) : les comptes sont partagés avec la production et leur badge ne porte qu'UNE mention `espace_base`, celle de la production. La porte de
//    test accepte alors ce badge-là et lui seul, traduit en l'espace de la base d'essai APRÈS la vérification du jeton ; les données restent celles de `espace`. On ne touche ni aux badges ni à porte-base.js ;
//  - jamais enveloppée par le refus d'origine de la production : c'est la porte du site de test, ses origines autorisées sont celles du secret de TEST (CORS : un site de production n'y entre pas).
// Tout ce qui vient de l'extérieur (jeton, liste des comptes, modules allumés) est injecté : ce fichier ne lit ni Firestore ni Firebase.
import { creerGestionnaireBasePorte, creerLecteurConfiguration, ConfigurationAbsente, creerLecteurCleN8n, creerStockageGcs, ligneDeJournalPorte } from './porte-base.js';
import { creerOuvreurCloudSql } from './cloudsql.js';
import { creerServiceAchatsBase, ligneDeJournalAchatsBase } from './achats-base.js';
import { creerServiceRechercheAchats, avecRecherche } from './recherche-achats.js';
import { creerServiceCourrierActions } from './courrier-actions.js';
import { creerChercheurEntreprise } from './annuaire-entreprises.js';
import { PREFIXE_TRESORERIE } from './tresorerie-base.js';
import { PREFIXE_PREVISIONNEL } from './previsionnel-base.js';
import { creerLecteurSecrets } from '../securite/secrets.js';
import { nomsSecretsPorte } from '../securite/environnements.js';
import { creerServiceAjout } from './ajout-facture.js';

/** Marque obligatoire dans le nom de la base de test. */
export const MARQUE_BASE_TEST = /essai|test/i;
/** Forme d'un nom d'espace (la même que celle de la page, js/os/base-reglages.js). */
const FORME_ESPACE_BADGE = /^[a-z0-9-]{1,40}$/;

/** Le champ facultatif `espace_badge` du secret de test (que la configuration commune ne garde pas) : absent = null ; présent et mal formé = la porte de test ne sert rien. */
function lireEspaceBadge(texte) {
  const c = JSON.parse(texte); // déjà validé par le lecteur de configuration
  if (c.espace_badge === undefined) return null;
  if (typeof c.espace_badge !== 'string' || !FORME_ESPACE_BADGE.test(c.espace_badge)) throw new ConfigurationAbsente('espace du badge mal formé');
  return c.espace_badge;
}

/**
 * @param {{ verifierJeton: Function, estCompteAutorise: Function, comptesBase: string[], lireModulesActifs: Function, lireSecret?: Function, ouvrirConnexion?: Function, stockage?: object }} dep
 * `lireSecret`, `ouvrirConnexion`, `stockage` : seulement pour les essais ; par défaut chacun est NEUF (jamais celui de la production).
 */
export function creerGestionnaireBasePorteTest({ verifierJeton, estCompteAutorise, comptesBase, lireModulesActifs, lireSecret = creerLecteurSecrets(), ouvrirConnexion = creerOuvreurCloudSql(), stockage = creerStockageGcs() }) {
  const noms = nomsSecretsPorte('test');
  let texteLu; // le texte du secret qui a donné la configuration en cache
  const lireConfigurationBrute = creerLecteurConfiguration({ lireSecret: async (nom) => (texteLu = await lireSecret(nom)), nomSecret: noms.porte });
  // Garde-fou : la porte de test refuse une configuration dont la base ne porte pas une marque de test (« essai » ou « test ») : un secret de test qui désignerait par erreur la base de production ne sert rien.
  const lireConfiguration = async () => {
    const c = await lireConfigurationBrute();
    if (!MARQUE_BASE_TEST.test(String(c?.base ?? ''))) throw new ConfigurationAbsente('base sans marque de test');
    const espaceBadge = lireEspaceBadge(texteLu);
    return espaceBadge ? { ...c, espace_badge: espaceBadge } : c;
  };
  // Le jeton est d'abord vérifié (signature, expiration, révocation) ; seule la mention d'espace est ensuite traduite. Les autres contrôles (e-mail, rôle, compte autorisé) restent dans porte-base.js.
  const verifierJetonTest = async (jeton) => {
    const mentions = await verifierJeton(jeton);
    const { espace, espace_badge: espaceBadge } = await lireConfiguration();
    if (!espaceBadge) return mentions;
    return { ...mentions, espace_base: mentions?.espace_base === espaceBadge ? espace : undefined };
  };
  return creerGestionnaireBasePorte({
    lireConfiguration,
    lireCleN8n: creerLecteurCleN8n({ lireSecret, nomSecret: noms.n8n }),
    verifierJeton: verifierJetonTest,
    estCompteAutorise,
    ouvrirConnexion,
    stockage,
    serviceAchats: avecRecherche(creerServiceAchatsBase({
      lireConfiguration, ouvrirConnexion, estCompteAutorise,
      chercherEntreprise: creerChercheurEntreprise({ origine: 'saisie' }),
      comptesEssai: comptesBase,
      journal: (e) => process.stdout.write(`${ligneDeJournalAchatsBase(e)}\n`),
    }), creerServiceRechercheAchats({
      lireConfiguration, ouvrirConnexion, estCompteAutorise,
      journal: (e) => process.stdout.write(`${JSON.stringify({ evenement: 'achats_recherche', ...e })}\n`),
    })),
    serviceCourrier: creerServiceCourrierActions({
      lireConfiguration, ouvrirConnexion, lireModulesActifs,
      comptesEssaiABlanc: comptesBase,
      stockage,
      journal: (e) => process.stdout.write(`${JSON.stringify({ evenement: 'courrier_action', action: e?.action, statut: e?.statut, code: e?.code, dureeMs: e?.dureeMs })}\n`),
    }),
    serviceLecture: null,
    serviceAjout: creerServiceAjout({ lireConfiguration, ouvrirConnexion, stockage, journal: (e) => process.stdout.write(`${JSON.stringify({ evenement: 'achats_ajout', action: e?.action, statut: e?.statut, code: e?.code, dureeMs: e?.dureeMs })}\n`) }),
    // La Trésorerie n'est pas servie par la porte de test, mais ses routes directes restent refusées (voie_refusee), comme sur la porte de production : préfixe déclaré, aucune action.
    servicesEcran: [{ prefixe: PREFIXE_TRESORERIE, ecranSeulement: true, actions: [] }, { prefixe: PREFIXE_PREVISIONNEL, ecranSeulement: true, actions: [] }],
    comptesEssaiABlanc: comptesBase,
    journal: (e) => process.stdout.write(`${ligneDeJournalPorte(e)}\n`),
  });
}
