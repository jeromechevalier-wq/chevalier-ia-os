// Écran Bordereau du module Devis : la liste des articles (code, libellé, unité, prix d'achat HT, TVA, état), la recherche, le filtre « Désactivés seulement »,
// « + Article », la modification sur place (clic sur une valeur), Désactiver / Réactiver. Le titre est le nom de bordereau choisi dans les réglages du module.
// Aucune règle métier ici : les règles (validation, plans) sont dans articles.js, exécutées par donnees.js.
import { h, icone, remplir, dialogue, toast, boutonSelonTexte } from '../../os/ui.js';
import { retirerAvecAnnulation } from '../../os/retrait.js';
import { boutonFiltres as boutonFiltresCommun, fenetreFiltres } from '../crm/filtres.js';
import { etatVide, planifier, saisieEnCours, selecteurTri } from '../crm/composants.js';
import { enteteListe, barreListe } from '../crm/barre-liste.js';
import * as D from './donnees.js';
import * as A from './articles.js';
import * as O from './ouvrages.js';
import * as U from './usage.js';
import { editeurOuvrage } from './editeur-ouvrage.js';
import { champFamille } from './champ-famille.js';
import { naviguer } from '../../os/router.js';
import { devisOuvert } from './memoire.js';
import { cheminFamille, familleEffective, typeDeFamille, idsAvecSousFamilles, optionsFamillesArbre, famillesPourFiltre, familleParDefaut } from './familles.js';
import { menuUnite } from './menu-unite.js';
import { menuTaux } from './menu-taux.js';

const ERREUR_ECRITURE = 'Enregistrement impossible : ton compte n’a peut-être que le droit de lire cet espace, ou la connexion est coupée. Réessaie dans un instant, ou demande à un éditeur de l’espace.';
const ERREUR_LECTURE = 'La liste n’a pas pu être mise à jour. La dernière version reste affichée : vérifie ta connexion puis recharge la page.';

// Recherche et filtre conservés pendant la session (jusqu'au rechargement de la page, comme les autres listes).
let recherche = '';
let desactivesSeulement = false;
let famillesFiltrees = []; // familles cochées dans « Filtres » (vide = toutes ; une famille de premier niveau inclut ses sous-familles) ; « sans_famille » = articles sans famille
let tri = { ...U.TRI_PAR_DEFAUT }; // tri du catalogue (menu « Trier par », flèche de sens, clic sur l'en-tête « Utilisation »), gardé jusqu'au rechargement de la page
let champsRares = false; // « Plus… » montre les colonnes Référence et Marque

/** Les colonnes : `editable` = champ modifiable sur place ; `libelle` = en-tête (et libellé de la carte sur téléphone). */
const COLONNES = [
  { id: 'libelle', libelle: 'Libellé', editable: true },
  { id: 'famille', libelle: 'Famille', editable: false },
  { id: 'reference', libelle: 'Référence', editable: true, rare: true },
  { id: 'marque', libelle: 'Marque', editable: true, rare: true },
  { id: 'code', libelle: 'Code', editable: true },
  { id: 'unite', libelle: 'Unité', editable: true },
  { id: 'prixAchat', libelle: 'Prix d’achat HT', editable: true },
  { id: 'prixVente', libelle: 'Prix de vente HT', editable: false },
  { id: 'tauxTva', libelle: 'TVA', editable: true },
  { id: 'usage', libelle: 'Utilisation', editable: false, triable: true },
  { id: 'etat', libelle: 'État', editable: false },
];

const valeurPourSaisie = (a, champ) => {
  if (champ === 'prixAchat') return A.prixPourSaisie(a.prixAchat);
  if (champ === 'tauxTva') return a.tauxTva === null || a.tauxTva === undefined ? '' : String(a.tauxTva).replace('.', ',');
  return String(a[champ] ?? '');
};
const valeurAffichee = (a, champ) => {
  if (champ === 'prixAchat') return A.formaterPrix(a.prixAchat);
  if (champ === 'tauxTva') return A.formaterTaux(a.tauxTva);
  return String(a[champ] ?? '');
};

