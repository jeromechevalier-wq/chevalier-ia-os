// Les factures d'achat sur « /assistant » (A4, A5 et le fichier) : lecture seule, les chiffres de l'écran. N'importe que les fichiers de ce dossier et zod.
import { z } from 'zod';
import { ErreurAssistant } from './erreurs.js';
import { bornes, PERIODES } from './periodes.js';
import { designer, designerFacture, facturesDeNumero } from './noms.js';
import { jourAParis } from './qui-suis-je.js';

export const VUES = Object.freeze(['toutes', 'a_traiter', 'traitees', 'rejetees', 'supprimees']);
const STATUT_DE_LA_VUE = Object.freeze({ a_traiter: 'a_valider', traitees: 'comptee', rejetees: 'refusee' });
export const TRIS = Object.freeze(['date', 'fournisseur', 'montant', 'numero', 'chantier', 'statut', 'decision']);

/** L'adresse de la fiche d'une facture à l'écran (décision 34 : on donne la fiche, jamais un lien de fichier). */
export const adresseFiche = (baseLien, id) => `${baseLien}/#/achatsfactures/examiner/${encodeURIComponent(id)}`;

const texte = (quoi) => z.string().min(2).max(80).optional().describe(quoi);
const jour = z.string().max(10).optional();

export const lister_factures_achat = {
  nom: 'lister_factures_achat',
  module: 'achatsfactures',
  parametres: {
    vue: z.enum(VUES).optional().describe('Quelles factures : toutes (défaut), a_traiter, traitees, rejetees ou supprimees.'),
    fournisseur: texte('Nom du fournisseur.'),
    numero: texte('Numéro de facture, entier ou en partie.'),
    chantier: texte('Nom ou code du chantier.'),
    sans_chantier: z.boolean().optional().describe('Vrai : seulement les factures sans chantier.'),
    periode: z.string().max(20).optional().describe(`Période de la date de facture : ${PERIODES.join(', ')} ou AAAA-MM.`),
    date_du: jour.describe('Date de facture à partir de ce jour (AAAA-MM-JJ).'),
    date_au: jour.describe('Jusqu’à ce jour (AAAA-MM-JJ).'),
    montant_min: z.number().optional().describe('Montant TTC au moins, en euros.'),
    montant_max: z.number().optional().describe('Montant TTC au plus, en euros.'),
    tri: z.enum(TRIS).optional().describe('Colonne du tri.'),
    sens: z.enum(['asc', 'desc']).optional().describe('Sens du tri (avec tri).'),
    page: z.number().int().min(1).max(10000).optional().describe('Numéro de page.'),
    limite: z.number().int().min(1).max(100).optional().describe('Lignes par page (50 par défaut).'),
    compter: z.boolean().optional().describe('Vrai : seulement le nombre et le total TTC.'),
  },
  description: [
    'Fait : liste ou compte les factures d’achat, les plus récentes d’abord.',
    'Rend : les factures (montants HT et TTC, dates, état, chantier), le nombre total, « incomplet » s’il en reste, l’adresse de la même liste à l’écran.',
    'Avant : rien ; un fournisseur ou un chantier se donne par son nom.',
    'Confirmation : aucune.',
    'Après : lire_facture_achat pour le détail d’une facture.',
    'Ne fait pas : les filtres « En cours », contrôles, bons et compte à choisir sont à l’écran ; aucune modification.',
  ].join('\n'),
  async executer({ args, email, lire, maintenant, baseLien, modules }) {
    const { vue = 'toutes', fournisseur, numero, chantier, periode, ...reste } = args;
    if (vue === 'supprimees') {
      if (Object.keys(args).some((k) => k !== 'vue')) throw new ErreurAssistant('La vue « supprimees » ne se filtre pas : retire les autres paramètres.', 'parametre');
      const r = await lire.supprimes({ email });
      const supprimes = r.supprimes.map(({ raison, ...l }) => ({ ...l, motif: raison }));
      return { resume: `${supprimes.length} pièce(s) supprimée(s).`, donnees: { supprimes, incomplet: r.incomplet } };
    }
    if (periode && (reste.date_du || reste.date_au)) throw new ErreurAssistant('Donne « periode » ou date_du et date_au, pas les deux.', 'periode');
    const demande = { ...reste, email };
    if (periode) { const b = bornes(periode, jourAParis(maintenant)); demande.date_du = b.du; demande.date_au = b.au; }
    if (vue !== 'toutes') demande.statut = STATUT_DE_LA_VUE[vue];
    if (chantier) {
      const c = await designer(lire, email, 'chantiers', chantier, modules);
      if (c.reponse) return c.reponse;
      demande.chantierId = c.trouve.id;
    }
    let nomFournisseur = null;
    if (fournisseur) {
      const f = await designer(lire, email, 'fournisseurs', fournisseur, modules);
      // Aucune fiche à ce nom : le texte est cherché tel quel dans le nom lu sur la facture.
      if (f.reponse?.donnees.total > 1) return f.reponse;
      nomFournisseur = f.trouve?.nom ?? fournisseur;
      demande.fournisseur = nomFournisseur;
    }
    const enPlus = {};
    let numeroIncomplet = false;
    if (numero) {
      const t = await facturesDeNumero(lire, email, numero);
      numeroIncomplet = t.incomplet;
      if (!t.trouves.length) return { resume: 'Aucune facture ne porte ce numéro.', donnees: { factures: [], total: 0, incomplet: numeroIncomplet } };
      enPlus.filtres = [['id', `in.(${t.trouves.map((x) => x.id).join(',')})`]];
    }
    const { message, avertissement, adresse_ecran: adresse, ...r } = await lire.factures(demande, enPlus);
    return {
      resume: message,
      donnees: {
        ...r, incomplet: r.incomplet === true || numeroIncomplet,
        // Avec un numéro, l'écran n'a pas la même liste : pas d'adresse plutôt qu'une adresse fausse.
        ...(numero || !adresse ? {} : { adresse_ecran: `${baseLien}/${adresse}` }),
      },
    };
  },
};

