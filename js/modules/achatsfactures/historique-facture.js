// Brique A (15/12/2026, migration 105) : le bloc « Historique » de la fiche d'une facture (dessin 01, partie 3) : l'arrivée, chaque lecture (par l'IA ou par notre code), le modèle,
// le coût de CETTE lecture, et une ligne de total. Bloc repliable commun (replié par défaut, état retenu pour toutes les fiches de facture), sous « Corrections ».
// Les mots viennent de historique-facture-logique.js (les mêmes chez l'assistant) ; une donnée manquante s'écrit « – ⓘ » avec sa raison.
// La lecture est À PART de la facture : une panne ou une base sans la migration n'empêche jamais la fiche de s'afficher (le bloc dit pourquoi).
import { h, iconeInfo, valeurManquante } from '../../os/ui.js';
import { creerBlocRepliable } from '../../os/bloc-repliable.js';
import { vueAbsente } from '../achatscommun/negociations-donnees.js';
import {
  VUE_HISTORIQUE_FACTURE, VUE_HISTORIQUE_TOTAL, COLONNES_HISTORIQUE_FACTURE, COLONNES_HISTORIQUE_TOTAL, TRI_HISTORIQUE_FACTURE, evenementsHistorique, totalHistorique, ligneHistorique, ligneTotal, resumeHistorique,
  dateHistorique, PHRASE_AUCUNE_LECTURE, PHRASE_HISTORIQUE_FACTURE_ABSENT, PHRASE_HISTORIQUE_FACTURE_PANNE,
} from './historique-facture-logique.js';

export const ECRAN_HISTORIQUE = 'fiche-facture';
export const CLE_HISTORIQUE = 'historique-facture';
export const TITRE_HISTORIQUE = 'Historique';

/**
 * Lit l'historique d'une facture : { etat: 'ok', evenements, total } ; { etat: 'absent' } quand la base n'a pas les vues (404, relation inconnue, lecture refusée) ;
 * lève pour toute autre panne (l'écran dit « recharge la page »).
 */
export async function lireHistoriqueFacture(client, factureId) {
  try {
    const ev = await client.lire(VUE_HISTORIQUE_FACTURE, { colonnes: [...COLONNES_HISTORIQUE_FACTURE], filtres: [['facture_id', 'eq', factureId]], tri: TRI_HISTORIQUE_FACTURE.map((t) => ({ ...t })) });
    if (ev?.tronque) throw new Error(ev.message || 'Historique incomplet');
    const to = await client.lire(VUE_HISTORIQUE_TOTAL, { colonnes: [...COLONNES_HISTORIQUE_TOTAL], filtres: [['facture_id', 'eq', factureId]], tri: ['facture_id'] });
    const evenements = evenementsHistorique(ev?.lignes);
    return { etat: 'ok', evenements, total: totalHistorique(evenements, to?.lignes?.[0] ?? null) };
  } catch (e) {
    if (vueAbsente(e)) return { etat: 'absent' };
    throw e;
  }
}

const info = (texte, nom) => iconeInfo(texte, nom);

/** Une ligne du tableau (date, ce qui s'est passé avec sa sous-ligne, coût). */
function ligneDom(e, toutNonRelie, maintenant) {
  const l = ligneHistorique(e, { toutNonRelie });
  const date = dateHistorique(e.quand, maintenant);
  const cellDate = date ? h('span', { class: 'historique-facture-date', title: date.complet }, date.court) : valeurManquante('L’heure de cet événement n’a pas été notée.', 'Date');
  const principal = h('div', { class: 'historique-facture-texte' }, l.texte,
    l.mot ? h('span', { class: `historique-facture-mot${l.etat === 'echec' ? ' historique-facture-echec' : l.etat === 'lue' ? ' historique-facture-lue' : ''}`, dataset: { role: 'historique-resultat', etat: l.etat ?? '' } }, l.mot) : null,
    l.suite ?? null,
    l.bulleResultat ? info(l.bulleResultat, 'Résultat') : null,
    l.bulleTexte ? valeurManquante(l.bulleTexte, 'Chemin d’arrivée') : null);
  const sous = l.sousLigne ? h('div', { class: 'historique-facture-sous', dataset: { role: 'historique-modele' } }, l.sousLigne)
    : l.bulleSousLigne ? h('div', { class: 'historique-facture-sous', dataset: { role: 'historique-modele' } }, 'Modèle : ', valeurManquante(l.bulleSousLigne, 'Modèle')) : null;
  const c = l.cout;
  const cout = !c ? null
    : c.texte ? c.texte
      : c.auMoins ? h('span', {}, c.auMoins, ' ', info(c.bulle, 'Coût'))
        : c.gris ? h('span', { class: 'historique-facture-gris', dataset: { role: 'historique-compte-dans-total' } }, c.gris)
          : valeurManquante(c.manque, 'Coût');
  return h('li', { class: 'historique-facture-ligne', dataset: { role: 'historique-ligne', genre: e.genre, resultat: e.resultat ?? '' } },
    h('span', { class: 'historique-facture-quand' }, cellDate),
    h('div', { class: 'historique-facture-quoi' }, principal, sous),
    h('span', { class: 'historique-facture-cout', dataset: { role: 'historique-cout' } }, cout));
}