/** Bascule « valeur / champ » sur place : clic = champ ; Entrée ou sortie du champ = enregistre ; Échap = annule. Le message d'erreur reste sous le champ. */
function celluleEditable(a, colonne, surFin) {
  const cellule = h('td', { dataset: { colonne: colonne.id, libelle: colonne.libelle } });
  const texteBouton = valeurAffichee(a, colonne.id);
  const bouton = h('button', {
    type: 'button', class: `valeur-editable${texteBouton ? '' : ' valeur-vide'}`, dataset: { champ: colonne.id },
    'aria-label': `Modifier ${colonne.libelle.toLowerCase()} : ${a.libelle}`, onclick: ouvrir,
  }, texteBouton || '—');
  remplir(cellule, bouton);

  function ouvrir() {
    let fini = false;
    const message = h('p', { class: 'erreur erreur-cellule', role: 'alert', dataset: { erreur: colonne.id } });
    // L'unité se choisit dans un menu qui montre toujours toutes les unités (« Autre… » pour écrire la sienne) ; les autres champs sont des champs de texte.
    const libelleChamp = `${colonne.libelle} : ${a.libelle}`;
    const champ = colonne.id === 'unite'
      ? menuUnite({ valeur: a.unite ?? '', libelle: libelleChamp, surChoix: () => valider() })
      : colonne.id === 'tauxTva'
        ? menuTaux({ valeur: a.tauxTva, tauxDevis: D.etat.reglages.tauxTvaDefaut, libelle: libelleChamp, surChoix: () => valider() })
        : h('input', {
        type: 'text', class: 'champ', value: valeurPourSaisie(a, colonne.id), 'aria-label': `${colonne.libelle} : ${a.libelle}`,
        inputmode: colonne.id === 'prixAchat' || colonne.id === 'tauxTva' ? 'decimal' : 'text', autocomplete: 'off', dataset: { champ: colonne.id },
      });
    const retablir = () => { fini = true; remplir(cellule, bouton); surFin(); };
    async function valider() {
      if (fini) return;
      const saisie = champ.value;
      if (saisie.trim() === valeurPourSaisie(a, colonne.id).trim()) { retablir(); return; }
      fini = true;
      try {
        const r = await D.majArticle(a.id, { [colonne.id]: saisie });
        const erreur = r.erreurs[colonne.id] || r.erreurs.general;
        if (erreur) { fini = false; message.textContent = erreur; champ.classList.add('invalide'); champ.focus(); return; }
        surFin();
      } catch (e) {
        console.warn(e);
        fini = false;
        message.textContent = ERREUR_ECRITURE;
        champ.classList.add('invalide');
        champ.focus();
      }
    }
    champ.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); valider(); }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); retablir(); }
    });
    // Sortie du champ = enregistre (sauf si le focus passe du menu d'unités à son champ « Autre… »).
    champ.addEventListener('focusout', () => { setTimeout(() => { if (!fini && !message.textContent && !champ.contains(document.activeElement)) valider(); }, 0); });
    remplir(cellule, champ, message);
    champ.focus();
    champ.select?.();
  }
  return cellule;
}

/** Chemin de la famille d'un article : « Fournitures › Carrelage » (ou « Fournitures »). Un ancien article sans famille est rangé dans la famille de départ de son type. */
const cheminDe = (a) => cheminFamille(D.etat.familles, familleEffective(a));

/**
 * Cellule « Famille » : un bouton ; un clic le remplace par le champ intelligent des familles (on tape, on choisit, flèches et Entrée ; Échap annule). Texte simple si l'article est
 * désactivé. Le type de l'article suit la famille ; choisir « Ouvrages » ouvre la composition (un ouvrage a besoin de composants).
 */
function celluleFamille(a, surFin = () => {}) {
  const cellule = h('td', { dataset: { colonne: 'famille', libelle: 'Famille' } });
  const nom = cheminDe(a);
  if (a.actif === false) { remplir(cellule, nom || '—'); return cellule; }
  const bouton = h('button', {
    type: 'button', class: `valeur-editable${nom ? '' : ' valeur-vide'}`, dataset: { champ: 'familleId' }, 'aria-label': `Famille : ${a.libelle}`, onclick: ouvrir,
  }, nom || '—');
  remplir(cellule, bouton);

  function ouvrir() {
    let fini = false;
    // Après la reconstruction du tableau, le focus revient sur le bouton de la même ligne (sinon un utilisateur au clavier repart du haut de la page).
    const rendreFocus = () => setTimeout(() => document.querySelector(`tr[data-id="${a.id}"] [data-champ="familleId"]`)?.focus(), 0);
    const retablir = () => { if (fini) return; fini = true; remplir(cellule, bouton); surFin(); rendreFocus(); };
    const champ = champFamille({ valeur: familleEffective(a), etiquette: `Famille : ${a.libelle}`, classe: 'champ-famille-cellule', surChoix: (id) => { if (id) choisir(id); } });
    async function choisir(id) {
      if (fini) return;
      if (id === familleEffective(a)) { retablir(); return; }
      if (a.type === 'ouvrage' && typeDeFamille(D.etat.familles, id) !== 'ouvrage') {
        const mot = O.motOuvrage(D.etat.reglages);
        const nomFamille = D.etat.familles.find((f) => f.id === 'famille-3')?.nom ?? 'Ouvrages'; // le nom de la famille est une donnée, pas le mot du métier
        toast(`${O.majuscule(mot.un)} ${mot.singulier} reste dans la famille « ${nomFamille} » (ou une de ses sous-familles). Pour en faire une fourniture, crée un nouvel article.`, { type: 'erreur', duree: 7000 });
        retablir();
        return;
      }
      if (typeDeFamille(D.etat.familles, id) === 'ouvrage' && a.type !== 'ouvrage') { retablir(); await ouvrirComposition(a, { devenirOuvrage: true, familleId: id }); return; }
      fini = true;
      try {
        const m = await D.majArticle(a.id, { familleId: id });
        const erreur = Object.values(m.erreurs)[0];
        if (erreur) { toast(erreur, { type: 'erreur', duree: 7000 }); remplir(cellule, bouton); }
      } catch (e) { console.warn(e); toast(ERREUR_ECRITURE, { type: 'erreur', duree: 7000 }); remplir(cellule, bouton); }
      surFin();
      rendreFocus();
    }
    champ.entree.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); retablir(); } });
    // Sortie du champ sans choix : on remet la valeur d'avant.
    champ.entree.addEventListener('blur', () => { setTimeout(() => { if (!fini && !cellule.contains(document.activeElement)) retablir(); }, 400); });
    remplir(cellule, champ.element);
    champ.focus();
  }
  return cellule;
}

