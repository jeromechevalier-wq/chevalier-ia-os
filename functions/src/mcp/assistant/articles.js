// Les articles des fournisseurs (A35) sur « /assistant » : lecture seule, les chiffres de l'écran des Articles. N'importe que les fichiers de ce dossier et zod.
import { z } from 'zod';
import { designer } from './noms.js';

export const lister_articles_achat = {
  nom: 'lister_articles_achat',
  module: 'achatsarticles',
  parametres: {
    texte: z.string().min(2).max(80).optional().describe('Mots cherchés dans l’article.'),
    fournisseur: z.string().min(2).max(80).optional().describe('Nom du fournisseur.'),
    etat: z.enum(['a_rapprocher', 'suggere', 'valide']).optional().describe('État du rapprochement.'),
    tri: z.enum(['designation', 'fournisseur', 'achete', 'poids', 'etat']).optional().describe('Colonne du tri.'),
    sens: z.enum(['asc', 'desc']).optional().describe('Sens du tri (avec tri).'),
    page: z.number().int().min(1).max(10000).optional().describe('Numéro de page.'),
    limite: z.number().int().min(1).max(100).optional().describe('Lignes par page (50 par défaut).'),
  },
  description: [
    'Fait : liste les articles achetés aux fournisseurs.',
    'Rend : désignation, référence, fournisseur, dernier prix HT et sa date, prix ramené, article interne, dépense sur la période, « incomplet » s’il en reste.',
    'Avant : rien ; la recherche se fait par mots, le fournisseur par son nom.',
    'Confirmation : aucune.',
    'Après : répondre avec les prix rendus, sans les recalculer.',
    'Ne fait pas : pas le détail des achats ligne par ligne (à l’écran) ; aucune modification.',
  ].join('\n'),
  async executer({ args, email, lire, modules }) {
    const { fournisseur, ...reste } = args;
    const demande = { ...reste, email };
    if (fournisseur) {
      const f = await designer(lire, email, 'fournisseurs', fournisseur, modules);
      if (f.reponse?.donnees.total > 1) return f.reponse;
      demande.fournisseur = f.trouve?.nom ?? fournisseur;
    }
    const { message, avertissement, adresse_ecran: adresse, adresse_ecran_etat: etat, ...donnees } = await lire.articles(demande);
    return { resume: message, donnees };
  },
};
