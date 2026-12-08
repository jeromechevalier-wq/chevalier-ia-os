// Fiche d'un fournisseur : le bloc « Factures de ce fournisseur (N) », sous « Payé en trop, mois par mois » (demande du propriétaire, 07/12/2026).
// `lire()` : factures-fournisseur.js (mêmes rattachements et mêmes repères de test que la liste Factures). Comme dans la liste, les archivées sont à part :
// elles ne sont pas dans le tableau, une ligne dit combien il y en a. Mêmes mots et mêmes pastilles d'état que la liste Factures.
import { h, icone, valeurManquante } from '../../os/ui.js';
import { creerBlocRepliable } from '../../os/bloc-repliable.js';
import { LIBELLE_STATUT_FACTURE, BULLE_NON_LU, montantAffiche } from './factures-fournisseur.js';
import { dateFr } from './dates.js';
import { etiquetteTest } from './essai.js';
import { ongletsPossibles } from './onglets-possibles.js';

export const TITRE_FACTURES_FOURNISSEUR = 'Factures de ce fournisseur';
export const TEXTE_AUCUNE_FACTURE_FOURNISSEUR = 'Aucune facture de ce fournisseur.';
export const TEXTE_FACTURES_FOURNISSEUR_ILLISIBLES = 'Les factures de ce fournisseur n’ont pas pu être lues. Vérifie ta connexion, puis réessaie.';
export const TEXTE_FACTURES_FOURNISSEUR_INCOMPLETES = 'Liste incomplète : trop de factures pour être toutes lues.';
export const FACTURES_VISIBLES = 10;
const CLASSE_STATUT = { a_valider: 'badge-attention', acceptee: 'badge-succes', refusee: 'badge-retard' };
const jour = (f) => String(f.date_facture ?? f.created_at ?? '');

/** { element, liberer } ; `lire()` : { liste, complete } (lève en cas d'échec) ; `ouvrir(facture)` : ouvre la facture en sous-onglet. */
export function creerBlocFactures({ ecran, lire, ouvrir, vivant = () => true }) {
  const bloc = creerBlocRepliable({ ecran, cle: 'factures', titre: TITRE_FACTURES_FOURNISSEUR, ouvertParDefaut: true, role: 'factures-fournisseur', classe: 'ff-bloc ff-factures' });
  let toutes = false;
  let libre = false;

  const nommer = (n) => {
    const titre = n === null ? TITRE_FACTURES_FOURNISSEUR : `${TITRE_FACTURES_FOURNISSEUR} (${n})`;
    bloc.element.querySelector('.bloc-repliable-titre-texte').textContent = titre;
    bloc.element.setAttribute('aria-label', titre);
  };

  function ligne(f) {
    const ouvrable = ongletsPossibles();
    const bulle = f.extraction_erreur === 'lecture non branchée' ? 'Cette facture n’est pas encore lue : ouvre-la pour voir où en est la lecture.' : BULLE_NON_LU;
    const montant = montantAffiche(f);
    const agir = (e) => { if (e.type === 'click' ? !e.target.closest('a, button, [data-role="donnee-manquante"], [data-role="info"]') : (e.key === 'Enter' && e.target === e.currentTarget)) ouvrir(f); };
    return h('tr', { class: 'ligne-liste', dataset: { facture: f.id }, ...(ouvrable ? { tabIndex: 0, 'aria-label': `Ouvrir la facture ${f.numero ?? ''}`.trim(), onclick: agir, onkeydown: agir } : {}) },
      h('td', { class: 'ff-date', dataset: { role: 'date' } }, f.date_facture ? dateFr(f.date_facture) : valeurManquante(bulle, 'Date')),
      h('td', { class: 'ff-numero', dataset: { role: 'numero' } }, f.numero || valeurManquante(bulle, 'Numéro'), f.type_document === 'avoir' ? h('span', { class: 'aide' }, ' Avoir') : null, f.test === true ? etiquetteTest() : null),
      h('td', { class: 'montant', dataset: { role: 'montant' } }, montant ?? valeurManquante(bulle, 'Total TTC')),
      h('td', { dataset: { role: 'etat' } }, h('span', { class: `badge ${CLASSE_STATUT[f.statut] ?? ''}` }, `${LIBELLE_STATUT_FACTURE[f.statut] ?? f.statut}${f.statut === 'acceptee' && f.acceptee_malgre_alerte ? ' malgré alerte' : ''}`)));
  }

  function dessiner({ liste, complete }) {
    const actives = liste.filter((f) => !f.archivee_le).sort((a, b) => jour(b).localeCompare(jour(a)));
    const nbArchivees = liste.length - actives.length;
    nommer(complete ? actives.length : null);
    const montrees = toutes ? actives : actives.slice(0, FACTURES_VISIBLES);
    bloc.element.dataset.etat = 'ok';
    bloc.mettre({ corps: [
      complete ? null : h('p', { class: 'aide', role: 'status', dataset: { role: 'factures-incompletes' } }, TEXTE_FACTURES_FOURNISSEUR_INCOMPLETES),
      actives.length === 0 ? h('p', { class: 'aide', dataset: { role: 'aucune-facture' } }, TEXTE_AUCUNE_FACTURE_FOURNISSEUR)
        : h('div', { class: 'zone-tableau' }, h('table', { class: 'tableau ff-factures-table' },
          h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Date'), h('th', { scope: 'col' }, 'Numéro'), h('th', { scope: 'col', class: 'montant' }, 'Total TTC'), h('th', { scope: 'col' }, 'État'))),
          h('tbody', {}, montrees.map(ligne)))),
      montrees.length < actives.length ? h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'voir-toutes-factures' },
        onclick: () => { toutes = true; dessiner({ liste, complete }); } }, `Voir toutes (${actives.length})`) : null,
      nbArchivees ? h('p', { class: 'aide', dataset: { role: 'factures-archivees' } }, `${nbArchivees} facture${nbArchivees > 1 ? 's archivées' : ' archivée'} : dans la vue « Archivées » des Factures.`) : null,
    ] });
  }

  async function charger() {
    bloc.element.dataset.etat = 'lecture';
    nommer(null);
    bloc.mettre({ corps: h('p', { class: 'aide', role: 'status' }, 'Chargement…') });
    let lu = null;
    try { lu = await lire(); } catch (e) { console.warn('Fiche fournisseur : factures illisibles', e?.code ?? e?.message); }
    if (libre || !vivant()) return;
    if (lu) { dessiner(lu); return; }
    bloc.element.dataset.etat = 'echec';
    bloc.mettre({ corps: [h('p', { class: 'aide', role: 'status', dataset: { role: 'factures-illisibles' } }, TEXTE_FACTURES_FOURNISSEUR_ILLISIBLES),
      h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'reessayer-factures' }, onclick: () => { void charger(); } }, icone('refresh-cw', { taille: 14 }), 'Réessayer')] });
  }
  void charger();
  return { element: bloc.element, liberer: () => { libre = true; } };
}
