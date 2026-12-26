// Les chantiers des Achats (A42, A43) sur « /assistant » : lecture seule, les chiffres de l'écran. N'importe que les fichiers de ce dossier et zod.
import { z } from 'zod';
import { compacter, designer, estReference } from './noms.js';

export const STATUTS = Object.freeze(['tous', 'en_cours', 'en_preparation', 'termine', 'suspendu']);
export const NIVEAUX = Object.freeze(['depasse', 'a_surveiller', 'sans_budget']);
const MOT_DU_NIVEAU = Object.freeze({ depasse: 'Budget dépassé', a_surveiller: 'À surveiller', sans_budget: 'Budget non renseigné' });

export const adresseChantier = (baseLien, id) => `${baseLien}/#/achatschantiers/chantier/${encodeURIComponent(id)}`;

export const lister_chantiers = {
  nom: 'lister_chantiers',
  module: 'achatschantiers',
  parametres: {
    statut: z.enum(STATUTS).optional().describe('Statut du chantier (tous par défaut).'),
    niveau: z.enum(NIVEAUX).optional().describe('Niveau du budget d’achats : depasse, a_surveiller ou sans_budget.'),
    archives: z.boolean().optional().describe('Vrai : seulement les chantiers archivés (sinon seulement les autres).'),
    texte: z.string().min(2).max(80).optional().describe('Partie du nom du chantier ou du client.'),
    page: z.number().int().min(1).max(10000).optional().describe('Numéro de page.'),
    limite: z.number().int().min(1).max(100).optional().describe('Lignes par page (50 par défaut).'),
  },
  description: [
    'Fait : liste les chantiers et leur budget d’achats.',
    'Rend : statut, budget, compté, en attente, reste et part du budget (tout HT), niveau, nombre trouvé, « incomplet » s’il en reste.',
    'Avant : rien.',
    'Confirmation : aucune.',
    'Après : lire_chantier pour la fiche d’un chantier.',
    'Ne fait pas : ni rentabilité, ni heures ; aucune modification.',
  ].join('\n'),
  async executer({ args, email, lire }) {
    const { statut = 'tous', niveau, archives = false, texte, page = 1, limite = 50 } = args;
    const { lignes, incomplet } = await lire.chantiers(email);
    const cherche = texte ? compacter(texte) : '';
    const trouves = lignes.filter((c) => c.archive === archives && (statut === 'tous' || c.statut === statut)
      && (!niveau || c.niveau === MOT_DU_NIVEAU[niveau]) && (!cherche || compacter(c.nomChantier).includes(cherche) || compacter(c.clientChantier).includes(cherche)));
    const debut = (page - 1) * limite;
    const chantiers = trouves.slice(debut, debut + limite);
    return {
      resume: incomplet ? `${chantiers.length} chantier(s) montré(s), liste incomplète.` : `${trouves.length} chantier(s).`,
      donnees: { chantiers, total: incomplet ? null : trouves.length, incomplet: incomplet || trouves.length > debut + chantiers.length },
      suite: ['lire_chantier'],
    };
  },
};

export const lire_chantier = {
  nom: 'lire_chantier',
  module: 'achatschantiers',
  parametres: { chantier: z.string().min(2).max(80).describe('Nom ou code du chantier, ou sa référence rendue par une autre action.') },
  description: [
    'Fait : lit la fiche d’un chantier.',
    'Rend : budget d’achats, compté, en attente, reste, niveau (HT), code, adresse, dates, factures reliées et dépenses par mois (si les Factures sont allumées), adresse de la fiche.',
    'Avant : le nom ou le code ; s’il y en a plusieurs, des candidats sont rendus.',
    'Confirmation : aucune.',
    'Après : lire_facture_achat pour le détail d’une facture.',
    'Ne fait pas : ni rentabilité, ni heures ; aucune modification.',
  ].join('\n'),
  async executer({ args, email, lire, baseLien, modules }) {
    let id = args.chantier;
    if (!estReference(id)) {
      const c = await designer(lire, email, 'chantiers', args.chantier, modules);
      if (c.reponse) return c.reponse;
      id = c.trouve.id;
    }
    const r = await lire.chantier(email, id, { avecFactures: modules.includes('achatsfactures') });
    return { resume: 'Voici le chantier demandé.', donnees: { ...r, adresse_fiche: adresseChantier(baseLien, id) }, suite: ['lire_facture_achat'] };
  },
};
