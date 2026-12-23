// Code partagé des modules Achats : l'AFFICHAGE du coût de la hausse sur les FICHES (23/12/2026, à la place de « Payé en trop, mois par mois » et de « Surcoût sur un an ») :
//  - `infoCout` : l'ⓘ et sa bulle simple validée (une phrase, un tableau, un total, « Exporter le détail (Excel) »), pour la fiche du fournisseur et celle de l'article ;
//  - `creerBlocCout` : le bloc de LA fiche du fournisseur (règle A53 : la même sur l'écran Fournisseurs et dans Factures), avec une pastille par date de départ (décision 7 : pas de calendrier).
// Aucun calcul ici. Un montant absent garde sa place : « – ⓘ » et sa raison ; pendant la lecture : « … ».
import { h, valeurManquante } from '../../os/ui.js';
import { creerBlocRepliable } from '../../os/bloc-repliable.js';
import { feuilleCommune } from './feuille-commune.js';
import { graphique } from './graphique.js';
import { construireCsv } from './csv.js';
import { telechargerCsv } from './telecharger-csv.js';
import { jourParis } from './qui-quand.js';
import { dateCourte } from './cout-hausses-mots.js';
import { ANNEE_COUT_DEFAUT, anneesDesCouts, coutFournisseur, debutAnnee, infoCoutFournisseur, libelleCout, raisonCoutNonLu } from './cout-hausses-liste.js';
import { celluleCout } from './cout-hausses-liste-vue.js';
import { PHRASE_DEDUIT, SANS_ACHAT, TEXTE_EXPORTER, TEXTE_ILLISIBLE, TEXTE_LECTURE, entetesBulle, fichierDetail, lignesBulle, moisDuCout, montantBulle, optionMois, phraseCalculCout, titreBulle, totalDetail } from './cout-hausses-fiche.js';

const aujourdhui = () => jourParis(new Date().toISOString());

/** Le contenu de la bulle, une fois les achats lus. `remarque` : les articles sans calcul (le total ne les compte pas). */
function contenuBulle(detail, { annee, nom, remarque }) {
  const lignes = lignesBulle(detail);
  const total = totalDetail(detail);
  const entetes = entetesBulle(annee);
  const ouTiret = (v, raison, colonne) => v ?? valeurManquante(raison ?? 'Donnée absente de la facture.', colonne);
  const cellule = (i, contenu, plus = {}) => h('td', { class: i >= 2 ? 'cs-droite' : '', ...plus }, contenu);
  return [h('p', { class: 'cs-bulle-titre' }, titreBulle(annee)), h('p', { class: 'cs-note' }, phraseCalculCout(annee)),
    lignes.length ? h('div', { class: 'cs-defile' }, h('table', { class: 'cs-table', dataset: { role: 'detail-cout' } },
      h('thead', {}, h('tr', {}, entetes.map((t, i) => h('th', { scope: 'col', class: i >= 2 ? 'cs-droite' : '' }, t)))),
      h('tbody', {}, lignes.map((l) => h('tr', {}, cellule(0, l.mois), cellule(1, ouTiret(l.article, null, entetes[1])), cellule(2, ouTiret(l.achete, null, entetes[2])),
        cellule(3, [ouTiret(l.reference, l.raison, entetes[3]), l.note ? h('span', { class: 'aide cout-note', dataset: { role: 'premier-achat' } }, l.note) : null]), cellule(4, ouTiret(l.paye, null, entetes[4])),
        cellule(5, ouTiret(l.enPlus, l.raison, entetes[5]), { class: `cs-droite${l.baisse ? ' cout-baisse' : ''}` })))),
      h('tfoot', {}, h('tr', { dataset: { role: 'total-cout' } }, h('th', { scope: 'row', colSpan: 5 }, 'Total'), h('td', { class: 'cs-droite' }, total === null ? valeurManquante(SANS_ACHAT, 'Total') : montantBulle(total))))))
      : h('p', { class: 'cs-note', dataset: { role: 'detail-vide' } }, SANS_ACHAT),
    h('p', { class: 'cs-note' }, PHRASE_DEDUIT), remarque ? h('p', { class: 'cs-note', dataset: { role: 'cout-remarque' } }, remarque) : null,
    lignes.length ? h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'exporter-detail-cout' },
      onclick: () => { const f = fichierDetail(detail, { nom, annee, jour: aujourdhui() }); telechargerCsv(f.nom, construireCsv(f.entetes, f.lignes)); } }, TEXTE_EXPORTER) : null].filter(Boolean);
}

/** L'ⓘ du calcul : un <details> qui lit les achats AU PREMIER CLIC seulement (« Lecture du calcul… » ; en échec : le texte et « Réessayer »). `nom` : pour le nom du fichier exporté. */
export function infoCout({ annee, nom, lireDetail, remarque = null }) {
  feuilleCommune();
  const bulle = h('div', { class: 'cs-bulle', dataset: { role: 'bulle-calcul' } });
  let etat = 'rien';
  const lire = async () => {
    etat = 'lecture';
    bulle.replaceChildren(h('p', { class: 'cs-note', role: 'status' }, TEXTE_LECTURE));
    try {
      const contenu = contenuBulle(await lireDetail(annee), { annee, nom, remarque });
      etat = 'lu';
      bulle.replaceChildren(...contenu);
    } catch (e) {
      console.warn('Coût de la hausse : détail illisible', e?.code ?? e?.message);
      etat = 'erreur';
      bulle.replaceChildren(h('p', { class: 'cs-erreur', role: 'alert', dataset: { role: 'calcul-erreur' } }, h('span', { 'aria-hidden': 'true' }, '⚠'), ' ', TEXTE_ILLISIBLE, ' ',
        h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'reessayer-calcul-cout' }, onclick: () => lire() }, 'Réessayer')));
    }
  };
  const d = h('details', { class: 'cs-calcul', dataset: { role: 'voir-calcul-cout', annee: String(annee) } },
    h('summary', { class: 'cs-info', 'aria-label': `Voir le calcul : ${libelleCout(annee)}`, title: 'Voir le calcul' }, h('span', { 'aria-hidden': 'true' }, 'i')), bulle);
  d.addEventListener('toggle', () => { if (d.open && etat === 'rien') void lire(); });
  return d;
}

