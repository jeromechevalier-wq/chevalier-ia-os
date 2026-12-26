// Devis 0.2.0, écran Catalogue EN LECTURE (PR 3a, 28/11/2026) : les articles de vente lus dans la base de l'espace par la fonction devisBase.
// Chargement complet (familles, puis articles par pages, 5 000 au plus), puis tout dans le navigateur : recherche sans accents, filtre « Famille »,
// vues « Liste | Archives » (Archives = articles désactivés), tri. Barre commune des listes (js/modules/crm/barre-liste.js).
// PR 3b-2 : ligne cliquable (créer : « + Nouveau », 25/12/2026, et « + Article » au milieu d'un catalogue vide) (clic, ou Entrée au clavier) qui ouvre la fiche
// (fiche-article.js) ; après une écriture réussie, la liste se relit par la même file que le signal (jamais deux chargements à la fois).
// Trois états : chargement, cas vide, cas d'erreur (message lisible dans la page, avec le bouton qui convient). Direct : signal.js.
import { h, icone, remplir } from '../../os/ui.js';
import { lien } from '../../os/router.js';
import { enteteListe, barreListe, basculeVues } from '../crm/barre-liste.js';
import { boutonFiltres, fenetreFiltres } from '../crm/filtres.js';
import { selecteurTri } from '../crm/composants.js';
import * as D from './donnees.js';
import { ouvrirFicheArticle, chargeurUnites } from './fiche-article.js';
import { INFOBULLE_DEBOURSE } from './fiche-logique.js';
import { suivreSignal } from './signal.js';
import { creerArticleCatalogue, surArticleCree } from './creations.js';
import { badgeHausse } from './prix-reels.js';
import {
  CRITERES_TRI, TRI_PAR_DEFAUT, VUES, MESSAGE_VIDE, MESSAGE_AUCUN, MESSAGE_ARCHIVES_VIDES, MESSAGE_INCOMPLET, ROUTE_SECTION_FAMILLES,
  classerErreurAppel, preparerArticle, preparerFamille, filtrerArticles, trierArticles, optionsFamilles, texteCompteur, euros, pourcent, texteMarge, cheminDe,
} from './logique.js';

export const TITRE = 'Catalogue';
const MESSAGE_SANS_ACTIF = 'Aucun article actif : les articles désactivés sont dans Archives.';

/** Colonnes (ordinateur) ; `libelle` sert aussi d'étiquette de la carte sur téléphone. */
const COLONNES = [
  { id: 'libelle', libelle: 'Libellé' },
  { id: 'code', libelle: 'Code' },
  { id: 'famille', libelle: 'Famille' },
  { id: 'unite', libelle: 'Unité' },
  { id: 'prixAchat', libelle: 'Prix d’achat HT', montant: true },
  { id: 'marge', libelle: 'Marge', montant: true },
  { id: 'prixVente', libelle: 'Prix de vente HT', montant: true },
  { id: 'tauxTva', libelle: 'TVA', montant: true },
];

function valeurCellule(c, a, familles) {
  if (c.id === 'code') return a.code || '—';
  if (c.id === 'famille') return cheminDe(familles, a);
  if (c.id === 'unite') return a.unite || '—';
  if (c.id === 'prixAchat') return a.composition ? euros(a.composition.prixAchat) : (a.sansPrix ? '—' : euros(a.prixAchat));
  if (c.id === 'marge') return texteMarge(a);
  if (c.id === 'prixVente') return euros(a.prixVente);
  if (c.id === 'tauxTva') return pourcent(a.tauxTva);
  return a.libelle;
}

function cellule(c, a, familles) {
  const v = valeurCellule(c, a, familles);
  if (c.id === 'libelle' || c.id === 'famille') {
    // Texte long (règle du 27/11/2026) : 2 lignes au plus, puis « … » ; le texte entier au survol.
    return h('td', { class: c.id === 'libelle' ? 'cellule-libelle' : '', dataset: { colonne: c.id, libelle: c.libelle } }, h('span', { class: 'texte-2-lignes', title: v }, v));
  }
  // Ouvrage (PR 3c-2) : prix d'achat = déboursé sec calculé par le service (infobulle de 0.1.0) ; « Prix incomplet » si le service a des alertes.
  // PR 5-2 : le badge « Hausse » dans la cellule « Prix d'achat HT », seulement si le service a rendu `alerte: true` (jamais pour un ouvrage : prixReel null).
  const badge = c.id === 'prixAchat' ? badgeHausse(a.prixReel, { petit: true }) : null;
  const td = h('td', { class: c.montant ? 'montant' : '', dataset: { colonne: c.id, libelle: c.libelle } }, v, badge ? ' ' : null, badge);
  if (a.composition && c.id === 'prixAchat') td.title = INFOBULLE_DEBOURSE;
  if (a.composition?.alertes.length && c.id === 'prixVente') {
    td.append(' ', h('span', { class: 'devisbase-badge-incomplet', title: a.composition.alertes[0], dataset: { role: 'prix-incomplet' } }, 'Prix incomplet'));
  }
  return td;
}

