// Code partagé des modules Achats (migration 229, 26/12/2026) : les hausses « à vérifier » (les libellés du jour d'avant et du dernier jour n'ont aucun mot en commun).
// La lecture et les règles de comptage sont dans hausses-etat-lecture.js ; ce fichier dessine la pastille orange et les deux libellés (chargé avec les écrans seulement).
import { h } from '../../os/ui.js';
import { lien } from '../../os/router.js';
import { feuilleCommune } from './feuille-commune.js';
import { TEXTES_A_VERIFIER } from './hausses-etat-lecture.js';

export { VUE_A_VERIFIER, COLONNES_A_VERIFIER, TEXTES_A_VERIFIER, lireAVerifier, marquerHausses, marquerArticles } from './hausses-etat-lecture.js';

export function pastilleAVerifier() {
  feuilleCommune();
  return h('span', { class: 'av-pastille', dataset: { role: 'a-verifier' }, title: TEXTES_A_VERIFIER.raison }, TEXTES_A_VERIFIER.pastille);
}

/** Les deux libellés et les deux factures. */
export function detailAVerifier(info) {
  feuilleCommune();
  const facture = (id, mot, role) => (id ? h('a', { class: 'av-lien', href: lien(`achatsfactures/examiner/${id}`), dataset: { role } }, mot) : null);
  return h('div', { class: 'av-detail', dataset: { role: 'a-verifier-detail' }, onclick: (e) => e.stopPropagation() },
    h('strong', {}, TEXTES_A_VERIFIER.titre),
    h('span', {}, `avant « ${info.libelle_avant} » · dernier « ${info.libelle_dernier} »`),
    h('span', {}, `${TEXTES_A_VERIFIER.factures} `, facture(info.facture_avant_id, TEXTES_A_VERIFIER.avant, 'facture-avant'), ' · ', facture(info.facture_dernier_id, TEXTES_A_VERIFIER.dernier, 'facture-dernier')));
}
