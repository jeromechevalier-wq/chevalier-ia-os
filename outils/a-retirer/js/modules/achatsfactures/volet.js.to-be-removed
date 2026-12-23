// Volet « Fournisseurs, Chantiers, Articles » de « l'application Factures » (27/11/2026, maquette v3) : il s'ouvre à droite sur ordinateur (la facture reste visible derrière),
// et monte du bas sur téléphone. En haut : trois boutons pour passer d'une liste à l'autre, et la croix. Pas d'onglets à mémoriser : on ferme avec la croix, on rouvre par le grand bouton.
// Quand une FICHE est ouverte, les trois boutons disparaissent : il ne reste que « ← » (retour à la liste) et la croix.
// « + Fournisseur » et « + Chantier » (28/11/2026) : le bouton suit la liste active. PR A18 : l'onglet Articles a deux parties, « Articles de référence » (bouton « + Article »,
// fiche avec « Modifier » du nom ; l'unité de référence sous cadenas) et « Articles des fournisseurs » (lus sur les factures, lecture seule, bulle A17).
// Fiche d'un fournisseur ou d'un chantier : d'abord en lecture, puis « Modifier », « Enregistrer » / « Annuler » (fiche.js : la mise en page ne bouge pas). Fiche d'un article du fournisseur : lecture seule.
// A53 (29/11/2026) : la fiche fournisseur vit dans achatscommun/fiche-fournisseur.js (la même sur l'écran Fournisseurs). PR A18 (migration 021) : fiche fournisseur, « Modifier » le nom et l'e-mail ; chaque agence a son crayon (fenêtre : nom, ville, SIRET s'il est vide) et « + Agence ». Base Supabase,
// ou base sans 021 (e-mail illisible) : « Modifier » grisé avec la bulle « Pas encore possible avec cette base. », sans crayon ni « + Agence ».
// LECTURES et ÉCRITURES : seulement par donnees-appli.js (client de la base ; actions métier existantes). Trois cas partout : chargement, cas vide, cas d'erreur avec « Réessayer ».
// IBAN (12/12/2026) : simple information, il ne se tape pas dans la fiche (cadenas) ; la fiche montre l'IBAN (masqué) et « + N autres », sans pastille ni geste.
// CLAVIER : à l'ouverture le focus va sur le premier bouton du volet ; après chaque redessin d'une fiche, sur son titre ; à la fermeture, il revient au bouton d'où l'on a ouvert.
// Échap ferme le volet (sauf si une fenêtre est ouverte : Échap ferme alors la fenêtre). Sur téléphone le volet est une fenêtre (role="dialog", aria-modal) et la page ne défile pas derrière.
import { h, icone, iconeInfo, remplir, toast } from '../../os/ui.js';
import { champRecherche } from '../crm/barre-liste.js';
import { creerFiche } from '../achatscommun/fiche.js';
import { fenetreAction } from '../achatscommun/fenetre-action.js';
import { champsAgenceDepuis, verifierChampsAgence } from './agences.js';
import { dateFr, nomFournisseur, SANS_FOURNISSEUR, DUREE_MESSAGE } from './logique.js';
import { bulleCadenas } from '../achatscommun/cadenas.js';
import { libelleUniteMenu } from '../achatscommun/unite-achat.js';
import { etiquetteTest } from '../achatscommun/essai.js';
import { fournirClients } from '../achatscommun/clients-chantiers.js';
import { PHRASE_ARTICLE_FOURNISSEUR, LIBELLE_CODE_CREATION } from '../achatscommun/cles-metier.js';
import { PHRASE_IBAN } from '../achatscommun/fiche-fournisseur-logique.js';
import { creerFicheFournisseur, pastille, titreFiche } from '../achatscommun/fiche-fournisseur.js';
import { initiales, correspond, verifierChantierFiche, verifierChantierCreation, champsChantierModifies, LIBELLE_STATUT_CHANTIER, OBJET_DU_VOLET, plusSelonModeEmploi, lignesSelonModeEmploi, saisieSelonModeEmploi,
  verifierNouvelleReference, nomRange, nomCompare, MESSAGE_NOM_REFERENCE_PRIS, MESSAGE_REFERENCES_ILLISIBLES, referenceExistaitDeja, LIMITES_FICHES } from './logique-appli.js';
import { fenetreNouveauFournisseur } from '../achatscommun/fenetre-fournisseur.js';
import { messageCree } from '../achatscommun/nouveau-fournisseur.js';
import { creerChargeurUnites, champUniteRepli, menuUniteAchat } from '../achatscommun/menu-unite.js';

export const ONGLETS = Object.freeze([['fournisseurs', 'Fournisseurs', 'building-2'], ['chantiers', 'Chantiers', 'folder-kanban'], ['articles', 'Articles', 'tag']]);
const TITRE = Object.fromEntries(ONGLETS.map(([id, libelle]) => [id, libelle]));
const VIDE_SANS_PLUS = { fournisseurs: 'Aucun fournisseur pour l’instant. Ils naissent des factures lues.', chantiers: 'Aucun chantier pour l’instant.' };
/** Le bouton « + » de chaque liste : [data-action, libellé]. PR A18 : « + Article » crée un article de référence (fenêtre). */
const PLUS = { fournisseurs: ['nouveau-fournisseur', 'Fournisseur'], chantiers: ['nouveau-chantier', 'Chantier'], articles: ['nouvel-article', 'Article interne'] };
const VIDE = { fournisseurs: 'Aucun fournisseur pour l’instant. Ils naissent des factures lues, ou du bouton « + Fournisseur ».', chantiers: 'Aucun chantier pour l’instant. Ajoute le premier avec le bouton « + Chantier ».', articles: 'Aucun article des fournisseurs pour l’instant. Ils naissent des lignes des factures.', references: 'Aucun article interne pour l’instant. Ajoute le premier avec le bouton « + Article ».' };
const ERREUR = { fournisseurs: 'Impossible de lire les fournisseurs. Vérifie ta connexion, puis réessaie.', chantiers: 'Impossible de lire les chantiers. Vérifie ta connexion, puis réessaie.', articles: 'Impossible de lire les articles. Vérifie ta connexion, puis réessaie.', references: 'Impossible de lire les articles internes. Vérifie ta connexion, puis réessaie.' };
// C3-2a (15/12/2026) : le cadenas A18 est levé (décision Q1 du 15/12/2026) ; l'unité de référence se change sur la fiche de l'article interne, JAMAIS depuis une facture (le cadenas reste ici).
export const PHRASE_UNITE = 'L’unité de référence se change sur la fiche de l’article interne (✎).';
/** Le détail d'une ligne de liste quand il n'y a rien à dire (la ligne est un bouton : pas de ⓘ dedans, la raison en toutes lettres, jamais un tiret seul). */
export const TEXTES_SANS_DETAIL = Object.freeze({ reference: 'Unité non renseignée', chantier: 'Statut et client non renseignés', article: 'Fournisseur et référence non lus' });
/** Règle du 02/12/2026 (« – » suivi d'un ⓘ) : le texte de la bulle des lignes sans valeur des fiches du volet (lignes qui ne se modifient pas ici). */
export const BULLES_VOLET = Object.freeze({
  unite: 'Unité de référence non renseignée : elle se change sur la fiche de l’article interne (✎).',
  article: 'Non lu sur les factures de cet article.',
  code: 'Code non renseigné : la base l’attribue à la création du chantier.',
  statut: 'Statut non renseigné : il se règle dans l’écran Chantiers.',
});
const NOTE_PERIMEE = 'La liste n’a pas pu être relue : elle n’est peut-être pas à jour.';
const TELEPHONE = '(max-width: 767px)';
const CLASSE_PAGE_FIGEE = 'af-volet-ouvert'; // posée sur <html> : sur téléphone, la page ne défile pas derrière le volet (css/achatsfactures-appli.css)