/** Boîte d'erreur (dans la page) : le message et, si besoin, son bouton. */
function boiteErreur({ message, bouton }, actions) {
  const b = bouton === 'reverifier'
    ? h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reverifier' }, onclick: actions.reverifier }, icone('refresh-cw', { taille: 16 }), 'Revérifier')
    : (bouton === 'reessayer' ? h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer' }, onclick: actions.reessayer }, icone('refresh-cw', { taille: 16 }), 'Réessayer') : null);
  return h('div', { class: 'etat-vide carte-section devisbase-erreur', role: 'alert', dataset: { etat: 'erreur' } },
    h('p', { class: 'mon-espace-erreur' }, icone('triangle-alert', { taille: 18 }), h('span', { dataset: { role: 'message-erreur' } }, message)), b);
}

const boiteVide = (message, action = null) => h('div', { class: 'etat-vide carte-section', role: 'status', dataset: { etat: 'vide' } }, h('p', {}, message), action);
/** Catalogue vide ET sans aucune famille (PR 3b-1) : une ligne d'aide vers Réglages > Devis 0.2.0 > « Familles d'articles ». */
const aideSansFamille = () => h('p', { class: 'aide', dataset: { role: 'aide-familles' } }, 'Commence par ranger ton catalogue : ',
  h('a', { href: lien(ROUTE_SECTION_FAMILLES), dataset: { lien: 'familles-depart' } }, 'Créer les familles de départ'), '.');

/** Monte l'écran dans `conteneur` ; rend la fonction qui le quitte (arrête le direct). */
export function rendreEcran(conteneur) {
  let donnees = null; // { familles, articles, incomplet } préparés, ou null tant que rien n'est lu
  let erreur = null; // { message, bouton } de la dernière lecture ratée, ou null
  let vue = 'liste'; // jamais mémorisée : on arrive toujours sur Liste
  let recherche = '';
  let cochees = [];
  let tri = { ...TRI_PAR_DEFAUT };
  let quitte = false;
  let enCours = false;
  let encore = false;
  let arretSignal = null;
  const obtenirUnites = chargeurUnites(); // lister_unites une fois par ouverture de l'écran

  const compteur = h('span', { class: 'compteur-liste', 'aria-live': 'polite' });
  const zone = h('div', { class: 'zone-tableau devisbase-zone' });
  const avis = h('div', { class: 'devisbase-avis' });
  const bascule = h('div', {});
  const filtres = boutonFiltres({ auClic: async () => {
    const options = optionsFamilles(donnees?.familles ?? [], donnees?.articles ?? []);
    const r = await fenetreFiltres({
      controles: options.length ? [{ cle: 'familles', libelle: 'Famille', type: 'cases', arbre: true, options }] : [],
      criteres: { familles: cochees },
      effacer: () => ({ familles: [] }),
    });
    if (r) { cochees = r.familles ?? []; rendre(); }
  } });
  const choixTri = selecteurTri({ options: CRITERES_TRI, valeur: tri.critere, sens: tri.sens, surChangement: (t) => { tri = { critere: t.critere, sens: t.sens }; choixTri.maj(CRITERES_TRI, tri.critere, tri.sens); rendre(); } });
  const barre = barreListe({
    recherche: { placeholder: 'Rechercher un article', valeur: '', surSaisie: (v) => { recherche = v; rendre(); } },
    elements: { filtres: filtres.element, vues: bascule },
    tri: choixTri.element,
  });

  function toutEffacer() {
    recherche = '';
    barre.champ.value = '';
    cochees = [];
    rendre();
  }
  function changerVue(v) { vue = v; rendre(); }

  /** Fiche d'un article (`id`) ou nouvelle fiche (sans `id`). */
  // Une seule fiche à la fois (double clic sur une ligne, deux clics rapides sur « + Article » : relecture Fable de la PR 791) ; la promesse dure jusqu'à la fermeture.
  let ficheOuverte = false;
  async function ouvrirFiche(id = null) {
    if (quitte || ficheOuverte) return;
    ficheOuverte = true;
    try {
      await ouvrirFicheArticle({ id, familles: donnees?.familles ?? [], obtenirUnites, obtenirArticles: () => donnees?.articles ?? [], recharger: () => charger(), estQuitte: () => quitte });
    } finally { ficheOuverte = false; }
  }
  const boutonAjout = () => h('button', { type: 'button', class: 'bouton bouton-principal', dataset: { action: 'nouvel-article' }, 'aria-label': 'Nouvel article', onclick: () => creerArticleCatalogue() }, icone('plus', { taille: 16 }), 'Article');
  const sansAjout = surArticleCree(() => charger(), obtenirUnites, () => donnees);

  async function reverifier() {
    await D.espaceDuBadge(true); // badge neuf (accès donné entre-temps)
    if (!arretSignal) demarrerSignal();
    charger();
  }
  const actions = { reessayer: () => charger(), reverifier };

  function rendre() {
    if (quitte) return;
    remplir(bascule, basculeVues({ vues: VUES, courante: vue, surChangement: changerVue }));
    filtres.majCompte(cochees.length);
    filtres.element.hidden = !donnees?.familles?.length; // sans aucune famille, la fenêtre « Filtres » serait vide (relecture Fable de la PR 3a)
    remplir(avis,
      donnees && erreur ? boiteErreur(erreur, actions) : null,
      donnees?.incomplet ? h('p', { class: 'devisbase-incomplet', role: 'status', dataset: { role: 'incomplet' } }, icone('triangle-alert', { taille: 16 }), MESSAGE_INCOMPLET) : null);
    if (!donnees) {
      remplir(compteur, '');
      remplir(zone, erreur ? boiteErreur(erreur, actions)
        : h('div', { class: 'chargement-bloc', role: 'status', dataset: { etat: 'chargement' } }, h('span', { class: 'rond-chargement' }), h('span', { class: 'aide' }, 'Chargement du catalogue…')));
      return;
    }
    const { articles, familles } = donnees;
    const lignes = trierArticles(filtrerArticles(articles, familles, { vue, recherche, cochees }), tri);
    remplir(compteur, texteCompteur(lignes.length, vue));
    if (!lignes.length) {
      const filtre = Boolean(recherche.trim()) || cochees.length > 0;
      if (filtre) {
        remplir(zone, boiteVide(MESSAGE_AUCUN, h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'tout-effacer' }, onclick: toutEffacer }, 'Tout effacer')));
      } else if (vue === 'archives') remplir(zone, boiteVide(MESSAGE_ARCHIVES_VIDES));
      else remplir(zone, boiteVide(articles.length ? MESSAGE_SANS_ACTIF : MESSAGE_VIDE, articles.length ? null : [familles.length ? null : aideSansFamille(), boutonAjout()]));
      return;
    }
    const entete = h('tr', {}, COLONNES.map((c) => h('th', { scope: 'col', class: c.montant ? 'col-montant' : '' }, c.libelle)));
    // Ligne cliquable : clic, ou Entrée quand elle a le focus clavier ; nom lu « Modifier l'article <libellé> ».
    const corps = lignes.map((a) => h('tr', {
      class: `ligne-liste ligne-cliquable${a.actif ? '' : ' article-desactive'}`, dataset: { id: a.id }, tabindex: '0', 'aria-label': `Modifier l’article ${a.libelle}`,
      onclick: () => ouvrirFiche(a.id),
      onkeydown: (e) => { if (e.key === 'Enter' && e.target === e.currentTarget) { e.preventDefault(); ouvrirFiche(a.id); } },
    }, COLONNES.map((c) => cellule(c, a, familles))));
    remplir(zone, h('table', { class: 'tableau tableau-catalogue-base' }, h('thead', {}, entete), h('tbody', {}, corps)));
  }

  /** Lit tout le catalogue. Un seul chargement à la fois : une demande pendant un chargement en relance UN autre après. La liste affichée reste pendant un rechargement. */
  async function charger() {
    if (quitte) return;
    if (enCours) { encore = true; return; }
    enCours = true;
    if (!donnees) { erreur = null; rendre(); }
    try {
      const r = await D.chargerTout();
      if (quitte) return;
      donnees = { familles: r.familles.map(preparerFamille), articles: r.articles.map(preparerArticle), incomplet: r.incomplet };
      erreur = null;
    } catch (e) {
      if (quitte) return;
      erreur = classerErreurAppel(e);
      console.warn('Devis 0.2.0 : lecture du catalogue impossible', String(e?.code ?? 'inconnue').slice(0, 40));
    } finally {
      enCours = false;
    }
    rendre();
    if (encore && !quitte) { encore = false; charger(); }
  }

  async function demarrerSignal() {
    const espace = await D.espaceDuBadge();
    if (quitte || !espace || arretSignal) return;
    arretSignal = suivreSignal({ ecouter: (surChangement, surErreur) => D.ecouterSignal(espace, surChangement, surErreur), recharger: () => charger() });
  }

  conteneur.replaceChildren(h('div', { class: 'page page-liste page-devisbase', dataset: { module: 'devisbase' } },
    enteteListe({ titre: TITRE, compteur }),
    barre.element,
    avis,
    zone));
  rendre();
  charger();
  demarrerSignal();

  return () => {
    quitte = true;
    sansAjout();
    arretSignal?.();
    arretSignal = null;
  };
}
