// Code partagé des modules Achats (machine à calculer les hausses, étape 4) : la date et le prix de référence d'une négociation OUVERTE, sous chaque article coché de « Message à envoyer »
// (dessins MH4, pages 4 et 7, validés le 22/12/2026). L'état et ses règles sont ceux de la fenêtre « Ouvrir la négociation » (reference-negociation.js) ; ici, le dessin sur une ligne et les gestes :
//  - la DATE quittée : la base propose la facture, le prix et l'avoir (rien n'est écrit), puis « Confirmer » ou « Annuler » ;
//  - le PRIX quitté : enregistré tout de suite (un seul appel), la date et la facture ne bougent pas ; case vidée : le prix de la facture revient ;
//  - un refus : la phrase de la porte, et les valeurs d'avant reviennent. Aucun prix ni aucun euro n'est calculé ici.
// Les cases vivent hors du dessin de l'écran : il se redessine sans rien perdre (`suspendre` pendant qu'il déplace les cases : leur sortie du focus n'est pas un geste de la personne).
import { h, remplir, valeurManquante } from '../../os/ui.js';
import { feuilleCommune } from './feuille-commune.js';
import { formater, nombre } from './formats-prix.js';
import { prixEnvoye } from './qui-quand.js';
import { francais, numeroFacture } from './a-negocier.js';
import { raisonCarnet } from './cout-hausses-mots.js';
import { jourCourt } from './jour-court.js';
import { TEXTES_CHAMPS } from './champs-reference.js';
import { creerEtatReference, poserDate, poserPrix, noterFrappe, lancerDemande, corpsProposition, demanderPrixDeLaBase, recevoirProposition, recevoirRefus, peutConfirmer, corpsReference } from './reference-negociation.js';

export const TEXTES_REGLAGE = Object.freeze({
  prix: 'Prix de référence', confirmer: 'Confirmer', annuler: 'Annuler', enregistrement: 'Enregistrement…', dateDabord: 'Écris d’abord la date de référence.',
  echec: 'La référence n’a pas pu être enregistrée. Réessaie.',
});

/** L'état de départ : ce que dit le carnet (sans carnet : deux cases vides). */
function etatDuCarnet(articleId, c) {
  const etat = creerEtatReference({ articleId });
  if (!c?.carnet_id) return etat;
  etat.date = c.date_reference ? String(c.date_reference).slice(0, 10) : null;
  etat.factureId = c.facture_id ?? null;
  if (c.origine_reference === 'tape' || c.origine_reference === 'prix_convenu') { etat.prixTape = prixEnvoye(nombre(c.prix_reference)); etat.origineTape = c.origine_reference; } else { etat.prixPropose = nombre(c.prix_reference); etat.prixProposeConnu = true; }
  return etat;
}

let compteur = 0;
/**
 * Rend { racine, occupe(), suspendre(oui) }. `carnet` : la ligne de v_carnets_negociations (ou null) ; `eteint` : la raison d'éteindre les cases (lecteur, base pas à jour), ou null.
 * `suggerer(corps)` : lecture seule ; `enregistrer(corps)` : écrit PUIS relit l'écran, lève l'erreur de la porte ; `surEtat()` : rappelé à chaque changement (pour « Copier »).
 */