/**
 * `donnees()` : creerDonneesAppli ; `lireFournisseurs()` : renvoie la liste DÉJÀ préparée par l'application (partagée avec les bandeaux de la pile), ou null si elle n'est pas lue ;
 * `rechargerFournisseurs()` : la relit (après une écriture) ; `surEcriture()` : prévient l'application qu'une donnée a changé (la facture affichée est relue en silence) ; `surEtat(ouvert)` ;
 * `boutonRepli()` : le bouton qui reçoit le focus à la fermeture quand celui d'où l'on a ouvert n'existe plus (le grand bouton « Fournisseurs, Chantiers, Articles »).
 * Renvoie { element, voile, ouvrir(onglet), ouvrirFiche(type, id), ouvrirNouveau(facture), fermer(), estOuvert(), rafraichir(), arreter() }.
 */
export function creerVolet({ donnees, etatFournisseurs, rechargerFournisseurs, surEcriture = () => {}, surEtat = () => {}, boutonRepli = () => null, surModeEmploi = () => {} }) {
  let vivant = true;
  let ouvert = false;
  let onglet = 'fournisseurs';
  let vue = 'liste'; // liste | fiche | nouveau
  let cle = null; // identifiant de la fiche ouverte
  let depuisFacture = null; // facture qui pré-remplit « Nouveau fournisseur »
  let jetonNouveau = 0; // un numéro par formulaire « Nouveau chantier » dessiné : la fin d'un envoi n'agit que sur SON formulaire (jamais sur une nouvelle saisie après fermeture et réouverture)
  let recherche = '';
  const numeros = { chantiers: 0, articles: 0, references: 0 }; // un compteur PAR liste : la lecture d'une liste ne rend jamais caduque celle de l'autre (sinon sa roue tourne sans fin)
  const cache = { chantiers: { etat: 'vide', lignes: [], perime: false }, articles: { etat: 'vide', lignes: [], perime: false }, references: { etat: 'vide', lignes: [], perime: false } }; // etat : vide | chargement | ok | erreur ; perime : la dernière relecture a échoué, les anciennes lignes sont gardées
  let ficheReference = false; // PR A18 : la fiche ouverte dans l'onglet Articles est celle d'un article interne (sinon, d'un article fournisseur)
  let origine = null; // l'élément qui avait le focus à l'ouverture : il le retrouve à la fermeture
  let origineAction = null; // son `data-action`, pour le retrouver s'il a été redessiné entre-temps
  // Mode d'emploi de la base (PR 2b) : lu dès la création du volet (avant qu'on l'ouvre, en général) ; null tant qu'il n'est pas lu ou s'il n'existe pas (l'écran reste alors comme avant).
  // Une panne passagère est réessayée à l'ouverture suivante (3 essais au plus) ; une absence (ancienne base, 403, 404, vide) ne l'est pas.
  let modeEmploi = null;
  let modeEmploiEnCours = false;
  let modeEmploiFini = false;
  let modeEmploiEssais = 0;

  const tete = h('div', { class: 'af-volet-tete' });
  const corps = h('div', { class: 'af-volet-corps' });
  const element = h('aside', { class: 'af-volet', hidden: true, tabIndex: -1, 'aria-label': 'Fournisseurs, Chantiers, Articles', dataset: { role: 'volet' } }, tete, corps);
  const voile = h('div', { class: 'af-voile', hidden: true, dataset: { role: 'voile-volet' }, onclick: () => fermer() });
  const croix = () => h('button', { type: 'button', class: 'bouton-icone', 'aria-label': 'Fermer le volet', title: 'Fermer', dataset: { action: 'fermer-volet' }, onclick: () => fermer() }, icone('x', { taille: 18 }));

  // ------------------------------------------------------------ lecture des listes (chantiers, articles) ; les fournisseurs viennent de l'application
  /** L'onglet Articles lit ses deux listes (articles des fournisseurs, articles de référence) ; les autres onglets, la leur. */
  function chargerOnglet(quoi, forcer = false) { void charger(quoi, forcer); if (quoi === 'articles') void charger('references', forcer); }
  const ongletDe = (quoi) => (quoi === 'references' ? 'articles' : quoi);
  async function charger(quoi, forcer = false) {
    if (quoi === 'fournisseurs') { if (forcer || etatFournisseurs().etat === 'erreur') { const p = rechargerFournisseurs(); dessiner(); await p; } return; } // à la fin de la lecture, l'application appelle `rafraichir` (jamais par-dessus une saisie)
    const c = cache[quoi];
    if (!forcer && (c.etat === 'ok' || c.etat === 'chargement')) return;
    const n = ++numeros[quoi];
    const avant = c.lignes;
    cache[quoi] = { etat: 'chargement', lignes: avant, perime: false };
    if (vue !== 'nouveau') dessiner(); // jamais pendant un formulaire de création : il serait refait vide et « Enregistrer » redeviendrait actif (second chantier possible) ; la fiche en modification, elle, a besoin de ce redessin
    try {
      const lignes = await (quoi === 'chantiers' ? donnees().lireChantiers() : quoi === 'references' ? donnees().lireReferences() : donnees().lireArticles());
      if (!vivant || n !== numeros[quoi]) return;
      cache[quoi] = { etat: 'ok', lignes, perime: false };
    } catch (e) {
      if (!vivant || n !== numeros[quoi]) return;
      console.warn(`Volet : lecture des ${quoi} impossible`, e?.code ?? e?.message);
      // Relecture en échec alors qu'une liste était déjà là (après un enregistrement réussi, par exemple) : on garde les anciennes lignes, avec un mot et « Réessayer » ; jamais « fiche introuvable ».
      cache[quoi] = avant.length ? { etat: 'ok', lignes: avant, perime: true } : { etat: 'erreur', lignes: [], perime: false };
    }
    if (onglet === ongletDe(quoi) && !saisieEnCours()) dessiner();
  }
  /**
   * Lit le mode d'emploi une seule fois. Il n'arrive qu'APRÈS le premier dessin (le volet ne l'attend jamais) ; à son arrivée, le volet est redessiné, sauf pendant une saisie
   * (il s'appliquera au prochain dessin). Aucun message en cas d'échec : `lireModeEmploi` rend null et l'écran reste comme avant.
   */
  async function chargerModeEmploi() {
    if (!vivant || modeEmploiFini || modeEmploiEnCours || modeEmploiEssais >= 3) return;
    let d = null;
    try { d = donnees(); } catch { d = null; }
    if (typeof d?.lireModeEmploi !== 'function') return;
    modeEmploiEnCours = true; modeEmploiEssais += 1;
    let r;
    try { r = await d.lireModeEmploi({ essai: true }); } catch { r = { mode: null, definitif: false }; }
    modeEmploiEnCours = false;
    if (!vivant) return;
    modeEmploiFini = r.definitif || !!r.mode;
    if (!r.mode) return;
    modeEmploi = r.mode;
    surModeEmploi(); // l'application redessine ses bandeaux (bouton « Ajouter » d'un nouveau fournisseur)
    if (ouvert && !saisieEnCours() && vue !== 'nouveau') dessiner();
  }
  // « + Fournisseur » et « + Chantier » suivent le mode d'emploi (vrais sans lui). « + Article » (A18) crée un article de référence : il ne dépend pas du mode d'emploi des articles des
  // fournisseurs (eux naissent des factures), toujours montré.
  const plus = (quoi) => (quoi === 'articles' ? { montrer: true, phrase: null } : plusSelonModeEmploi(modeEmploi, OBJET_DU_VOLET[quoi], !!PLUS[quoi]));
  /** Pas de « + » parce que la base ne le permet pas : à sa place, la phrase de la base (gris et « i », règle « limite » de docs/consignes-ui.md). */
  const sansPlus = (quoi) => { if (!PLUS[quoi]) return null; const p = plus(quoi); return !p.montrer && p.phrase ? h('span', { class: 'af-sans-plus aide', dataset: { role: 'sans-plus' } }, 'Pas d’ajout ici', iconeInfo(p.phrase, 'Pas d’ajout ici')) : null; };
  const selonBase = (quoi, lignes) => lignesSelonModeEmploi(modeEmploi, OBJET_DU_VOLET[quoi], lignes);

  /** Une fiche est en cours de modification : une lecture qui finit ne la redessine pas (la saisie serait perdue). */
  const saisieEnCours = () => vue !== 'liste' && !!corps.querySelector('[data-role="fiche"][data-mode="modification"]');
  const etatDe = (quoi) => (quoi === 'fournisseurs' ? etatFournisseurs() : cache[quoi]);

  // ------------------------------------------------------------ dessin
  const visible = (el) => !!el && el.isConnected && el.getClientRects().length > 0;
  const poserFocus = (el) => { try { el?.focus({ preventScroll: false }); } catch { /* élément retiré entre-temps */ } };

  /**
   * Redessine le volet. Le focus clavier ne se perd jamais derrière le volet : `focus: 'ouverture'` le pose sur le premier bouton ; sinon, s'il était dans le volet (ou nulle part :
   * l'élément qui le portait vient d'être redessiné), il va sur le titre de la fiche, ou sur le bouton de la liste active (ou reste dans la recherche). S'il est ailleurs dans la page, on n'y touche pas.
   */
  function dessiner({ focus = 'garder' } = {}) {
    if (!vivant || !ouvert) return;
    const actif = document.activeElement;
    const dedans = !actif || actif === document.body || element.contains(actif);
    const recherchait = !!actif && element.contains(actif) && actif.matches?.('input[type="search"]');
    const curseur = recherchait ? actif.selectionStart : null;
    element.dataset.vue = vue;
    element.dataset.onglet = onglet;
    if (vue === 'liste') dessinerListe();
    else if (vue === 'nouveau') dessinerNouveau();
    else dessinerFiche();
    if (focus === 'ouverture') { poserFocus(tete.querySelector('button') ?? element); return; }
    if (!dedans || document.querySelector('.voile-dialogue')) return; // une fenêtre ouverte garde son focus
    if (vue !== 'liste') { poserFocus(corps.querySelector('[data-role="fiche-titre"]') ?? tete.querySelector('button')); return; }
    const champ = recherchait ? corps.querySelector('input[type="search"]') : null;
    if (champ) { poserFocus(champ); try { champ.setSelectionRange(curseur, curseur); } catch { /* type de champ sans sélection */ } return; }
    poserFocus(tete.querySelector('button.actif') ?? tete.querySelector('button'));
  }

  function teteListe() {
    remplir(tete,
      h('div', { class: 'af-seg', role: 'group', 'aria-label': 'Choisir la liste', dataset: { role: 'volet-onglets' } }, ONGLETS.map(([id, libelle, ic]) => h('button', {
        type: 'button', class: onglet === id ? 'actif' : '', 'aria-pressed': String(onglet === id), dataset: { onglet: id },
        onclick: () => { if (onglet === id) return; onglet = id; recherche = ''; dessiner(); chargerOnglet(id); },
      }, icone(ic, { taille: 16 }), h('span', {}, libelle)))),
      croix());
  }

  /** En-tête d'une fiche ou d'un formulaire : « ← » (retour à la liste) et la croix, jamais les trois boutons. */
  function teteFiche(type) {
    remplir(tete,
      h('button', { type: 'button', class: 'af-retour', 'aria-label': `Retour à la liste : ${TITRE[type]}`, title: 'Retour à la liste', dataset: { action: 'retour-liste-volet' },
        onclick: () => { vue = 'liste'; onglet = type; cle = null; ficheReference = false; depuisFacture = null; dessiner(); chargerOnglet(type); } }, icone('chevron-left', { taille: 16 }), TITRE[type]),
      croix());
  }

  const etatBloc = (role, attr, ...contenu) => h('div', { class: 'etat-vide carte-section', role, dataset: attr }, ...contenu);

  function dessinerListe() {
    teteListe();
    const e = etatDe(onglet);
    const boite = champRecherche({ placeholder: 'Rechercher…', libelleAria: `Rechercher dans ${TITRE[onglet]}`, valeur: recherche, surSaisie: (v) => { recherche = v; if (zoneArticles) zoneArticles(); else remplir(zone, lignes()); } });
    const zone = h('div', { class: 'af-liste-zone' });
    const outils = h('div', { class: 'af-volet-outils' }, boite.element,
      // occupe: false : ouvre une fenêtre et attend l'utilisateur (la fenêtre travaille, pas ce bouton)
      PLUS[onglet] && plus(onglet).montrer ? h('button', { occupe: false, type: 'button', class: 'bouton bouton-principal', dataset: { action: PLUS[onglet][0] }, onclick: () => (onglet === 'articles' ? nouvelArticle() : onglet === 'fournisseurs' && peutModifierFiches() ? nouveauFournisseur() : ouvrirNouveau(null, onglet)) }, icone('plus', { taille: 16 }), PLUS[onglet][1]) : sansPlus(onglet));
    function lignes() {
      if (e.etat === 'chargement' || e.etat === 'vide') return h('div', { class: 'chargement-bloc', role: 'status', dataset: { etat: 'chargement' } }, h('span', { class: 'rond-chargement' }), h('span', { class: 'aide' }, 'Chargement…'));
      if (e.etat === 'erreur') return etatBloc('alert', { etat: 'erreur' }, h('p', { class: 'mon-espace-erreur' }, ERREUR[onglet]),
        h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer' }, onclick: () => charger(onglet, true) }, icone('refresh-cw', { taille: 16 }), 'Réessayer'));
      if (e.lignes.length === 0) return etatBloc('status', { etat: 'vide' }, h('p', {}, VIDE_SANS_PLUS[onglet] && !plus(onglet).montrer ? VIDE_SANS_PLUS[onglet] : VIDE[onglet]));
      const visibles = e.lignes.filter((x) => correspond(texteDe(x), recherche));
      if (visibles.length === 0) return etatBloc('status', { etat: 'sans-resultat' }, h('p', {}, 'Rien ne correspond à ta recherche.'));
      return h('ul', { class: 'af-liste', dataset: { role: 'volet-liste' } }, visibles.map(ligne));
    }
    if (onglet === 'articles') {
      // PR A18 : deux parties, chacune avec ses états (chargement, erreur + Réessayer, vide, sans résultat) ; la recherche filtre les deux.
      const parties = () => [
        h('section', { class: 'af-partie', dataset: { role: 'partie-references' } }, h('h3', { class: 'af-titre-sec' }, 'Articles internes'), notePerimee('references'), blocListe('references')),
        h('section', { class: 'af-partie', dataset: { role: 'partie-articles' } }, h('h3', { class: 'af-titre-sec' }, 'Articles fournisseurs',
          bulleCadenas(PHRASE_ARTICLE_FOURNISSEUR, 'Articles', 'articles')), notePerimee('articles'), blocListe('articles')), // A17 : la bulle des articles lus sur les factures
      ];
      remplir(corps, outils, zone);
      remplir(zone, parties());
      zoneArticles = () => remplir(zone, parties());
      return;
    }
    zoneArticles = null;
    remplir(corps, outils, notePerimee(onglet), zone);
    remplir(zone, lignes());
  }
  let zoneArticles = null; // redessine les deux parties de l'onglet Articles après une saisie dans la recherche

  /** Une liste de l'onglet Articles (`quoi` : references | articles), avec ses états. Les articles des fournisseurs gardent `data-role="volet-liste"`. */
  function blocListe(quoi) {
    const c = cache[quoi];
    const attr = (etat) => ({ etat, liste: quoi });
    if (c.etat === 'chargement' || c.etat === 'vide') return h('div', { class: 'chargement-bloc', role: 'status', dataset: attr('chargement') }, h('span', { class: 'rond-chargement' }), h('span', { class: 'aide' }, 'Chargement…'));
    if (c.etat === 'erreur') return etatBloc('alert', attr('erreur'), h('p', { class: 'mon-espace-erreur' }, ERREUR[quoi]),
      h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer' }, onclick: () => charger(quoi, true) }, icone('refresh-cw', { taille: 16 }), 'Réessayer'));
    if (c.lignes.length === 0) return etatBloc('status', attr('vide'), h('p', {}, VIDE[quoi]));
    const visibles = c.lignes.filter((x) => correspond(texteDe(x, quoi), recherche));
    if (visibles.length === 0) return etatBloc('status', attr('sans-resultat'), h('p', {}, 'Rien ne correspond à ta recherche.'));
    return h('ul', { class: 'af-liste', dataset: { role: quoi === 'references' ? 'volet-liste-references' : 'volet-liste' } }, visibles.map((x) => ligne(x, quoi)));
  }

  const texteDe = (x, quoi = onglet) => (quoi === 'fournisseurs' ? `${x.nom} ${x.siren ?? ''}` : quoi === 'chantiers' ? `${x.nom} ${x.code ?? ''} ${x.client ?? ''}`
    : quoi === 'references' ? `${x.nom ?? ''} ${x.unite_reference ?? ''}` : `${x.designation ?? ''} ${x.reference ?? ''} ${x.fournisseur ?? ''}`);

  /**
   * Texte long (règle commune du 27/11/2026, docs/consignes-ui.md) : le titre et le détail vont à la ligne, 2 lignes au plus, puis « … » (classe `texte-2-lignes`) ;
   * le texte entier est dans l'infobulle de la ligne (au survol) et dans la fiche (au clic).
   */
  const textes = (titre, detail) => h('span', { class: 'af-grandit' }, h('b', { class: 'texte-2-lignes', dataset: { role: 'ligne-titre' } }, titre), h('span', { class: 'aide texte-2-lignes', dataset: { role: 'ligne-detail' } }, detail));

  function ligne(x, quoi = onglet) {
    let contenu; let titre; let detail;
    if (quoi === 'references') {
      titre = x.nom ?? 'Article interne sans nom';
      // Une ligne de liste est un bouton : pas de ⓘ dedans (cas 6 et 7) ; la raison est écrite en toutes lettres, jamais un tiret seul.
      detail = [x.unite_reference ? `Unité : ${libelleUniteMenu(x.unite_reference)}` : null, x.actif === false ? 'mis de côté' : null].filter(Boolean).join(' · ') || TEXTES_SANS_DETAIL.reference;
      contenu = [pastille(icone('bookmark', { taille: 16 })), textes(titre, detail)];
    } else if (onglet === 'fournisseurs') {
      titre = x.nom;
      detail = x.nbFactures === null ? 'Factures non lues' : `${x.nbFactures} facture${x.nbFactures > 1 ? 's' : ''}${x.derniere ? ` · dernière le ${dateFr(x.derniere)}` : ''}`;
      contenu = [pastille(initiales(x.nom)), textes(titre, detail), x.essai ? etiquetteTest() : null];
    } else if (onglet === 'chantiers') {
      titre = x.nom;
      detail = [LIBELLE_STATUT_CHANTIER[x.statut] ?? x.statut, x.client].filter(Boolean).join(' · ') || TEXTES_SANS_DETAIL.chantier;
      contenu = [pastille(icone('folder-kanban', { taille: 16 })), textes(titre, detail), x.code ? h('span', { class: 'aide' }, x.code) : null];
    } else {
      titre = x.designation?.trim() || x.reference || 'Article fournisseur sans nom';
      detail = [x.fournisseur, x.reference ? `Réf. ${x.reference}` : null].filter(Boolean).join(' · ') || TEXTES_SANS_DETAIL.article;
      contenu = [pastille(icone('tag', { taille: 16 })), textes(titre, detail), x.unite ? h('span', { class: 'aide' }, x.unite) : null];
    }
    const infobulle = [titre, Object.values(TEXTES_SANS_DETAIL).includes(detail) ? null : detail].filter(Boolean).join('\n');
    return h('li', {}, h('button', { type: 'button', class: 'af-ligne', title: infobulle, dataset: { fiche: x.id }, onclick: () => { vue = 'fiche'; cle = x.id; ficheReference = quoi === 'references'; dessiner(); } }, contenu));
  }

  /** Une liste gardée après une relecture en échec : un mot, et « Réessayer ». */
  const notePerimee = (quoi) => (quoi !== 'fournisseurs' && cache[quoi]?.perime ? h('p', { class: 'aide af-perime', role: 'status', dataset: { role: 'liste-perimee' } }, NOTE_PERIMEE, ' ',
    h('button', { type: 'button', class: 'af-lien-mini', dataset: { action: 'reessayer' }, onclick: () => (saisieEnCours() ? undefined : charger(quoi, true)) }, 'Réessayer')) : null); // jamais par-dessus une saisie en cours (elle serait jetée)
  const roue = () => h('div', { class: 'chargement-bloc', role: 'status', dataset: { etat: 'chargement' } }, h('span', { class: 'rond-chargement' }), h('span', { class: 'aide' }, 'Chargement…'));
  const introuvable = (type) => { teteFiche(type); remplir(corps, etatBloc('status', { etat: 'vide' }, h('p', {}, 'Cette fiche est introuvable : elle a peut-être été retirée.'))); };
  /** La fiche ne peut pas être montrée parce que la lecture a échoué (ce n'est PAS « introuvable ») : le message, et « Réessayer ». */
  const ficheIllisible = (type, quoi = type) => { teteFiche(type); remplir(corps, etatBloc('alert', { etat: 'erreur' }, h('p', { class: 'mon-espace-erreur' }, ERREUR[quoi]),
    h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer' }, onclick: () => charger(quoi, true) }, icone('refresh-cw', { taille: 16 }), 'Réessayer'))); };

  /**
   * PR A18 : fiche d'un article de référence. « Modifier » change le NOM seul (même identifiant : les articles déjà liés suivent) ; l'unité de référence est sous cadenas
   * (elle se change seulement sur la fiche de l'article interne, C3-2a). Nom pris par un autre article de référence : le message, la saisie est gardée.
   */
  function dessinerReference() {
    teteFiche('articles');
    const x = cache.references.lignes.find((l) => l.id === cle);
    if (!x) { const etat = cache.references.etat; if (etat === 'chargement' || etat === 'vide') remplir(corps, roue()); else if (etat === 'erreur') ficheIllisible('articles', 'references'); else introuvable('articles'); return; }
    const fiche = creerFiche({
      lignes: [
        { cle: 'nom', libelle: 'Nom', valeur: x.nom ?? '—', modifiable: true },
        { cle: 'unite_reference', libelle: 'Unité de référence', valeur: x.unite_reference ? libelleUniteMenu(x.unite_reference) : '—', // C3-2a : le mot du menu, comme la fiche de l'article interne
          cadenas: PHRASE_UNITE, manque: BULLES_VOLET.unite },
        ...(x.actif === false ? [{ cle: 'actif', libelle: 'État', valeur: 'Mis de côté' }] : []),
      ],
      surEnregistrer: async ({ nom }) => {
        if (nomRange(nom) === nomRange(x.nom)) { dessiner(); return; } // rien n'a changé : rien n'est envoyé
        const probleme = verifierNouvelleReference({ nom }, cache.references.lignes, x.id);
        if (probleme) throw new Error(probleme);
        await donnees().renommerReference(x.id, nom);
        if (!vivant) return;
        x.nom = nomRange(nom); // l'enregistrement a réussi : la fiche montre tout de suite le nouveau nom, même si la relecture qui suit échoue
        toast('Article interne enregistré', { duree: DUREE_MESSAGE });
        await charger('references', true);
        if (vivant) dessiner();
      },
    });
    remplir(corps, titreFiche(x.nom ?? 'Article interne sans nom', 'Article interne', icone('bookmark', { taille: 18 })), notePerimee('references'), fiche.element);
  }

  /**
   * « + Article » : une fenêtre (nom, unité de référence), mêmes règles et textes que l'écran Articles. Nom déjà pris : le message, rien n'est créé. Après : la fiche du nouvel article.
   * C2 (15/12/2026) : l'unité se CHOISIT dans la liste de la base (même menu que l'écran Articles, achatscommun/menu-unite.js) ; liste illisible : le champ texte d'avant et une ligne d'info.
   */
  let fenetreArticleOuverte = false;
  // C2 : la liste des unités, lue une fois par ouverture de l'écran (à la première fenêtre « + Article ») ; un échec se retente à la fenêtre suivante.
  const obtenirUnites = creerChargeurUnites(() => donnees().lireUnites());
  async function nouvelArticle() {
    if (fenetreArticleOuverte) return;
    fenetreArticleOuverte = true;
    let relues = null; // la liste relue juste après la création (null : illisible, elle sera relue normalement)
    try {
      const unites = (await obtenirUnites())?.unites ?? null;
      if (!vivant) return;
      const nom = h('input', { type: 'text', class: 'champ', maxLength: LIMITES_FICHES.reference, placeholder: 'Par exemple « Ciment gris 35 kg »', 'aria-label': 'Nom', autocomplete: 'off', dataset: { champ: 'nom-reference' } });
      const attributsUnite = { 'aria-label': 'Unité de référence', dataset: { champ: 'unite-reference' } };
      const repli = unites ? null : champUniteRepli({ max: LIMITES_FICHES.unite, attributs: attributsUnite });
      const unite = repli ? repli.champ : menuUniteAchat({ unites, attributs: attributsUnite });
      const r = await fenetreAction({
        titre: 'Nouvel article interne', libelle: 'Enregistrer',
        contenu: () => [
          h('label', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, 'Nom'), nom),
          h('label', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, 'Unité de référence'), unite, repli ? repli.info : null),
          h('p', { class: 'aide' }, PHRASE_UNITE)],
        executer: async () => {
          // La liste doit être lue (relecture Fable PR 809, O2) : en chargement, en erreur ou périmée, elle est relue ici ; illisible, rien n'est créé.
          let avant = cache.references.etat === 'ok' && !cache.references.perime ? cache.references.lignes : null;
          if (!avant) { try { avant = await donnees().lireReferences(); } catch { throw new Error(MESSAGE_REFERENCES_ILLISIBLES); } }
          const probleme = verifierNouvelleReference({ nom: nom.value, unite: unite.value }, avant, null, unites);
          if (probleme) throw new Error(probleme);
          const rep = await donnees().creerReference(nom.value, unite.value);
          // La base rend l'article existant si le nom était déjà pris (écrit ailleurs entre-temps) : rien n'a été créé, on le dit. Relu juste après pour comparer l'unité.
          try { relues = await donnees().lireReferences(); } catch { relues = null; }
          if (relues) { numeros.references += 1; cache.references = { etat: 'ok', lignes: relues, perime: false }; } // la liste est fraîche : pas de seconde lecture
          if (referenceExistaitDeja(rep?.article_reference_id, unite.value, avant, relues)) throw new Error(MESSAGE_NOM_REFERENCE_PRIS);
          return rep;
        },
      });
      if (!r?.ok || !vivant) { if (vivant && relues && onglet === 'articles' && vue === 'liste') dessiner(); return; } // fenêtre fermée : la liste relue est montrée
      toast(`Article interne ajouté : ${nomRange(nom.value)}`, { duree: DUREE_MESSAGE });
      if (relues) { if (onglet === 'articles' && !saisieEnCours()) dessiner(); } else await charger('references', true);
      if (!vivant || !ouvert || onglet !== 'articles') return;
      const id = r.resultat?.article_reference_id;
      const cree = cache.references.lignes.find((l) => (id ? l.id === id : nomCompare(l.nom) === nomCompare(nom.value)));
      if (cree && vue === 'liste') { vue = 'fiche'; cle = cree.id; ficheReference = true; dessiner(); }
    } finally { fenetreArticleOuverte = false; }
  }

  function dessinerFiche() {
    if (onglet === 'fournisseurs') { dessinerFournisseur(); return; }
    if (onglet === 'articles' && ficheReference) { dessinerReference(); return; }
    teteFiche(onglet);
    const x = cache[onglet].lignes.find((l) => l.id === cle);
    if (!x) { const etat = cache[onglet].etat; if (etat === 'chargement' || etat === 'vide') remplir(corps, roue()); else if (etat === 'erreur') ficheIllisible(onglet); else introuvable(onglet); return; }
    if (onglet === 'articles') {
      remplir(corps, titreFiche(x.designation?.trim() || x.reference || 'Article fournisseur sans nom', 'Fiche article fournisseur', icone('tag', { taille: 18 })),
        creerFiche({ lignes: selonBase('articles', [
          { cle: 'fournisseur', champBase: 'fournisseur_id', libelle: 'Fournisseur', valeur: x.fournisseur ?? '—', manque: BULLES_VOLET.article }, { cle: 'reference', champBase: 'reference', libelle: 'Référence', valeur: x.reference ?? '—', manque: BULLES_VOLET.article },
          { cle: 'designation', champBase: 'designation', libelle: 'Désignation', valeur: x.designation ?? '—', manque: BULLES_VOLET.article }, { cle: 'unite', champBase: 'unite', libelle: 'Unité', valeur: x.unite ?? '—', manque: BULLES_VOLET.article },
        ]), note: 'Un article se lit sur les factures : il ne se modifie pas ici.' }).element);
      return;
    }
    const lignesChantier = [
        { cle: 'nom', champBase: 'nom', libelle: 'Nom', valeur: x.nom ?? '—', modifiable: true }, { cle: 'code', champBase: 'code', libelle: 'Code', valeur: x.code ?? '—', manque: BULLES_VOLET.code }, // A40 : le code ne change jamais (cadenas de CHAMPS_SOUS_CADENAS)
        { cle: 'client', champBase: 'client', libelle: 'Client', valeur: x.client ?? '—', modifiable: true, suggestions: fournirClients(() => cache.chantiers.lignes ?? []) }, { cle: 'adresse', champBase: 'adresse', libelle: 'Adresse', valeur: x.adresse ?? '—', modifiable: true },
        { cle: 'statut', champBase: 'statut', libelle: 'Statut', valeur: LIBELLE_STATUT_CHANTIER[x.statut] ?? x.statut ?? '—', manque: BULLES_VOLET.statut },
    ];
    const fiche = creerFiche({
      lignes: selonBase('chantiers', lignesChantier),
      note: 'Le statut, le budget et les dates se règlent dans l’écran Chantiers.',
      surEnregistrer: async (brute) => {
        // Un champ cadenassé par le mode d'emploi n'est jamais envoyé : il est retiré de la saisie (même si la fiche était ouverte avant l'arrivée du mode d'emploi) et garde sa valeur.
        const saisis = saisieSelonModeEmploi(modeEmploi, 'chantiers', lignesChantier, brute);
        const v = { nom: x.nom ?? '', code: x.code ?? '', client: x.client ?? '', adresse: x.adresse ?? '', ...saisis };
        // Seuls les champs saisis sont vérifiés : un champ cadenassé (que la personne ne peut pas corriger) ne bloque jamais l'enregistrement des autres.
        const probleme = verifierChantierFiche({ nom: 'x', code: 'x', client: '', adresse: '', ...saisis });
        if (probleme) throw new Error(probleme);
        const modifies = champsChantierModifies(x, v);
        const change = await donnees().enregistrerChantier(x, v);
        if (!vivant) return;
        if (!change) { dessiner(); return; }
        Object.assign(x, modifies); // l'enregistrement a réussi : la fiche montre tout de suite les nouvelles valeurs, même si la relecture qui suit échoue
        toast('Chantier enregistré', { duree: DUREE_MESSAGE });
        await charger('chantiers', true);
        surEcriture();
      },
    });
    remplir(corps, titreFiche(x.nom, 'Fiche chantier', icone('folder-kanban', { taille: 18 })), notePerimee('chantiers'), fiche.element);
  }

  // A53 : la fiche d'un fournisseur (Modifier, agences, IBAN) est LA fiche commune des Achats, la même que sur l'écran Fournisseurs.
  const ficheFournisseur = creerFicheFournisseur({ donnees, rechargerFournisseurs, dessiner: () => dessiner(), surEcriture: () => surEcriture(), vivant: () => vivant, lireModeEmploi: () => modeEmploi, racine: () => corps });
  function dessinerFournisseur() {
    teteFiche('fournisseurs');
    const e = etatFournisseurs();
    const fo = e.lignes.find((l) => l.id === cle);
    if (!fo) { if (e.etat === 'chargement' || e.etat === 'vide') remplir(corps, roue()); else if (e.etat === 'erreur') ficheIllisible('fournisseurs'); else introuvable('fournisseurs'); return; }
    remplir(corps, ...ficheFournisseur.elements(fo)); // A53 : la fiche elle-même vit dans achatscommun/fiche-fournisseur.js (la même sur l'écran Fournisseurs)
  }

  const peutModifierFiches = () => { try { return donnees().peutModifierFiches?.() === true; } catch { return false; } };

  /** A49 : « + Fournisseur » derrière la porte : LA fenêtre commune des Achats. Après la création, la fiche du nouveau fournisseur s'ouvre ; SIREN déjà connu : « Ouvrir sa fiche ». */
  let fenetreFournisseurOuverte = false;
  async function nouveauFournisseur() {
    if (fenetreFournisseurOuverte) return;
    fenetreFournisseurOuverte = true;
    try {
      const r = await fenetreNouveauFournisseur({
        gestes: donnees().gestesFournisseur(),
        ouvrirExistant: (id) => { if (vivant) { vue = 'fiche'; onglet = 'fournisseurs'; cle = id; dessiner(); } },
        // Fable PR 831 (ne rien perdre) : le formulaire d'avant reste là pour un fournisseur sans SIREN (étranger, particulier) ou une agence au nom libre.
        sansSiren: () => { if (vivant) ouvrirNouveau(null, 'fournisseurs'); },
      });
      if (!r || !vivant) return;
      toast(messageCree(String(r.saisie?.nom ?? '').trim()), { duree: DUREE_MESSAGE });
      await rechargerFournisseurs();
      if (!vivant) return;
      if (r.fournisseur_id && etatFournisseurs().lignes.some((x) => x.id === r.fournisseur_id)) { vue = 'fiche'; cle = r.fournisseur_id; }
      dessiner();
      surEcriture();
    } finally { fenetreFournisseurOuverte = false; }
  }

  function dessinerNouveau() {
    if (onglet === 'chantiers') { dessinerNouveauChantier(); return; }
    teteFiche('fournisseurs');
    const f = depuisFacture;
    const lus = f ? champsAgenceDepuis(f.extraction) : { nom_fournisseur: '', siret: '', siren: '', nom_agence: '', ville: '' };
    if (f && !lus.nom_fournisseur && nomFournisseur(f) !== SANS_FOURNISSEUR) lus.nom_fournisseur = nomFournisseur(f);
    if (f && !lus.siren && f.fournisseur_siren) lus.siren = f.fournisseur_siren;
    const fiche = creerFiche({
      mode: 'creation', libelleEnregistrer: 'Enregistrer',
      lignes: [
        { cle: 'nom_fournisseur', libelle: 'Nom', valeur: lus.nom_fournisseur, modifiable: true, placeholder: 'Nom du fournisseur' },
        { cle: 'siret', libelle: 'SIRET', valeur: lus.siret, modifiable: true, placeholder: '14 chiffres' }, { cle: 'siren', libelle: 'SIREN', valeur: lus.siren, modifiable: true, placeholder: '9 chiffres' },
        { cle: 'nom_agence', libelle: 'Agence', valeur: lus.nom_agence, modifiable: true, placeholder: 'Par exemple « Agence Nord »' }, { cle: 'ville', libelle: 'Ville', valeur: lus.ville, modifiable: true, placeholder: 'Ville de l’agence' },
      ],
      note: PHRASE_IBAN,
      surAnnuler: () => { if (f) fermer(); else { vue = 'liste'; depuisFacture = null; dessiner(); } },
      surEnregistrer: async (v) => {
        const probleme = verifierChampsAgence(v);
        if (probleme) throw new Error(probleme);
        const r = await donnees().creerFournisseur(v);
        if (!vivant) return;
        toast(`Fournisseur ajouté : ${v.nom_fournisseur}`, { duree: DUREE_MESSAGE });
        await rechargerFournisseurs();
        if (!vivant) return;
        const liste = etatFournisseurs().lignes;
        const cree = liste.find((x) => x.agences.some((a) => a.id === r?.agence_id)) ?? liste.find((x) => v.siren && x.siren === v.siren.replace(/\D/g, '')) ?? liste.find((x) => x.nom === v.nom_fournisseur);
        depuisFacture = null;
        if (cree) { vue = 'fiche'; cle = cree.id; } else vue = 'liste';
        dessiner();
        surEcriture();
      },
    });
    remplir(corps, h('h2', { class: 'af-titre-nouveau', tabIndex: -1, dataset: { role: 'fiche-titre' } }, 'Nouveau fournisseur'),
      f ? h('p', { class: 'af-info', dataset: { role: 'prerempli' } }, icone('check', { taille: 16 }), `Pré-rempli depuis la facture${f.numero ? ` ${f.numero}` : ''}${f.date_facture ? ` du ${dateFr(f.date_facture)}` : ''}. Vérifie avant d’enregistrer.`) : null,
      fiche.element);
  }

  /**
   * « Nouveau chantier » (bouton « + Chantier », 28/11/2026) : nom (obligatoire), code (facultatif : vide = attribué par la base ;
   * il ne pourra plus être changé ensuite, A40), client, adresse ; statut « en préparation ».
   * Le mode d'emploi des champs ne s'applique pas ici (comme « Nouveau fournisseur »). Après la création : la liste est relue, puis la fiche du nouveau chantier s'ouvre
   * (retrouvé par `chantier_id` ; sans `chantier_id` dans la réponse, par son nom exact, comme « + Fournisseur ») ; s'il n'est pas dans la liste relue (relecture en échec), on revient
   * à la liste avec le message « Chantier créé ». Refus de la base ou de n8n : le message sous le formulaire, la saisie est gardée.
   * Si le volet a été fermé ou rouvert pendant l'envoi, la fin de l'envoi ne touche pas l'écran (jeton du formulaire) : elle prévient seulement l'application.
   */
  function dessinerNouveauChantier() {
    teteFiche('chantiers');
    const jeton = ++jetonNouveau;
    const toujoursLa = () => ouvert && vue === 'nouveau' && onglet === 'chantiers' && jeton === jetonNouveau;
    const fiche = creerFiche({
      mode: 'creation', libelleEnregistrer: 'Enregistrer',
      lignes: [
        { cle: 'nom', libelle: 'Nom', valeur: '', modifiable: true, placeholder: 'Nom du chantier' },
        // A40 : le code se tape (facultatif) À LA CRÉATION seulement ; vide = attribué par la base ; ensuite il ne change jamais (fiche : cadenas).
        { cle: 'code', libelle: LIBELLE_CODE_CREATION, valeur: '', modifiable: true, placeholder: 'Facultatif' },
        { cle: 'client', libelle: 'Client', valeur: '', modifiable: true, placeholder: 'Nom du client', suggestions: fournirClients(() => cache.chantiers.lignes ?? []) },
        { cle: 'adresse', libelle: 'Adresse', valeur: '', modifiable: true, placeholder: 'Adresse du chantier' },
      ],
      note: 'Code laissé vide : il est attribué automatiquement. Le chantier est créé « En préparation » ; le statut, le budget et les dates se règlent dans l’écran Chantiers.',
      surAnnuler: () => { vue = 'liste'; dessiner(); },
      surEnregistrer: async (v) => {
        const probleme = verifierChantierCreation(v);
        if (probleme) throw new Error(probleme);
        const r = await donnees().creerChantier(v);
        if (!vivant) return;
        await charger('chantiers', true);
        if (!vivant) return;
        const id = r?.chantier_id;
        const lignes = cache.chantiers.lignes;
        const cree = id === undefined || id === null ? lignes.find((x) => x.nom === v.nom) : lignes.find((x) => String(x.id) === String(id));
        toast(cree ? `Chantier ajouté : ${v.nom}` : 'Chantier créé', { duree: DUREE_MESSAGE });
        if (toujoursLa()) { if (cree) { vue = 'fiche'; cle = cree.id; } else vue = 'liste'; dessiner(); }
        surEcriture();
      },
    });
    remplir(corps, h('h2', { class: 'af-titre-nouveau', tabIndex: -1, dataset: { role: 'fiche-titre' } }, 'Nouveau chantier'), fiche.element);
  }

  // ------------------------------------------------------------ ouverture, fermeture
  /** Échap ferme le volet. Écouteur posé à l'ouverture, retiré à la fermeture ; en phase de capture, pour voir une fenêtre AVANT qu'elle se ferme (son Échap ne ferme qu'elle). */
  function surTouche(e) {
    if (!ouvert || e.defaultPrevented) return;
    if (e.key === 'Tab') { garderTab(e); return; }
    if (e.key !== 'Escape') return;
    if (document.querySelector('.voile-dialogue, .menu-pop, .suggestions:not([hidden])')) return;
    e.preventDefault();
    fermer();
  }
  /** Sur téléphone le volet est une fenêtre (aria-modal) : Tab tourne dans le volet, il ne part jamais dans la page cachée derrière. Une fenêtre ouverte par-dessus garde son propre Tab. */
  function garderTab(e) {
    if (element.getAttribute('aria-modal') !== 'true' || document.querySelector('.voile-dialogue')) return;
    const cibles = [...element.querySelectorAll('button, a[href], input, select, textarea, [tabindex="0"]')].filter((x) => !x.disabled && visible(x));
    if (cibles.length === 0) { e.preventDefault(); poserFocus(element); return; }
    const premier = cibles[0]; const dernier = cibles.at(-1); const actif = document.activeElement;
    const rang = cibles.indexOf(actif);
    if (e.shiftKey ? (rang <= 0) : (rang === -1 || actif === dernier)) { e.preventDefault(); poserFocus(e.shiftKey ? dernier : premier); }
  }
  function montrer() {
    const avant = ouvert;
    if (!avant) {
      const a = document.activeElement;
      origine = a && a !== document.body && !element.contains(a) ? a : null;
      origineAction = origine?.dataset?.action ?? null;
    }
    ouvert = true;
    element.hidden = false; voile.hidden = false;
    element.classList.toggle('af-volet-entre', !avant); // l'animation d'arrivée ne joue qu'à l'ouverture, pas à chaque changement de liste
    if (!avant) {
      // Sur téléphone, le volet couvre la page : c'est une fenêtre (annoncée comme telle), et la page ne défile pas derrière.
      const tel = typeof window.matchMedia === 'function' && window.matchMedia(TELEPHONE).matches;
      if (tel) { element.setAttribute('role', 'dialog'); element.setAttribute('aria-modal', 'true'); } else { element.removeAttribute('role'); element.removeAttribute('aria-modal'); }
      document.documentElement.classList.add(CLASSE_PAGE_FIGEE);
      document.addEventListener('keydown', surTouche, true);
    }
    dessiner({ focus: avant ? 'garder' : 'ouverture' });
    if (!avant) surEtat(true);
    void chargerModeEmploi(); // nouvel essai seulement après une panne passagère
  }
  function ouvrir(quoi = 'fournisseurs') { onglet = quoi; vue = 'liste'; cle = null; ficheReference = false; depuisFacture = null; recherche = ''; montrer(); chargerOnglet(quoi); }
  function ouvrirFiche(type, id) { onglet = type; vue = 'fiche'; cle = id; ficheReference = false; depuisFacture = null; montrer(); chargerOnglet(type); }
  /** `quoi` : 'fournisseurs' (défaut ; la facture pré-remplit le formulaire) ou 'chantiers' (formulaire vide). */
  function ouvrirNouveau(facture, quoi = 'fournisseurs') { onglet = quoi === 'chantiers' ? 'chantiers' : 'fournisseurs'; vue = 'nouveau'; cle = null; depuisFacture = onglet === 'fournisseurs' ? facture ?? null : null; montrer(); }
  const liberer = () => { document.removeEventListener('keydown', surTouche, true); document.documentElement.classList.remove(CLASSE_PAGE_FIGEE); };
  function fermer() {
    if (!ouvert) return;
    const avaitFocus = !document.activeElement || document.activeElement === document.body || element.contains(document.activeElement);
    ouvert = false; vue = 'liste'; cle = null; depuisFacture = null; // une saisie en cours est jetée : la croix vaut « Annuler »
    element.hidden = true; voile.hidden = true;
    remplir(corps);
    liberer();
    ficheFournisseur.liberer(); // le cadre « À négocier » : une lecture encore en route ne redessine plus rien, la prochaine ouverture relit des chiffres neufs
    surEtat(false);
    // Le focus revient au bouton d'où l'on a ouvert ; s'il a été redessiné, à celui qui le remplace ; sinon au grand bouton.
    if (avaitFocus) poserFocus([origine, origineAction ? [...document.querySelectorAll(`[data-action="${origineAction}"]`)].find(visible) : null, boutonRepli()].find(visible));
    origine = null; origineAction = null;
  }

  /** Les fournisseurs viennent d'être relus par l'application : la liste (ou une fiche encore en chargement) se redessine ; une saisie en cours n'est jamais écrasée. */
  function rafraichir() { if (ouvert && onglet === 'fournisseurs' && (vue === 'liste' || corps.querySelector('[data-etat="chargement"], [data-etat="erreur"]'))) dessiner(); }

  setTimeout(() => { void chargerModeEmploi(); }, 0); // dès la création : en général, le mode d'emploi est là avant la première ouverture (pas de « + » qui apparaît puis disparaît)
  /** `peutCreer('fournisseurs')` : le « + » selon le mode d'emploi de la base (vrai sans mode d'emploi, comme avant ; de même pour 'chantiers'). Pour les autres portes de création (bandeau de la facture). */
  return { element, voile, ouvrir, ouvrirFiche, ouvrirNouveau, fermer, estOuvert: () => ouvert, rafraichir, peutCreer: (quoi) => plus(quoi).montrer, arreter: () => { vivant = false; ficheFournisseur.liberer(); liberer(); } };
}
