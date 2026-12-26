// Les fournisseurs (A23, A24) sur « /assistant » : lecture seule, les chiffres de l'écran des Fournisseurs. N'importe que les fichiers de ce dossier et zod.
import { z } from 'zod';
import { bornes, PERIODES } from './periodes.js';
import { designer, compacter, estReference } from './noms.js';
import { jourAParis } from './qui-suis-je.js';
import { ErreurAssistant } from './erreurs.js';

export const VUES_FOURNISSEURS = Object.freeze(['tous', 'negociations']);
export const TRIS_FOURNISSEURS = Object.freeze(['derniere_facture', 'nom', 'total', 'factures', 'cout_hausses']);
const CLE_DU_TRI = Object.freeze({ derniere_facture: 'derniereFacture', total: 'totalDepenseHt', factures: 'nbFactures', cout_hausses: 'coutDesHaussesHt' });

export const adresseFournisseur = (baseLien, id) => `${baseLien}/#/achatsfournisseurs/liste/${encodeURIComponent(id)}`;

/** La période de la colonne « Total dépensé » : sans rien, les 12 mois de l'écran. */
const criteresDe = (periode, maintenant) => {
  if (!periode) return {};
  if (periode === 'toutes') return { periodeToutes: true };
  const b = bornes(periode, jourAParis(maintenant));
  return { periodeDe: b.du, periodeA: b.au };
};
const periode = z.string().max(20).optional().describe(`Période du total dépensé : ${PERIODES.join(', ')}, AAAA-MM ou toutes (défaut : 12 mois).`);

export const lister_fournisseurs = {
  nom: 'lister_fournisseurs',
  module: 'achatsfournisseurs',
  parametres: {
    texte: z.string().min(2).max(80).optional().describe('Partie du nom ou SIREN.'),
    vue: z.enum(VUES_FOURNISSEURS).optional().describe('tous (défaut) ou negociations.'),
    periode,
    tri: z.enum(TRIS_FOURNISSEURS).optional().describe('Colonne du tri (défaut : dernière facture).'),
    page: z.number().int().min(1).max(10000).optional().describe('Numéro de page.'),
    limite: z.number().int().min(1).max(100).optional().describe('Lignes par page (50 par défaut).'),
  },
  description: [
    'Fait : liste les fournisseurs avec leurs chiffres.',
    'Rend : nom, SIREN, nombre de factures, total dépensé HT sur la période, coût des hausses, négociations par état, jours sans nouvelles.',
    'Avant : rien.',
    'Confirmation : aucune.',
    'Après : lire_fournisseur pour la fiche.',
    'Ne fait pas : aucune modification, aucun message au fournisseur.',
  ].join('\n'),
  async executer({ args, email, lire, maintenant }) {
    const { texte, vue = 'tous', tri = 'derniere_facture', page = 1, limite = 50 } = args;
    const r = await lire.fournisseurs(email, { maintenant, criteres: criteresDe(args.periode, maintenant) });
    if (vue === 'negociations' && !r.negociationsLues) throw new ErreurAssistant('Les négociations n’ont pas pu être lues : réessaie dans un instant.', 'negociations');
    const cherche = texte ? compacter(texte) : '';
    const trouves = r.lignes.filter((f) => (vue === 'tous' || f.enNegociation) && (!cherche || compacter(f.nom).includes(cherche) || compacter(f.siren).includes(cherche)));
    const parNom = (a, b) => String(a.nom ?? '').localeCompare(String(b.nom ?? ''), 'fr');
    const cle = CLE_DU_TRI[tri];
    trouves.sort((a, b) => {
      if (!cle) return parNom(a, b);
      if (a[cle] === null || b[cle] === null) return (a[cle] === null) - (b[cle] === null) || parNom(a, b);
      return (typeof a[cle] === 'number' ? b[cle] - a[cle] : String(b[cle]).localeCompare(String(a[cle]))) || parNom(a, b);
    });
    const debut = (page - 1) * limite;
    const lignes = trouves.slice(debut, debut + limite).map(({ enNegociation, nonComptees, ...f }) => f);
    return {
      resume: `${trouves.length} fournisseur(s).`,
      donnees: { fournisseurs: lignes, total: trouves.length, incomplet: trouves.length > debut + lignes.length },
      alertes: r.totauxLus ? [] : ['Les totaux dépensés n’ont pas pu être lus.'],
      suite: ['lire_fournisseur'],
    };
  },
};

export const lire_fournisseur = {
  nom: 'lire_fournisseur',
  module: 'achatsfournisseurs',
  parametres: {
    fournisseur: z.string().min(2).max(80).describe('Nom du fournisseur, ou sa référence rendue par une autre action.'),
    periode,
  },
  description: [
    'Fait : lit la fiche d’un fournisseur.',
    'Rend : chiffres, SIREN, agences, IBAN masqués, contacts, coût des hausses et négociations (si le Tableau de bord est allumé), dernières factures (si les Factures sont allumées), adresse de la fiche.',
    'Avant : le nom ; s’il y en a plusieurs, des candidats sont rendus.',
    'Confirmation : aucune.',
    'Après : lire_facture_achat pour une facture.',
    'Ne fait pas : ne donne ni e-mail ni IBAN entier (à l’écran) ; aucune modification.',
  ].join('\n'),
  async executer({ args, email, lire, maintenant, baseLien, modules }) {
    let id = args.fournisseur;
    if (!estReference(id)) {
      const f = await designer(lire, email, 'fournisseurs', args.fournisseur, modules);
      if (f.reponse) return f.reponse;
      id = f.trouve.id;
    }
    const r = await lire.fournisseur(email, id, { maintenant, criteres: criteresDe(args.periode, maintenant), avecFactures: modules.includes('achatsfactures') });
    const { enNegociation, nonComptees, ...fournisseur } = r.fournisseur;
    const alertes = nonComptees ? [`${nonComptees} facture(s) sans date lisible ou datées après la période ne sont pas dans le total.`] : [];
    // Une partie qui ne se lit pas vaut « vide » avec une alerte : la fiche reste rendue.
    const partie = async (quoi, lecture) => {
      try { return await lecture(); } catch (e) {
        if (!(e instanceof ErreurAssistant)) throw e;
        alertes.push(`${quoi} : non lu pour l’instant.`);
        return null;
      }
    };
    const donnees = { ...r, fournisseur };
    donnees.contacts = await partie('Contacts', async () => ((await lire.contacts({ email, fournisseurId: id })).contacts ?? [])
      .map(({ nom, telephone, principal }) => ({ nom, telephone, principal })));
    if (modules.includes('tableauachats') && fournisseur.nom) {
      donnees.coutDesHausses = await partie('Coût des hausses', async () => { const { message, avertissement, ...x } = await lire.coutHausses({ email, fournisseurId: id }); return x; });
      // Seulement les siennes : la recherche par nom peut en ramener d'un voisin au nom proche.
      donnees.negociations = await partie('Négociations', async () => ((await lire.negociations({ email, filtre: 'toutes', fournisseur: fournisseur.nom, limite: 100 })).negociations ?? [])
        .filter((n) => compacter(n.fournisseur) === compacter(fournisseur.nom)));
    } else delete donnees.fournisseur.negociations;
    donnees.adresse_fiche = adresseFournisseur(baseLien, id);
    return { resume: 'Voici le fournisseur demandé.', donnees, alertes, suite: ['lire_facture_achat'] };
  },
};
