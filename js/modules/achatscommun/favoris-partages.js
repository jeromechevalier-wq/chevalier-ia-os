// Favoris (étoiles, par personne) : UNE lecture partagée par tous les écrans des Achats (23/12/2026), pour montrer les favoris en haut de chaque liste où l'on choisit un chantier,
// un fournisseur ou un article. Lecture FACULTATIVE et silencieuse : si elle échoue, les listes restent celles d'avant, sans étoile ; rien n'est jamais bloqué.
// Les écrans Factures et Chantiers gardent leur propre magasin et préviennent celui-ci après un clic (`noterFavori`).
import { h, icone, toast } from '../../os/ui.js';
import { LIBELLE_MES_FAVORIS, creerMagasinFavoris, favorisDeReponse, favorisEnTete, clesParNom, libelleEtoile, normaliser, GENRE_ENTREPRISE } from './favoris.js';

const DUREE_MS = 60_000;
const PAUSE_ECHEC_MS = 15_000; // après un échec : pas de nouvelle demande à chaque redessin
let clientFourni = null; // tests : un faux client
let cleLue = null; let quand = 0; let echec = 0; let enVol = null; let lus = false;
let nomsEntreprises = new Set(); // noms (normalisés) des fournisseurs favoris, pour les listes qui ne connaissent que des noms

async function client() {
  if (clientFourni) return clientFourni;
  const { clientBase, connexionPrete } = await import('../../os/acces-base.js');
  await connexionPrete();
  return clientBase();
}
const cleDe = (c) => { try { return c.cleBase?.() ?? null; } catch { return null; } };

const magasin = creerMagasinFavoris(async (genre, cle) => {
  const r = await (await client()).appeler('basculer_favori_os', { p_genre: genre, p_cle: cle });
  if (typeof r !== 'boolean') throw new Error('Réponse inattendue de la base.');
  if (genre === GENRE_ENTREPRISE) quand = 0; // les noms des fournisseurs favoris sont relus à la prochaine lecture
  return r;
});

async function lireNoms(c, liste) {
  const sirens = liste.filter((f) => f.genre === GENRE_ENTREPRISE).map((f) => f.cle);
  if (!sirens.length) return new Set();
  try {
    const r = await c.lire('fournisseurs', { colonnes: ['id', 'siren', 'nom'], filtres: [['siren', 'in', sirens]], tri: ['id'] });
    return new Set((r.lignes ?? []).map((x) => normaliser(x.nom)).filter(Boolean));
  } catch { return new Set(); }
}

/** Lit les favoris de la personne (au plus une fois par minute et par base). Ne lève JAMAIS d'erreur. Rend vrai si les favoris sont connus. */
export function chargerFavoris() {
  if (enVol) return enVol;
  enVol = (async () => {
    try {
      const c = await client();
      const cle = cleDe(c);
      if (cle !== cleLue) { cleLue = cle; quand = 0; echec = 0; lus = false; nomsEntreprises = new Set(); magasin.charger([]); } // une autre base : on oublie les étoiles d'avant
      if (lus && Date.now() - quand < DUREE_MS) return true;
      if (echec && Date.now() - echec < PAUSE_ECHEC_MS) return lus;
      const liste = favorisDeReponse(await c.appeler('lister_favoris_os', {}));
      nomsEntreprises = await lireNoms(c, liste);
      lus = true; quand = Date.now(); echec = 0;
      magasin.charger(liste);
    } catch (e) { echec = Date.now(); console.warn('Favoris : lecture impossible', e?.code ?? e?.message); }
    return lus;
  })().finally(() => { enVol = null; });
  return enVol;
}
/** Les favoris ont été lus : les étoiles peuvent se montrer. */
export const favorisConnus = () => lus;
export const estFavori = (genre, cle) => Boolean(cle) && magasin.est(genre, String(cle));
/** Le fournisseur de ce nom est-il en favori ? (listes qui n'ont que des noms) */
export const estFournisseurFavori = (nom) => nomsEntreprises.has(normaliser(nom));
/** Noms favoris d'une liste de noms : `paires` = [{ nom, cle }] du genre demandé. */
export function nomsFavoris(genre, paires) {
  const cles = clesParNom(paires);
  return (nom) => (cles.get(normaliser(nom)) ?? []).some((c) => estFavori(genre, c));
}
export const surFavoris = (rappel) => magasin.abonner(rappel);
/** Un écran a enregistré ce favori avec son propre magasin : les autres listes le savent tout de suite. Rend `actif` tel quel. */
export function noterFavori(genre, cle, actif) { magasin.noter(genre, String(cle), actif); if (genre === GENRE_ENTREPRISE) quand = 0; return actif; }