/** Cellule sans prix : une ligne de texte n'a ni prix d'achat ni prix de vente. */
const celluleSansPrix = (colonne) => h('td', { dataset: { colonne: colonne.id, libelle: colonne.libelle } }, h('span', { class: 'valeur-calculee valeur-vide' }, '—'));

/** Prix d'achat d'un ouvrage : non modifiable, c'est son déboursé sec (somme des coûts de ses composants). */
function cellulePrixAchatOuvrage(a) {
  const cellule = h('td', { dataset: { colonne: 'prixAchat', libelle: 'Prix d’achat HT' } });
  remplir(cellule, h('span', { class: 'valeur-calculee', title: 'Déboursé sec : la somme des coûts des composants' }, a.calcul ? A.formaterPrix(a.calcul.deboursSecHT) : '—'));
  return cellule;
}

function cellulePrixVente(a) {
  const pv = a.type === 'ouvrage' ? a.calcul?.prixVenteHT : O.prixVenteArticle(a, D.etat.reglages);
  const cellule = h('td', { dataset: { colonne: 'prixVente', libelle: 'Prix de vente HT' } });
  const incomplet = a.type === 'ouvrage' && (a.calcul?.erreurs ?? []).length > 0;
  remplir(cellule, h('span', {
    class: 'valeur-calculee', dataset: { valeur: 'prix-vente' },
    title: incomplet ? 'Un composant est désactivé ou introuvable : ce prix est incomplet. Ouvre « Composition » pour le corriger.' : null,
  }, typeof pv === 'number' ? `${A.formaterPrix(pv)}${incomplet ? ' ⚠' : ''}` : '—'));
  return cellule;
}

/**
 * Prix d'achat changés dans une composition : contrôle (même validation qu'une modification d'article du catalogue, sans rien écrire), puis
 * confirmation légère si d'autres compositions utilisent le même article. Renvoie la liste à écrire, ou null (erreur montrée, ou refus de confirmer).
 * `ouvrageId` : l'ouvrage en cours de composition (ses propres composants ne comptent pas comme « d'autres compositions »).
 */
async function controlerPrixComposants(editeur, ouvrageId) {
  const modifs = editeur.prixModifies();
  const erreurs = {};
  for (const m of modifs) {
    const plan = A.planMajArticle(m.articleId, { prixAchat: m.saisie }, { articles: D.etat.articles, familles: D.etat.familles, reglages: D.etat.reglages });
    const message = Object.values(plan.erreurs)[0];
    if (message) erreurs[m.articleId] = message;
  }
  editeur.montrerErreursPrix(erreurs);
  if (Object.keys(erreurs).length) return null;
  const ailleurs = (id) => D.etat.articles.filter((x) => x.type === 'ouvrage' && x.actif !== false && x.id !== ouvrageId && (x.composants ?? []).some((c) => c.articleId === id));
  const concernes = modifs.map((m) => ({ m, ouvrages: ailleurs(m.articleId) })).filter((x) => x.ouvrages.length);
  if (concernes.length) {
    const nom = (id) => D.etat.articles.find((x) => x.id === id)?.libelle ?? id;
    const ok = await dialogue({
      titre: 'Changer le prix partout ?',
      classe: 'dialogue-formulaire',
      contenu: h('div', { class: 'pile' },
        ...concernes.map(({ m, ouvrages }) => h('p', {}, `« ${nom(m.articleId)} » est aussi utilisé dans ${ouvrages.length > 1 ? `${ouvrages.length} autres compositions` : '1 autre composition'} : ${ouvrages.map((o) => `« ${o.libelle} »`).join(', ')}. Son nouveau prix s’y applique aussi.`)),
        h('p', { class: 'discret' }, 'Les devis déjà finalisés gardent leurs prix.')),
      boutons: [{ libelle: 'Annuler', valeur: false }, { libelle: 'Changer le prix', valeur: true, style: 'principal' }],
    });
    if (!ok) return null;
  }
  return modifs;
}

