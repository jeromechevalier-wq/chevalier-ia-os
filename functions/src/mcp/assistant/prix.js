// Les hausses de prix (A3) et les négociations (A30) sur « /assistant » : lecture seule, les chiffres de l'écran. N'importe que les fichiers de ce dossier et zod.
import { z } from 'zod';
import { ErreurAssistant } from './erreurs.js';
import { designer } from './noms.js';

export const VUES_HAUSSES = Object.freeze(['liste', 'cout_par_fournisseur', 'surcout_par_fournisseur']);
export const FILTRES_HAUSSES = Object.freeze(['a_traiter', 'sans_decision', 'acceptee', 'a_negocier', 'toutes']);
export const FILTRES_NEGOCIATIONS = Object.freeze(['en_cours', 'a_negocier', 'en_discussion', 'accord', 'refusee', 'terminee', 'toutes']);

const limite = z.number().int().min(1).max(100).optional().describe('Lignes au plus (50 par défaut).');
const fournisseur = z.string().min(2).max(80).optional().describe('Nom du fournisseur.');

/** Le fournisseur désigné, ou la réponse « précise lequel ». */
const leFournisseur = async (lire, email, nom, modules) => (nom ? designer(lire, email, 'fournisseurs', nom, modules) : {});

export const hausses_prix = {
  nom: 'hausses_prix',
  module: 'tableauachats',
  parametres: {
    vue: z.enum(VUES_HAUSSES).optional().describe('liste des articles en hausse (défaut), coût des hausses par fournisseur, ou surcoût par rapport au moins cher.'),
    filtre: z.enum(FILTRES_HAUSSES).optional().describe('Pour la liste : a_traiter (à décider, défaut), sans_decision, acceptee, a_negocier ou toutes.'),
    fournisseur,
    limite,
  },
  description: [
    'Fait : montre les hausses de prix et ce qu’elles coûtent.',
    'Rend : la liste des articles en hausse (prix HT avant et dernier, variation, décision), ou le coût des hausses, ou le surcoût par fournisseur ; la période de comparaison.',
    'Avant : rien ; un fournisseur se donne par son nom.',
    'Confirmation : aucune.',
    'Après : lister_negociations pour les négociations déjà ouvertes.',
    'Ne fait pas : pas de choix de période ni de filtre par chantier ou par mot (à l’écran) ; aucune décision n’est prise.',
  ].join('\n'),
  async executer({ args, email, lire, modules }) {
    const { vue = 'liste', filtre, limite: n } = args;
    if (filtre && vue !== 'liste') throw new ErreurAssistant('« filtre » ne vaut que pour la vue « liste ».', 'parametre');
    const f = await leFournisseur(lire, email, args.fournisseur, modules);
    if (f.reponse) return f.reponse;
    const demande = { email, ...(n ? { limite: n } : {}) };
    let r;
    if (vue === 'liste') r = await lire.hausses({ ...demande, ...(filtre ? { filtre } : {}) }, f.trouve ? { fournisseurId: f.trouve.id } : {});
    else if (vue === 'cout_par_fournisseur') r = await lire.coutHausses({ ...demande, ...(f.trouve ? { fournisseurId: f.trouve.id } : {}) });
    else r = await lire.surcoutFournisseurs({ ...demande, ...(f.trouve ? { fournisseurId: f.trouve.id } : {}) });
    const { message, avertissement, ...donnees } = r;
    return { resume: message ?? 'Voici les hausses.', donnees, suite: ['lister_negociations'] };
  },
};

export const lister_negociations = {
  nom: 'lister_negociations',
  module: 'tableauachats',
  parametres: {
    filtre: z.enum(FILTRES_NEGOCIATIONS).optional().describe('État : en_cours (défaut), a_negocier, en_discussion, accord, refusee, terminee ou toutes.'),
    fournisseur,
    limite,
  },
  description: [
    'Fait : liste les négociations de prix avec les fournisseurs.',
    'Rend : état, article, prix HT, ce qui est en jeu sur un an, note de suivi, totaux ; avec un fournisseur, ses contacts (si le module Fournisseurs est allumé).',
    'Avant : rien ; un fournisseur se donne par son nom.',
    'Confirmation : aucune.',
    'Après : les hausses encore à décider sont dans hausses_prix.',
    'Ne fait pas : n’écrit à personne et ne note rien.',
  ].join('\n'),
  async executer({ args, email, lire, modules }) {
    const f = await leFournisseur(lire, email, args.fournisseur, modules);
    // Plusieurs fiches à ce nom : on demande laquelle. Aucune : le texte est cherché tel quel.
    if (f.reponse?.donnees.total > 1) return f.reponse;
    const { message, avertissement, ...donnees } = await lire.negociations({
      email, ...(args.filtre ? { filtre: args.filtre } : {}), ...(args.limite ? { limite: args.limite } : {}),
      ...(args.fournisseur ? { fournisseur: f.trouve?.nom ?? args.fournisseur } : {}),
    });
    if (f.trouve && modules.includes('achatsfournisseurs')) {
      try { donnees.contacts = (await lire.contacts({ email, fournisseurId: f.trouve.id })).contacts ?? []; } catch (e) {
        if (!(e instanceof ErreurAssistant)) throw e;
        donnees.contacts = null;
      }
    }
    return { resume: message, donnees, suite: ['hausses_prix'] };
  },
};
