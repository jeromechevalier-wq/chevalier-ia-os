// Module « Échéances » par l'assistant (E5) : des FONCTIONS FERMÉES, une par geste. Aucun service entier du répertoire ou des Achats n'est donné aux outils : chaque fonction fixe elle-même
// le nom de l'action et construit la demande champ par champ (jamais les arguments recopiés tels quels). Le répertoire et les Achats ne contrôlent ni le module ni le profil : c'est fait ICI,
// à chaque appel. Aucune écriture en base ni aucun SQL ici : tout passe par les portes de l'écran.
import { ErreurPorte } from './porte-requetes.js';
import { PROFILS_ECRITURE_ECHEANCES } from './echeances-base.js';
import { refus } from './echeances-erreurs.js';
import { reservesDeLaMaison } from '../mcp/outils-maison.js';
import { voieDeLAssistant } from '../mcp/voie-assistant.js';
import { achatsReserves } from '../../partage/maison-modules.js';
import { comptesJeromeSeul, emailDans } from '../securite/reglages-maison.js';

export const MESSAGE_FOURNISSEURS_RESERVES = 'Les fournisseurs sont réservés au titulaire de cet espace.';
const identite = (qui) => ({ voie: qui.voie, email: qui.email, profil: qui.profil });

export function creerGestesEcheances({ echeances, crmsql, achats, lireReglageModules, comptesTitulaires = comptesJeromeSeul }) {
  const executer = (qui, demande) => echeances.executer(identite(qui), demande);

  /** Profil qui écrit, puis le module Échéances rejoué par le service (voie, compte autorisé, module allumé et non réservé). */
  async function exiger(qui) {
    if (!PROFILS_ECRITURE_ECHEANCES.includes(qui?.profil)) throw refus('lecture_seule');
    await executer(qui, { action: 'echeances_compteur' });
  }

  /** En plus : la réserve des Achats (réglage illisible = refus). */
  async function exigerFournisseurs(qui) {
    await exiger(qui);
    let r;
    try { r = await lireReglageModules(); } catch { throw refus('modules_illisibles'); }
    if (r?.etat !== 'present') throw refus('modules_illisibles');
    if (achatsReserves(reservesDeLaMaison(r)) && !(await emailDans(comptesTitulaires, String(qui.email ?? '').trim().toLowerCase(), 'normalisee'))) {
      throw new ErreurPorte(403, 'achats_reserves', MESSAGE_FOURNISSEURS_RESERVES);
    }
  }

  const appelant = (qui, avantEcriture) => ({ voie: qui.voie, email: qui.email, avantEcriture });

  return {
    executer,
    exigerFournisseurs,

    /** L'identifiant du type « Salarié » du répertoire (lu dans les étiquettes rendues par la recherche). */
    async typeSalarie(qui) {
      await exiger(qui);
      const r = await crmsql.executer({ voie: qui.voie, email: qui.email }, { action: 'chercher_fiches', etiquette_code: 'salarie', limite: 1 });
      const type = (r.etiquettes ?? []).find((e) => e.code === 'salarie');
      if (!type) throw new ErreurPorte(503, 'type_salarie_absent', 'Le type « Salarié » n\'existe pas dans le répertoire.');
      return type.id;
    },

    async creerPersonne(qui, { nom, type, confirmer_doublon }, avantEcriture) {
      await exiger(qui);
      return crmsql.executer(appelant(qui, avantEcriture), { action: 'creer_personne', nom, etiquettes: [type], confirmer_doublon: confirmer_doublon === true });
    },

    async creerFournisseur(qui, { siren, nom, ville, email }, avantEcriture) {
      await exigerFournisseurs(qui);
      return achats.executer(appelant(qui, avantEcriture), { action: 'creer_fournisseur', siren, nom, ...(ville ? { ville } : {}), ...(email ? { email } : {}) });
    },

    /** La SEULE modification permise d'un fournisseur : la case « sous-traitant ». */
    async cocher(qui, { id, sous_traitant }, avantEcriture) {
      await exigerFournisseurs(qui);
      return achats.executer(appelant(qui, avantEcriture), { action: 'modifier_fournisseur', id, champs: { sous_traitant: sous_traitant === true } });
    },

    /** Le fichier envoyé au lien (`depotdocument`) : la même porte que l'écran, avec l'e-mail, le profil et l'acteur gardés par le lien. Un refus rend le lien. */
    async deposer({ octets, nom, email, profil, acteur, ficheId }) {
      try {
        const r = await executer({ voie: voieDeLAssistant(acteur), email, profil },
          { action: 'echeances_joindre_fichier', fiche_id: ficheId, nom, contenu: octets.toString('base64'), confirme: true });
        return { statut: 200, corps: { ok: true, nom, message: r.inchange ? 'Ce fichier était déjà joint.' : 'Fichier joint à l\'échéance.' }, rendreLien: false };
      } catch (e) {
        if (!(e instanceof ErreurPorte)) throw e;
        return { statut: e.statut, corps: { ok: false, erreur: e.message }, rendreLien: true };
      }
    },
  };
}
