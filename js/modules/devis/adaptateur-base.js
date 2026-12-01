// A50 (29/11/2026, PREMIÈRE TRANCHE : le Catalogue) : adaptateur qui fait parler les écrans de Devis 0.1 (bordereau.js, editeur-ouvrage.js, reglages-familles.js,
// champ-famille.js) à la base SQL, par les portes EXISTANTES du serveur (la fonction appelable `devisBase`, mêmes actions que les écrans de Devis 0.2.0).
// Règle de Jérôme (« faire évoluer sans rien perdre ») : on garde les écrans de 0.1, on ne change que l'endroit où l'on lit et écrit.
//  - Ce fichier est PUR (aucun accès à Firebase ni au DOM) : `appeler(demande)` est injecté (la fonction devisBase en vrai, une fausse porte dans les tests).
//  - Il remplit la MÊME copie en mémoire que donnees.js (`etat.articles`, `etat.familles`, `etat.usages`…) sous la forme de 0.1, et expose les mêmes fonctions
//    d'écriture (creerArticle, majArticle, majArticles, activerArticle, creerFamille, renommerFamille, activerFamille), avec les mêmes réponses.
//  - Les règles de saisie restent celles de 0.1 (plans d'articles.js et de familles.js : mêmes messages) ; le serveur revérifie tout.
//  - Traductions : type 0.1 <-> code de la base (types-base.js) ; famille de départ « famille-3 » <-> uuid de la base (colonne cle_depart) ; `modifieLe` gardé
//    en mémoire et renvoyé comme « attendu » (garde « modifié entre-temps » du serveur).
//  - Portes manquantes (rien n'est écrit, un message le dit) : prix de vente forcé d'un ouvrage, ordre des composants, compteur d'utilisation.
//  - Unités : la base range une forme normalisée (m2, m3, l, ens) ; l'écran reçoit la forme de 0.1 (m², m³, L, ensemble) ; une unité part telle que tapée (le serveur normalise).
//  - Lecture tout ou rien : un ouvrage illisible met toute la lecture en échec (jamais un ouvrage montré sans ses composants) ; message de lecture pris dans une liste fermée.
// Choisi par le réglage de l'espace (source-donnees.js, fermé par défaut) : sans lui, ce fichier n'est jamais chargé et rien ne change.
import * as A from './articles.js';
import * as F from './familles.js';
import { versBase, depuisBase } from '../devisbase/types-base.js';
import {
  chargerCatalogue, preparerArticle, classerErreurAppel, ErreurReponse,
  MESSAGE_ETEINT, MESSAGE_SESSION, MESSAGE_ACCES, MESSAGE_SOUCI, MESSAGE_NON_BRANCHE, MESSAGE_PAS_BRANCHEE, MESSAGE_PAS_INSTALLE, MESSAGE_LECTURE,
} from '../devisbase/logique.js';

export const MESSAGE_PORTE_PRIX_FORCE = 'Le prix de vente forcé ne peut pas encore être enregistré dans la base : rien n’a été changé. Laisse le champ vide pour l’instant.';
export const MESSAGE_PORTE_ORDRE = 'L’ordre des composants ne peut pas encore être changé dans la base : rien n’a été changé. Ajoute les nouveaux composants à la fin.';
export const MESSAGE_ECRITURE_PARTIELLE = 'Une partie seulement a été enregistrée : vérifie la composition, puis réessaie.';
/** Création d'un ouvrage dont un composant est refusé : l'article EXISTE dans la base ; on ne le recrée jamais, on le complète depuis la liste. */
export const MESSAGE_OUVRAGE_CREE_INCOMPLET = 'L’article a bien été créé, mais sa composition n’est pas complète : ouvre-le depuis la liste (« Composition ») pour la compléter.';
/** Quitter le type « ouvrage » efface le prix de vente forcé : la base ne sait pas encore l'effacer (porte manquante), on refuse avant toute écriture. */
export const MESSAGE_PORTE_PRIX_FORCE_TYPE = 'Cet article a un prix de vente forcé, que la base ne sait pas encore effacer : il ne peut pas encore changer de type. Rien n’a été changé.';

/** Erreur réseau ou refus de la fonction → Error au message lisible (jamais le texte technique). */
function erreurLisible(e) {
  const { message } = classerErreurAppel(e);
  return Object.assign(new Error(message), { code: e?.code });
}