/** Le corps et le résumé du bloc pour un état donné ({ etat: 'chargement' | 'absent' | 'panne' | 'ok', evenements, total }). */
export function dessinHistorique(etat, { maintenant = new Date() } = {}) {
  if (etat?.etat === 'chargement') return { resume: 'Lecture…', corps: h('p', { class: 'historique-facture-message', dataset: { role: 'historique-chargement' } }, 'Lecture de l’historique…') };
  if (etat?.etat === 'absent' || etat?.etat === 'panne') {
    const phrase = etat.etat === 'absent' ? PHRASE_HISTORIQUE_FACTURE_ABSENT : PHRASE_HISTORIQUE_FACTURE_PANNE;
    return { resume: valeurManquante(phrase, TITRE_HISTORIQUE), corps: h('p', { class: 'historique-facture-message', dataset: { role: etat.etat === 'absent' ? 'historique-absent' : 'historique-panne' } }, phrase) };
  }
  const total = etat?.total ?? totalHistorique([], null);
  const evenements = etat?.evenements ?? [];
  const r = resumeHistorique(total);
  const resume = [r.texte, r.valeur ? ` · ${r.valeur}` : null, r.manque ? h('span', {}, ' · ', valeurManquante(r.bulle, 'Coût total')) : null].filter(Boolean);
  const lignes = evenements.map((e) => ligneDom(e, total.toutNonRelie, maintenant));
  const t = ligneTotal(total);
  const corps = [
    h('ul', { class: 'historique-facture-liste', dataset: { role: 'historique-liste' } }, ...lignes),
    t ? h('div', { class: 'historique-facture-total', dataset: { role: 'historique-total' } },
      h('span', { class: 'historique-facture-total-texte' }, t.texte),
      h('span', { class: 'historique-facture-cout' }, t.manque ? valeurManquante(t.bulle, 'Coût total') : h('span', {}, t.valeur, t.bulle ? ' ' : '', t.bulle ? info(t.bulle, 'Coût total') : null)))
      : h('p', { class: 'historique-facture-message', dataset: { role: 'historique-vide' } }, PHRASE_AUCUNE_LECTURE),
  ];
  return { resume, corps, nb: evenements.length };
}

/**
 * Le bloc d'une fiche : { element, charger(factureId, { silencieux }) }. `client` : () => client de la base. Une relecture silencieuse qui échoue garde ce qui est affiché.
 * Chaque lecture porte un numéro : seule la dernière lancée est montrée.
 */
export function creerHistoriqueFacture({ client, stockage = null } = {}) {
  const bloc = creerBlocRepliable({ ecran: ECRAN_HISTORIQUE, cle: CLE_HISTORIQUE, titre: TITRE_HISTORIQUE, ouvertParDefaut: false, role: 'historique-facture', classe: 'historique-facture', stockage });
  const pastille = h('span', { class: 'historique-facture-pastille', dataset: { role: 'historique-compte' }, hidden: true });
  bloc.element.querySelector('.bloc-repliable-titre-texte')?.after(pastille);
  let numero = 0;
  let affiche = null;
  function montrer(etat) {
    affiche = etat;
    const d = dessinHistorique(etat);
    pastille.hidden = !(etat?.etat === 'ok' && d.nb > 0);
    pastille.textContent = etat?.etat === 'ok' ? String(d.nb) : '';
    bloc.mettre({ resume: d.resume, corps: d.corps });
  }
  async function charger(factureId, { silencieux = false } = {}) {
    const n = ++numero;
    if (!silencieux || !affiche) montrer({ etat: 'chargement' });
    let etat;
    try {
      etat = await lireHistoriqueFacture(typeof client === 'function' ? client() : client, factureId);
    } catch (e) {
      console.warn('Facture : historique illisible', e?.code ?? e?.message);
      if (n !== numero) return;
      if (silencieux && affiche?.etat === 'ok') return;
      etat = { etat: 'panne' };
    }
    if (n !== numero) return;
    montrer(etat);
  }
  return { element: bloc.element, charger, etat: () => affiche };
}