/** Fenêtre « Composition » d'un ouvrage (ou de l'article qui le devient). Enregistre type, composants et prix forcé ensemble, plus les prix d'achat changés ici (rien n'est écrit avant « Enregistrer »). */
async function ouvrirComposition(a, { devenirOuvrage = false, familleId = null } = {}) {
  const editeur = editeurOuvrage({ composants: a.composants ?? [], prixVenteForce: a.prixVenteForce ?? null, id: a.id });
  const general = h('p', { class: 'erreur', role: 'alert', dataset: { erreur: 'general' } });
  let fait = false;
  let enCours = false; // deux clics rapides n'écrivent pas deux fois
  async function tenter() {
    if (enCours) return false;
    enCours = true;
    try { return await tenterEcriture(); } finally { enCours = false; }
  }
  async function tenterEcriture() {
    general.textContent = '';
    editeur.montrerErreurs({});
    try {
      const v = editeur.valeurs();
      const patch = { ...(devenirOuvrage ? { type: 'ouvrage', ...(familleId ? { familleId } : {}) } : {}), composants: v.composants, prixVenteForce: v.prixVenteForce === '' ? null : v.prixVenteForce };
      // Tout se contrôle avant la première écriture : une erreur (composition ou prix) n'écrit rien.
      const essai = A.planMajArticle(a.id, patch, { articles: D.etat.articles, familles: D.etat.familles, reglages: D.etat.reglages });
      if (Object.keys(essai.erreurs).length) {
        if (!editeur.montrerErreurs(essai.erreurs)) general.textContent = Object.values(essai.erreurs)[0];
        return false;
      }
      const modifs = await controlerPrixComposants(editeur, a.id);
      if (!modifs || !editeur.element.isConnected) return false; // refus de confirmer, ou fenêtre déjà fermée (Annuler au clavier pendant la confirmation) : rien n'est écrit
      // Un seul lot : les prix et l'ouvrage s'écrivent ensemble ou pas du tout.
      const r = await D.majArticles([...modifs.map((m) => ({ id: m.articleId, patch: { prixAchat: m.saisie } })), { id: a.id, patch }]);
      if (Object.keys(r.erreurs).length) {
        const prixRefuses = Object.fromEntries(modifs.map((m) => [m.articleId, Object.values(r.erreurs[m.articleId] ?? {})[0]]).filter(([, v]) => v));
        editeur.montrerErreursPrix(prixRefuses);
        // Chaque message sous son champ ; la ligne générale seulement si aucun champ n'en a pris un.
        if (!editeur.montrerErreurs(r.erreurs[a.id] ?? {}) && !Object.keys(prixRefuses).length) general.textContent = Object.values(Object.values(r.erreurs)[0])[0];
        return false;
      }
      fait = true;
      return true;
    } catch (e) { console.warn(e); general.textContent = ERREUR_ECRITURE; return false; }
  }
  await dialogue({
    titre: `Composition : ${a.libelle}`,
    classe: 'dialogue-formulaire dialogue-ouvrage',
    contenu: h('div', { class: 'pile' }, editeur.element, general),
    boutons: [{ libelle: 'Annuler', valeur: false }, { libelle: 'Enregistrer', valeur: true, style: 'principal', avantFermeture: tenter }],
  });
  if (fait) { const mot = O.motOuvrage(D.etat.reglages); toast(`${O.majuscule(mot.singulier)} enregistré${mot.genre === 'feminin' ? 'e' : ''}`); } // le participe s'accorde avec le mot du métier
}

/** Désactiver : fenêtre de confirmation (le texte du cadrage), puis « Article désactivé · Annuler » pendant 8 secondes. */
async function desactiver(a) {
  const mot = O.motOuvrage(D.etat.reglages);
  const ouvragesConcernes = D.etat.articles.filter((x) => x.type === 'ouvrage' && x.actif !== false && (x.composants ?? []).some((c) => c.articleId === a.id));
  const avertissement = ouvragesConcernes.length
    ? ` Attention : il compose ${ouvragesConcernes.length > 1 ? `les ${mot.pluriel}` : mot.leMot} ${ouvragesConcernes.map((x) => `« ${x.libelle} »`).join(', ')} : ${ouvragesConcernes.length > 1 ? 'leurs prix seront incomplets' : 'son prix sera incomplet'} tant que tu ne le remplaces pas.`
    : '';
  await retirerAvecAnnulation({
    titre: 'Désactiver cet article ?',
    message: `« ${a.libelle} » : ${A.MESSAGE_DESACTIVER}${avertissement}`,
    libelleOk: 'Désactiver',
    faire: async () => { const r = await D.activerArticle(a.id, false); if (Object.keys(r.erreurs).length) throw new Error(Object.values(r.erreurs)[0]); },
    defaire: async () => { const r = await D.activerArticle(a.id, true); if (Object.keys(r.erreurs).length) throw new Error(Object.values(r.erreurs)[0]); },
    messageFait: 'Article désactivé',
    messageErreur: 'Désactivation impossible : réessaie dans un instant, ou demande à un éditeur de l’espace.',
  });
}

async function reactiver(a) {
  try {
    const r = await D.activerArticle(a.id, true);
    const erreur = Object.values(r.erreurs)[0];
    if (erreur) { toast(erreur, { type: 'erreur', duree: 7000 }); return; }
    toast('Article réactivé');
  } catch (e) {
    console.warn(e);
    toast(ERREUR_ECRITURE, { type: 'erreur', duree: 7000 });
  }
}

