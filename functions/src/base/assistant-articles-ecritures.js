// C5-2 (16/12/2026) : les ÉCRITURES des articles des Achats par l'assistant (onze outils : rapprocher, changer un contenu, accepter ou refuser une suggestion, oublier un refus,
// sortir un article, défaire un article interne, renommer un article interne, marquer « sans équivalent » ; C5-3 du 18/12/2026 : noter un article interne, changer son unité).
// Une porte par action : chaque écriture est UNE action du service des Achats (achats-base.js, ACTIONS_ACHATSBASE), la même que l'écran des Articles, appelée par `geste`
// (voie de l'assistant, plafond du jeton juste avant d'écrire). Aucune requête SQL écrite à la main, aucune règle métier recopiée : la base décide et refuse.
// Les lectures préalables (transaction en LECTURE SEULE, tables de LECTURES_ASSISTANT seulement) servent à expliquer un refus, à convertir le contenu ou à redire ce qui est écrit.
// Une transaction par porte (comme l'écran) : un enchaînement de plusieurs portes n'est PAS atomique ; un échec au milieu rend une réponse « partiel » qui dit ce qui est fait.
// Vocabulaire : « article de fournisseur », « article interne », « contenu » (= 1 ÷ coefficient). Le mot et le champ « coefficient » ne sortent JAMAIS d'ici.
// Journal : action, statut, code seulement.
import { lireTout, lireParIds, etatsDesArticles, prixRamene, contenuDepuisCoefficient, MESSAGE_ARTICLE_INTROUVABLE, MESSAGE_ARTICLE_INTERNE_INTROUVABLE, RAISONS_ARTICLES } from './assistant-articles.js';
import { coefficientDepuisContenu, controlerPrixGroupe, nombreFrancais, CONTENU_MIN, CONTENU_MAX, ECART_PRIX_MAX } from './suggestions-articles-consigne.js';
import { normaliserTexte } from './devis-base.js';
import { rognerNoteArticle } from './achats-base.js';

export const ARTICLES_MAX = 20;
export const NOM_MAX = 120;
export const UNITE_MAX = 30;
/** C5-3 (décision du 15/12/2026) : une note venant de l'assistant fait 5 mots au plus. Cette limite ne vit QUE dans l'outil (l'écran et la porte n'en ont pas). */
export const NOTE_MOTS_MAX = 5;
export const IDENTIFIANTS_REVOIR_MAX = 50;
/** Au-dessus de 50 % d'écart (et jusqu'à ×5), l'écriture se fait avec un avertissement. */
export const ECART_AVERTISSEMENT_PCT = 50;

export const MESSAGES_ECRITURES = Object.freeze({
  forme_deux: 'Donne SOIT articleInterneId (un article interne existant), SOIT nom et unite (pour en créer un), pas les deux.',
  forme_aucune: 'Donne articleInterneId (un article interne existant), ou nom et unite pour en créer un.',
  doublon: 'Le même article est donné deux fois.',
  trop: `Au plus ${ARTICLES_MAX} articles par appel.`,
  aucun: 'Donne au moins un article.',
  un_seul: 'Un nouvel article interne réunit au moins 2 articles. Pour un article seul : utilise marquer_sans_equivalent_achat.',
  contenu: 'Contenu invalide.',
  nom: 'Le nom de l’article interne est obligatoire.',
  nom_long: `Le nom est trop long (${NOM_MAX} caractères au maximum).`,
  unite: 'L’unité est obligatoire.',
  unite_longue: `L’unité est trop longue (${UNITE_MAX} caractères au maximum).`,
  unite_inconnue: 'Unité inconnue : choisis-la dans la liste.',
  internes_coupes: 'La liste des articles internes n’a pas pu être lue en entier : réessaie.',
  interne_coupe: 'Les articles de cet article interne n’ont pas pu être lus en entier : réessaie.',
  pas_rapproche: 'Cet article n’est pas rapproché : utilise rapprocher_articles_achat (ou accepter_suggestion_achat pour une suggestion).',
  pas_de_suggestion: 'Cet article n’a pas de suggestion à accepter.',
  deja_ailleurs: 'Sors-le d’abord (sortir_article_achat) ou défais son article interne (defaire_article_interne_achat).',
  aucun_prix: 'Aucun achat compté pour cet article.',
  pas_assez_de_prix: 'Pas assez de prix pour comparer.',
  prix_illisibles: (n) => `Dernier prix illisible pour ${n} article(s) : écart des prix non vérifié, dis-le à la personne.`,
  deux_suggestions: 'L’article interne sera défait : les 2 suggestions de l’IA seront refusées. Demande l’accord de la personne, puis rappelle l’outil avec confirmeLesDeux: true.',
  refusee: 'Suggestion refusée : l’article redevient à rapprocher. L’IA ne la reproposera pas (oublier_refus_achat pour l’y autoriser).',
  deux_refusees: 'Les 2 suggestions de l’IA sont refusées : l’article interne est défait, les deux articles redeviennent à rapprocher. L’IA ne les reproposera pas (oublier_refus_achat pour l’y autoriser).',
  refus_oublie: 'Refus oublié : l’IA pourra reproposer ce rapprochement.',
  sorti: 'L’article est sorti de son article interne : il redevient à rapprocher.',
  sans_equivalent: 'L’article est marqué sans équivalent : il est validé seul, dans son propre article interne.',
  interne_non_rendu: 'La base n’a pas rendu l’identifiant de l’article interne.',
  note_longue: `Note trop longue : ${NOTE_MOTS_MAX} mots au plus.`,
  note_ajoutee: 'Note ajoutée à l’article interne : elle apparaît sur sa fiche, avec la date et ton e-mail. Elle ne se modifie pas.',
  note_id_non_rendu: 'La base n’a pas rendu l’identifiant de la note.',
  unite_identique: 'L’unité était déjà celle-ci : rien n’a été changé.',
  rien_a_revoir: 'Aucun article validé : rien à revoir.',
});

