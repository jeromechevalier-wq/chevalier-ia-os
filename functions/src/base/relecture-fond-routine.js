// La routine de la relecture à fond (RF-2) : assemble le pilotage (relecture-fond-pilotage.js) et la relecture d'UNE facture (relecture-fond.js) avec les mêmes briques que la lecture de Courrier
// (clé IA lue à l'exécution, identité de l'espace, stockage). INTERRUPTEUR : la variable `RELECTURE_FOND_VERSION` (entier de 1 à 999) ; absente ou invalide = la routine ne fait RIEN (une ligne de journal).
// Rien ne part donc au déploiement : la relecture ne démarre que quand la personne qui déploie pose la variable, après avoir installé la migration 089 (jamais par le codeur).
// Réservé à la maison qui a une base (RESERVEES_JEROME, .github/A-FAIRE.md) : absent de functions-plateforme/.
import { creerAccesBase, UTILISATEUR_ROBOT_LECTURE } from './porte-base.js';
import { lireFacture, MODELE_LECTURE_FACTURES, MODELE_SECOURS_FACTURES } from './lecture-factures/moteur.js';
import { creerClientIA } from './lecture-factures/client-ia.js';
import { DELAIS_IA_ROUTINE, nomSecretLecture } from './lecture-courrier.js';
import { identiteDestinataire } from '../../partage/achats-identite.js';
import { relireAFond } from './relecture-fond.js';
import { creerPilotageFond } from './relecture-fond-pilotage.js';

const ROBOT_LECTURE_IDENTITE = Object.freeze({ voie: 'robot_lecture', utilisateur: UTILISATEUR_ROBOT_LECTURE });
export const versionFond = (env = process.env) => { const v = Number(env?.RELECTURE_FOND_VERSION); return Number.isInteger(v) && v >= 1 && v <= 999 ? v : null; };

export function creerRoutineFond({ lireConfiguration, ouvrirConnexion, stockage, lireSecret, lireIdentite, chercherEntreprise = null, journal = () => {}, maintenant = Date.now, env = process.env, creerClient = ({ cle }) => creerClientIA({ cle }) }) {
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });
  async function passage() {
    const version = versionFond(env);
    if (!version) { journal({ action: 'relecture_fond', statut: 'ok', code: 'eteinte', message: 'relecture à fond : éteinte' }); return { arret: 'eteinte' }; }
    const identiteEspace = async () => {
      try { const { fiche, ancien } = await lireIdentite(); const i = identiteDestinataire(fiche, ancien); return i ? { siren: i.siren ?? null, siret: i.siret ?? null, noms: i.noms ?? [] } : null; } catch { return null; }
    };
    const pilotage = creerPilotageFond({
      lireConfiguration, acces, robot: ROBOT_LECTURE_IDENTITE, stockage, version, journal, maintenant, identiteEspace,
      clientPour: async (config) => { const cle = String((await lireSecret(nomSecretLecture(config.espace))) ?? '').trim(); if (!cle) throw new Error('clé vide'); return creerClient({ cle }); },
      relire: ({ config, factureId, version: v, client, identite }) => relireAFond({ lireFacture, acces, robot: ROBOT_LECTURE_IDENTITE, config, factureId, version: v, stockage, identite, client,
        modele: MODELE_LECTURE_FACTURES, modeleSecours: MODELE_SECOURS_FACTURES, delais: DELAIS_IA_ROUTINE, chercherEntreprise, maintenant }),
    });
    return pilotage.passage();
  }
  return { passage };
}
