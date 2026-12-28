// A21 (22/12/2026, dessin v3 validé) : les trois boutons sous l'alerte « Une facture de ce fournisseur porte déjà ce numéro », à sa place actuelle (cadre « La facture » de la fiche) :
// « ⇄ Comparer les deux factures » (les deux factures dans la vue normale des onglets, rien n'y est ajouté), « Garder celle-ci », « Rejeter celle-ci ».
// « Garder » et « Rejeter » n'existent nulle part ailleurs (décision du 22/12). « Comparer » SEUL est aussi, depuis le 28/12/2026 (demande du propriétaire : même comportement quand il y a
// un soupçon de doublon), sur les lignes « Doublon » et « Doublon probable (même contenu) » de « Nos contrôles » qui montrent « Ouvrir l'autre facture » (`comparaison`).
// Toujours rien dans la liste ni dans les onglets ouverts par « Comparer ». Aucune règle métier ici :
// les portes existantes (`rejeter_facture`, `annuler_rejet_facture`) décident ; l'écran confirme, appelle, relit.
// L'autre facture n'est lue qu'au clic (« Comparer », ou l'ouverture de la confirmation de « Garder ») : aucune lecture de plus à l'affichage de la fiche.
import { h, icone, iconeInfo, valeurManquante, confirmer } from '../../os/ui.js';
import { naviguer } from '../../os/router.js';
import { messageErreurRejet } from './rejet-logique.js';
import { surFactureRemise } from './suite-factures.js';
import {
  TEXTES_DOUBLON, resumeFacture, etatAutre, boutonsGrises, corpsRejeterCelleCi, corpsGarder, adressesComparer, noterComparaison, ouverteParComparer,
  oublierComparaison, idFactureDeAdresse,
} from './doublon-gestes-logique.js';

// Relecture Fable de la PR 1343 : une facture ouverte par « Comparer » perd ses boutons tant que son sous-onglet reste celui de la comparaison. Toute autre façon d'y arriver
// (lien « Ouvrir l'autre facture », « ‹ n sur N › », recherche, adresse tapée, liste) les lui rend ; passer d'un onglet à l'autre (clic dans une barre d'onglets) ne change rien.
let parComparer = false;
let clicOnglet = 0; // heure du dernier clic dans une barre d'onglets (un clic sur l'onglet déjà actif ne change pas l'adresse : il ne compte que pendant une seconde)
let ecouteInstallee = false;
function installerEcoute() {
  if (ecouteInstallee || typeof window === 'undefined') return;
  ecouteInstallee = true;
  document.addEventListener('click', (e) => { if (e.target?.closest?.('[data-role="barre-sous-postes"], [data-role="barre-postes"]')) clicOnglet = Date.now(); }, true);
  window.addEventListener('hashchange', () => {
    const parOnglet = Date.now() - clicOnglet < 1000;
    clicOnglet = 0;
    if (!parComparer && !parOnglet) { const id = idFactureDeAdresse(location.hash); if (id) oublierComparaison(id); }
  });
}

/** Le résumé d'une facture en morceaux d'écran : « N° 0001 du 12/12/2026, 100,00 € HT » ; une donnée manquante devient « – ⓘ » (jamais une case vide). */
export const morceauxResume = (f) => resumeFacture(f).map((m) => [m.avant, m.valeur ?? valeurManquante(m.bulle, m.nom)]);

/**
 * Ce qui est propre à la sorte de pièce. Par défaut : la facture. La fiche d'un bon de livraison (lot D3) donne la sienne (`page.genre`) : mots, résumé, phrases de confirmation et
 * corps envoyés à SES portes ; `comparer: false` retire le bouton « Comparer » (la coque des onglets ne sait pas encore ouvrir deux bons). L'état grisé et le déroulé sont communs.
 */
const GENRE_FACTURE = Object.freeze({
  textes: TEXTES_DOUBLON,
  comparer: true,
  resume: morceauxResume,
  phraseRejeter: (x) => ['Rejeter la facture ', ...morceauxResume(x).flat(), ' comme doublon de l’autre facture ? '],
  phraseGarder: (x, autre) => ['Garder la facture ', ...morceauxResume(x).flat(), ' et rejeter l’autre (', ...morceauxResume(autre).flat(), ') comme doublon ? '],
  corpsRejeter: corpsRejeterCelleCi,
  corpsGarder,
});

/** Ouvre l'adresse `a`, attend que la coque l'ait appliquée (un « hashchange » puis un tour), puis rend la main. Sans changement d'adresse : rend la main tout de suite. */
function ouvrirPuisAttendre(a) {
  return new Promise((fini) => {
    let fait = false;
    const finir = () => { if (fait) return; fait = true; window.removeEventListener('hashchange', surChangement); setTimeout(fini, 0); };
    const surChangement = () => finir();
    window.addEventListener('hashchange', surChangement);
    const avant = location.hash;
    naviguer(a);
    if (location.hash === avant) finir();
    setTimeout(finir, 1500); // filet : une navigation retenue (saisie en cours) ne bloque jamais le geste
  });
}

