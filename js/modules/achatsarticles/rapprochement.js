// Le sous-onglet « Rapprochement » (gabarit « onglets à deux niveaux », rang 4 sur 4, dessins validés le 05/12/2026 : C1 à C3) : « Rapprocher ces N articles » ouvre un onglet (« Nouvel article », étiquette
// « à créer », ou l'onglet de l'article interne quand son groupe est déjà validé) dont le sous-onglet « Rapprochement » reprend la fenêtre « Association » : MÊME corps (ecran-association.js,
// `monterAssociation`), mêmes lectures (donnees.js), mêmes écritures (actions.js : créer la référence, valider, refuser ; la sortie des articles décochés : sorties.js). Aucune nouvelle action ni lecture.
// Routes : achatsarticles/rapprochement/<jeton> (nouvel article) et achatsarticles/rapprochement/<article interne>/<jeton> (sous-onglet d'un article). Le jeton est la liste triée des articles (se relit :
// une adresse ouverte à froid retrouve ses articles).
// Après « Enregistrer » : l'onglet « Nouvel article » est REMPLACÉ par celui de l'article (« Fiche de l'article » actif), le sous-onglet « Rapprochement » disparaît (ou, pour un article qui existe déjà, se ferme),
// et un message « Rapprochement enregistré » propose « Suivant (N restants) » (les groupes de suggestions encore à valider). « Refuser la suggestion » : confirmation, puis 8 s pour annuler (comme les autres refus).
// « Annuler » ferme l'onglet sans rien écrire ni refuser. Jeton introuvable (rapprochement déjà fait, articles disparus) : « Ce rapprochement n'existe plus » et un lien vers la liste. Tout texte est posé par textContent.
import { h, icone, remplir, toast } from '../../os/ui.js';
import { naviguer } from '../../os/router.js';
import { verifierAcces, obtenirBadge } from '../../os/acces-base.js';
import { annoncerCompteur } from '../../os/badges.js';
import { texteAcces, TEXTE_CHARGEMENT } from '../achatscommun/etat.js';
import { lireCalculsSurcout, lireDetailSurcout } from '../achatscommun/calcul-surcout-donnees.js';
import { posteDeArticle } from '../achatscommun/onglet-article-liens.js';
import { idsDeJeton, jetonDeRapprochement, posteDeRapprochement } from '../achatscommun/onglet-rapprochement-liens.js';
import { cibleDeRetour } from './origine-rapprochement.js';
import { CLE_COMPTEUR_ARTICLES } from './compteur-menu.js';
import { monterAssociation } from './ecran-association.js';
import { sortirArticles } from './sorties.js';
import { libelleSuivant, DUREE_MESSAGE_SUIVANT_MS, groupesRestants } from './rapprochement-logique.js';
import { annulerRefusSuggestion, creerArticleReference, oublierRefus, renommerReference, validerRapprochement } from './actions.js';
import { lireDonnees, lirePrixArticles, lireSurcoutsArticles, lireVilles } from './donnees.js';
import {
  construireListe, DUREE_ANNULATION_MS, executerEnSerie,messageAnnulationGroupe, messageErreur, messageRefusAnnule, refusParArticle, statistiquesLignes,
  TEXTE_ANNULATION_DISSOCIATION_CHANGE, TEXTE_DISSOCIE_ANNULABLE, MESSAGE_DISSOCIATION_ANNULEE, messageAnnulationDissociationImpossible, texteRefusAnnulable,
} from './logique.js';
import { aUnRapprochement, comptesFiltres, taillesAvecSuggestions } from './selection.js';
import { estLienValide, messageAnnulationPartielle, retirerDesBandeaux, TEXTE_ACTION_EN_COURS } from './association.js';
import { ecritSortis, relireJusquaVoir } from './relecture.js';