/** La phrase « suite » ajoutée au message d'une porte, pour l'assistant (présentation, pas une règle). */
const RELIS = 'Relis avec lister_articles_achat ou lire_article_interne_achat, montre le nouvel état à la personne, puis redemande-lui.';
export const SUITES_PORTE = Object.freeze({
  groupe_un_seul_article: 'Avec l’assistant : defaire_article_interne_achat.',
  groupe_a_relire: RELIS, suggestion_introuvable: RELIS, rapprochement_introuvable: RELIS, refus_introuvable: RELIS, deja_rapproche: RELIS, article_introuvable: RELIS, reference_introuvable: RELIS,
  rapprochement_non_valide: 'C’est une suggestion : refuser_suggestion_achat.',
  rapprochement_deja_valide: 'Il est déjà validé : sortir_article_achat.',
  unite_liee_vente: 'Ne la change pas toi-même : dis-le à la personne.',
});
export const NOTE_VOCABULAIRE_PORTE = '(Dans ce message, « article de référence » et « groupe » veulent dire : article interne.)';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COLONNES_LIENS = ['article_fournisseur_id', 'article_reference_id', 'coefficient', 'valide_le', 'suggere_par_ia'];
/** Un nombre LU dans la base (`pg` rend un numeric en texte : '0.040000') ; null s'il n'est pas un nombre fini. */
const nombreLu = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const coefficientLu = (v) => { const n = nombreLu(v); return n !== null && n > 0 ? n : null; };
const espaces = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const arrondi = (v, d = 2) => (v === null ? null : Number(v.toFixed(d)));
/** Un contenu redit à la personne : à la française, sans zéros inutiles (25 ; 0,5). */
const contenuTexte = (c) => (typeof c === 'number' && Number.isFinite(c) ? String(c).replace('.', ',') : '?');
/** Un uuid reçu, en minuscules (la base et les comparaisons d'ici écrivent les uuid en minuscules). */
const minuscules = (v) => (typeof v === 'string' ? v.toLowerCase() : v);
/** Rapport affiché arrondi VERS LE HAUT : jamais « ×5,0 » au-dessus du seuil. */
const rapportAffiche = (r, d = 1) => Math.ceil(r * 10 ** d) / 10 ** d;
const prixValide = (p) => typeof p === 'number' && Number.isFinite(p) && p > 0;

/**
 * Fabrique les onze écritures. Injections (du service de l'assistant, assistant-achats.js) : controler(email, 'ecrire') (compte autorisé AVANT la base) ; transaction(email, lectureSeule,
 * action, travail) ; geste(e, voie, reserver, demande, action) (le service des Achats, voie de l'assistant ; traduit les refus de la porte en ErreurAchats, laisse remonter le plafond
 * du jeton) ; lireDerniersPrix et lireUnites (les aides des lectures C5-1, jamais recopiées) ; journal ; ErreurAchats ; AVERTISSEMENT.
 */