export function reglageReference({ decisionId, articleId, nom, carnet, eteint = null, suggerer, enregistrer, surEtat = () => {} }) {
  feuilleCommune();
  const id = `regl-ref-${++compteur}`;
  let etat = etatDuCarnet(articleId, carnet);
  let enAttente = false, enregistre = false, suspendu = false;
  const valides = { date: '', prix: '' };
  const cases = {};
  const erreur = h('p', { class: 'erreur', id: `${id}-erreur`, role: 'alert', dataset: { role: 'reglage-erreur' } });
  const suite = h('div', { class: 'neg-reglage-suite', role: 'status', dataset: { role: 'reglage-suite' } });
  const tape = h('span', { class: 'neg-ref-tape', dataset: { role: 'prix-tape' } }, TEXTES_CHAMPS.tape);
  const saisie = (cle, props) => h('input', {
    class: 'champ neg-ref-case', type: 'text', autocomplete: 'off', id: `${id}-${cle}`, 'aria-describedby': `${id}-erreur`, dataset: { champ: `${cle}-reference`, decision: String(decisionId) }, ...props,
    oninput: () => { if (suspendu) return; noterFrappe(etat, cle, cases[cle].value !== valides[cle]); surEtat(); },
    onblur: () => { if (!suspendu) quitter(cle); },
    onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); quitter(cle); } },
  });
  cases.date = saisie('date', { placeholder: 'JJ/MM/AA' });
  cases.prix = saisie('prix', { inputMode: 'decimal' });

  const revenir = () => { etat = { ...etatDuCarnet(articleId, carnet), demande: etat.demande + 1 }; enAttente = false; }; // le numéro avance : une réponse en route est ignorée

  function quitter(cle) {
    if (!racine.isConnected || enregistre || eteint) return;
    if (cases[cle].value === valides[cle]) { if (etat.frappe[cle]) { noterFrappe(etat, cle, false); surEtat(); } return; }
    valides[cle] = cases[cle].value;
    if (cle === 'date') {
      const demander = poserDate(etat, cases.date.value);
      enAttente = true;
      // La date d'avant retapée, sans autre changement : rien à confirmer.
      if (etat.date && carnet?.carnet_id && etat.date === String(carnet.date_reference ?? '').slice(0, 10) && !etat.erreurs.prix) { revenir(); dessiner(); return; }
      if (demander) void proposer(); else dessiner();
      return;
    }
    const possible = poserPrix(etat, cases.prix.value);
    if (enAttente) { if (possible) void proposer(); else dessiner(); return; }
    if (etat.erreurs.prix) { dessiner(); return; }
    if (etat.date === null) { etat.prixTape = null; etat.erreurs.autre = TEXTES_REGLAGE.dateDabord; dessiner(); return; }
    if (etat.prixTape === etatDuCarnet(articleId, carnet).prixTape) { revenir(); dessiner(); return; } // le même prix retapé : rien à enregistrer
    void enregistrerEtat();
  }

  async function proposer() {
    const numero = lancerDemande(etat);
    const mien = etat;
    dessiner();
    try {
      let p = null;
      const dabord = demanderPrixDeLaBase(mien), tapee = mien.prixTape !== null;
      if (dabord) {
        p = await suggerer(corpsProposition(mien, { avecPrix: false }));
        if (mien !== etat || !recevoirProposition(etat, numero, p, { suite: tapee && p?.cas === 'proposition' })) return;
      }
      if (tapee && (!dabord || p?.cas === 'proposition')) {
        p = await suggerer(corpsProposition(mien));
        if (mien !== etat || !recevoirProposition(etat, numero, p, { tape: true })) return;
      }
    } catch (e) {
      if (mien !== etat || !recevoirRefus(etat, numero, e)) return;
      if (e?.code === 'pas_installe') eteindre(e.message);
    }
    dessiner();
  }

  async function enregistrerEtat() {
    const corps = { decision_id: String(decisionId), ...corpsReference(etat) };
    if (!corps.facture_id) delete corps.facture_id; // un carnet sans facture reliée : la base choisit à partir de la date
    enregistre = true;
    dessiner();
    try { await enregistrer(corps); enregistre = false; } catch (e) {
      enregistre = false;
      revenir();
      etat.erreurs.autre = e?.message || TEXTES_REGLAGE.echec;
      if (e?.code === 'pas_installe') eteindre(e.message);
    }
    dessiner();
  }
  function eteindre(raison) { revenir(); eteint = raison; }

  function remettre(cle, texte) {
    if (etat.frappe[cle] || etat.erreurs[cle]) return;
    if (cases[cle].value !== texte) cases[cle].value = texte;
    valides[cle] = texte;
  }
  const boutonDe = (classe, action, texte, onclick, disabled = false, plus = {}) => h('button', { type: 'button', class: `bouton ${classe} bouton-petit`, disabled, dataset: { action, decision: String(decisionId) }, onclick, ...plus }, texte);
  function dessiner() {
    remettre('date', jourCourt(etat.date));
    if (!etat.enRecherche) remettre('prix', etat.prixTape !== null ? francais(etat.prixTape) : francais(etat.prixPropose));
    const p = etat.proposition;
    const phrases = [etat.erreurs.date, etat.erreurs.prix, etat.erreurs.autre].filter(Boolean);
    for (const cle of ['date', 'prix']) { cases[cle].disabled = Boolean(eteint) || enregistre; cases[cle].title = eteint ?? ''; cases[cle].setAttribute('aria-invalid', String(Boolean(etat.erreurs[cle]))); }
    tape.hidden = etat.prixTape === null;
    erreur.hidden = !phrases.length; erreur.textContent = phrases.join(' ');
    const total = nombre(p?.total_euros);
    const raison = p ? raisonCarnet({ etat: p.etat, date_reference: p.date_reference, reference_date: p.reference_date, total_euros: p.total_euros, nb_hors_unite: p.nb_hors_unite, unite_normalisee: p.unite }) : null;
    // La souris enfoncée sur « Annuler » ne fait pas quitter la case : sinon la case quittée redessine le bouton (le clic est perdu) ou enregistre le prix qu'on voulait annuler.
    const annuler = () => boutonDe('bouton-secondaire', 'annuler-reference', TEXTES_REGLAGE.annuler, () => { revenir(); dessiner(); }, false, { onmousedown: (e) => e.preventDefault() });
    const aAnnuler = enAttente || Boolean(etat.erreurs.prix);
    suite.hidden = !aAnnuler && !enregistre;
    remplir(suite, enregistre ? h('p', { class: 'neg-ref-aide' }, TEXTES_REGLAGE.enregistrement)
      : etat.enRecherche ? [h('p', { class: 'neg-ref-aide', dataset: { role: 'recherche' } }, TEXTES_CHAMPS.recherche), h('div', { class: 'nf-encart-actions' }, annuler())]
        : aAnnuler ? [
          p ? h('p', { dataset: { role: 'facture-proposee' } }, h('b', {}, nom), ' : facture proposée ', h('b', {}, numeroFacture(p.facture_numero)), p.facture_date ? ` du ${jourCourt(p.facture_date)}` : '', '. ',
            total !== null && total <= 0 ? `${TEXTES_CHAMPS.pasDAvoir}.` : [`${TEXTES_CHAMPS.avoir} : `, total === null ? valeurManquante(raison || TEXTES_CHAMPS.avoirInconnu, TEXTES_CHAMPS.avoir) : [h('b', {}, formater(total, 'euros2')), '.']]) : null,
          h('div', { class: 'nf-encart-actions' }, p ? boutonDe('bouton-principal', 'confirmer-reference', TEXTES_REGLAGE.confirmer, () => { if (peutConfirmer(etat)) void enregistrerEtat(); }, !peutConfirmer(etat)) : null, annuler())]
          : null);
    surEtat();
  }

  const champ = (cle, titre, ...plus) => [h('label', { for: `${id}-${cle}` }, titre), cases[cle], ...plus];
  const racine = h('div', { class: 'neg-ref neg-reglage', dataset: { role: 'reglage-reference', decision: String(decisionId) } },
    h('div', { class: 'neg-ref-saisie' }, champ('date', TEXTES_CHAMPS.date), champ('prix', TEXTES_REGLAGE.prix, h('span', {}, '€'), tape), eteint ? valeurManquante(eteint, 'Référence') : null), erreur, suite);
  dessiner();
  return { racine, occupe: () => enAttente || Boolean(etat.erreurs.prix) || enregistre || etat.enRecherche || etat.frappe.date || etat.frappe.prix, suspendre: (oui) => { suspendu = oui; } };
}
