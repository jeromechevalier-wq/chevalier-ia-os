// A21 (22/12/2026, dessin v3 validé) : les quatre boutons sous l'alerte « Une facture de ce fournisseur porte déjà ce numéro », à sa place actuelle (cadre « La facture » de la fiche) :
// « ⇄ Comparer les deux factures » (les deux factures dans la vue normale des onglets, rien n'y est ajouté), « Garder celle-ci », « Rejeter celle-ci », « Les deux comptent : acquitter ».
// Ces boutons n'existent NULLE PART ailleurs (ni « Nos contrôles », ni la liste, ni les onglets ouverts par « Comparer » : décision du 22/12). Aucune règle métier ici :
// les portes existantes (`rejeter_facture`, `annuler_rejet_facture`, `acquitter_point_facture`, `annuler_acquittement_point`) décident ; l'écran confirme, appelle, relit.
// L'autre facture n'est lue qu'au clic (« Comparer », ou l'ouverture de la confirmation de « Garder ») : aucune lecture de plus à l'affichage de la fiche.
import { h, icone, iconeInfo, valeurManquante, confirmer, toast } from '../../os/ui.js';
import { naviguer } from '../../os/router.js';
import { DUREE_MESSAGE, DUREE_ANNULATION } from './logique.js';
import { messageErreurRejet } from './rejet-logique.js';
import { surFactureRemise } from './suite-factures.js';
import {
  TEXTES_DOUBLON, resumeFacture, etatAutre, boutonsGrises, corpsRejeterCelleCi, corpsGarder, corpsAcquitter, adressesComparer, noterComparaison, ouverteParComparer,
  noterAcquittement, oublierAcquittement, oublierComparaison, idFactureDeAdresse,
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
 * `page` (donnée par la fiche, examiner.js) : { d(), occupe(), poserOccupe(v), vivant(), redessiner(), relire(), donnees(), controleDoublon(), ecrireRejet(corps),
 *   suiteDuRejet(f, code, phrase), apresGarder(f, autre), lecteur() (compte en lecture seule), sousOuvert() (le sous-onglet de la fiche est-il encore ouvert ; absent hors onglet) }.
 * Rend { rangee(autreId) (les boutons, ou null), arreter() }.
 */
export function creerGestesDoublon(page) {
  installerEcoute();
  const lues = new Map(); // autreId → facture lue au clic (null : introuvable)
  let erreur = '';
  const f = () => page.d()?.f ?? null;
  const sansRemise = surFactureRemise((id) => { if (lues.has(String(id))) { lues.set(String(id), undefined); if (page.vivant()) page.redessiner(); } });

  /** L'autre facture, lue maintenant (null : introuvable). Lève une erreur si la lecture échoue. */
  async function lireAutre(autreId) {
    const autre = await page.donnees().lireFacture(autreId);
    lues.set(String(autreId), autre ?? null);
    return autre ?? null;
  }

  /** Un geste : grise les boutons pendant l'écriture (un double clic n'écrit qu'une fois), dit la phrase de la porte dans l'alerte si elle refuse. */
  async function geste(action) {
    if (page.occupe() || !page.vivant()) return;
    erreur = '';
    try { await action(); } catch (e) {
      console.warn('Doublon : geste refusé', e?.code ?? e?.message);
      erreur = e instanceof Error && e.message ? e.message : TEXTES_DOUBLON.erreurGeste;
      if (page.vivant()) page.redessiner();
    }
  }

  /** Lecture au clic : rend l'autre facture si on peut continuer, sinon null (introuvable ou déjà rejetée : l'alerte le dit et les boutons concernés se grisent). */
  async function autreUtilisable(autreId) {
    let autre;
    page.poserOccupe(true); page.redessiner();
    try { autre = await lireAutre(autreId); } catch (e) {
      console.warn('Doublon : autre facture illisible', e?.code ?? e?.message);
      throw new Error(TEXTES_DOUBLON.lectureImpossible);
    } finally { page.poserOccupe(false); if (page.vivant()) page.redessiner(); }
    return etatAutre(autre) === 'ok' ? autre : null;
  }

  const comparer = (autreId) => geste(async () => {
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
  });

  const rejeterCelleCi = (autreId) => geste(async () => {
    const celleCi = f();
    if (!celleCi) return;
    const ok = await confirmer(TEXTES_DOUBLON.titreRejeter, [h('span', {}, 'Rejeter la facture ', ...morceauxResume(celleCi).flat(), ' comme doublon de l’autre facture ? '), TEXTES_DOUBLON.annulable],
      { libelleOk: TEXTES_DOUBLON.okRejeter, danger: true });
    if (!ok || !page.vivant() || page.occupe()) return;
    page.poserOccupe(true); page.redessiner();
    try { await page.ecrireRejet(corpsRejeterCelleCi(celleCi, autreId)); } catch (e) {
      throw new Error(messageErreurRejet(e, TEXTES_DOUBLON.erreurGeste));
    } finally { page.poserOccupe(false); }
    await page.suiteDuRejet(celleCi, 'doublon', null); // facture suivante, compteur du menu, vignette « Annuler » de 8 s : le même chemin que la fenêtre « Rejeter la facture »
  });

  const garder = (autreId) => geste(async () => {
    const celleCi = f();
    if (!celleCi) return;
    const autre = await autreUtilisable(autreId);
    if (!autre || !page.vivant()) return;
    const ok = await confirmer(TEXTES_DOUBLON.titreGarder, [
      h('span', {}, 'Garder la facture ', ...morceauxResume(celleCi).flat(), ' et rejeter l’autre (', ...morceauxResume(autre).flat(), ') comme doublon ? '), TEXTES_DOUBLON.annulable],
    { libelleOk: TEXTES_DOUBLON.okGarder });
    if (!ok || !page.vivant() || page.occupe()) return;
    page.poserOccupe(true); page.redessiner();
    try { await page.ecrireRejet(corpsGarder(autre, celleCi.id)); } catch (e) {
      throw new Error(messageErreurRejet(e, TEXTES_DOUBLON.erreurGeste));
    } finally { page.poserOccupe(false); }
    lues.set(String(autreId), { ...autre, statut: 'refusee' });
    page.apresGarder(celleCi, autre); // compteur du menu, vignette « Facture … rejetée · Annuler » de 8 s (l'annulation remet l'autre et rallume les boutons)
    if (page.vivant()) await page.relire();
  });

  const acquitter = (autreId) => geste(async () => {
    const celleCi = f();
    if (!celleCi) return;
    page.poserOccupe(true); page.redessiner();
    let rendu;
    try { rendu = await page.donnees().acquitterPoint(corpsAcquitter({ factureId: celleCi.id, autreId, controle: page.controleDoublon() })); } finally { page.poserOccupe(false); }
    noterAcquittement(celleCi.id, autreId);
    const id = celleCi.id;
    // « Annuler » ne défait que l'acquittement posé par CE clic : un point déjà acquitté avant (deja_acquitte) n'est jamais retiré d'ici (relecture Fable de la PR 1343).
    if (rendu?.deja_acquitte === true) { toast(TEXTES_DOUBLON.acquitte, { duree: DUREE_MESSAGE }); if (page.vivant()) await page.relire(); return; }
    toast(TEXTES_DOUBLON.acquitte, { duree: DUREE_ANNULATION, action: { libelle: 'Annuler', surClic: async () => {
      try { await page.donnees().annulerAcquittement(id, 'doublon'); } catch (e) {
        console.warn('Doublon : acquittement non annulé', e?.code ?? e?.message);
        toast(TEXTES_DOUBLON.annulationAcquittementRatee, { type: 'erreur', duree: 6000 });
        return;
      }
      oublierAcquittement(id, autreId);
      if (page.vivant() && f()?.id === id) page.redessiner();
      toast(TEXTES_DOUBLON.acquittementAnnule, { duree: DUREE_MESSAGE });
    } } });
    if (page.vivant()) await page.relire();
  });

  /** Un bouton du dessin : grisé avec son ⓘ quand `raison` est donnée ; grisé sans ⓘ pendant une écriture. */
  const bouton = (cle, libelle, classe, onclick, raison, avant = null) => [
    h('button', { type: 'button', class: `bouton bouton-petit ${classe}`, disabled: page.occupe() || Boolean(raison), 'aria-disabled': raison ? 'true' : null,
      dataset: { action: `doublon-${cle}` }, onclick: () => (raison ? undefined : onclick()) }, avant, libelle),
    raison ? iconeInfo(raison, libelle) : null,
  ];

  /** Les boutons sous l'alerte (null dans une fiche ouverte par « Comparer » : l'alerte y reste comme aujourd'hui). */
  function rangee(autreId) {
    const celleCi = f();
    if (!celleCi || !autreId || ouverteParComparer(celleCi.id)) return null;
    const lue = lues.get(String(autreId));
    const autre = etatAutre(lue);
    const g = boutonsGrises({ statutCelleCi: celleCi.statut, autre, lecteur: page.lecteur?.() === true });
    const message = autre === 'disparue' ? TEXTES_DOUBLON.autreDisparue : autre === 'rejetee' ? TEXTES_DOUBLON.autreRejetee : null;
    return h('div', { class: 'corr-doublon-gestes', dataset: { role: 'gestes-doublon' } },
      message ? h('p', { class: 'corr-doublon-etat', dataset: { role: 'etat-autre' } }, message) : null,
      erreur ? h('p', { class: 'erreur', role: 'alert', dataset: { erreur: 'doublon' } }, erreur) : null,
      h('div', { class: 'corr-doublon-boutons' },
        bouton('comparer', TEXTES_DOUBLON.comparer, 'bouton-principal', () => comparer(autreId), g.comparer, icone('arrow-right-left', { taille: 14 })),
        bouton('garder', TEXTES_DOUBLON.garder, 'bouton-secondaire corr-doublon-garder', () => garder(autreId), g.garder),
        bouton('rejeter', TEXTES_DOUBLON.rejeter, 'bouton-secondaire corr-doublon-rejeter', () => rejeterCelleCi(autreId), g.rejeter)),
      h('div', { class: 'corr-doublon-boutons' },
        bouton('les-deux', TEXTES_DOUBLON.lesDeux, 'bouton-secondaire', () => acquitter(autreId), g.lesDeux)));
  }

  /** À l'arrêt de la fiche : si son sous-onglet vient d'être FERMÉ (pas un simple passage à un autre onglet), la mémoire « ouverte par Comparer » est vidée (brief A21). */
  function arreter() {
    sansRemise();
    const id = f()?.id;
    if (id === undefined || id === null || typeof page.sousOuvert !== 'function') return;
    setTimeout(() => { try { if (!page.sousOuvert()) oublierComparaison(id); } catch { /* rien : la mémoire se vide aussi au retour par la liste */ } }, 0);
  }

  return { rangee, arreter };
}