/** Ce qui ne sert qu'à écrire ou à ouvrir un fichier ne sort pas. */
const RETIRES = new Set(['pdf', 'lienPdf', 'messagePdf', 'lienValableMinutes', 'avertissement', 'ordre', 'ordreVu']);
const elaguer = (v) => {
  if (Array.isArray(v)) return v.map(elaguer);
  if (!v || typeof v !== 'object' || typeof v.toJSON === 'function') return v;
  return Object.fromEntries(Object.entries(v).filter(([k]) => !RETIRES.has(k)).map(([k, x]) => [k, elaguer(x)]));
};

export const lire_facture_achat = {
  nom: 'lire_facture_achat',
  module: 'achatsfactures',
  parametres: {
    facture: z.string().min(2).max(80).describe('Numéro de la facture, ou sa référence rendue par une autre action.'),
    fournisseur: texte('Nom du fournisseur, pour départager deux factures de même numéro.'),
  },
  description: [
    'Fait : lit une facture d’achat en entier.',
    'Rend : en-tête, lignes avec leur rang, contrôles, bons, chantier et catégorie, corrections, dépassements de prix, historique, adresse de la fiche. Prix sans mention : HT.',
    'Avant : le numéro ; s’il y en a plusieurs, des candidats sont rendus.',
    'Confirmation : aucune.',
    'Après : dire ce qui reste à faire sur la facture ; tout geste se fait à l’écran, sur la fiche.',
    'Ne fait pas : ne modifie rien et ne donne pas de fichier : le PDF s’ouvre sur la fiche.',
  ].join('\n'),
  async executer({ args, email, lire, baseLien }) {
    const d = await designerFacture(lire, email, args.facture, args.fournisseur);
    if (d.reponse) return d.reponse;
    const r = await lire.facture({ email, factureId: d.id });
    const a = await lire.affectation({ email, factureId: d.id });
    const { contactFournisseur, ...entete } = r.facture;
    // L'e-mail de qui a acquitté un point ne sort pas (colonne interdite v_factures_points_acquittes.cree_par).
    const controles = r.controles?.map((c) => { if (!c.acquitte) return c; const { par: _, ...acquitte } = c.acquitte; return { ...c, acquitte }; });
    // « Corrige la facture ou acquitte… puis recommence » est le conseil de l'ancienne adresse : ici, cela se fait à l'écran.
    if (typeof entete.pourquoiPasEncore === 'string') entete.pourquoiPasEncore = entete.pourquoiPasEncore.replace(/Corrige la facture ou acquitte .*recommence\./, 'Cela se règle à l’écran, sur la fiche.');
    const contact = contactFournisseur ? (({ nom, ...c }) => ({ ...c, nom_lu: nom }))(contactFournisseur) : contactFournisseur;
    return {
      resume: 'Voici la facture demandée.',
      donnees: elaguer({
        ...r, ...(controles ? { controles } : {}), facture: contactFournisseur === undefined ? entete : { ...entete, contactFournisseur: contact },
        lignes: r.lignes.map((l, i) => ({ rang: i + 1, ...l })),
        affectation: a,
        adresse_fiche: adresseFiche(baseLien, d.id),
      }),
    };
  },
};

export const obtenir_fichier = {
  nom: 'obtenir_fichier',
  module: 'achatsfactures',
  parametres: {
    facture: z.string().min(2).max(80).describe('Numéro de la facture, ou sa référence.'),
    fournisseur: texte('Nom du fournisseur, pour départager deux factures de même numéro.'),
  },
  description: [
    'Fait : donne l’adresse de la fiche d’une facture, où son PDF et les scans de ses bons se consultent.',
    'Rend : l’adresse de la fiche à l’écran.',
    'Avant : le numéro de la facture ; pour un bon de livraison, celui de sa facture.',
    'Confirmation : aucune.',
    'Après : donner l’adresse à la personne.',
    'Ne fait pas : elle ne fabrique aucun lien de téléchargement et n’envoie aucun fichier.',
  ].join('\n'),
  async executer({ args, email, lire, baseLien }) {
    const d = await designerFacture(lire, email, args.facture, args.fournisseur);
    if (d.reponse) return d.reponse;
    await lire.facture({ email, factureId: d.id }); // une référence inconnue : « introuvable », jamais une adresse vide
    return { resume: 'Le fichier s’ouvre depuis la fiche de la facture.', donnees: { adresse_fiche: adresseFiche(baseLien, d.id) } };
  },
};