// ---------------------------------------------------------------- fenêtre « Ajouter un article »

/**
 * Formulaire court : seul le libellé est obligatoire pour commencer à écrire ; le prix d'achat est exigé à l'enregistrement.
 * Entrée enregistre ; le bouton « Enregistrer » est grisé tant que le libellé est vide (Entrée dit alors quoi faire). Renvoie l'identifiant créé, ou null.
 */
export async function ouvrirCreationArticle() {
  const reglages = D.etat.reglages;
  const champ = (id, libelle, attrs = {}) => {
    const input = h('input', { type: 'text', class: 'champ', id: `article-${id}`, autocomplete: 'off', 'aria-label': libelle, dataset: { champ: id }, ...attrs });
    return { input, bloc: h('div', { class: 'bloc-champ' }, h('label', { class: 'etiquette', for: `article-${id}` }, libelle), input, h('p', { class: 'erreur erreur-champ', role: 'alert', dataset: { erreur: id } })) };
  };
  const libelle = champ('libelle', 'Libellé', { placeholder: 'Exemple : Carrelage 60 x 60', autofocus: true });
  // Unité : un menu qui montre toujours toutes les unités, avec « Autre… » pour écrire la sienne.
  const uniteMenu = menuUnite({ valeur: A.UNITE_DEFAUT, id: 'article-unite', libelle: 'Unité' });
  const unite = { input: uniteMenu, bloc: h('div', { class: 'bloc-champ' }, h('label', { class: 'etiquette', for: 'article-unite' }, 'Unité'), uniteMenu, h('p', { class: 'erreur erreur-champ', role: 'alert', dataset: { erreur: 'unite' } })) };
  const prix = champ('prixAchat', 'Prix d’achat HT (en euros)', { inputmode: 'decimal', placeholder: 'Exemple : 12,50' });
  const code = champ('code', 'Code (facultatif)', { placeholder: 'Exemple : CAR-6060' });
  const reference = champ('reference', 'Référence (facultatif)', { placeholder: 'Exemple : REF-4521' });
  const marque = champ('marque', 'Marque (facultatif)', { maxlength: 400 });
  // Famille (un seul champ : le type de l'article s'en déduit) : le champ intelligent des familles. Proposée par défaut : Fournitures (ou la première famille active).
  let familleId = familleParDefaut(D.etat.familles); // « Fournitures » tant qu'elle est active, sinon la première famille active
  const familleChamp = champFamille({ valeur: familleId, id: 'article-familleId', classe: 'champ-famille', surChoix: (id) => { familleId = id; majFamille(); } });
  const familleInput = familleChamp.entree;
  const famille = { input: familleInput, bloc: h('div', { class: 'bloc-champ' }, h('label', { class: 'etiquette', for: 'article-familleId' }, 'Famille'), familleChamp.element, h('p', { class: 'erreur erreur-champ', role: 'alert', dataset: { erreur: 'familleId' } })) };
  // « Plus… » replie les champs rares (référence, marque).
  const rares = h('div', { class: 'pile champs-rares', hidden: true, dataset: { zone: 'rares' } }, reference.bloc, marque.bloc);
  const plus = h('button', { type: 'button', class: 'bouton-lien', dataset: { action: 'plus-moins' }, 'aria-expanded': 'false', onclick: () => {
    rares.hidden = !rares.hidden;
    plus.textContent = rares.hidden ? 'Plus…' : 'Moins…';
    plus.setAttribute('aria-expanded', String(!rares.hidden));
  } }, 'Plus…');
  // TVA : un menu qui montre toujours tous les taux, avec « Sinon, le taux du devis » (aucun taux propre) et « Autre… ».
  const tvaMenu = menuTaux({ valeur: null, tauxDevis: reglages.tauxTvaDefaut, id: 'article-tauxTva', libelle: 'TVA de cet article (facultatif)' });
  const tva = { input: tvaMenu, bloc: h('div', { class: 'bloc-champ' }, h('label', { class: 'etiquette', for: 'article-tauxTva' }, 'TVA de cet article (facultatif)'), tvaMenu, h('p', { class: 'erreur erreur-champ', role: 'alert', dataset: { erreur: 'tauxTva' } })) };
  const general = h('p', { class: 'erreur', role: 'alert', dataset: { erreur: 'general' } });
  const editeur = editeurOuvrage({ prixModifiable: false });
  editeur.element.hidden = true;
  // Le type vient de la famille : « Ouvrages » remplace le prix d'achat par l'éditeur de composants, « Textes » n'a ni prix ni unité.
  const typeChoisi = () => typeDeFamille(D.etat.familles, familleId);
  function majFamille() { const ouvrage = typeChoisi() === 'ouvrage'; const texteLibre = typeChoisi() === 'texte'; editeur.element.hidden = !ouvrage; prix.bloc.hidden = ouvrage || texteLibre; unite.bloc.hidden = texteLibre; }
  majFamille();
  const corps = h('div', { class: 'pile formulaire-creation' },
    libelle.bloc, famille.bloc, h('div', { class: 'ligne-champs' }, unite.bloc, prix.bloc), editeur.element,
    h('div', { class: 'ligne-champs ligne-champs-egale' }, code.bloc, tva.bloc), plus, rares, general);
  const champs = { libelle, familleId: famille, type: famille, unite, prixAchat: prix, code, tauxTva: tva, reference, marque };

  let identifiant = null;
  let avertissement = ''; // article créé mais incomplet (mode SQL : un composant refusé) : la fenêtre se ferme et le message reste affiché
  let enCours = false; // deux Entrée rapides ne créent pas deux articles
  async function tenter() {
    if (enCours) return false;
    enCours = true;
    try { return await tenterCreation(); } finally { enCours = false; }
  }
  async function tenterCreation() {
    for (const c of Object.values(champs)) { c.bloc.querySelector('[data-erreur]').textContent = ''; c.input.classList.remove('invalide'); }
    general.textContent = '';
    editeur.montrerErreurs({});
    try {
      const ouvrage = typeChoisi() === 'ouvrage';
      const texteLibre = typeChoisi() === 'texte';
      const r = await D.creerArticle({
        libelle: libelle.input.value, unite: texteLibre ? '' : unite.input.value, prixAchat: ouvrage || texteLibre ? undefined : prix.input.value, code: code.input.value, tauxTva: tva.input.value,
        reference: reference.input.value, marque: marque.input.value, familleId,
        ...(ouvrage ? editeur.valeurs() : {}),
      });
      const cles = Object.keys(r.erreurs);
      // Un identifiant AVEC des erreurs : l'article existe déjà (mode SQL, composant refusé après la création). La fenêtre ne doit jamais le recréer :
      // elle se ferme, et le message dit de le compléter depuis la liste. (En mode Firebase, une erreur rend toujours id: null : rien ne change.)
      if (cles.length && r.id) {
        identifiant = r.id;
        avertissement = Object.values(r.erreurs).join(' ');
        return true;
      }
      if (cles.length) {
        for (const cle of cles) {
          const c = champs[cle];
          if (c) { c.bloc.querySelector('[data-erreur]').textContent = r.erreurs[cle]; c.input.classList.add('invalide'); if (cle === 'reference' || cle === 'marque') { rares.hidden = false; plus.textContent = 'Moins…'; } } else if (!ouvrage || (cle !== 'composants' && cle !== 'prixVenteForce')) general.textContent = r.erreurs[cle];
        }
        if (ouvrage) editeur.montrerErreurs(r.erreurs);
        (champs[cles.find((k) => champs[k])]?.input ?? libelle.input).focus();
        return false;
      }
      identifiant = r.id;
      return true;
    } catch (e) {
      console.warn(e);
      general.textContent = ERREUR_ECRITURE;
      return false;
    }
  }

  const r = await dialogue({
    titre: 'Ajouter un article',
    classe: 'dialogue-formulaire',
    contenu: corps,
    boutons: [
      { libelle: 'Annuler', valeur: false },
      { libelle: 'Enregistrer', valeur: true, style: 'principal', desactive: true, avantFermeture: tenter },
    ],
    auMontage: ({ boite, boutons, fermer }) => {
      boutonSelonTexte(boutons.at(-1), libelle.input);
      boite.addEventListener('keydown', async (e) => {
        if (e.key !== 'Enter' || e.defaultPrevented || e.target.tagName !== 'INPUT') return;
        e.preventDefault();
        if (e.target.closest('.editeur-ouvrage')) return; // Entrée dans la recherche ou une quantité n'enregistre pas l'article
        if (await tenter()) fermer(true);
      });
    },
  });
  if (r && identifiant && avertissement) { toast(avertissement, { type: 'erreur', duree: 12000 }); return identifiant; }
  if (r && identifiant) { toast('Article ajouté'); return identifiant; }
  return null;
}

