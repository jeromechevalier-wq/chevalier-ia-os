// Écran « Prévisionnel » (PR 7) : la saisie d'UNE case au crayon, et l'historique d'UNE case. Deux morceaux de dessin, sans réseau : tout ce qui écrit (enregistrer, remettre la valeur lue) est rappelé
// par l'écran (ecran-tableau.js, par les actions `previsionnel_*` de la porte). Le geste est celui des Factures (js/modules/achatscommun/crayon.js) : le champ prend la place du montant, Entrée enregistre,
// Échap annule, « Lu sur le bulletin : 2 900 € · Remettre cette valeur ». La case corrigée n'a AUCUNE marque (décision du 10/12/2026). Dessins B10 (saisie) et B13 (historique).
import { h, icone, valeurManquante } from '../../os/ui.js';
import { gererTouches, morceauxValeurLue } from '../achatscommun/crayon.js';
import { TEXTES, lireMontantSaisi, montantEuros, montantSaisie, nomCase, rangeesHistorique, sourceValeurLue, nomMois } from './logique.js';

/**
 * Remplit `td` (déjà créée et habillée par l'écran) avec le champ de saisie et sa bulle. `edition` : { texte, initial, erreur, occupe } (l'écran la garde d'un dessin à l'autre).
 * `c` : la case lue par le serveur (valeur, valeur_lue, valeur_lue_genre, nb_changements). Rappels : `enregistrer()`, `annuler()`, `remettre()` (écrit : la case était corrigée), `historique()`.
 */
export function remplirSaisie(td, { libelle, mois, c, edition, enregistrer, annuler, remettre, historique }) {
  const lue = Number.isInteger(c?.valeur_lue) ? c.valeur_lue : null;
  const nom = nomCase(libelle, mois);
  const zoneLue = h('div', { class: 'previsionnel-lue', dataset: { role: 'valeur-lue' } });
  const erreur = h('p', { class: 'erreur previsionnel-erreur', role: 'alert', dataset: { erreur: 'montant' } });
  const entree = h('input', { type: 'text', class: 'previsionnel-saisie', autocomplete: 'off', inputmode: 'decimal', 'aria-label': `Corriger : ${nom}`, disabled: edition.occupe, dataset: { saisie: 'montant' },
    oninput: (e) => { edition.texte = e.target.value; edition.erreur = ''; majPopover(); } });
  entree.value = edition.texte;

  // Sous le champ : la valeur lue (jamais écrasée), et « Remettre cette valeur » tant que le champ n'a pas cette valeur.
  function majPopover() {
    erreur.textContent = edition.erreur || '';
    erreur.hidden = !edition.erreur;
    const saisi = lireMontantSaisi(edition.texte);
    const dejaLaValeurLue = lue !== null && saisi.centimes === lue;
    const remettreBouton = lue !== null && !dejaLaValeurLue
      ? { onclick: () => {
        if (c?.valeur !== lue) { void remettre(); return; }   // la case est corrigée : on écrit le retour à la valeur lue
        edition.texte = montantSaisie(lue); edition.erreur = '';   // rien n'était corrigé : la valeur revient dans le champ, sans écriture
        entree.value = edition.texte; entree.focus(); majPopover();
      } } : null;
    zoneLue.replaceChildren(...morceauxValeurLue({ source: sourceValeurLue(c?.valeur_lue_genre), lu: lue !== null ? h('b', {}, montantEuros(lue)) : valeurManquante(TEXTES.sansSource, 'Lu sur le document'), remettre: remettreBouton }));
  }
  majPopover();

  const lien = c?.nb_changements > 0
    ? h('button', { type: 'button', class: 'previsionnel-lien-discret', dataset: { action: 'ouvrir-historique' }, onclick: historique }, TEXTES.historiqueCase)
    : null;
  td.classList.add('previsionnel-en-saisie');
  td.dataset.etat = 'saisie';
  td.append(entree, h('div', { class: 'previsionnel-popover', role: 'group', 'aria-label': `Corriger : ${nom}`, dataset: { role: 'saisie-popover' } }, zoneLue, erreur, h('p', { class: 'aide previsionnel-touches' }, TEXTES.entreeEnregistre), lien));
  td.addEventListener('keydown', (e) => gererTouches(e, { enregistrer, annuler }));
  enregistrerAuClicAilleurs(td, { enregistrer, annuler, change: () => edition.texte !== montantSaisie(edition.initial) });
  return entree;
}

