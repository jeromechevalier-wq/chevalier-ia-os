// Les articles des fournisseurs (A35) sur « /assistant » : lecture seule, les chiffres de l'écran des Articles. N'importe que les fichiers de ce dossier et zod.
import { z } from 'zod';
import { designer, compacter, estReference, saisieValable, CANDIDATS_MAX } from './noms.js';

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

export const adresseArticleInterne = (baseLien, id) => `${baseLien}/#/achatsarticles/article/${encodeURIComponent(id)}`;

/** Ce qui ne sert pas ici : les notes (à l'écran) et ce qui n'existe pas encore. */
const ficheSansNotes = ({ message, avertissement, courbe, notes, raisonNotes, nbArticlesVenteRelies, raisonNbArticlesVenteRelies, articleInterne: { nom, ...article }, ...r }) => ({ articleInterne: { ...article, nomArticle: nom }, ...r });

/** La courbe, chaque série nommée par son article (désignation et fournisseur sortent avec les textes lus). */
function courbeNommee(courbe, membres, unite) {
  if (!courbe) return { courbe: null, raisonCourbe: 'Courbe non lue : à voir à l’écran.' };
  const de = new Map(membres.map((m) => [m.articleFournisseurId, m]));
  const series = courbe.series.map((s) => ({
    ...s, points: s.points.map((p) => ({ date: p.date, prixHt: Math.round(p.prixHt * 10000) / 10000 })),
    designation: de.get(s.articleFournisseurId)?.designation ?? null, fournisseur: de.get(s.articleFournisseurId)?.fournisseur ?? null,
  }));
  return {
    courbe: { ...courbe, unite, prix: unite ? `euros HT par ${unite}` : 'euros HT à l’unité', series },
    ...(series.length ? {} : { raisonCourbe: 'Aucun article validé dans cet article interne : pas de courbe tant qu’un rapprochement n’est pas validé à l’écran.' }),
  };
}

export const lire_article_achat = {
  nom: 'lire_article_achat',
  module: 'achatsarticles',
  parametres: { article: z.string().min(2).max(80).describe('Nom de l’article (ou mots, référence), ou la référence d’un article interne rendue par une autre action.') },
  description: [
    'Fait : lit la fiche d’un article et compare ses fournisseurs.',
    'Rend : pour chaque fournisseur, dernier prix HT et sa date, prix ramené à la même unité, écart avec le moins cher, surcoût par an, coût des hausses ; la courbe (prix HT par jour et par unité de l’article, période de l’espace, articles validés) ; adresse de la fiche.',
    'Avant : le nom ; s’il y en a plusieurs, des candidats sont rendus.',
    'Confirmation : aucune.',
    'Après : hausses_prix pour les hausses à décider.',
    'Ne fait pas : ni les achats ligne par ligne, ni les notes (à l’écran) ; aucune modification.',
  ].join('\n'),
  async executer({ args, email, lire, baseLien }) {
    const fiche = async (id) => {
      const r = await lire.articleInterne({ email, articleInterneId: id });
      return { resume: r.message, donnees: { ...ficheSansNotes(r), ...courbeNommee(r.courbe, r.membres, r.articleInterne.unite), adresse_fiche: adresseArticleInterne(baseLien, id) }, suite: ['hausses_prix'] };
    };
    if (estReference(args.article)) return fiche(args.article);
    const saisie = saisieValable(args.article);
    const r = await lire.articles({ email, texte: saisie, nature: 'toutes', limite: 100 });
    // Un article interne compte une fois ; un article d'un fournisseur pas encore rapproché compte pour lui-même.
    const choix = new Map();
    for (const a of r.articles) {
      const cle = a.articleInterne ? a.articleInterne.id : a.articleFournisseurId;
      if (!choix.has(cle)) choix.set(cle, { interne: !!a.articleInterne, a });
    }
    const exacts = [...choix.values()].filter((c) => [c.a.articleInterne?.nom, c.a.designation, c.a.nomCourt, c.a.reference].some((n) => n && compacter(n) === compacter(saisie)));
    const seul = exacts.length === 1 ? exacts[0] : choix.size === 1 && !r.incomplet ? [...choix.values()][0] : null;
    if (!seul) {
      const candidats = [...choix.values()].slice(0, CANDIDATS_MAX).map(({ interne, a }) => (interne
        ? { id: a.articleInterne.id, nomArticle: a.articleInterne.nom }
        : { id: a.articleFournisseurId, designation: a.designation, fournisseur: a.fournisseur }));
      return {
        resume: choix.size ? 'Plusieurs articles correspondent : précise lequel.' : 'Aucun article ne correspond.',
        donnees: { candidats, total: choix.size }, alertes: r.incomplet ? ['Recherche incomplète : précise les mots.'] : [],
      };
    }
    if (seul.interne) return fiche(seul.a.articleInterne.id);
    const { suggestion, refus, ...article } = seul.a;
    return { resume: 'Cet article n’a qu’un fournisseur : rien à comparer tant qu’il n’est pas rapproché.', donnees: { article }, suite: ['hausses_prix'] };
  },
};