// ---------------------------------------------------------------- colonne « Utilisation » (compteur d'usage, lu seulement)

/** « Utilisé 3 fois », ou « Jamais utilisé » en gris ; un tiret gris si le compteur n'a pas pu être lu (le catalogue reste utilisable). */
function celluleUsage(a) {
  const cellule = h('td', { dataset: { colonne: 'usage', libelle: 'Utilisation' } });
  // Compteur pas encore arrivé, ou illisible : un tiret gris (jamais un faux « Jamais utilisé » qui bascule une fraction de seconde plus tard).
  if (D.etat.erreurLectureUsages) return (remplir(cellule, h('span', { class: 'usage-vide', 'aria-label': 'Compteur d’utilisation illisible', title: 'Le compteur d’utilisation n’a pas pu être lu pour l’instant.' }, '—')), cellule);
  if (!D.etat.usagesPrets) return (remplir(cellule, h('span', { class: 'usage-vide', 'aria-label': 'Compteur d’utilisation en cours de lecture' }, '—')), cellule);
  const n = U.nombreUsage(D.etat.usages, a.id);
  remplir(cellule, h('span', { class: n ? 'usage-nombre' : 'usage-vide', dataset: { usage: String(n) } }, U.texteUsage(n)));
  return cellule;
}

// ---------------------------------------------------------------- écran