/** Réponse refusée du service ({ ok: false, erreurs }) → erreurs par champ (au moins `general`). */
const erreursDe = (r) => (r?.erreurs && typeof r.erreurs === 'object' && Object.keys(r.erreurs).length ? r.erreurs : { general: 'La base a refusé l’enregistrement : recharge la page, puis réessaie.' });
const premiereErreur = (erreurs) => Object.values(erreurs)[0];

/** Unités de la base → forme du menu de 0.1 (lecture seulement) ; toute autre unité est rendue telle quelle. */
export const UNITES_BASE_VERS_ECRAN = Object.freeze({ m2: 'm²', m3: 'm³', l: 'L', ens: 'ensemble' });
const uniteEcran = (u) => (Object.hasOwn(UNITES_BASE_VERS_ECRAN, u) ? UNITES_BASE_VERS_ECRAN[u] : u);

/** Messages de lecture que l'écran peut montrer tels quels (liste fermée : jamais un texte technique). */
const MESSAGES_LECTURE_MONTRES = Object.freeze([MESSAGE_SESSION, MESSAGE_ACCES, MESSAGE_SOUCI, MESSAGE_NON_BRANCHE, MESSAGE_PAS_BRANCHEE, MESSAGE_PAS_INSTALLE, MESSAGE_LECTURE]);
/** Erreur de lecture → message de l'avis (« Devis 0.2.0 n'est pas allumé » devient « pas encore branché » ; tout autre texte : '' = l'avis de 0.1). */
function messageDeLecture(e) {
  const message = typeof e?.message === 'string' ? e.message : '';
  if (message === MESSAGE_ETEINT) return MESSAGE_NON_BRANCHE;
  return MESSAGES_LECTURE_MONTRES.includes(message) ? message : '';
}

/**
 * `appeler(demande)` : rend les données de la réponse ; `etat` : la copie en mémoire de donnees.js ; `notifier()` : prévient les écrans ;
 * `estActif()` : faux après l'arrêt du module (génération de donnees.js) : une lecture encore en route n'écrit alors plus rien dans `etat`.
 * Rend { charger, lirePourExport, creerArticle, majArticle, majArticles, activerArticle, creerFamille, renommerFamille, activerFamille, idBaseFamille }.
 */