/** Met ou retire l'étoile ; un échec est dit et l'étoile revient comme avant. */
export async function basculerFavori(genre, cle) {
  await magasin.basculer(genre, String(cle));
  const e = magasin.lireErreur();
  if (e) toast(e.message, { duree: 6000 }); else if (genre === GENRE_ENTREPRISE) await chargerFavoris();
}

// ------------------------------------------------------------------ à l'écran
/** La petite étoile jaune d'un favori dans une liste de choix (elle montre, elle ne se clique pas : le clic choisit la ligne). */
export const marqueFavori = () => h('span', { class: 'marque-favori est-favori', title: 'En favori', dataset: { role: 'marque-favori' } }, icone('star', { taille: 14 }), h('span', { class: 'sr-only' }, 'en favori'));

function habiller(bouton) {
  bouton.hidden = !lus;
  const actif = estFavori(bouton.dataset.genre, bouton.dataset.cle);
  bouton.classList.toggle('est-favori', actif);
  bouton.setAttribute('aria-pressed', String(actif));
  bouton.setAttribute('aria-label', actif ? `Retirer ${bouton.dataset.libelle} des favoris` : `Mettre ${bouton.dataset.libelle} en favori`);
  bouton.title = libelleEtoile(actif);
}
// Un seul abonnement pour toutes les étoiles affichées : rien à retirer quand un écran se redessine.
magasin.abonner(() => { if (typeof document !== 'undefined') for (const b of document.querySelectorAll('[data-role="etoile-favori"]')) habiller(b); });

/** L'étoile à cliquer d'une ligne ou d'une fiche ; elle se met à jour seule, et reste cachée tant que les favoris ne sont pas lus. null sans clé (fournisseur sans SIREN). */
export function etoileFavori(genre, cle, libelle) {
  if (!cle) return null;
  const bouton = h('button', { type: 'button', class: 'bouton-icone bouton-etoile', dataset: { action: 'basculer-favori', role: 'etoile-favori', genre, cle: String(cle), libelle },
    // sans-occupe : l'étoile change tout de suite, avant la réponse ; un échec la remet comme avant et le dit (basculerFavori)
    occupe: false, onclick: (e) => { e.preventDefault(); e.stopPropagation(); void basculerFavori(genre, cle); } }, icone('star', { taille: 16 }));
  habiller(bouton);
  return bouton;
}

/**
 * Le filtre « Mes favoris seulement » d'une liste : `est(x)` dit si la ligne est en favori. Favoris pas (encore) lus : la liste entière, et la pastille le dit (`libellePastille`).
 */
export const garderFavoris = (liste, criteres, est) => (criteres?.favoris === 'oui' && lus ? liste.filter(est) : liste);
/** Le libellé d'une pastille de filtre ; celle des favoris dit quand ils ne sont pas lus (jamais un filtre qui fait semblant). */
export const libellePastille = (p) => (p.cle === 'favoris' && !lus ? `${p.libelle} (pas lus pour l’instant : tout est montré)` : p.libelle);
/** Le groupe « Favoris » d'une fenêtre « Filtres ». `surChange('oui' | '')`. */
export const groupeMesFavoris = (valeur, surChange) => h('fieldset', { class: 'bloc-champ groupe-cases', dataset: { groupe: 'favoris', type: 'valeurs' } }, h('legend', { class: 'etiquette' }, 'Favoris'),
  h('div', { class: 'cases' }, h('label', { class: 'case' }, h('input', { type: 'checkbox', checked: valeur === 'oui', dataset: { cle: 'favoris', valeur: 'oui' }, onchange: (e) => surChange(e.target.checked ? 'oui' : '') }), LIBELLE_MES_FAVORIS)));
/** Les options d'une liste à cases d'un filtre « Fournisseur » : favoris en haut, trait fin, les autres. `est(nom)`. */
export function optionsFavoris(noms, est) {
  return favorisEnTete(noms.map((v) => ({ valeur: v, libelle: v })), (o) => est(o.valeur)).flatMap((o) => (o.finFavoris ? [o, { separateur: true }] : [o]));
}
/** Habille une ligne de ces listes : l'étoile des favoris, à droite. */
export const ligneFavori = (o, label) => h('div', { class: 'ligne-favori', dataset: { valeur: o.valeur } }, label, o.favori ? marqueFavori() : null);


/** Tests seulement : change de client sans rien oublier (une autre base). */
export function changerClientPourTests(c) { clientFourni = c; }
/** Tests seulement : un faux client, et tout est oublié. */
export function preparerFavorisPourTests(c = null) { clientFourni = c; cleLue = null; quand = 0; echec = 0; lus = false; enVol = null; nomsEntreprises = new Set(); magasin.charger([]); }
