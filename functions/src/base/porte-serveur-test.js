// Porte de la base de TEST (serveur de test, PR 2, 06/12/2026, spec « environnement-test » B, C3, C5, C7, C13) : le gestionnaire de `basePorteTest`, servi par la réécriture « /base-porte/ »
// du site de test. Ce n'est PAS la porte de production avec un autre nom : un SEUL fichier la fabrique, avec ses propres secrets (noms de securite/environnements.js), son propre lecteur de secrets,
// son propre connecteur Cloud SQL et ses propres services : rien de ce qui sert la production n'est partagé. `index.js` ne fait que la déclarer (et la brancher sur le compte de service de test).
//  - Achats et Courrier seulement (J5) ; la lecture automatique des factures par l'IA N'EST PAS branchée (`serviceLecture: null`) : elle appellerait l'IA avec la clé de production ;
//  - la clé n8n de test (secret propre) est lue comme celle de production ; absente ou trop courte, la voie n8n reste fermée (C5) ;
//  - jamais enveloppée par le refus d'origine de la production : c'est la porte du site de test, ses origines autorisées sont celles du secret de TEST (CORS : un site de production n'y entre pas).
// Tout ce qui vient de l'extérieur (jeton, liste des comptes, modules allumés) est injecté : ce fichier ne lit ni Firestore ni Firebase.
import { creerGestionnaireBasePorte, creerLecteurConfiguration, ConfigurationAbsente, creerLecteurCleN8n, creerStockageGcs, ligneDeJournalPorte } from './porte-base.js';
import { creerOuvreurCloudSql } from './cloudsql.js';
import { creerServiceAchatsBase, ligneDeJournalAchatsBase } from './achats-base.js';
import { creerServiceCourrierActions } from './courrier-actions.js';
import { creerChercheurEntreprise } from './annuaire-entreprises.js';
import { creerLecteurSecrets } from '../securite/secrets.js';
import { nomsSecretsPorte } from '../securite/environnements.js';

/** Marque obligatoire dans le nom de la base de test. */
export const MARQUE_BASE_TEST = /essai|test/i;

/**
 * @param {{ verifierJeton: Function, estCompteAutorise: Function, comptesBase: string[], lireModulesActifs: Function, lireSecret?: Function, ouvrirConnexion?: Function, stockage?: object }} dep
 * `lireSecret`, `ouvrirConnexion`, `stockage` : seulement pour les essais ; par défaut chacun est NEUF (jamais celui de la production).
 */
export function creerGestionnaireBasePorteTest({ verifierJeton, estCompteAutorise, comptesBase, lireModulesActifs, lireSecret = creerLecteurSecrets(), ouvrirConnexion = creerOuvreurCloudSql(), stockage = creerStockageGcs() }) {
  const noms = nomsSecretsPorte('test');
  const lireConfigurationBrute = creerLecteurConfiguration({ lireSecret, nomSecret: noms.porte });
  // Garde-fou : la porte de test refuse une configuration dont la base ne porte pas une marque de test (« essai » ou « test ») : un secret de test qui désignerait par erreur la base de production ne sert rien.
  const lireConfiguration = async () => {
    const c = await lireConfigurationBrute();
    if (!MARQUE_BASE_TEST.test(String(c?.base ?? ''))) throw new ConfigurationAbsente('base sans marque de test');
    return c;
  };
  return creerGestionnaireBasePorte({
    lireConfiguration,
    lireCleN8n: creerLecteurCleN8n({ lireSecret, nomSecret: noms.n8n }),
    verifierJeton,
    estCompteAutorise,
    ouvrirConnexion,
    stockage,
    serviceAchats: creerServiceAchatsBase({
      lireConfiguration, ouvrirConnexion, estCompteAutorise,
      chercherEntreprise: creerChercheurEntreprise(),
      comptesEssai: comptesBase,
      journal: (e) => process.stdout.write(`${ligneDeJournalAchatsBase(e)}\n`),
    }),
    serviceCourrier: creerServiceCourrierActions({
      lireConfiguration, ouvrirConnexion, lireModulesActifs,
      comptesEssaiABlanc: comptesBase,
      stockage,
      journal: (e) => process.stdout.write(`${JSON.stringify({ evenement: 'courrier_action', action: e?.action, statut: e?.statut, code: e?.code, dureeMs: e?.dureeMs })}\n`),
    }),
    serviceLecture: null,
    comptesEssaiABlanc: comptesBase,
    journal: (e) => process.stdout.write(`${ligneDeJournalPorte(e)}\n`),
  });
}
