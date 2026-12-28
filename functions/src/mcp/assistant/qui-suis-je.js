// « Qui suis-je ? » : la première action à appeler. Lecture seule.
import { ErreurAssistant } from './erreurs.js';

/** Les modules que cette adresse sait nommer, avec le mot de l'écran. */
export const NOMS_MODULES = Object.freeze({
  achatsfactures: 'Factures', achatsfournisseurs: 'Fournisseurs', achatschantiers: 'Chantiers', achatsarticles: 'Articles',
  tableauachats: 'Tableau de bord', rentabilite: 'Rentabilité',
});
/** Les mots de l'écran des Achats. */
export const MOTS_DE_L_ESPACE = Object.freeze({ etats_facture: Object.freeze(['À traiter', 'En cours', 'Traitée', 'Rejetée']) });
/** La date du jour à Paris (AAAA-MM-JJ). */
export const jourAParis = (date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);

export const qui_suis_je = {
  nom: 'qui_suis_je',
  module: null, // toujours proposée
  parametres: {},
  description: [
    'Fait : dit qui est connecté et dans quel espace.',
    'Rend : utilisateur, espace, modules allumés, profil (lire seulement), date du jour à Paris, mots de l’écran, période de comparaison des prix en mois (vide : pas connue, ce n’est pas zéro).',
    'Avant : rien, c’est la première action à appeler.',
    'Confirmation : aucune.',
    'Après : répondre à la question posée, en disant de quel espace il s’agit.',
    'Ne fait pas : elle ne change ni les droits, ni les modules, ni la période (réglages à l’écran).',
  ].join('\n'),
  async executer({ email, espace, modules, maintenant, lire }) {
    const alertes = [];
    let periode = null;
    if (modules.length) {
      try { periode = await lire.periodeComparaison(email); } catch (e) {
        if (!(e instanceof ErreurAssistant)) throw e;
        alertes.push(e.message);
      }
    }
    const allumes = modules.map((id) => NOMS_MODULES[id]).filter(Boolean);
    const date = jourAParis(maintenant);
    return {
      resume: `Connecté à l’espace « ${espace} », en lecture seulement. Modules : ${allumes.join(', ') || 'aucun module des Achats'}.`,
      donnees: { utilisateur: email, modules_allumes: allumes, profil: 'lire seulement', date_du_jour: date, mots_de_l_espace: MOTS_DE_L_ESPACE, periode_comparaison_prix_mois: periode },
      alertes,
      suite: [],
    };
  },
};
