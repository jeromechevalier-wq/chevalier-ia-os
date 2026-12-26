// Les bons de livraison d'une facture (A18) sur « /assistant » : lecture seule. N'importe que les fichiers de ce dossier et zod.
import { z } from 'zod';
import { designerFacture } from './noms.js';
import { adresseFiche } from './factures.js';

export const lister_bons_livraison = {
  nom: 'lister_bons_livraison',
  module: 'achatsfactures',
  parametres: {
    facture: z.string().min(2).max(80).describe('Numéro de la facture, ou sa référence rendue par une autre action.'),
    fournisseur: z.string().min(2).max(80).optional().describe('Nom du fournisseur, pour départager deux factures de même numéro.'),
  },
  description: [
    'Fait : liste les bons de livraison d’une facture.',
    'Rend : combien sont cités et reçus ; pour chacun, son état (validé, retrouvé à valider, pas encore reçu), son type, sa date, les alertes et ce qui est écrit à la main dessus ; adresse de la fiche.',
    'Avant : le numéro de la facture.',
    'Confirmation : aucune.',
    'Après : valider ou refuser un bon se fait à l’écran, sur la fiche.',
    'Ne fait pas : pas la liste de tous les bons reçus sans facture (à l’écran), aucun fichier, aucune modification.',
  ].join('\n'),
  async executer({ args, email, lire, baseLien, modules }) {
    const d = await designerFacture(lire, email, args.facture, args.fournisseur);
    if (d.reponse) return d.reponse;
    await lire.facture({ email, factureId: d.id }); // une référence inconnue : « introuvable », jamais « aucun bon »
    const r = await lire.bons(email, d.id, { avecChantiers: modules.includes('achatschantiers') });
    const resume = r.compte === null ? 'Une facture rejetée, archivée ou de test ne se rapproche pas de ses bons.'
      // Un nombre que la base ne donne pas ne se dit pas « 0 » : il ne se dit pas.
      : [r.compte.cites === null ? '' : `${r.compte.cites} bon(s) cité(s)`, r.compte.recus === null ? '' : `${r.compte.recus} reçu(s)`].filter(Boolean).map((t, i, l) => (i === l.length - 1 ? `${t}.` : t)).join(', ');
    return { resume, donnees: { ...r, adresse_fiche: adresseFiche(baseLien, d.id) } };
  },
};