export const ECRAN_RAPPROCHEMENT = 'rapprochement';
export const TEXTE_RAPPROCHEMENT_INTROUVABLE = 'Ce rapprochement n’existe plus : il est peut-être déjà fait, ou ces articles ont changé.';
export const TEXTE_LECTURE_RAPPROCHEMENT_IMPOSSIBLE = 'Le rapprochement n’a pas pu être lu. Vérifie ta connexion, puis réessaie.';
export const TEXTE_CHARGEMENT_RAPPROCHEMENT = 'Lecture des articles à rapprocher…';
export const MESSAGE_RAPPROCHEMENT_ENREGISTRE = 'Rapprochement enregistré';
export const MESSAGE_PLUS_DE_SUGGESTION = 'Rapprochement enregistré · plus aucune suggestion à valider.';
export { libelleSuivant, DUREE_MESSAGE_SUIVANT_MS, groupesRestants }; // la part pure vit dans rapprochement-logique.js (testable sans navigateur)

const listeDe = (d) => construireListe(d.articles, d.rapprochements, d.references, statistiquesLignes(d.lignes), null);

/**
 * Monte le sous-onglet. `refId` : l'article interne quand l'adresse en porte un (sous-onglet de son onglet), sinon null (« Nouvel article »). `jeton` : les articles. `poste` : le contexte de l'onglet donné par la coque (ou
 * null : l'écran marche, mais « Annuler » et la fin ne changent pas d'onglet). Les lectures et le montage se remplacent dans les tests. Rend la fonction d'arrêt.
 */