/**
 * `page` (donnée par la fiche, examiner.js) : { d(), occupe(), poserOccupe(v), vivant(), redessiner(), relire(), donnees(), ecrireRejet(corps),
 *   suiteDuRejet(f, code, phrase), apresGarder(f, autre), lecteur() (compte en lecture seule), sousOuvert() (le sous-onglet de la fiche est-il encore ouvert ; absent hors onglet) }.
 * Rend { rangee(autreId) (les boutons, ou null), comparaison(autreId, ligne) (« Comparer » seul, pour une ligne de « Nos contrôles », ou null), arreter() }.
 */
export function creerGestesDoublon(page) {
  installerEcoute();
  const G = page.genre ?? GENRE_FACTURE;
  const T = G.textes;
  const lues = new Map(); // autreId → facture lue au clic (null : introuvable)
  let erreur = null; // { ou : 'alerte' ou le nom de la ligne de contrôle, texte } : la phrase se dit là où on a cliqué
  const f = () => page.d()?.f ?? null;
  const sansRemise = surFactureRemise((id) => { if (lues.has(String(id))) { lues.set(String(id), undefined); if (page.vivant()) page.redessiner(); } });

  /** L'autre facture, lue maintenant (null : introuvable). Lève une erreur si la lecture échoue. */
  async function lireAutre(autreId) {
    const autre = await page.donnees().lireFacture(autreId);
    lues.set(String(autreId), autre ?? null);
    return autre ?? null;
  }

  /** Un geste : grise les boutons pendant l'écriture (un double clic n'écrit qu'une fois), dit la phrase de la porte dans l'alerte si elle refuse. */
  async function geste(action, ou = 'alerte') {
    if (page.occupe() || !page.vivant()) return;
    erreur = null;
    try { await action(); } catch (e) {
      console.warn('Doublon : geste refusé', e?.code ?? e?.message);
      erreur = { ou, texte: e instanceof Error && e.message ? e.message : T.erreurGeste };
      if (page.vivant()) page.redessiner();
    }
  }

  /** Lecture au clic : rend l'autre facture si on peut continuer, sinon null (introuvable ou déjà rejetée : l'alerte le dit et les boutons concernés se grisent). */
  async function autreUtilisable(autreId) {
    let autre;
    page.poserOccupe(true); page.redessiner();
    try { autre = await lireAutre(autreId); } catch (e) {
      console.warn('Doublon : autre facture illisible', e?.code ?? e?.message);
      throw new Error(T.lectureImpossible);
    } finally { page.poserOccupe(false); if (page.vivant()) page.redessiner(); }
    return etatAutre(autre) === 'ok' ? autre : null;
  }

  const comparer = (autreId, ou) => geste(async () => {
    const celleCi = f();
    if (!celleCi || !(await autreUtilisable(autreId)) || !page.vivant()) return;
    const adresses = adressesComparer(celleCi, autreId);
    if (!adresses) return;
    // La fiche ouverte par « Comparer » montre l'alerte comme aujourd'hui (texte + lien, aucun bouton) : dessin v3, page 3. La fiche de départ GARDE ses boutons
    // (relecture Fable de la PR 1343 : la vue 074 est à sens unique, seule la facture au numéro corrigé porte l'alerte ; sans boutons ici, il n'y en aurait plus nulle part).
    noterComparaison([autreId]);
    parComparer = true;
    try {
      await ouvrirPuisAttendre(adresses.autre);
      await ouvrirPuisAttendre(adresses.celleCi); // la facture regardée reste l'onglet actif ; un sous-onglet déjà ouvert est retrouvé par la coque (jamais de doublon d'onglet)
    } finally { parComparer = false; }
  }, ou);

  const rejeterCelleCi = (autreId) => geste(async () => {
    const celleCi = f();
    if (!celleCi) return;
    const ok = await confirmer(T.titreRejeter, [h('span', {}, ...G.phraseRejeter(celleCi)), T.annulable],
      { libelleOk: T.okRejeter, danger: true });
    if (!ok || !page.vivant() || page.occupe()) return;
    page.poserOccupe(true); page.redessiner();
    try { await page.ecrireRejet(G.corpsRejeter(celleCi, autreId)); } catch (e) {
      throw new Error(messageErreurRejet(e, T.erreurGeste));
    } finally { page.poserOccupe(false); }
    await page.suiteDuRejet(celleCi, 'doublon', null); // facture suivante, compteur du menu, vignette « Annuler » de 8 s : le même chemin que la fenêtre « Rejeter la facture »
  });

  const garder = (autreId) => geste(async () => {
    const celleCi = f();
    if (!celleCi) return;
    const autre = await autreUtilisable(autreId);
    if (!autre || !page.vivant()) return;
    const ok = await confirmer(T.titreGarder, [
      h('span', {}, ...G.phraseGarder(celleCi, autre)), T.annulable],
    { libelleOk: T.okGarder });
    if (!ok || !page.vivant() || page.occupe()) return;
    page.poserOccupe(true); page.redessiner();
    try { await page.ecrireRejet(G.corpsGarder(autre, celleCi.id)); } catch (e) {
      throw new Error(messageErreurRejet(e, T.erreurGeste));
    } finally { page.poserOccupe(false); }
    lues.set(String(autreId), { ...autre, statut: 'refusee' });
    page.apresGarder(celleCi, autre); // compteur du menu, vignette « Facture … rejetée · Annuler » de 8 s (l'annulation remet l'autre et rallume les boutons)
    if (page.vivant()) await page.relire();
  });

  /** Un bouton du dessin : grisé avec son ⓘ quand `raison` est donnée ; grisé sans ⓘ pendant une écriture. */
  const bouton = (cle, libelle, classe, onclick, raison, avant = null) => [
    h('button', { type: 'button', class: `bouton bouton-petit ${classe}`, disabled: page.occupe() || Boolean(raison), 'aria-disabled': raison ? 'true' : null,
      dataset: { action: `doublon-${cle}` }, onclick: () => (raison ? undefined : onclick()) }, avant, libelle),
    raison ? iconeInfo(raison, libelle) : null,
  ];

  const boutonComparer = (autreId, grise, ou) => bouton('comparer', T.comparer, 'bouton-principal', () => comparer(autreId, ou), grise, icone('arrow-right-left', { taille: 14 }));
  /** Ce qui se dit au-dessus des boutons : l'autre facture disparue ou rejetée, et la phrase d'un geste refusé à cet endroit. */
  const messages = (autre, ou) => {
    const texte = autre === 'disparue' ? T.autreDisparue : autre === 'rejetee' ? T.autreRejetee : null;
    return [texte ? h('p', { class: 'corr-doublon-etat', dataset: { role: 'etat-autre' } }, texte) : null,
      erreur?.ou === ou ? h('p', { class: 'erreur', role: 'alert', dataset: { erreur: 'doublon' } }, erreur.texte) : null];
  };

  /** « Comparer » seul, pour une ligne de « Nos contrôles » (mêmes adresses, même grisé, même mémoire que sous l'alerte) ; null dans une fiche ouverte par « Comparer ». */
  function comparaison(autreId, ou) {
    const celleCi = f();
    if (!celleCi || !autreId || !G.comparer || ouverteParComparer(celleCi.id)) return null;
    const autre = etatAutre(lues.get(String(autreId)));
    const g = boutonsGrises({ statutCelleCi: celleCi.statut, autre, textes: T });
    return h('div', { class: 'corr-doublon-gestes controle-comparer', dataset: { role: 'comparer-du-point' } }, messages(autre, ou),
      h('div', { class: 'corr-doublon-boutons' }, boutonComparer(autreId, g.comparer, ou)));
  }

  /** Les boutons sous l'alerte (null dans une fiche ouverte par « Comparer » : l'alerte y reste comme aujourd'hui). */
  function rangee(autreId) {
    const celleCi = f();
    if (!celleCi || !autreId || ouverteParComparer(celleCi.id)) return null;
    const lue = lues.get(String(autreId));
    const autre = etatAutre(lue);
    const g = boutonsGrises({ statutCelleCi: celleCi.statut, autre, lecteur: page.lecteur?.() === true, textes: T });
    return h('div', { class: 'corr-doublon-gestes', dataset: { role: 'gestes-doublon' } },
      messages(autre, 'alerte'),
      h('div', { class: 'corr-doublon-boutons' },
        G.comparer ? boutonComparer(autreId, g.comparer, 'alerte') : null,
        bouton('garder', T.garder, 'bouton-secondaire corr-doublon-garder', () => garder(autreId), g.garder),
        bouton('rejeter', T.rejeter, 'bouton-secondaire corr-doublon-rejeter', () => rejeterCelleCi(autreId), g.rejeter)));
  }

  /** À l'arrêt de la fiche : si son sous-onglet vient d'être FERMÉ (pas un simple passage à un autre onglet), la mémoire « ouverte par Comparer » est vidée (brief A21). */
  function arreter() {
    sansRemise();
    const id = f()?.id;
    if (id === undefined || id === null || typeof page.sousOuvert !== 'function') return;
    setTimeout(() => { try { if (!page.sousOuvert()) oublierComparaison(id); } catch { /* rien : la mémoire se vide aussi au retour par la liste */ } }, 0);
  }

  /** « Rejeter » en tête de la fiche d'un bon : le même geste, la même confirmation. */
  return { rangee, comparaison, arreter, rejeter: rejeterCelleCi, erreur: () => erreur?.texte ?? '' };
}