export function rendreBordereau(conteneur) {
  const titre = h('h1', {});
  const compteur = h('span', { class: 'compteur-liste', 'aria-live': 'polite' });
  const zoneTableau = h('div', { class: 'zone-tableau' });
  const avis = h('p', { class: 'erreur', role: 'alert', dataset: { erreur: 'lecture' }, hidden: true });
  const filtres = boutonFiltresCommun({ auClic: async () => {
    const r = await fenetreFiltres({
      controles: [
        { cle: 'familles', libelle: 'Famille', type: 'cases', arbre: true, options: optionsFamillesArbre(famillesPourFiltre(D.etat.familles, D.etat.articles)) },
        { cle: 'desactives', libelle: 'Désactivés seulement', type: 'oui' },
      ],
      criteres: { desactives: desactivesSeulement, familles: famillesFiltrees },
      effacer: () => ({ desactives: false, familles: [] }),
    });
    if (r) { desactivesSeulement = !!r.desactives; famillesFiltrees = r.familles ?? []; rendre(); }
  } });
  const choixTri = selecteurTri({ options: U.CRITERES_TRI, valeur: tri.critere, sens: tri.sens, surChangement: (t) => { tri = { critere: t.critere, sens: t.sens }; choixTri.maj(U.CRITERES_TRI, tri.critere, tri.sens); rendre(); } }); // maj : la flèche suit le sens du critère choisi
  function changerTri(nouveau) { tri = { critere: nouveau.critere, sens: nouveau.sens }; choixTri.maj(U.CRITERES_TRI, tri.critere, tri.sens); rendre(); }
  const boutonPlus = h('button', { type: 'button', class: 'bouton-lien', dataset: { action: 'colonnes-rares' }, 'aria-pressed': 'false', onclick: () => { champsRares = !champsRares; rendre(); } }, 'Plus…');
  const boutonAjout = h('button', { type: 'button', class: 'bouton bouton-principal', dataset: { action: 'nouvel-article' }, 'aria-label': 'Nouvel article', onclick: () => ouvrirCreationArticle() }, icone('plus', { taille: 16 }), 'Article');

  // Retour vers les devis : la flèche « ‹ Devis » (en haut à gauche) ramène à la liste ; « Reprendre le devis en cours » rouvre le dernier devis ouvert dans l'éditeur pendant cette session (absent sinon).
  const boutonRetour = h('a', { class: 'lien-retour', href: '#/devis/liste', dataset: { action: 'retour-devis' } }, icone('chevron-left', { taille: 16 }), 'Devis'); // petite flèche en haut à gauche, comme dans la fiche d'un projet
  const enCours = devisOuvert();
  const boutonReprise = enCours ? h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reprendre-devis' }, onclick: () => naviguer(`devis/editeur/${enCours}`) }, 'Reprendre le devis en cours') : null;

  function rendre() {
    const reglages = D.etat.reglages;
    remplir(titre, A.titreBordereau(reglages));
    remplir(boutonPlus, champsRares ? 'Moins…' : 'Plus…');
    boutonPlus.setAttribute('aria-pressed', String(champsRares));
    filtres.majCompte((desactivesSeulement ? 1 : 0) + famillesFiltrees.length);
    avis.hidden = !D.etat.erreurLecture;
    avis.textContent = D.etat.erreurLecture ? (D.etat.messageLecture || ERREUR_LECTURE) : '';
    const statut = desactivesSeulement ? 'desactives' : 'actifs';
    // Un ouvrage porte son calcul ; plusieurs familles cochées = l'une ou l'autre, et une famille de premier niveau inclut ses sous-familles.
    const avecCalcul = A.avecCalculOuvrage(D.etat.articles, D.etat.articles, D.etat.reglages);
    const idsCoches = famillesFiltrees.flatMap((id) => (id === 'sans_famille' ? [''] : idsAvecSousFamilles(D.etat.familles, id)));
    const lignes = U.trierArticles(A.filtrerArticles(avecCalcul, { recherche, statut }).filter((a) => !famillesFiltrees.length || idsCoches.includes(familleEffective(a))), D.etat.usages, D.etat.usagesPrets && !D.etat.erreurLectureUsages ? tri : U.TRI_PAR_DEFAUT); // pas de tri par usage tant que le compteur n'est pas lu (les lignes ne se réordonnent pas sous les yeux)
    const actifs = D.etat.articles.filter((a) => a.actif !== false).length;
    if (desactivesSeulement) remplir(compteur, `${lignes.length} ${lignes.length > 1 ? 'articles désactivés' : 'article désactivé'}`);
    else remplir(compteur, `${actifs} ${actifs > 1 ? 'articles actifs' : 'article actif'}`, lignes.length !== actifs ? ` · ${lignes.length} affiché${lignes.length > 1 ? 's' : ''}` : '');
    if (!D.estPret()) { remplir(zoneTableau, h('div', { class: 'chargement', role: 'status' }, h('span', { class: 'rond-chargement' }))); return; }
    if (!lignes.length) {
      const vraimentVide = !D.etat.articles.length;
      remplir(zoneTableau, etatVide(
        vraimentVide ? 'Aucun article. Un article est une ligne de ton catalogue de prix : un libellé, une unité et ton prix d’achat suffisent. Ajoute le premier.'
          : (desactivesSeulement ? 'Aucun article désactivé.' : (famillesFiltrees.length ? 'Aucun article dans cette famille. Retire le filtre « Famille » pour tout revoir.' : 'Aucun article ne correspond.')),
        { action: vraimentVide ? h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'nouvel-article-vide' }, onclick: () => ouvrirCreationArticle() }, icone('plus', { taille: 16 }), 'Article') : null }));
      return;
    }
    const colonnes = COLONNES.filter((c) => !c.rare || champsRares);
    const entete = h('tr', {}, colonnes.map((c) => (c.triable
      ? h('th', { scope: 'col', 'aria-sort': tri.critere === c.id ? (tri.sens === 'asc' ? 'ascending' : 'descending') : 'none' },
        h('button', { type: 'button', class: 'tri', dataset: { action: `trier-${c.id}` }, onclick: () => changerTri(tri.critere === c.id ? { critere: c.id, sens: tri.sens === 'asc' ? 'desc' : 'asc' } : { critere: c.id, sens: 'desc' }) },
          c.libelle, tri.critere === c.id ? icone(tri.sens === 'asc' ? 'arrow-up' : 'arrow-down', { taille: 12 }) : null))
      : h('th', { scope: 'col' }, h('span', { class: 'tri titre-colonne' }, c.libelle)))), h('th', { class: 'col-actions', 'aria-label': 'Actions' }));
    const corps = lignes.map((a) => h('tr', { class: `ligne-liste ligne-article${a.actif === false ? ' article-desactive' : ''}`, dataset: { id: a.id } },
      colonnes.map((c) => {
        if (c.id === 'famille') return celluleFamille(a, rendre);
        if ((c.id === 'prixVente' || c.id === 'prixAchat') && a.type === 'texte') return celluleSansPrix(c);
        if (c.id === 'prixVente') return cellulePrixVente(a);
        if (c.id === 'prixAchat' && a.type === 'ouvrage') return cellulePrixAchatOuvrage(a);
        if (c.id === 'usage') return celluleUsage(a);
        if (c.editable) return celluleEditable(a, c, rendre);
        return h('td', { dataset: { colonne: c.id, libelle: c.libelle } }, a.actif === false ? h('span', { class: 'pastille-statut', style: { '--couleur': '#8d8993' } }, 'Désactivé') : h('span', { class: 'pastille-statut', style: { '--couleur': '#6ddba0' } }, 'Actif'));
      }),
      h('td', { class: 'col-actions' }, a.type === 'ouvrage' && a.actif !== false
        ? h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'composer' }, 'aria-label': `Composition : ${a.libelle}`, onclick: () => ouvrirComposition(a) }, 'Composition')
        : null, a.actif === false
        ? h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'reactiver' }, 'aria-label': `Réactiver : ${a.libelle}`, onclick: () => reactiver(a) }, icone('rotate-ccw', { taille: 14 }), 'Réactiver')
        : h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'desactiver' }, 'aria-label': `Désactiver : ${a.libelle}`, onclick: () => desactiver(a) }, 'Désactiver'))));
    const avaitLeFocus = document.activeElement?.dataset?.action?.startsWith('trier-') ?? false; // le bouton d'en-tête est reconstruit : le focus clavier y revient
    const actionFocus = avaitLeFocus ? document.activeElement.dataset.action : null;
    remplir(zoneTableau, h('table', { class: 'tableau tableau-articles' }, h('thead', {}, entete), h('tbody', {}, corps)));
    if (actionFocus) zoneTableau.querySelector(`[data-action="${actionFocus}"]`)?.focus();
  }

  conteneur.append(h('div', { class: 'page page-liste page-devis' },
    enteteListe({ titre, compteur, retour: boutonRetour, actions: [boutonReprise, boutonAjout] }),
    barreListe({ recherche: { placeholder: 'Rechercher un article', valeur: recherche, surSaisie: (v) => { recherche = v; rendre(); } },
      elements: { filtres: filtres.element }, tri: choixTri.element, apres: [boutonPlus] }).element,
    avis, zoneTableau));

  // Pendant la frappe dans une cellule, on ne reconstruit pas (la saisie serait perdue) ; la liste se met à jour à la fin de la saisie.
  const rafraichir = planifier(() => { if (saisieEnCours(zoneTableau)) return; rendre(); });
  rendre();
  const arret = D.surChangement(rafraichir);
  return () => { arret(); };
}