/** Les couleurs du graphique, lues dans le thème (le canvas ne lit pas le CSS). */
function couleurs() {
  const s = getComputedStyle(document.documentElement);
  const v = (nom, defaut) => (s.getPropertyValue(nom) || '').trim() || defaut;
  return { hausse: v('--attention', '#f2b46b'), baisse: v('--succes', '#5fc08b'), texte: v('--texte', '#ececee'), texte2: v('--texte2', '#b0aeb3'), bordure: v('--bordure', '#ffffff1a'), panneau: v('--panneau', '#29292c') };
}

/**
 * Le bloc « Coût de la hausse depuis le 01/01/.. » : { element, dessiner(p), liberer() }. Bloc repliable, replié au départ, son montant sur la ligne du titre. `p` : { lus (undefined = en lecture, ou
 * le résultat de lireCoutFournisseur), id, nomFournisseur, lireDetail(annee), surReessayer() }. La date choisie reste choisie tant que la fiche est ouverte ; en changer ne relit rien.
 */
export function creerBlocCout({ ecran }) {
  feuilleCommune();
  let annee = ANNEE_COUT_DEFAUT;
  let p = null;
  // La clé de mémoire reste celle de l'ancien bloc : qui l'avait ouvert (ou replié) le retrouve ainsi.
  const bloc = creerBlocRepliable({ ecran, cle: 'surcout', titre: libelleCout(annee), role: 'cout-fiche' });
  const registre = [];
  const liberer = () => { for (const g of registre.splice(0)) g.dispose(); };
  function pastilles() {
    return h('div', { class: 'filtres-rapides cout-dates', role: 'group', 'aria-label': 'Date de départ du calcul' }, h('span', { class: 'aide' }, 'Depuis le'), anneesDesCouts(p.lus).map((a) => h('button', {
      type: 'button', class: 'filtre-rapide', 'aria-pressed': String(a === annee), dataset: { action: 'date-cout', annee: String(a) },
      onclick: () => { if (a === annee) return; annee = a; redessiner(); bloc.element.querySelector(`[data-action="date-cout"][data-annee="${a}"]`)?.focus(); } }, dateCourte(debutAnnee(a)))));
  }
  function redessiner() {
    liberer();
    const c = coutFournisseur(p.lus, p.id, annee);
    const nonLu = c.etat === 'lecture' ? null : raisonCoutNonLu(p.lus);
    bloc.element.dataset.etat = c.etat === 'lecture' ? 'lecture' : p.lus.lecture === 'panne' ? 'echec' : 'ok';
    const titre = libelleCout(annee);
    const commun = { titre, resume: celluleCout(c, annee) };
    const aide = h('details', { class: 'cs-calcul', dataset: { role: 'voir-aide-cout' } }, h('summary', { class: 'cs-info', 'aria-label': 'Ce que mesure ce bloc', title: 'Ce que mesure ce bloc' }, h('span', { 'aria-hidden': 'true' }, 'i')),
      h('div', { class: 'cs-bulle' }, h('p', { class: 'cs-note' }, infoCoutFournisseur(annee))));
    if (c.etat === 'lecture') { bloc.mettre({ ...commun, info: aide, corps: h('p', { class: 'sf-lecture', role: 'status' }, TEXTE_LECTURE) }); return; }
    if (nonLu) {
      bloc.mettre({ ...commun, info: aide, corps: p.lus.lecture === 'panne'
        ? h('p', { class: 'cs-erreur', role: 'alert', dataset: { role: 'cout-erreur' } }, h('span', { 'aria-hidden': 'true' }, '⚠'), ' ', TEXTE_ILLISIBLE, ' ',
          h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'reessayer-cout-fiche' }, onclick: () => p.surReessayer?.() }, 'Réessayer'))
        : h('p', { class: 'sf-raison sf-phrase', dataset: { role: 'cout-phrase' } }, nonLu) });
      return;
    }
    if (c.etat === 'manque') { bloc.mettre({ ...commun, info: aide, corps: [pastilles(), h('p', { class: 'sf-raison sf-phrase', dataset: { role: 'cout-phrase' } }, c.raison)] }); return; }
    const axe = moisDuCout(p.lus.mois, annee, aujourdhui());
    bloc.mettre({ ...commun, info: infoCout({ annee, nom: p.nomFournisseur ?? '', lireDetail: p.lireDetail, remarque: c.raison }),
      corps: [pastilles(), graphique(registre, optionMois(axe, couleurs()), 220, `${titre} : une barre par mois`)] });
  }
  return { element: bloc.element, liberer, dessiner: (nouveau) => { p = nouveau; redessiner(); } };
}