export function creerAdaptateurCatalogue({ appeler, etat, notifier = () => {}, estActif = () => true }) {
  /** id écran → { uuid, modifieLe } ; uuid → id écran (les familles de départ gardent leur id de 0.1, « famille-3 », par cle_depart). */
  let famillesBase = new Map();
  let ecranDeUuid = new Map();
  /** id d'article → { modifieLe, composants: [{ articleId, quantite }] dans l'ordre de la base }. */
  let articlesBase = new Map();
  /** Relectures sérialisées : une seule à la fois ; une demande pendant qu'elle tourne en fait refaire UNE après (jamais deux lectures qui se croisent). */
  let lectureEnCours = null;
  let relire = false;
  /** Vrai quand la base n'a encore aucune famille : on montre les sept familles de départ de 0.1 et on les pose au premier geste qui en a besoin. */
  let departAPoser = false;

  const appel = async (demande) => {
    try { return await appeler(demande); } catch (e) { throw erreurLisible(e); }
  };
  /** uuid d'une famille → id écran, d'après la table `ecran` (celle de l'adaptateur par défaut ; l'export passe la sienne). */
  const idEcranFamille = (uuid, ecran = ecranDeUuid) => (uuid ? ecran.get(uuid) ?? uuid : '');
  /** id écran d'une famille → uuid de la base (vide → vide ; inconnu → tel quel, le serveur le refusera). */
  const idBaseFamille = (id) => (id ? famillesBase.get(id)?.uuid ?? id : id);

  function familleEcran(f, ecran = ecranDeUuid) {
    const id = f.cleDepart || f.id;
    return { id, nom: f.nom, actif: f.actif !== false, ...(f.parentId ? { parentId: idEcranFamille(f.parentId, ecran) } : {}) };
  }

  /** Article de la base → forme de 0.1 ; `tables` : { ecran (uuid → id écran des familles), articles (id → { composants }) } (celles de l'adaptateur par défaut). */
  function articleEcran(brut, tables = { ecran: ecranDeUuid, articles: articlesBase }) {
    const a = preparerArticle(brut);
    const type = depuisBase(a.type);
    const composants = tables.articles.get(a.id)?.composants;
    return {
      id: a.id, code: a.code, libelle: a.libelle, unite: uniteEcran(a.unite), prixAchat: a.prixAchat, tauxTva: a.tauxTva,
      ...(type ? { type } : {}),
      ...(type === 'ouvrage' ? { composants: composants ?? [] } : {}),
      ...(a.prixVenteForce !== null ? { prixVenteForce: a.prixVenteForce } : {}),
      ...(a.marge !== null ? { marge: a.marge } : {}),
      ...(a.reference ? { reference: a.reference } : {}),
      ...(a.marque ? { marque: a.marque } : {}),
      ...(a.familleId ? { familleId: idEcranFamille(a.familleId, tables.ecran) } : {}),
      actif: a.actif, creeLe: a.creeLe, modifieLe: a.modifieLe,
    };
  }

  /**
   * Relit tout le catalogue (familles, articles, composition des ouvrages) et remplit la copie en mémoire, puis prévient les écrans.
   * Tout ou rien : un ouvrage illisible met toute la lecture en échec ; la liste et les tables d'avant restent alors telles quelles.
   */
  function charger() {
    if (lectureEnCours) { relire = true; return lectureEnCours; }
    lectureEnCours = (async () => {
      try {
        do { relire = false; await lireUneFois(); } while (relire && estActif());
      } finally { lectureEnCours = null; }
    })();
    return lectureEnCours;
  }

  /**
   * Lecture complète du catalogue, PURE : ne touche ni `etat` ni les tables de l'adaptateur. Tout ou rien : un ouvrage illisible met toute la lecture en échec.
   * Rend { familles, articles (forme de 0.1, composants des ouvrages compris), incomplet, aucuneFamille, famillesLues, ecranLu, nouveaux (tables internes) }.
   */
  async function lireCatalogue() {
    const { familles, articles, incomplet } = await chargerCatalogue(appel);
    const famillesLues = new Map();
    const ecranLu = new Map();
    for (const f of familles) {
      const id = f.cleDepart || f.id;
      famillesLues.set(id, { uuid: f.id, modifieLe: f.modifieLe });
      ecranLu.set(f.id, id);
    }
    // Composition des ouvrages : lister_articles ne rend que le résumé ; lire_ouvrage donne les composants (un appel par ouvrage : porte manquante notée dans la PR).
    const nouveaux = new Map();
    for (const brut of articles) nouveaux.set(brut.id, { modifieLe: brut.modifieLe, composants: null });
    for (const brut of articles.filter((x) => x.type === 'compose')) {
      const r = await appel({ action: 'lire_ouvrage', id: brut.id });
      // Jamais un ouvrage montré sans ses composants (« Enregistrer » dans la fenêtre Composition les renverrait une deuxième fois).
      if (r?.ok !== true || !Array.isArray(r.composants)) throw new ErreurReponse();
      nouveaux.get(brut.id).composants = [...r.composants].sort((x, y) => (Number(x.ordre) || 0) - (Number(y.ordre) || 0)).map((c) => ({ articleId: c.composantId, quantite: Number(c.quantite) }));
      if (r.article?.modifieLe) nouveaux.get(brut.id).modifieLe = r.article.modifieLe;
    }
    const aucuneFamille = familles.length === 0;
    return {
      familles: aucuneFamille ? F.famillesDe(null) : familles.map((f) => familleEcran(f, ecranLu)),
      articles: articles.map((brut) => articleEcran(brut, { ecran: ecranLu, articles: nouveaux })),
      incomplet: incomplet === true, aucuneFamille, famillesLues, ecranLu, nouveaux,
    };
  }

  /**
   * Limite 6 : lecture FRAÎCHE pour les sauvegardes (jamais la copie en mémoire, qui peut avoir du retard), sans toucher `etat` ni les tables de l'adaptateur.
   * Rend { articles, familles, incomplet, aucuneFamille } (forme de 0.1, désactivés compris). Toute erreur remonte avec un message lisible (aucun fichier).
   */
  async function lirePourExport() {
    try {
      const { articles, familles, incomplet, aucuneFamille } = await lireCatalogue();
      return { articles, familles, incomplet, aucuneFamille };
    } catch (e) {
      throw Object.assign(new Error(messageDeLecture(e) || MESSAGE_LECTURE), { code: e?.code, exportLisible: true });
    }
  }

  /** Une lecture complète. Après l'arrêt du module (`estActif()` faux), elle n'écrit plus rien dans `etat` et ne prévient personne. */
  async function lireUneFois() {
    try {
      const lu = await lireCatalogue();
      if (!estActif()) return;
      // Les tables internes ne changent qu'ici, après toutes les lectures (sinon, après un échec, elles ne correspondraient plus à la liste affichée).
      famillesBase = lu.famillesLues;
      ecranDeUuid = lu.ecranLu;
      departAPoser = lu.aucuneFamille;
      articlesBase = lu.nouveaux;
      etat.familles = lu.familles;
      etat.articles = lu.articles;
      etat.catalogueIncomplet = lu.incomplet;
      if (etat.catalogueIncomplet) console.warn('Devis (base) : le catalogue dépasse 5 000 articles, la liste est incomplète');
      etat.pret = true;
      etat.erreurLecture = false;
      etat.messageLecture = '';
    } catch (e) {
      if (!estActif()) return;
      console.warn('Devis (base) : le catalogue ne se charge pas', e?.code);
      etat.erreurLecture = true;
      etat.messageLecture = messageDeLecture(e);
      etat.pret = true;
    }
    // Porte manquante : aucun compteur d'utilisation dans la base. La colonne « Utilisation » montre un tiret (même affichage qu'un compteur illisible en 0.1).
    etat.usages = new Map();
    etat.usagesPrets = true;
    etat.erreurLectureUsages = true;
    notifier();
  }

  /** Les sept familles de départ sont posées dans la base au premier geste qui en a besoin (0.1 les montre toujours d'office). */
  async function poserDepartSiBesoin() {
    if (!departAPoser) return;
    await appel({ action: 'poser_familles_depart' }); // déjà posées par un autre écran : refus sans gravité, la relecture suffit
    await charger();
  }

  const reglesArticles = () => ({ articles: etat.articles, familles: etat.familles, reglages: etat.reglages });
  const attenduArticle = (id) => articlesBase.get(id)?.modifieLe ?? etat.articles.find((a) => a.id === id)?.modifieLe ?? '';

  /** Champs de 0.1 → champs de la base (seulement ceux donnés) : type traduit, famille traduite ; jamais composants, prix forcé ni actif. */
  function versChampsBase(valeurs) {
    const champs = {};
    for (const k of ['libelle', 'unite', 'prixAchat', 'code', 'tauxTva', 'marge', 'reference', 'marque']) if (k in valeurs) champs[k] = valeurs[k];
    if ('familleId' in valeurs) champs.familleId = idBaseFamille(valeurs.familleId) || '';
    if ('type' in valeurs) champs.type = valeurs.type ? versBase(valeurs.type) : '';
    return champs;
  }

  /**
   * Gestes de composition pour passer de `avant` à `apres` ([{ articleId, quantite }]) : retraits, puis quantités changées, puis ajouts (à la fin, dans l'ordre demandé).
   * Rend { gestes } ou { erreur } si l'ordre des composants gardés change, ou si un nouveau composant est placé avant un ancien (porte manquante : ordre).
   */
  function gestesComposition(avant, apres) {
    const ids = (l) => l.map((c) => c.articleId);
    const garde = new Set(ids(apres));
    const anciens = new Set(ids(avant));
    const restants = ids(avant).filter((id) => garde.has(id));
    const premierNouveau = apres.findIndex((c) => !anciens.has(c.articleId));
    const anciensDansApres = ids(apres).filter((id) => anciens.has(id));
    const nouveauAvantAncien = premierNouveau !== -1 && apres.slice(premierNouveau).some((c) => anciens.has(c.articleId));
    if (JSON.stringify(restants) !== JSON.stringify(anciensDansApres) || nouveauAvantAncien) return { erreur: MESSAGE_PORTE_ORDRE };
    const gestes = [];
    for (const c of avant) if (!garde.has(c.articleId)) gestes.push({ action: 'retirer_composant', composantId: c.articleId });
    for (const c of apres) {
      const ancien = avant.find((x) => x.articleId === c.articleId);
      if (ancien && Number(ancien.quantite) !== Number(c.quantite)) gestes.push({ action: 'modifier_composant', composantId: c.articleId, quantite: c.quantite });
      if (!ancien) gestes.push({ action: 'ajouter_composant', composantId: c.articleId, quantite: c.quantite });
    }
    return { gestes };
  }

  /** Joue les gestes de composition un par un (chaque réponse donne le nouvel « attendu »). Rend {} ou { erreurs, refus } (le premier refus arrête ; `refus` = son texte seul). */
  async function composer(ouvrageId, gestes, attendu) {
    let date = attendu;
    for (const [i, g] of gestes.entries()) {
      const r = await appel({ action: g.action, articleComposeId: ouvrageId, composantId: g.composantId, ...(g.action === 'retirer_composant' ? {} : { quantite: String(g.quantite) }), attendu: date });
      if (r?.ok !== true) {
        const erreurs = erreursDe(r);
        return { erreurs: { composants: i > 0 ? `${premiereErreur(erreurs)} ${MESSAGE_ECRITURE_PARTIELLE}` : premiereErreur(erreurs) }, refus: premiereErreur(erreurs) };
      }
      date = r.article?.modifieLe ?? date;
    }
    return {};
  }

  // ———————————————————— articles

  /** Comme donnees.js : `{ erreurs, id }`. */
  async function creerArticle(saisie) {
    const { valeurs, erreurs } = A.validerArticle(saisie, reglesArticles());
    if (Object.keys(erreurs).length) return { erreurs, id: null };
    if (valeurs.prixVenteForce !== null) return { erreurs: { prixVenteForce: MESSAGE_PORTE_PRIX_FORCE }, id: null };
    if (valeurs.familleId) await poserDepartSiBesoin();
    // Création : seulement les champs remplis (un ouvrage n'a jamais de prix d'achat).
    const article = Object.fromEntries(Object.entries(versChampsBase(valeurs))
      .filter(([k, v]) => v !== null && v !== '' && !(k === 'prixAchat' && valeurs.type === 'ouvrage')));
    const r = await appel({ action: 'creer_article', article });
    if (r?.ok !== true) return { erreurs: erreursDe(r), id: null };
    const id = r.article?.id;
    let resultat = { erreurs: {}, id };
    if (valeurs.type === 'ouvrage' && valeurs.composants?.length) {
      const c = await composer(id, valeurs.composants.map((x) => ({ action: 'ajouter_composant', composantId: x.articleId, quantite: x.quantite })), r.article?.modifieLe);
      // L'article existe déjà : l'écran ne doit jamais le recréer (un `id` avec des erreurs = « créé, à compléter depuis la liste »), et on le dit toujours.
      if (c.erreurs) resultat = { erreurs: { composants: `${c.refus} ${MESSAGE_OUVRAGE_CREE_INCOMPLET}` }, id };
    }
    await charger();
    return resultat;
  }

  /** Comme donnees.js : `{ erreurs, patch }`. */
  async function majArticle(id, patch) {
    const plan = A.planMajArticle(id, patch, reglesArticles());
    if (Object.keys(plan.erreurs).length) return { erreurs: plan.erreurs, patch: {} };
    const net = plan.patch;
    if (!Object.keys(net).length) return { erreurs: {}, patch: {} };
    const courant = etat.articles.find((a) => a.id === id);
    // Prix de vente forcé : aucune porte ne l'écrit (porte manquante). Le garder tel quel ne bloque pas ; le changer est refusé avant toute écriture.
    if ('prixVenteForce' in net && (net.prixVenteForce ?? null) !== (courant?.prixVenteForce ?? null)) {
      // Prix effacé parce que l'article quitte le type « ouvrage » (planMajArticle) : ce n'est pas le champ du prix que l'utilisateur a touché.
      const quitteOuvrage = !('prixVenteForce' in (patch ?? {})) && net.prixVenteForce === null && courant?.type === 'ouvrage';
      if (quitteOuvrage) return { erreurs: { ['familleId' in (patch ?? {}) ? 'familleId' : 'type']: MESSAGE_PORTE_PRIX_FORCE_TYPE }, patch: {} };
      return { erreurs: { prixVenteForce: MESSAGE_PORTE_PRIX_FORCE }, patch: {} };
    }
    let gestes = [];
    if (Array.isArray(net.composants)) {
      const g = gestesComposition(articlesBase.get(id)?.composants ?? courant?.composants ?? [], net.composants);
      if (g.erreur) return { erreurs: { composants: g.erreur }, patch: {} };
      gestes = g.gestes;
    }
    const { composants: _c, prixVenteForce: _f, ...reste } = net;
    if ('familleId' in reste && reste.familleId) await poserDepartSiBesoin();
    let attendu = attenduArticle(id);
    if (Object.keys(reste).length) {
      const r = await appel({ action: 'modifier_article', id, patch: versChampsBase(reste), attendu });
      if (r?.ok !== true) { await charger(); return { erreurs: erreursDe(r), patch: {} }; }
      attendu = r.article?.modifieLe ?? attendu;
    }
    if (gestes.length) {
      const c = await composer(id, gestes, attendu);
      if (c.erreurs) { await charger(); return { erreurs: c.erreurs, patch: {} }; }
    }
    await charger();
    return { erreurs: {}, patch: net };
  }

  /** Comme donnees.js : `{ erreurs }` par article. Les plans sont tous contrôlés avant la première écriture ; ensuite les écritures partent une par une (la base n'a pas de lot commun). */
  async function majArticles(lots) {
    const erreurs = {};
    for (const { id, patch } of lots) {
      const plan = A.planMajArticle(id, patch, reglesArticles());
      if (Object.keys(plan.erreurs).length) erreurs[id] = plan.erreurs;
    }
    if (Object.keys(erreurs).length) return { erreurs };
    for (const { id, patch } of lots) {
      const r = await majArticle(id, patch);
      if (Object.keys(r.erreurs).length) return { erreurs: { [id]: r.erreurs } };
    }
    return { erreurs: {} };
  }

  /** Comme donnees.js : `{ erreurs }`. */
  async function activerArticle(id, actif) {
    const plan = A.planActiverArticle(id, actif, { articles: etat.articles, familles: etat.familles });
    if (Object.keys(plan.erreurs).length) return { erreurs: plan.erreurs };
    if (!Object.keys(plan.patch).length) return { erreurs: {} };
    const r = await appel({ action: 'activer_article', id, actif, attendu: attenduArticle(id) });
    await charger();
    return r?.ok === true ? { erreurs: {} } : { erreurs: erreursDe(r) };
  }

  // ———————————————————— familles (réponses de donnees.js : `{ erreur, famille }`)

  async function creerFamille(nom, parentId) {
    const plan = F.planCreationFamille(nom, etat.familles, { parentId, nouvelId: () => 'nouvelle' });
    if (plan.erreur) return { erreur: plan.erreur, famille: null };
    await poserDepartSiBesoin();
    const r = await appel({ action: 'creer_famille', nom, parentId: idBaseFamille(parentId) });
    if (r?.ok !== true) { await charger(); return { erreur: premiereErreur(erreursDe(r)), famille: null }; }
    await charger();
    return { erreur: null, famille: etat.familles.find((f) => f.id === idEcranFamille(r.famille?.id)) ?? null };
  }

  async function renommerFamille(id, nom) {
    const plan = F.planRenommerFamille(id, nom, etat.familles);
    if (plan.erreur) return { erreur: plan.erreur, famille: null };
    await poserDepartSiBesoin();
    const r = await appel({ action: 'renommer_famille', id: idBaseFamille(id), nom, attendu: famillesBase.get(id)?.modifieLe ?? '' });
    await charger();
    return r?.ok === true ? { erreur: null, famille: etat.familles.find((f) => f.id === id) ?? null } : { erreur: premiereErreur(erreursDe(r)), famille: null };
  }

  async function activerFamille(id, actif) {
    const plan = F.planDesactiverFamille(id, etat.familles, actif);
    if (plan.erreur) return { erreur: plan.erreur, famille: null };
    await poserDepartSiBesoin();
    const r = await appel({ action: 'activer_famille', id: idBaseFamille(id), actif, attendu: famillesBase.get(id)?.modifieLe ?? '' });
    await charger();
    return r?.ok === true ? { erreur: null, famille: etat.familles.find((f) => f.id === id) ?? null } : { erreur: premiereErreur(erreursDe(r)), famille: null };
  }

  return { charger, lirePourExport, creerArticle, majArticle, majArticles, activerArticle, creerFamille, renommerFamille, activerFamille, idBaseFamille, gestesComposition };
}