/**
 * Un clic ailleurs enregistre, comme Entrée (25/12/2026) ; rien de changé : la saisie se ferme. Les clics dans une fenêtre (« mois déjà validé ») ou une vignette ne comptent pas, ni un texte
 * sélectionné dans le champ et relâché dehors. Un clic sur le crayon d'une AUTRE case avec un montant changé enregistre seulement (sinon son ouverture jetterait l'enregistrement en cours).
 */
function enregistrerAuClicAilleurs(td, { enregistrer, annuler, change }) {
  let parti = null;   // là où le bouton de la souris a été enfoncé
  const retirer = () => { document.removeEventListener('pointerdown', enfonce, true); document.removeEventListener('click', clic, true); };
  const enfonce = (e) => { parti = e.target; };
  const clic = (e) => {
    if (!td.isConnected) { retirer(); return; }   // la feuille a été redessinée : la case suivante a ses propres écoutes
    const depart = parti; parti = null;
    if (td.contains(e.target) || (depart && td.contains(depart)) || e.target.closest?.('.voile-dialogue, .toast')) return;
    if (!change()) { annuler(); return; }
    if (e.target.closest?.('[data-action="corriger"]')) { e.preventDefault(); e.stopPropagation(); }
    void enregistrer();
  };
  document.addEventListener('pointerdown', enfonce, true);
  document.addEventListener('click', clic, true);
}

/**
 * Remplit `td` avec l'historique d'une case : { annee, libelle, mois, c, etat: 'charge' | 'ok' | 'erreur', changements }. Rappel : `fermer()`.
 * 22/12/2026 (décision du propriétaire : plus de « défaire » dans un historique) : plus de « Remettre la valeur lue » ici ; le crayon de la case garde « Remettre cette valeur ».
 */
export function remplirHistorique(td, { annee, libelle, mois, c, etat, changements, fermer }) {
  const lue = Number.isInteger(c?.valeur_lue) ? c.valeur_lue : null;
  const rangs = rangeesHistorique(changements);
  const source = sourceValeurLue(c?.valeur_lue_genre);
  const manque = (v, bulle, nom) => (v === null || v === undefined ? valeurManquante(bulle, nom) : montantEuros(v));
  let corps;
  if (etat === 'charge') corps = h('p', { class: 'aide', role: 'status', dataset: { etat: 'chargement' } }, TEXTES.chargement);
  else if (etat === 'erreur') corps = h('p', { class: 'erreur', role: 'alert', dataset: { etat: 'erreur' } }, TEXTES.historiqueIllisible);
  else if (!rangs.length) corps = h('p', { class: 'aide', dataset: { etat: 'vide' } }, TEXTES.aucuneCorrection);
  else {
    corps = h('table', { class: 'previsionnel-tableau-liste', dataset: { role: 'historique-case' } },
      h('thead', {}, h('tr', {}, ['Quand', 'Qui', `Lu sur ${source}`, 'Avant', 'Après', 'Par où'].map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', {}, rangs.map((r) => h('tr', { dataset: { changement: r.id } },
        h('td', {}, r.quand), h('td', {}, r.qui),
        h('td', {}, manque(lue, TEXTES.sansSource, 'Lu sur le document')),
        h('td', {}, manque(r.avant, 'Case vide avant ce changement.', 'Avant')),
        h('td', {}, manque(r.apres, 'Case vidée par ce changement.', 'Après'), r.mention ? h('small', { class: 'aide' }, ` (${r.mention})`) : null),
        h('td', {}, r.parOu)))));
  }
  td.classList.add('previsionnel-avec-historique');
  td.append(h('div', { class: 'previsionnel-popover previsionnel-popover-large', role: 'dialog', 'aria-label': `${nomCase(libelle, mois)} ${annee} : historique`, dataset: { role: 'historique-popover' } },
    h('div', { class: 'previsionnel-popover-tete' },
      h('strong', {}, `${libelle || 'Ligne'} · ${nomMois(mois)} ${annee} : historique`),
      h('button', { type: 'button', class: 'bouton-icone', 'aria-label': TEXTES.fermer, title: TEXTES.fermer, dataset: { action: 'fermer-historique' }, onclick: fermer }, icone('x', { taille: 14 }))),
    corps));
  td.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fermer(); } });
}