export function creerEcrituresArticles({ controler, transaction, geste, lireDerniersPrix, lireUnites, journal = () => {}, ErreurAchats, AVERTISSEMENT }) {
  const refus = (action, message, code) => { journal({ action, statut: 'refus', code }); return new ErreurAchats(message, code); };

  /** Le message d'une porte, suivi de sa « suite » (et de la note de vocabulaire quand il parle d'« article de référence » ou de « groupe »). */
  function avecSuite(err) {
    if (!(err instanceof ErreurAchats)) return err;
    const suite = SUITES_PORTE[err.code] ?? '';
    const note = /article de référence|groupe/i.test(err.message) ? NOTE_VOCABULAIRE_PORTE : '';
    if (!suite && !note) return err;
    return new ErreurAchats([err.message, suite, note].filter(Boolean).join(' '), err.code, { statut: err.statut });
  }
  /** Une porte ; un refus garde son message, plus la suite pour l'assistant. Le plafond du jeton (ErreurLimite) remonte tel quel. */
  async function porte(e, qui, demande) {
    try { return await geste(e, qui.voie, qui.reserver, demande, demande.action); } catch (err) { throw avecSuite(err); }
  }
  const quiDe = ({ voie = 'assistant', reserver = async () => {} }) => ({ voie, reserver });
  const exigerUuid = (v, message, action) => { if (!UUID.test(String(v ?? ''))) throw refus(action, message, 'introuvable'); };

  /** liste_unites() dans un point de sauvegarde : une liste illisible rend null (la base décidera, comme le repli de l'écran) sans casser la transaction. */
  async function unitesProtegees(cx, cat, action = 'rapprocher_articles') {
    await cx.interroger('savepoint c5_2_unites');
    try {
      const v = await lireUnites(cx, cat);
      await cx.interroger('release savepoint c5_2_unites');
      return v;
    } catch (err) {
      if (err instanceof ErreurAchats) throw err;
      await cx.interroger('rollback to savepoint c5_2_unites');
      await cx.interroger('release savepoint c5_2_unites');
      journal({ action, statut: 'erreur', code: 'unites_illisibles' });
      return null;
    }
  }

  /** Articles de fournisseurs (avec le nom de leur fournisseur) et leurs liens en cours. */
  async function lireArticles(lire, ids) {
    const articles = new Map((await lireParIds(lire, 'articles_fournisseur', 'id', ids, { colonnes: ['id', 'fournisseur_id', 'designation'], tri: ['id'] })).lignes.map((a) => [a.id, a]));
    const idsFo = [...new Set([...articles.values()].map((a) => a.fournisseur_id).filter(Boolean))];
    const fournisseurs = new Map((await lireParIds(lire, 'fournisseurs', 'id', idsFo, { colonnes: ['id', 'nom'], tri: ['id'] })).lignes.map((f) => [f.id, f]));
    const liens = new Map((await lireParIds(lire, 'rapprochements_articles', 'article_fournisseur_id', ids, { colonnes: COLONNES_LIENS, tri: ['article_fournisseur_id'] })).lignes.map((l) => [l.article_fournisseur_id, l]));
    return { articles, fournisseurs, liens };
  }
  /** Les liens d'un article interne (tous, lus en entier : jamais une borne silencieuse). */
  async function lireLiensInterne(lire, idInterne, action) {
    const r = await lireTout(lire, 'rapprochements_articles', { colonnes: COLONNES_LIENS, filtres: [['article_reference_id', `eq.${idInterne}`]], tri: ['article_fournisseur_id'] });
    if (r.coupe) throw refus(action, MESSAGES_ECRITURES.interne_coupe, 'lecture_coupee');
    return r.lignes;
  }
  async function lireInterne(lire, idInterne) {
    return (await lire('articles_reference', { colonnes: ['id', 'nom', 'unite_reference', 'actif'], filtres: [['id', `eq.${idInterne}`]], tri: ['id'], limite: 1 })).lignes[0] ?? null;
  }
  /** Dernier prix (règle de l'écran, sans les factures de test) : { dernierPrix, raison } par article. */
  async function prixDe(lire, ids) {
    const { stats, coupes } = ids.length ? await lireDerniersPrix(lire, ids) : { stats: new Map(), coupes: new Set() };
    const prix = (id) => {
      if (coupes.has(id)) return { dernierPrix: null, raison: RAISONS_ARTICLES.lignes_trop_longues };
      const p = stats.get(id)?.dernierPrix ?? null;
      return { dernierPrix: p, raison: p === null ? MESSAGES_ECRITURES.aucun_prix : null };
    };
    prix.nbIllisibles = (liste) => liste.filter((id) => coupes.has(id)).length;
    return prix;
  }
  /** Désignation et fournisseur d'articles (pour redire les membres déjà validés). */
  async function lireNoms(lire, ids) {
    if (!ids.length) return new Map();
    const { articles, fournisseurs } = await lireArticles(lire, ids);
    return new Map([...articles.values()].map((a) => [a.id, { designation: a.designation ?? null, fournisseur: fournisseurs.get(a.fournisseur_id)?.nom ?? null }]));
  }

  /**
   * Le garde-fou des prix (×5) et la comparaison. `demandes` : [{ id, coefficient, dernierPrix }] (NOUVEAU contenu) ; `autres` : les prix ramenés des membres déjà validés de
   * l'article interne visé, SANS les articles demandés (jamais compté deux fois).
   */
  function controlerPrix(demandes, autres) {
    const controle = controlerPrixGroupe(demandes.map((d) => ({ article_fournisseur_id: d.id, coefficient: d.coefficient })), new Map(demandes.map((d) => [d.id, d.dernierPrix])), autres);
    const tous = [...demandes.map((d) => prixRamene(d.dernierPrix, d.coefficient)), ...autres].filter(prixValide);
    if (tous.length < 2) return { controle, comparaison: null };
    const min = Math.min(...tous), max = Math.max(...tous);
    const ecart = ((max - min) / min) * 100; // NON arrondi : c'est lui qui se compare au seuil de 50 %
    return { controle, ecart, comparaison: { prixMin: min, prixMax: max, ecartPct: arrondi(ecart, 1), rapport: arrondi(max / min, 2) } };
  }
  /** La comparaison, ou null + raison ; un dernier prix illisible (lecture coupée) le dit : l'écart n'a pas pu être vérifié en entier. */
  const champsComparaison = (comparaison, nbIllisibles = 0) => ({
    ...(comparaison ? { comparaison } : { comparaison: null, raisonComparaison: MESSAGES_ECRITURES.pas_assez_de_prix }),
    ...(nbIllisibles > 0 ? { comparaisonIncomplete: true, raisonComparaisonIncomplete: MESSAGES_ECRITURES.prix_illisibles(nbIllisibles) } : {}),
  });
  /** Entre 50 % (écart non arrondi) et ×5 : un avertissement ; au-dessus de ×5 (confirmé) ou jusqu'à 50 % : null. */
  const avertissementPrixDe = ({ comparaison, ecart }) => (comparaison && ecart > ECART_AVERTISSEMENT_PCT && comparaison.prixMax / comparaison.prixMin <= ECART_PRIX_MAX
    ? `Les prix ramenés s’écartent de ${Math.round(ecart)} % : dis-le à la personne.` : null);
  const ecartTexte = (controle, unite) => `de ${nombreFrancais(controle.min)} à ${nombreFrancais(controle.max)} € par ${unite ?? 'unité'} (×${nombreFrancais(rapportAffiche(controle.rapport), 1)})`;
  const phraseEcartFort = (controle, unite) => `Les prix ramenés vont ${ecartTexte(controle, unite)} : un contenu est sans doute faux. Montre ces prix à la personne ; seulement si elle confirme, rappelle l’outil avec confirmeEcartFort: true.`;
  const phraseEcartConfirme = (controle, unite) => `Écart des prix confirmé par la personne : ${ecartTexte(controle, unite)}.`;
  const reponseEcartFort = (controle, unite, articles, extra = {}) => ({
    ok: false, enregistre: false, aConfirmer: true, prixMin: controle.min, prixMax: controle.max, rapport: rapportAffiche(controle.rapport, 2), articles, ...extra,
    message: phraseEcartFort(controle, unite), avertissement: AVERTISSEMENT,
  });
  /** Les membres déjà validés, redits avec leur désignation et leur fournisseur. */
  const membresRendus = (autresPrix, noms) => autresPrix.map((x) => ({ articleFournisseurId: x.id, designation: noms.get(x.id)?.designation ?? null, fournisseur: noms.get(x.id)?.fournisseur ?? null, prixRamene: x.prixRamene }));
  /** Un article tel qu'il est redit à la personne (prix absent : null + raison). */
  function articleRendu(a, fo, contenu, coefficient, prix, extra = {}) {
    const ramene = prixRamene(prix.dernierPrix, coefficient);
    return {
      articleFournisseurId: a.id, designation: a.designation ?? null, fournisseur: fo?.nom ?? null, contenu,
      dernierPrix: prix.dernierPrix, ...(prix.dernierPrix === null ? { raisonDernierPrix: prix.raison } : {}),
      prixRamene: ramene, ...(ramene === null ? { raisonPrixRamene: prix.raison ?? MESSAGES_ECRITURES.aucun_prix } : {}),
      ...extra,
    };
  }
  /** Les membres déjà validés d'un article interne, sans les articles demandés, avec leur prix ramené (coefficient LU converti en nombre). */
  function autresValides(liens, demandes, prix) {
    return liens.filter((l) => l.valide_le && !demandes.has(l.article_fournisseur_id))
      .map((l) => ({ id: l.article_fournisseur_id, prixRamene: prixRamene(prix(l.article_fournisseur_id).dernierPrix, coefficientLu(l.coefficient)) }));
  }

  // ———————————————————— E1 : rapprocher_articles_achat (le bouton « Rapprocher ces N articles »)

  async function rapprocherArticlesAchat({ email, articles, articleInterneId: interneRecu, nom, unite, confirmeEcartFort = false, ...autres }) {
    const action = 'rapprocher_articles';
    const e = await controler(email, 'ecrire');
    const articleInterneId = minuscules(interneRecu);
    const qui = quiDe(autres);
    // 1. Contrôles sans base.
    const liste = (Array.isArray(articles) ? articles : []).map((x) => (x && typeof x === 'object' ? { ...x, articleFournisseurId: minuscules(x.articleFournisseurId) } : x));
    const aInterne = articleInterneId !== undefined && articleInterneId !== null;
    const aCreation = (nom !== undefined && nom !== null) || (unite !== undefined && unite !== null);
    if (aInterne && aCreation) throw refus(action, MESSAGES_ECRITURES.forme_deux, 'forme');
    if (!aInterne && !(typeof nom === 'string' && typeof unite === 'string')) throw refus(action, MESSAGES_ECRITURES.forme_aucune, 'forme');
    if (!liste.length) throw refus(action, MESSAGES_ECRITURES.aucun, 'forme');
    if (liste.length > ARTICLES_MAX) throw refus(action, MESSAGES_ECRITURES.trop, 'forme');
    const ids = liste.map((x) => x?.articleFournisseurId);
    for (const id of ids) exigerUuid(id, MESSAGE_ARTICLE_INTROUVABLE, action);
    if (new Set(ids).size !== ids.length) throw refus(action, MESSAGES_ECRITURES.doublon, 'forme');
    if (aInterne) exigerUuid(articleInterneId, MESSAGE_ARTICLE_INTERNE_INTROUVABLE, action);
    if (!aInterne && liste.length < 2) throw refus(action, MESSAGES_ECRITURES.un_seul, 'un_seul_article');
    const demandes = liste.map((x) => {
      const coefficient = coefficientDepuisContenu(x.contenu);
      if (coefficient === null) throw refus(action, `${MESSAGES_ECRITURES.contenu} Il va de ${nombreFrancais(CONTENU_MIN, 6)} à ${CONTENU_MAX} (article ${x.articleFournisseurId}).`, 'contenu');
      return { id: x.articleFournisseurId, contenu: x.contenu, coefficient };
    });
    let nomPropre = null, unitePropre = null;
    if (!aInterne) {
      nomPropre = espaces(nom);
      unitePropre = String(unite).trim();
      if (!nomPropre || !normaliserTexte(nomPropre)) throw refus(action, MESSAGES_ECRITURES.nom, 'nom');
      if (nomPropre.length > NOM_MAX) throw refus(action, MESSAGES_ECRITURES.nom_long, 'nom');
      if (!unitePropre) throw refus(action, MESSAGES_ECRITURES.unite, 'unite');
      if (unitePropre.length > UNITE_MAX) throw refus(action, MESSAGES_ECRITURES.unite_longue, 'unite');
    }
    const idsDemandes = new Set(ids);

    // 2. Lecture préalable (lecture seule) ; 3. refus avant toute écriture.
    const lu = await transaction(e, true, action, async (lire, cx, cat) => {
      const { articles: parId, fournisseurs, liens } = await lireArticles(lire, ids);
      for (const id of ids) if (!parId.has(id)) throw refus(action, `${MESSAGE_ARTICLE_INTROUVABLE} Identifiant : ${id}.`, 'introuvable');
      let interne = null, liensInterne = [], internesAvant = null, unites = null;
      if (aInterne) {
        interne = await lireInterne(lire, articleInterneId);
        if (!interne) throw refus(action, MESSAGE_ARTICLE_INTERNE_INTROUVABLE, 'introuvable');
        liensInterne = await lireLiensInterne(lire, interne.id, action);
      } else {
        const r = await lireTout(lire, 'articles_reference', { colonnes: ['id', 'nom', 'unite_reference', 'actif'], tri: ['id'] });
        if (r.coupe) throw refus(action, MESSAGES_ECRITURES.internes_coupes, 'lecture_coupee');
        internesAvant = r.lignes;
        const existant = internesAvant.find((x) => normaliserTexte(x.nom) === normaliserTexte(nomPropre));
        if (existant) {
          const n = (await lireLiensInterne(lire, existant.id, action)).length;
          return { existant: { id: existant.id, nom: existant.nom ?? null, unite: existant.unite_reference ?? null, nbArticles: n } };
        }
        unites = await unitesProtegees(cx, cat);
        if (Array.isArray(unites) && !unites.includes(unitePropre)) return { uniteInconnue: unites };
      }
      // Article déjà VALIDÉ dans un AUTRE article interne : l'écran ne propose pas ce déplacement.
      const ailleurs = ids.map((id) => liens.get(id)).filter((l) => l && l.valide_le && l.article_reference_id !== interne?.id);
      if (ailleurs.length) {
        const noms = new Map((await lireParIds(lire, 'articles_reference', 'id', ailleurs.map((l) => l.article_reference_id), { colonnes: ['id', 'nom'], tri: ['id'] })).lignes.map((x) => [x.id, x.nom]));
        return {
          ailleurs: ailleurs.map((l) => ({
            articleFournisseurId: l.article_fournisseur_id, designation: parId.get(l.article_fournisseur_id)?.designation ?? null,
            articleInterneId: l.article_reference_id, articleInterneNom: noms.get(l.article_reference_id) ?? null,
          })),
        };
      }
      const membres = liensInterne.filter((l) => l.valide_le && !idsDemandes.has(l.article_fournisseur_id));
      const prix = await prixDe(lire, [...ids, ...membres.map((l) => l.article_fournisseur_id)]);
      const nomsMembres = await lireNoms(lire, membres.map((l) => l.article_fournisseur_id));
      return { parId, fournisseurs, interne, liensInterne, internesAvant, prix, nomsMembres };
    });

    const existantPhrase = (x) => `« ${x.nom} » existe déjà (unité : ${x.unite}). Pour y ajouter ces articles, rappelle l’outil avec articleInterneId.`;
    if (lu.existant) {
      journal({ action, statut: 'refus', code: 'nom_deja_pris' });
      return { ok: false, enregistre: false, articleInterneExistant: lu.existant, message: existantPhrase(lu.existant), avertissement: AVERTISSEMENT };
    }
    if (lu.uniteInconnue) {
      journal({ action, statut: 'refus', code: 'unite_inconnue' });
      return { ok: false, enregistre: false, unitesPermises: lu.uniteInconnue, message: MESSAGES_ECRITURES.unite_inconnue, avertissement: AVERTISSEMENT };
    }
    if (lu.ailleurs) {
      journal({ action, statut: 'refus', code: 'deja_valide_ailleurs' });
      const liste2 = lu.ailleurs.map((x) => `« ${x.designation ?? x.articleFournisseurId} » est déjà validé dans « ${x.articleInterneNom ?? x.articleInterneId} »`).join(' ; ');
      return { ok: false, enregistre: false, dejaValidesAilleurs: lu.ailleurs, message: `${liste2}. ${MESSAGES_ECRITURES.deja_ailleurs}`, avertissement: AVERTISSEMENT };
    }

    const { parId, fournisseurs, interne, liensInterne, internesAvant, prix, nomsMembres } = lu;
    const uniteInterne = interne ? interne.unite_reference ?? null : unitePropre;
    const rendus = demandes.map((d) => articleRendu(parId.get(d.id), fournisseurs.get(parId.get(d.id).fournisseur_id), d.contenu, d.coefficient, prix(d.id)));
    const autresPrix = autresValides(liensInterne, idsDemandes, prix);
    const verif = controlerPrix(demandes.map((d) => ({ ...d, dernierPrix: prix(d.id).dernierPrix })), autresPrix.map((x) => x.prixRamene));
    const { controle, comparaison } = verif;
    const nbIllisibles = prix.nbIllisibles([...ids, ...autresPrix.map((x) => x.id)]);
    if (controle.aConfirmer && confirmeEcartFort !== true) {
      journal({ action, statut: 'refus', code: 'ecart_fort' });
      return reponseEcartFort(controle, uniteInterne, rendus, { membresDejaValides: membresRendus(autresPrix, nomsMembres), ...champsComparaison(comparaison, nbIllisibles) });
    }

    // 4. Écritures, dans l'ordre de l'écran : la création (s'il le faut), puis une validation par article, dans l'ordre reçu.
    let idInterne = interne?.id ?? null;
    let cree = false;
    const resultats = demandes.map(() => ({ resultat: 'non_tente' }));
    const partiel = (raison, articleInterne) => {
      journal({ action, statut: 'refus', code: 'partiel' });
      const faits = resultats.filter((r) => r.resultat === 'enregistre').length;
      const echec = resultats.findIndex((r) => r.resultat === 'echec');
      const phrases = [];
      if (articleInterne.cree) phrases.push(`L’article interne « ${articleInterne.nom} » a été créé.`);
      phrases.push(`${faits} article(s) sur ${demandes.length} enregistré(s)`);
      if (echec >= 0) phrases[phrases.length - 1] += ` ; l’article ${echec + 1} n’a pas pu l’être (${raison})`;
      phrases[phrases.length - 1] += ` ; ${resultats.filter((r) => r.resultat === 'non_tente').length} non tenté(s). Dis-le à la personne et relis avec lire_article_interne_achat avant de continuer.`;
      return {
        ok: false, partiel: true, enregistre: faits > 0 || articleInterne.cree === true, articleInterne,
        articles: rendus.map((a, i) => ({ ...a, resultat: resultats[i].resultat, ...(resultats[i].raison ? { raison: resultats[i].raison } : {}) })),
        message: phrases.join(' '), avertissement: AVERTISSEMENT,
      };
    };
    if (!idInterne) {
      const r = await porte(e, qui, { action: 'creer_article_reference', nom: nomPropre, unite_reference: unitePropre }); // première écriture : un refus remonte tel quel
      const rendu = typeof r?.article_reference_id === 'string' && UUID.test(r.article_reference_id) ? r.article_reference_id : null;
      if (!rendu) {
        return partiel(MESSAGES_ECRITURES.interne_non_rendu, { id: null, nom: nomPropre, unite: unitePropre, cree: null, raisonCree: `${MESSAGES_ECRITURES.interne_non_rendu} Il a peut-être été créé : relis avec lister_articles_achat.` });
      }
      // creer_article_reference rend l'article EXISTANT quand le nom est déjà pris (sans erreur) : il existait si son identifiant était dans la liste lue avant.
      const avant = internesAvant.find((x) => x.id === rendu);
      if (avant) {
        journal({ action, statut: 'refus', code: 'nom_deja_pris' });
        const existant = { id: avant.id, nom: avant.nom ?? null, unite: avant.unite_reference ?? null, nbArticles: null, raisonNbArticles: 'Relis avec lire_article_interne_achat.' };
        return { ok: false, enregistre: false, articleInterneExistant: existant, message: existantPhrase(existant), avertissement: AVERTISSEMENT };
      }
      idInterne = rendu;
      cree = true;
    }
    const articleInterne = { id: idInterne, nom: interne ? interne.nom ?? null : nomPropre, unite: uniteInterne, cree };
    for (let i = 0; i < demandes.length; i += 1) {
      try {
        await porte(e, qui, { action: 'valider_rapprochement', article_fournisseur_id: demandes[i].id, article_reference_id: idInterne, coefficient: demandes[i].coefficient });
        resultats[i] = { resultat: 'enregistre' };
      } catch (err) {
        if (i === 0 && !cree) throw err; // rien d'écrit : l'erreur de la porte, comme les autres outils
        resultats[i] = { resultat: 'echec', raison: err?.message ?? 'Erreur inconnue.' };
        return partiel(resultats[i].raison, articleInterne);
      }
    }
    const ecartFortConfirme = controle.aConfirmer === true;
    if (ecartFortConfirme) journal({ action, statut: 'ok', code: 'ecart_fort_confirme' });
    return {
      ok: true, enregistre: true, articleInterne, articles: rendus.map((a) => ({ ...a, resultat: 'enregistre' })),
      ...champsComparaison(comparaison, nbIllisibles), ecartFortConfirme, avertissementPrix: ecartFortConfirme ? null : avertissementPrixDe(verif),
      message: `${demandes.length} article(s) enregistré(s) dans l’article interne « ${articleInterne.nom} » (${articleInterne.unite ?? 'unité inconnue'})${cree ? ', créé pour l’occasion' : ''}.${ecartFortConfirme ? ` ${phraseEcartConfirme(controle, uniteInterne)}` : ''}`,
      avertissement: AVERTISSEMENT,
    };
  }

  // ———————————————————— E2 : changer_contenu_article_achat ; E3 : accepter_suggestion_achat

  /** E2 et E3 : un seul article validé vers son article interne, avec le contrôle ×5 sur tout l'article interne. */
  async function validerUn({ action, e, qui, articleFournisseurId: recu, verifier, confirmeEcartFort }) {
    const articleFournisseurId = minuscules(recu);
    exigerUuid(articleFournisseurId, MESSAGE_ARTICLE_INTROUVABLE, action);
    const lu = await transaction(e, true, action, async (lire) => {
      const { articles, fournisseurs, liens } = await lireArticles(lire, [articleFournisseurId]);
      const a = articles.get(articleFournisseurId);
      if (!a) throw refus(action, MESSAGE_ARTICLE_INTROUVABLE, 'introuvable');
      const lien = liens.get(articleFournisseurId) ?? null;
      const liensInterne = lien ? await lireLiensInterne(lire, lien.article_reference_id, action) : [];
      const choix = verifier(lien, liensInterne); // lève le refus de l'outil
      const interne = await lireInterne(lire, lien.article_reference_id);
      if (!interne) throw refus(action, MESSAGE_ARTICLE_INTERNE_INTROUVABLE, 'introuvable');
      const membres = liensInterne.filter((l) => l.valide_le && l.article_fournisseur_id !== articleFournisseurId);
      const prix = await prixDe(lire, [articleFournisseurId, ...membres.map((l) => l.article_fournisseur_id)]);
      const nomsMembres = await lireNoms(lire, membres.map((l) => l.article_fournisseur_id));
      return { a, fo: fournisseurs.get(a.fournisseur_id) ?? null, lien, liensInterne, interne, prix, choix, nomsMembres };
    });
    const { a, fo, lien, liensInterne, interne, prix, choix, nomsMembres } = lu;
    const p = prix(articleFournisseurId);
    const autresPrix = autresValides(liensInterne, new Set([articleFournisseurId]), prix);
    const verif = controlerPrix([{ id: articleFournisseurId, coefficient: choix.coefficient, dernierPrix: p.dernierPrix }], autresPrix.map((x) => x.prixRamene));
    const { controle, comparaison } = verif;
    const nbIllisibles = prix.nbIllisibles([articleFournisseurId, ...autresPrix.map((x) => x.id)]);
    const contenu = choix.contenu ?? contenuDepuisCoefficient(choix.coefficient);
    const rendu = articleRendu(a, fo, contenu, choix.coefficient, p);
    if (controle.aConfirmer && confirmeEcartFort !== true) {
      journal({ action, statut: 'refus', code: 'ecart_fort' });
      return reponseEcartFort(controle, interne.unite_reference ?? null, [rendu], { membresDejaValides: membresRendus(autresPrix, nomsMembres), ...champsComparaison(comparaison, nbIllisibles) });
    }
    await porte(e, qui, { action: 'valider_rapprochement', article_fournisseur_id: articleFournisseurId, article_reference_id: interne.id, coefficient: choix.coefficient });
    const ecartFortConfirme = controle.aConfirmer === true;
    if (ecartFortConfirme) journal({ action, statut: 'ok', code: 'ecart_fort_confirme' });
    return {
      ok: true, enregistre: true, articleInterne: { id: interne.id, nom: interne.nom ?? null, unite: interne.unite_reference ?? null }, article: rendu, lien,
      ...champsComparaison(comparaison, nbIllisibles), ecartFortConfirme, avertissementPrix: ecartFortConfirme ? null : avertissementPrixDe(verif),
      phraseEcart: ecartFortConfirme ? phraseEcartConfirme(controle, interne.unite_reference ?? null) : null,
    };
  }

  async function changerContenuArticleAchat({ email, articleFournisseurId, contenu, confirmeEcartFort = false, ...autres }) {
    const action = 'changer_contenu_article';
    const e = await controler(email, 'ecrire');
    const coefficient = coefficientDepuisContenu(contenu);
    if (coefficient === null) throw refus(action, `${MESSAGES_ECRITURES.contenu} Il va de ${nombreFrancais(CONTENU_MIN, 6)} à ${CONTENU_MAX}.`, 'contenu');
    const r = await validerUn({
      action, e, qui: quiDe(autres), articleFournisseurId, confirmeEcartFort,
      verifier: (lien) => { if (!lien || !lien.valide_le) throw refus(action, MESSAGES_ECRITURES.pas_rapproche, 'pas_rapproche'); return { coefficient, contenu }; },
    });
    if (!r.ok) return r;
    const { lien, phraseEcart, ...reste } = r;
    const ancienCoef = coefficientLu(lien.coefficient);
    const prixAvant = prixRamene(reste.article.dernierPrix, ancienCoef);
    return {
      ...reste, ancienContenu: contenuDepuisCoefficient(ancienCoef), nouveauContenu: contenu,
      ancienPrixRamene: prixAvant, ...(prixAvant === null ? { raisonAncienPrixRamene: reste.article.raisonDernierPrix ?? MESSAGES_ECRITURES.aucun_prix } : {}),
      nouveauPrixRamene: reste.article.prixRamene, ...(reste.article.prixRamene === null ? { raisonNouveauPrixRamene: reste.article.raisonPrixRamene } : {}),
      message: `Contenu changé dans l’article interne « ${reste.articleInterne.nom} » : ${contenuTexte(contenuDepuisCoefficient(ancienCoef))} → ${contenuTexte(contenu)} ${reste.articleInterne.unite ?? ''}`.trim() + `.${phraseEcart ? ` ${phraseEcart}` : ''}`,
      avertissement: AVERTISSEMENT,
    };
  }

  async function accepterSuggestionAchat({ email, articleFournisseurId, contenu, confirmeEcartFort = false, ...autres }) {
    const action = 'accepter_suggestion';
    const e = await controler(email, 'ecrire');
    let coefficientDonne = null;
    if (contenu !== undefined && contenu !== null) {
      coefficientDonne = coefficientDepuisContenu(contenu);
      if (coefficientDonne === null) throw refus(action, `${MESSAGES_ECRITURES.contenu} Il va de ${nombreFrancais(CONTENU_MIN, 6)} à ${CONTENU_MAX}.`, 'contenu');
    }
    const r = await validerUn({
      action, e, qui: quiDe(autres), articleFournisseurId, confirmeEcartFort,
      verifier: (lien, liensInterne) => {
        const id = lien?.article_fournisseur_id;
        // Règle de l'écran (etatsDesArticles) : une suggestion = un lien non validé dont l'article interne a au moins 2 liens.
        const etat = lien ? etatsDesArticles([id], liensInterne.some((l) => l.article_fournisseur_id === id) ? liensInterne : [...liensInterne, lien]).get(id).etat : 'a_rapprocher';
        if (etat !== 'suggere') throw refus(action, MESSAGES_ECRITURES.pas_de_suggestion, 'pas_de_suggestion');
        if (coefficientDonne !== null) return { coefficient: coefficientDonne, contenu };
        // Le coefficient de la suggestion, TEL QUEL (pg le rend en texte : converti en nombre, jamais recalculé depuis un contenu arrondi).
        const coefficient = coefficientLu(lien.coefficient);
        if (coefficient === null) throw refus(action, MESSAGES_ECRITURES.pas_de_suggestion, 'pas_de_suggestion');
        return { coefficient, contenu: null };
      },
    });
    if (!r.ok) return r;
    const { lien, phraseEcart, ...reste } = r;
    return {
      ...reste,
      message: `Suggestion acceptée : l’article est validé dans l’article interne « ${reste.articleInterne.nom} »${reste.article.contenu !== null ? `, contenu ${contenuTexte(reste.article.contenu)} ${reste.articleInterne.unite ?? ''}`.trimEnd() : ''}.${phraseEcart ? ` ${phraseEcart}` : ''}`,
      avertissement: AVERTISSEMENT,
    };
  }

  // ———————————————————— E4 : refuser_suggestion_achat ; E5 : oublier_refus_achat

  async function refuserSuggestionAchat({ email, articleFournisseurId: recu, confirmeLesDeux = false, ...autres }) {
    const action = 'refuser_suggestion';
    const e = await controler(email, 'ecrire');
    const articleFournisseurId = minuscules(recu);
    const qui = quiDe(autres);
    exigerUuid(articleFournisseurId, MESSAGE_ARTICLE_INTROUVABLE, action);
    // Lecture seule : la règle de l'écran « les 2 suggestions » (un article interne sans article validé et avec exactement 2 liens serait défait). Le reste : la porte décide.
    const autre = await transaction(e, true, action, async (lire) => {
      const lien = (await lire('rapprochements_articles', { colonnes: COLONNES_LIENS, filtres: [['article_fournisseur_id', `eq.${articleFournisseurId}`]], tri: ['article_fournisseur_id'], limite: 1 })).lignes[0] ?? null;
      if (!lien || lien.valide_le) return null;
      const liens = await lireLiensInterne(lire, lien.article_reference_id, action);
      if (liens.length !== 2 || liens.some((l) => l.valide_le)) return null;
      const l2 = liens.find((l) => l.article_fournisseur_id !== articleFournisseurId);
      if (!l2) return null;
      const { articles, fournisseurs } = await lireArticles(lire, [l2.article_fournisseur_id]);
      const a = articles.get(l2.article_fournisseur_id);
      return { articleFournisseurId: l2.article_fournisseur_id, designation: a?.designation ?? null, fournisseur: a ? fournisseurs.get(a.fournisseur_id)?.nom ?? null : null };
    });
    if (autre && confirmeLesDeux !== true) {
      journal({ action, statut: 'refus', code: 'a_confirmer' });
      return { ok: false, enregistre: false, aConfirmer: true, autreArticle: autre, message: MESSAGES_ECRITURES.deux_suggestions, avertissement: AVERTISSEMENT };
    }
    await porte(e, qui, { action: 'refuser_suggestion', article_fournisseur_id: articleFournisseurId });
    if (!autre) return { ok: true, articleFournisseurId, message: MESSAGES_ECRITURES.refusee, avertissement: AVERTISSEMENT };
    try {
      await porte(e, qui, { action: 'refuser_suggestion', article_fournisseur_id: autre.articleFournisseurId });
    } catch (err) {
      journal({ action, statut: 'refus', code: 'partiel' });
      return {
        ok: false, partiel: true, enregistre: true,
        articles: [{ articleFournisseurId, resultat: 'enregistre' }, { articleFournisseurId: autre.articleFournisseurId, resultat: 'echec', raison: err?.message ?? 'Erreur inconnue.' }],
        message: `La 1re suggestion est refusée ; la 2e n’a pas pu l’être (${err?.message ?? 'erreur inconnue'}). Dis-le à la personne et relis avec lister_articles_achat avant de continuer.`,
        avertissement: AVERTISSEMENT,
      };
    }
    return { ok: true, articlesRefuses: [articleFournisseurId, autre.articleFournisseurId], message: MESSAGES_ECRITURES.deux_refusees, avertissement: AVERTISSEMENT };
  }

  async function oublierRefusAchat({ email, articleFournisseurId: af, articleInterneId: ai, ...autres }) {
    const e = await controler(email, 'ecrire');
    const articleFournisseurId = minuscules(af), articleInterneId = minuscules(ai);
    await porte(e, quiDe(autres), { action: 'oublier_refus_suggestion', article_fournisseur_id: articleFournisseurId, article_reference_id: articleInterneId });
    return { ok: true, articleFournisseurId, articleInterneId, message: MESSAGES_ECRITURES.refus_oublie, avertissement: AVERTISSEMENT };
  }

  // ———————————————————— E6a : sortir_article_achat ; E6b : defaire_article_interne_achat ; E7 : renommer_article_interne_achat ; E8 : marquer_sans_equivalent_achat

  async function sortirArticleAchat({ email, articleFournisseurId: recu, ...autres }) {
    const e = await controler(email, 'ecrire');
    const articleFournisseurId = minuscules(recu);
    await porte(e, quiDe(autres), { action: 'dissocier_rapprochement', article_fournisseur_id: articleFournisseurId });
    return { ok: true, articleFournisseurId, message: MESSAGES_ECRITURES.sorti, avertissement: AVERTISSEMENT };
  }

  /** L'outil ne relit PAS la liste : c'est la base qui compare ce que la personne a vu à ce qui existe (groupe_a_relire). */
  async function defaireArticleInterneAchat({ email, articleInterneId: recu, articleFournisseurIds, ...autres }) {
    const e = await controler(email, 'ecrire');
    const articleInterneId = minuscules(recu);
    const ids = Array.isArray(articleFournisseurIds) ? articleFournisseurIds.map(minuscules) : articleFournisseurIds;
    if (Array.isArray(ids) && new Set(ids).size !== ids.length) throw refus('defaire_groupe', MESSAGES_ECRITURES.doublon, 'forme');
    await porte(e, quiDe(autres), { action: 'defaire_groupe', article_reference_id: articleInterneId, article_fournisseur_ids: ids });
    const n = Array.isArray(ids) ? ids.length : 0;
    return { ok: true, articleInterneId, nbArticlesSortis: n, message: `L’article interne est défait : ${n} article(s) en sont sortis et redeviennent à rapprocher.`, avertissement: AVERTISSEMENT };
  }

  async function renommerArticleInterneAchat({ email, articleInterneId: recu, nom, ...autres }) {
    const e = await controler(email, 'ecrire');
    const articleInterneId = minuscules(recu);
    const propre = espaces(nom);
    if (!propre || !normaliserTexte(propre)) throw refus('renommer_reference', MESSAGES_ECRITURES.nom, 'nom');
    if (propre.length > NOM_MAX) throw refus('renommer_reference', MESSAGES_ECRITURES.nom_long, 'nom');
    await porte(e, quiDe(autres), { action: 'renommer_reference', id: articleInterneId, nom: propre });
    return { ok: true, articleInterneId, nom: propre, message: `Article interne renommé : « ${propre} ».`, avertissement: AVERTISSEMENT };
  }

  async function marquerSansEquivalentAchat({ email, articleFournisseurId: recu, ...autres }) {
    const e = await controler(email, 'ecrire');
    const articleFournisseurId = minuscules(recu);
    const r = await porte(e, quiDe(autres), { action: 'marquer_sans_equivalent', article_fournisseur_id: articleFournisseurId });
    const idInterne = typeof r?.article_reference_id === 'string' && UUID.test(r.article_reference_id) ? r.article_reference_id : null;
    return {
      ok: true, articleFournisseurId, articleInterneId: idInterne, ...(idInterne ? {} : { raisonArticleInterneId: `${MESSAGES_ECRITURES.interne_non_rendu} Relis avec lister_articles_achat.` }),
      message: MESSAGES_ECRITURES.sans_equivalent, avertissement: AVERTISSEMENT,
    };
  }

  // ———————————————————— E9 : noter_article_interne_achat ; E10 : changer_unite_article_interne_achat (C5-3)

  /** Une note de 5 mots au plus (la seule règle de l'outil) ; tout le reste (vide, trop longue, caractère non permis, article introuvable) est refusé par la base. */
  async function noterArticleInterneAchat({ email, articleInterneId: recu, texte, ...autres }) {
    const action = 'ajouter_note_article_reference';
    const e = await controler(email, 'ecrire');
    const articleInterneId = minuscules(recu);
    const propre = typeof texte === 'string' ? rognerNoteArticle(texte) : '';
    const nbMots = propre ? propre.split(/[\s\u00a0\u202f]+/).filter(Boolean).length : 0;
    if (nbMots > NOTE_MOTS_MAX) throw refus(action, MESSAGES_ECRITURES.note_longue, 'note_longue');
    const r = await porte(e, quiDe(autres), { action, article_reference_id: articleInterneId, texte });
    const noteId = typeof r?.note_id === 'string' && UUID.test(r.note_id) ? r.note_id : null;
    return {
      ok: true, articleInterneId, noteId, ...(noteId ? {} : { raisonNoteId: MESSAGES_ECRITURES.note_id_non_rendu }), texte: propre,
      message: MESSAGES_ECRITURES.note_ajoutee, avertissement: AVERTISSEMENT,
    };
  }

  /** Changer l'unité : la base refuse (unité hors liste, lien avec le Catalogue de vente). Les contenus déjà validés ne sont PAS recalculés : l'outil rend la liste à revoir. */
  async function changerUniteArticleInterneAchat({ email, articleInterneId: recu, unite, ...autres }) {
    const action = 'changer_unite_reference';
    const e = await controler(email, 'ecrire');
    const articleInterneId = minuscules(recu);
    const introuvable = `${MESSAGE_ARTICLE_INTERNE_INTROUVABLE} ${RELIS}`;
    exigerUuid(articleInterneId, introuvable, action);
    const unitePropre = typeof unite === 'string' ? unite.trim() : '';
    if (!unitePropre) throw refus(action, MESSAGES_ECRITURES.unite, 'unite');
    if (unitePropre.length > UNITE_MAX) throw refus(action, MESSAGES_ECRITURES.unite_longue, 'unite');
    const lu = await transaction(e, true, action, async (lire, cx, cat) => {
      const interne = await lireInterne(lire, articleInterneId);
      if (!interne) throw refus(action, introuvable, 'introuvable');
      const liens = await lireLiensInterne(lire, interne.id, action);
      const unites = await unitesProtegees(cx, cat, action);
      if (Array.isArray(unites) && !unites.includes(unitePropre)) return { uniteInconnue: unites };
      return { interne, validesIds: liens.filter((l) => l.valide_le).map((l) => l.article_fournisseur_id) };
    });
    if (lu.uniteInconnue) {
      journal({ action, statut: 'refus', code: 'unite_inconnue' });
      return { ok: false, enregistre: false, unitesPermises: lu.uniteInconnue, message: MESSAGES_ECRITURES.unite_inconnue, avertissement: AVERTISSEMENT };
    }
    await porte(e, quiDe(autres), { action, id: articleInterneId, unite_reference: unitePropre });
    // On ne devine pas si c'est « la même » unité : on relit (lecture seule). Relecture impossible : on redit ce que la base a accepté.
    let uniteApres = unitePropre;
    try { uniteApres = (await transaction(e, true, action, async (lire) => lireInterne(lire, articleInterneId)))?.unite_reference ?? unitePropre; } catch (err) { if (err instanceof ErreurAchats) throw err; journal({ action, statut: 'erreur', code: 'relecture_unite' }); }
    const uniteAvant = lu.interne.unite_reference ?? null;
    if (uniteApres === uniteAvant) return { ok: true, change: false, articleInterneId, message: MESSAGES_ECRITURES.unite_identique, avertissement: AVERTISSEMENT };
    const nb = lu.validesIds.length;
    const nom = lu.interne.nom ?? null;
    const aRevoir = nb === 0 ? MESSAGES_ECRITURES.rien_a_revoir
      : `Les contenus des ${nb} article(s) validé(s) n’ont pas changé : ils sont peut-être faux dans la nouvelle unité. Relis-les avec lire_article_interne_achat et corrige-les un par un avec changer_contenu_article_achat, après l’accord de la personne. Les unités lues sur les factures et les prix ne changent pas. Les décisions de hausse déjà prises restent dans l’ancienne unité : dis-le à la personne.`;
    return {
      ok: true, change: true, articleInterne: { id: articleInterneId, nom, uniteAvant, uniteApres },
      contenusARevoir: { nb, articleFournisseurIds: lu.validesIds.slice(0, IDENTIFIANTS_REVOIR_MAX), ...(nb > IDENTIFIANTS_REVOIR_MAX ? { raisonIncomplet: `Seuls les ${IDENTIFIANTS_REVOIR_MAX} premiers identifiants sont rendus : relis l’article interne.` } : {}) },
      message: `Unité de l’article interne « ${nom ?? articleInterneId} » : ${uniteAvant ?? '?'} → ${uniteApres}. ${aRevoir}`, avertissement: AVERTISSEMENT,
    };
  }

  return {
    rapprocherArticlesAchat, changerContenuArticleAchat, accepterSuggestionAchat, refuserSuggestionAchat, oublierRefusAchat,
    sortirArticleAchat, defaireArticleInterneAchat, renommerArticleInterneAchat, marquerSansEquivalentAchat,
    noterArticleInterneAchat, changerUniteArticleInterneAchat,
  };
}