export function rendreRapprochement(conteneur, { refId = null, jeton, poste = null, lire: lireTout = () => lireDonnees(undefined, { avecPoids: false }), monter = monterAssociation } = {}) {
  let vivant = true;
  let montage = null;
  let donnees = null;
  let moi = '';
  let verrou = false;
  const corps = h('div', { class: 'page page-rapprochement', dataset: { role: 'rapprochement-corps', module: 'achats' } });
  conteneur.replaceChildren(corps);

  // ---------------------------------------------------------------- les gestes de l'onglet (coque), tous protégés : une erreur de la coque ne bloque jamais l'écran
  /** La liste d'où l'on vient : l'onglet « Nouvel article » CÈDE SA PLACE à cette liste ; le sous-onglet d'un article se ferme et on revient à la fiche de l'article. */
  function retourALaListe() {
    const c = cibleDeRetour(jeton);
    try {
      if (poste?.ouvrirOnglet) { if (refId === null) poste.ouvrirOnglet({ ...c, remplacerParCelui: true }); else { poste.fermerSous?.(); poste.ouvrirOnglet({ ...c }); } return; }
    } catch (e) { console.warn('Rapprochement : retour à la liste impossible', e?.message); }
    naviguer(c.adresse);
  }
  /** Revient à la fiche de l'article interne (sous-onglet « Rapprochement » fermé pour un article qui existait déjà ; pour « Nouvel article », l'onglet est remplacé par celui de l'article). */
  function allerALArticle(id, nom) {
    const cible = posteDeArticle(id, nom);
    try {
      if (poste?.ouvrirOnglet) { if (refId === null) poste.ouvrirOnglet({ ...cible, remplacerParCelui: true }); else { poste.fermerSous?.(); poste.ouvrirOnglet(cible); } return; }
    } catch (e) { console.warn('Rapprochement : onglet de l’article non ouvert', e?.message); }
    naviguer(cible.adresse);
  }

  // ---------------------------------------------------------------- cartes d'état
  const carte = (contenu) => remplir(corps, contenu);
  function carteAcces(etat) {
    carte(h('section', { class: 'carte-section', role: 'alert', dataset: { role: 'achats-etat', etat } }, h('p', { class: 'mon-espace-erreur' }, texteAcces(etat)),
      h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer' }, onclick: () => { void demarrer(); } }, icone('refresh-cw', { taille: 16 }), 'Réessayer')));
  }
  function carteErreur() {
    carte(h('div', { class: 'etat-vide carte-section', role: 'alert', dataset: { etat: 'erreur' } }, h('p', { class: 'mon-espace-erreur' }, icone('triangle-alert', { taille: 18 }), TEXTE_LECTURE_RAPPROCHEMENT_IMPOSSIBLE),
      h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer' }, onclick: () => { void demarrer(); } }, icone('refresh-cw', { taille: 16 }), 'Réessayer')));
  }
  function carteIntrouvable() {
    carte(h('div', { class: 'etat-vide carte-section', role: 'status', dataset: { etat: 'vide', role: 'rapprochement-introuvable' } }, h('p', {}, TEXTE_RAPPROCHEMENT_INTROUVABLE),
      h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'vers-liste' }, onclick: retourALaListe }, 'Retour à la liste')));
  }

  // ---------------------------------------------------------------- lectures
  const liste = () => listeDe(donnees);
  async function relire() { const d = await lireTout(); if (vivant) donnees = d; return d; }
  const contexteRefus = () => ({ parArticle: refusParArticle(donnees?.refus), moi, membres: null, references: donnees?.references ?? [] });

  /** Après une écriture réussie : l'état confirmé tout de suite, puis relu jusqu'à le voir ; le compteur du menu suit (même calcul que la liste : les articles « suggérés »). Une panne de lecture garde l'état confirmé. */
  async function etatApres(ecrit) {
    let d = donnees;
    try {
      const lue = await relireJusquaVoir(lireTout, ecrit ?? null, { encore: () => true });
      if (lue) d = lue; else if (ecrit) d = ecrit.corriger(donnees);
    } catch (e) {
      console.warn('Rapprochement : relecture impossible après l’écriture', e?.code ?? e?.message);
      if (ecrit && donnees) d = ecrit.corriger(donnees);
    }
    if (d && !d.tronque) { try { annoncerCompteur(CLE_COMPTEUR_ARTICLES, comptesFiltres(listeDe(d)).suggere); } catch { /* le compteur se corrigera à la prochaine lecture */ } }
    return d;
  }

  /** Le message « Rapprochement enregistré » avec « Suivant (N restants) » : N = groupes de suggestions encore à valider. Rien à valider : le message le dit. Le suivant s'ouvre dans « Nouvel article ». */
  function annoncerSuite(d) {
    const groupes = d ? groupesRestants(listeDe(d)) : null;
    if (groupes === null) { toast(MESSAGE_RAPPROCHEMENT_ENREGISTRE, { duree: 6000 }); return; }
    if (groupes.length === 0) { toast(MESSAGE_PLUS_DE_SUGGESTION, { duree: 8000 }); return; }
    const suivant = groupes[0].lignes.map((x) => x.article.id);
    toast(MESSAGE_RAPPROCHEMENT_ENREGISTRE, { duree: DUREE_MESSAGE_SUIVANT_MS, action: { libelle: libelleSuivant(groupes.length), surClic: () => {
      const cible = posteDeRapprochement(jetonDeRapprochement(suivant));
      try { if (cible && poste?.ouvrirOnglet) { poste.ouvrirOnglet(cible); return; } } catch (e) { console.warn('Rapprochement : suivant non ouvert', e?.message); }
      if (cible) naviguer(cible.adresse);
    } } });
  }

  /**
   * Fin d'un enregistrement réussi (« Enregistrer » sans sortie, ou après la sortie des articles décochés). `referenceId` : l'article interne écrit (null = le groupe a été défait : rien n'a été créé, retour à la liste).
   * Plus aucune suggestion à valider : retour à la liste (« Nouvel article » cède sa place), sinon la fiche de l'article et le message « Suivant (N restants) ».
   */
  async function terminer({ referenceId, nom, ecrit, message }) {
    const d = await etatApres(ecrit);
    const reste = d ? groupesRestants(listeDe(d)).length : null;
    if (message) { try { toast(message, { duree: 6000 }); } catch { /* le message est facultatif */ } }
    if (!referenceId || reste === 0) { if (referenceId) toast(MESSAGE_PLUS_DE_SUGGESTION, { duree: 8000 }); retourALaListe(); return; }
    allerALArticle(referenceId, nom);
    annoncerSuite(d);
  }

  // ---------------------------------------------------------------- bandeaux « Annuler » (8 s) des sorties et du refus
  const bandeaux = new Set();
  async function annulerRefus(a) {
    const r = await executerEnSerie(a.items, (i) => annulerRefusSuggestion(i.id, i.referenceId, i.coefficient), () => true);
    if (r.echecs.length === 0) toast(messageRefusAnnule(a.items.length), { duree: 6000 });
    else toast(messageAnnulationGroupe(r), { type: 'erreur', duree: 8000 });
    void etatApres(null);
  }
  /** « Annuler » de « Sorti du groupe. » : revalide les MÊMES liens, sauf si l'un des articles a un nouveau rapprochement entre-temps (relu juste avant : rien n'est écrasé). */
  async function annulerDissociation(d) {
    if (verrou || d.items.length === 0) return;
    verrou = true;
    try {
      let fraiches;
      try { const l = listeDe(await lireTout()); fraiches = d.items.flatMap((i) => l.filter((x) => x.article.id === i.id)); } catch (e) { toast(messageAnnulationDissociationImpossible(e), { type: 'erreur', duree: 8000 }); return; }
      if (fraiches.some((x) => x.rapprochement)) { toast(TEXTE_ANNULATION_DISSOCIATION_CHANGE, { type: 'erreur', duree: 8000 }); return; }
      const r = await executerEnSerie(d.items, (i) => validerRapprochement(i.id, i.referenceId, i.coefficient));
      if (r.echecs.length === 0) toast(MESSAGE_DISSOCIATION_ANNULEE, { duree: 6000 });
      else toast(messageAnnulationPartielle(r.faits.length, d.items.length, messageErreur(r.echecs[0].erreur)), { type: 'erreur', duree: 8000 });
    } finally { verrou = false; }
    void etatApres(null);
  }

  /** La sortie des articles décochés (appelée par le corps partagé comme par la fenêtre) : écrit, annonce les « Annuler » (8 s), puis termine l'onglet. Rend un message si une sortie a échoué (l'onglet reste). */
  async function sortir(items, apres) {
    if (items.length === 0) return null;
    if (verrou) throw new Error(TEXTE_ACTION_EN_COURS);
    verrou = true;
    let r;
    try { r = await sortirArticles(items, apres?.defaite === true); } finally { verrou = false; }
    if (!vivant) return null;
    if (apres) retirerDesBandeaux(bandeaux, apres.ids);
    const dissocies = r.faits.filter((s) => s.action === 'dissocier');
    const refuses = r.faits.filter((s) => s.action === 'refuser');
    if (dissocies.length > 0) {
      const a = { items: dissocies.filter((s) => s.x.rapprochement).map((s) => ({ id: s.x.article.id, referenceId: s.x.rapprochement?.article_reference_id ?? '', coefficient: Number(s.x.rapprochement?.coefficient ?? 0) })) };
      bandeaux.add(a);
      toast(TEXTE_DISSOCIE_ANNULABLE, { duree: DUREE_ANNULATION_MS, action: { libelle: 'Annuler', surClic: () => { bandeaux.delete(a); void annulerDissociation(a); } } });
    }
    if (refuses.length > 0) {
      const a = { items: refuses.filter((s) => s.x.rapprochement).map((s) => ({ id: s.x.article.id, referenceId: s.x.rapprochement.article_reference_id, coefficient: Number(s.x.rapprochement.coefficient) })) };
      bandeaux.add(a);
      toast(texteRefusAnnulable(a.items.length, donnees?.refusGarde === true), { duree: DUREE_ANNULATION_MS, action: { libelle: 'Annuler', surClic: () => { bandeaux.delete(a); if (a.items.length > 0) void annulerRefus(a); } } });
    }
    const sortis = r.faits.map((s) => ({ id: s.x.article.id, action: s.action, referenceId: s.x.rapprochement?.article_reference_id ?? null, coefficient: s.x.rapprochement ? Number(s.x.rapprochement.coefficient) : null }));
    const ecrit = sortis.length > 0 ? ecritSortis(sortis) : null;
    const tout = apres?.ecrit && ecrit ? { attendu: (d) => apres.ecrit.attendu(d) && ecrit.attendu(d), corriger: (d) => ecrit.corriger(apres.ecrit.corriger(d)) } : (apres?.ecrit ?? ecrit);
    if (r.echecs.length > 0) {
      // Une sortie a échoué : l'onglet RESTE (ce qui est fait est dit par le corps partagé), la liste se relira au retour.
      const e = r.echecs[0];
      void etatApres(tout);
      return `${apres?.dejaFait ? `${apres.dejaFait} ` : ''}Un article n’a pas pu sortir : ${messageErreur(e.erreur)}`.trim();
    }
    await terminer({ referenceId: apres?.referenceId ?? null, nom: apres?.nomReference ?? null, ecrit: tout, message: apres?.message ?? null });
    return null;
  }

  // ---------------------------------------------------------------- « Refuser la suggestion » : confirmation (dans le corps), puis 8 s pour annuler
  async function refuserLaSuggestion(depart) {
    const aRefuser = depart.filter((x) => x.etat === 'suggere' && x.rapprochement).map((x) => ({ action: 'refuser', x }));
    if (aRefuser.length === 0) return;
    if (verrou) throw new Error(TEXTE_ACTION_EN_COURS);
    verrou = true;
    let r;
    try { r = await sortirArticles(aRefuser, false); } finally { verrou = false; }
    if (r.faits.length > 0) {
      const a = { items: r.faits.map((s) => ({ id: s.x.article.id, referenceId: s.x.rapprochement.article_reference_id, coefficient: Number(s.x.rapprochement.coefficient) })) };
      bandeaux.add(a);
      toast(texteRefusAnnulable(a.items.length, donnees?.refusGarde === true), { duree: DUREE_ANNULATION_MS, action: { libelle: 'Annuler', surClic: () => { bandeaux.delete(a); void annulerRefus(a); } } });
      void etatApres(ecritSortis(r.faits.map((s) => ({ id: s.x.article.id, action: 'refuser' }))));
    }
    if (r.echecs.length > 0) throw new Error(`${r.faits.length > 0 ? `${r.faits.length} sur ${aRefuser.length} refusée${r.faits.length > 1 ? 's' : ''}. ` : ''}${messageErreur(r.echecs[0].erreur)}`);
    if (vivant) retourALaListe();
  }

  // ---------------------------------------------------------------- montage
  function monterLe(depart, reference, groupeValide) {
    const suggestion = depart.some((x) => x.etat === 'suggere');
    const tailles = taillesAvecSuggestions(liste());
    montage = monter(corps, {
      titre: groupeValide && reference ? reference.nom : 'Nouvel article', suggestion,
      refuser: suggestion ? () => refuserLaSuggestion(depart) : null,
      depart, reference, occupees: [...tailles.keys()], references: donnees.references,
      nbArticlesDe: (id) => taillesAvecSuggestions(liste()).get(id) ?? 0,
      relire: async (ids) => { const d = await relire(); const fraiche = listeDe(d); return ids.flatMap((id) => fraiche.filter((x) => x.article.id === id)); },
      lireVilles: (ids) => lireVilles(ids), lirePrix: (ids) => lirePrixArticles(ids), lireSurcouts: (ids) => lireSurcoutsArticles(ids),
      lireCalculs: (ids) => lireCalculsSurcout(ids), lireDetail: (ids) => lireDetailSurcout(ids),
      renommer: async (id, nom) => { await renommerReference(id, nom); },
      creerReference: async (nom, unite) => (await creerArticleReference(nom, unite)).article_reference_id,
      relireReferences: async () => (await relire()).references,
      valider: async (id, ref, k) => { await validerRapprochement(id, ref, k); },
      sortir,
      refus: contexteRefus(),
      oublierRefus: donnees.baseSupabase === true ? null : async (af, ref) => { await oublierRefus(af, ref); },
      // « Annuler » : rien n'est écrit, aucune suggestion refusée ; l'onglet se referme.
      surFerme: () => { if (vivant) retourALaListe(); },
      // Tout est enregistré : le corps rend ce que le serveur a confirmé (`ecrit`) et l'article interne écrit (`suite`).
      surTermine: (message, ids, ecrit, suite) => { try { retirerDesBandeaux(bandeaux, ids); } catch { /* sans effet */ } void terminer({ referenceId: suite?.referenceId ?? null, nom: suite?.nom ?? null, ecrit, message }); },
    });
  }

  function afficher() {
    const ids = idsDeJeton(jeton);
    const d = donnees;
    const tout = listeDe(d);
    const depart = ids.map((id) => tout.find((x) => x.article.id === id)).filter(Boolean);
    // Introuvable : un article a disparu, moins de deux articles, ou (adresse d'un article interne) cet article interne n'existe plus.
    if (ids.length < 2 || depart.length !== ids.length) { carteIntrouvable(); return; }
    let reference = null;
    if (refId !== null) {
      reference = (d.references ?? []).find((r) => r.id === refId) ?? null;
      if (!reference) { carteIntrouvable(); return; }
      // Ouverture à froid du sous-onglet : l'onglet père prend le nom de l'article LU (jamais « Article »), comme la fiche.
      try { if (reference.nom) poste?.nommer?.(reference.nom); } catch (e) { console.warn('Rapprochement : titre de l’onglet non changé', e?.message); }
    } else {
      const refs = new Map(depart.filter((x) => aUnRapprochement(x)).map((x) => [x.reference.id, x.reference]));
      reference = refs.size === 1 ? [...refs.values()][0] : null;
    }
    // Rapprochement déjà fait : tous les articles sont des liens validés vers le même article interne : il n'existe plus (même contrôle que la fenêtre : « Ces articles sont déjà rapprochés »).
    if (depart.every((x) => estLienValide(x) && x.rapprochement.article_reference_id === depart[0].rapprochement.article_reference_id)) { carteIntrouvable(); return; }
    monterLe(depart, reference, refId !== null && depart.some((x) => estLienValide(x, reference.id)));
  }

  async function demarrer() {
    carte(h('div', { class: 'chargement-bloc', role: 'status', dataset: { etat: 'chargement' } }, h('span', { class: 'rond-chargement' }), h('span', { class: 'aide' }, TEXTE_CHARGEMENT_RAPPROCHEMENT)));
    let etat = 'illisible';
    try { etat = (await verifierAcces(false)).etat; } catch (e) { console.warn('Accès à la base : vérification impossible', e?.code ?? e?.message); }
    if (!vivant) return;
    if (etat !== 'connecte') { carteAcces(etat); return; }
    try { moi = String((await obtenirBadge())?.claims?.email ?? ''); } catch { moi = ''; }
    if (!vivant) return;
    try { donnees = await lireTout(); } catch (e) {
      if (!vivant) return;
      console.warn('Rapprochement : lecture impossible', e?.code ?? e?.message);
      if (e?.code === 'reconnexion') carteAcces('reconnexion'); else carteErreur();
      return;
    }
    if (!vivant) return;
    afficher();
  }
  carte(h('div', { class: 'chargement-bloc', role: 'status', dataset: { etat: 'chargement' } }, h('span', { class: 'rond-chargement' }), h('span', { class: 'aide' }, TEXTE_CHARGEMENT)));
  void demarrer();
  return () => { vivant = false; montage?.arreter?.(); };
}
