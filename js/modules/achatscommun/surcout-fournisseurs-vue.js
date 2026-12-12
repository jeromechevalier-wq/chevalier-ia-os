// Code partagé des modules Achats (idée 33, PR B, 01/12/2026, dessins validés par Jérôme) : l'AFFICHAGE du surcoût par fournisseur, à deux endroits :
//   - la cellule « Surcoût sur un an » de la liste des Fournisseurs (deux montants : au dernier prix en orange, au prix moyen en gris) ;
//   - le bloc « Payé en trop, mois par mois » de LA fiche du fournisseur (achatscommun/fiche-fournisseur.js, règle « une seule fiche pour tous les écrans », A53) :
//     deux barres par mois, le petit tableau des totaux, l'ⓘ qui montre le calcul ligne par ligne et « Exporter le détail (Excel) ».
// AUCUN calcul ici : les chiffres viennent de la base (migration 049, lue par surcout-fournisseurs-donnees.js), les mots et les raisons de surcout-fournisseurs.js (la source
// commune, la même que l'assistant), les morceaux purs (option du graphique, tableau des totaux, lettres, fichier) de surcout-fournisseurs-detail.js.
// Règle « on ne cache jamais une ligne » (01/12/2026) : un montant absent garde sa place et dit pourquoi (F1 à F5) ; pendant la lecture : « … ».
// Règle du 02/12/2026 (« – » suivi d'un ⓘ) : un montant qui MANQUE (F2 pas de comparaison, F3 aucun achat, F4 pas disponible) s'écrit « – ⓘ », sa raison dans la bulle ;
// une valeur connue (F1 « 0 € (le moins cher) », F5 « moins de 1 € ») reste écrite dans la case.
import { h, icone, valeurManquante } from '../../os/ui.js';
import { creerBlocRepliable } from '../../os/bloc-repliable.js';
import { estUnManque, manqueDeRaison, BULLE_NON_LUE } from './donnee-manquante.js';
import { feuilleCommune } from './feuille-commune.js';
import { graphique } from './graphique.js';
import { eurosCalcul } from './calcul-surcout.js';
import { TEXTE_SURCOUT_LECTURE, TEXTE_EXPORTER_DETAIL, TEXTE_VOIR_CALCUL, libelleMoyen, boutonVoirCalcul } from './calcul-surcout-vue.js';
import { construireCsv } from './csv.js';
import { telechargerCsv } from './telecharger-csv.js';
import { periodeAchats } from './periode.js';
import { montantsFournisseur, raisonsFournisseur, lireSurcoutFournisseur, moisDuGraphique, etapesSurcoutFournisseur } from './surcout-fournisseurs.js';
import {
  TITRE_BLOC, SOUS_TITRE_BLOC, TEXTE_INFO_COLONNE, LEGENDE_DERNIER, LEGENDE_MOYEN, TEXTE_INDISPONIBLE, TEXTE_CALCUL_ILLISIBLE, TEXTE_LECTURE_CALCUL,
  optionBarres, totauxFournisseur, phraseSansMontant, lettresDuDetail, texteLegende, fichierDetailFournisseur,
} from './surcout-fournisseurs-detail.js';

const NBSP = ' ';
const environ = (n) => `≈${NBSP}${eurosCalcul(n)}`;

/** Une raison dans une case : une valeur connue reste écrite ; un manque (ou une case sans raison) devient « – ⓘ ». */
const raisonOuManque = (raison, libelle) => (!raison ? valeurManquante(BULLE_NON_LUE, libelle) : estUnManque(raison) ? manqueDeRaison(raison, libelle) : raison.texte);

// ------------------------------------------------------------------ La cellule de la liste
/**
 * Le contenu de la cellule « Surcoût sur un an » d'un fournisseur. `lecture` : la vue lente n'a pas encore répondu (« … ») ; `vueLue` faux : la lecture a échoué (F4) ;
 * `ligne` : la ligne brute de v_hausses_surcout_fournisseurs (absente : F3, aucun achat sur `periodeMois`). Deux lignes (orange gras puis gris) ; UNE seule ligne grise quand
 * les deux montants ont la même raison (« 0 € (le moins cher) »), comme le dessin.
 */
export function celluleSurcout({ lecture = false, ligne = null, vueLue = true, periodeMois = periodeAchats() } = {}) {
  feuilleCommune();
  if (lecture) return [h('span', { class: 'sf-lecture', role: 'status', title: TEXTE_SURCOUT_LECTURE, dataset: { role: 'surcout-lecture' } }, '…')];
  const f = vueLue ? lireSurcoutFournisseur(ligne) : null;
  const m = vueLue ? montantsFournisseur(f) : null;
  const r = raisonsFournisseur(f, { vueLue, periodeMois });
  if (r.dernier && r.moyen && r.dernier.code === r.moyen.code) {
    return [h('span', { class: 'sf-raison', dataset: { role: 'surcout-raison', raison: r.dernier.code } }, raisonOuManque(r.dernier, 'Surcoût sur un an'))];
  }
  const ligneMontant = (cle, titre, montant, raison) => h('span', {
    class: `sf-${cle}${raison ? ' sf-raison' : ''}`, title: titre, dataset: { role: `surcout-${cle}`, raison: raison?.code ?? '' },
  }, montant && !raison ? environ(montant.arrondi) : raisonOuManque(raison, `Surcoût ${titre}`));
  return [
    ligneMontant('dernier', LEGENDE_DERNIER, m?.dernier ?? null, r.dernier),
    ligneMontant('moyen', libelleMoyen(m?.moyen?.mois ?? null, null), m?.moyen ?? null, r.moyen),
  ];
}

// ------------------------------------------------------------------ Le bloc de la fiche
/** Les couleurs du graphique, lues dans le thème : orange = var(--attention), gris = var(--texte2) (le canvas ne lit pas le CSS). */
function couleursBarres() {
  const s = typeof getComputedStyle === 'function' ? getComputedStyle(document.documentElement) : null;
  const v = (nom, defaut) => (s ? (s.getPropertyValue(nom) || '').trim() : '') || defaut;
  return { dernier: v('--attention', '#f2b46b'), moyen: v('--texte2', '#b0aeb3'), texte: v('--texte', '#ececee'), texte2: v('--texte2', '#b0aeb3'), bordure: v('--bordure', '#ffffff1a'), panneau: v('--panneau', '#29292c') };
}

const jourFichier = (quand = new Date()) => `${quand.getFullYear()}-${String(quand.getMonth() + 1).padStart(2, '0')}-${String(quand.getDate()).padStart(2, '0')}`;

/** Le contenu de l'ⓘ une fois lu : titre, les 3 étapes (la 1re avec sa légende de lettres), la phrase grise et « Exporter le détail (Excel) ». */
function contenuBulle({ ligne, lignesMois, detail, nomFournisseur, jour }) {
  const { noms, articles, legendes } = lettresDuDetail(detail);
  const e = etapesSurcoutFournisseur(ligne, lignesMois, detail.calculs, { noms, articles });
  if (!e) return [h('p', { class: 'cs-indispo', dataset: { role: 'calcul-indisponible' } }, icone('info', { taille: 14 }), TEXTE_INDISPONIBLE)]; // pas assez de données : neutre, ce n'est pas une erreur de lecture
  const [e1, e2, e3] = e.etapes;
  const lignesTexte = (lignes) => lignes.map((t) => h('p', { class: 'sf-etape-ligne' }, t));
  const totalMois = e2.lignes.at(-1);
  const exporter = () => {
    const f = fichierDetailFournisseur({ fournisseur: nomFournisseur, e, lettres: noms, calculs: detail.calculs, jour });
    telechargerCsv(f.nom, construireCsv(f.entetes, f.lignes));
  };
  return [
    h('p', { class: 'cs-bulle-titre' }, e.titre),
    h('ol', { class: 'cs-etapes', dataset: { role: 'etapes-fournisseur' } },
      h('li', { class: 'cs-etape', dataset: { role: 'etape-1' } }, h('div', { class: 'sf-etape-corps' }, h('p', { class: 'sf-etape-titre' }, e1.titre), ...lignesTexte(e1.lignes),
        legendes.length ? h('div', { class: 'sf-legende', dataset: { role: 'legende-lettres' } }, legendes.map((l) => h('p', { class: 'sf-legende-ligne' }, texteLegende(l)))) : null)),
      h('li', { class: 'cs-etape', dataset: { role: 'etape-2' } }, h('div', { class: 'sf-etape-corps' }, h('p', { class: 'sf-etape-titre' }, e2.titre),
        e.lignesMois.length ? h('div', { class: 'cs-defile' }, h('table', { class: 'cs-table', dataset: { role: 'detail-mois' } },
          h('thead', {}, h('tr', {}, ['Mois', 'Article fournisseur', 'Qté'].map((t, i) => h('th', { scope: 'col', class: i === 2 ? 'cs-droite' : '' }, t)),
            h('th', { scope: 'col', class: 'cs-droite' }, '× écart = au dernier prix'), h('th', { scope: 'col', class: 'cs-droite' }, '× écart = au prix moyen'))),
          h('tbody', {}, e.lignesMois.map((l) => h('tr', { dataset: { mois: l.mois, article: l.id ?? '' } },
            l.cellules.map((t, i) => h('td', { class: i >= 2 ? 'cs-droite' : '' }, t))))),
          h('tfoot', {}, h('tr', { dataset: { role: 'total-periode' } }, h('th', { scope: 'row', colSpan: 5 }, totalMois))))) : h('p', { class: 'sf-etape-ligne', dataset: { role: 'total-periode' } }, totalMois))),
      h('li', { class: 'cs-etape', dataset: { role: 'etape-3' } }, h('div', { class: 'sf-etape-corps' }, h('p', { class: 'sf-etape-titre' }, e3.titre),
        ...e3.lignes.slice(0, -1).map((t) => h('p', { class: 'sf-etape-ligne', dataset: { role: 'an-article' } }, t)),
        h('p', { class: 'sf-etape-ligne sf-etape-total', dataset: { role: 'total-an' } }, e3.lignes.at(-1))))),
    h('p', { class: 'cs-phrase', dataset: { role: 'phrase-grise' } }, e.phrase),
    h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'exporter-detail-surcout' }, onclick: exporter }, TEXTE_EXPORTER_DETAIL),
  ];
}

/** L'ⓘ du bloc : un <details> (sans JavaScript pour s'ouvrir) qui lit le calcul AU PREMIER CLIC seulement (« Lecture du calcul… » ; en échec : texte + « Réessayer »). */
function infoBloc({ ligne, lignesMois, lireDetail, nomFournisseur, jour }) {
  feuilleCommune();
  const corps = h('div', { class: 'cs-bulle', dataset: { role: 'bulle-calcul' } });
  let etat = 'rien';
  const lire = async () => {
    etat = 'lecture';
    corps.replaceChildren(h('p', { class: 'cs-note', role: 'status' }, TEXTE_LECTURE_CALCUL));
    try {
      const detail = await lireDetail();
      etat = 'lu';
      corps.replaceChildren(...contenuBulle({ ligne, lignesMois, detail, nomFournisseur, jour }));
    } catch (e) {
      console.warn('Surcoût par fournisseur : détail illisible', e?.code ?? e?.message);
      etat = 'erreur';
      corps.replaceChildren(h('p', { class: 'cs-erreur', role: 'alert', dataset: { role: 'calcul-erreur' } }, h('span', { 'aria-hidden': 'true' }, '⚠'), ' ', TEXTE_CALCUL_ILLISIBLE, ' ',
        h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'reessayer-calcul-surcout' }, onclick: () => { void lire(); } }, 'Réessayer')));
    }
  };
  const d = h('details', { class: 'cs-calcul', dataset: { role: 'voir-calcul-fournisseur' } },
    h('summary', { class: 'cs-info', 'aria-label': TEXTE_VOIR_CALCUL, title: TEXTE_VOIR_CALCUL }, h('span', { 'aria-hidden': 'true' }, 'i')), corps);
  d.addEventListener('toggle', () => { if (d.open && etat === 'rien') void lire(); });
  return d;
}

const caseLegende = (cle, texte) => h('span', { class: 'sf-legende-barre', dataset: { role: `legende-${cle}` } }, h('span', { class: `sf-carre sf-carre-${cle}`, 'aria-hidden': 'true' }), texte);

/** Le petit tableau des totaux : « Sur 9 mois » et « Sur un an », une ligne par montant ; un montant absent garde sa ligne : « – ⓘ » (la bulle dit sa raison), ou sa valeur connue (« 0 € (le moins cher) »). */
function tableauTotaux(t) {
  return h('table', { class: 'sf-totaux', dataset: { role: 'totaux-fournisseur' } },
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, h('span', { class: 'sr-only' }, 'Montant')), h('th', { scope: 'col', class: 'sf-droite' }, t.entete), h('th', { scope: 'col', class: 'sf-droite' }, 'Sur un an'))),
    h('tbody', {}, t.lignes.map((l) => h('tr', { dataset: { role: `totaux-${l.cle}`, raison: l.raison?.code ?? '' } },
      h('th', { scope: 'row' }, l.libelle),
      l.an !== null && !l.raison
        ? [h('td', { class: 'sf-droite', dataset: { role: 'total-periode-valeur' } }, l.periode !== null ? eurosCalcul(l.periode) : valeurManquante(BULLE_NON_LUE, `${l.libelle}, ${t.entete.toLowerCase()}`)),
          h('td', { class: `sf-droite sf-an sf-an-${l.cle}`, dataset: { role: 'total-an-valeur' } }, environ(l.arrondi))]
        : h('td', { colSpan: 2, class: 'sf-droite sf-raison', dataset: { role: 'total-raison' } }, raisonOuManque(l.raison, l.libelle))))));
}

/**
 * Crée le bloc « Payé en trop, mois par mois » : { element, dessiner(p), liberer() }. `element` est une <section> qui GARDE sa place ; `dessiner` la remplit sur place selon `p.etat` :
 *   'lecture' : « Surcoût sur un an : … » ; 'echec' : « Le calcul n'est pas disponible pour l'instant. » + « Réessayer » (relit seulement le bloc) ;
 *   'ok' : le graphique (deux barres par mois), le tableau des totaux et l'ⓘ ; sans aucun montant, une phrase qui dit pourquoi (F1, F2, F3) à la place du graphique.
 * `p` : { etat, ligne (ligne brute de la vue 049, ou null), lignesMois, nomFournisseur, lireDetail(), surReessayer(), periodeMois, aujourdhui, jour, chargerGraphique }.
 * `ecran` (blocs repliables, dessins du 05/12/2026) : le type d'écran qui retient ouvert / fermé ; le bloc est alors un bloc repliable du gabarit commun (js/os/bloc-repliable.js), replié au
 * départ, avec son chiffre clé sur la ligne du titre (« · 240 € ») et un ⓘ à chaque titre, même quand il n'y a rien à calculer. Sans `ecran`, le bloc reste celui d'avant.
 */
export function creerBlocSurcout({ ecran = null, ouvertParDefaut = false } = {}) {
  feuilleCommune();
  const repliable = ecran ? creerBlocRepliable({ ecran, cle: 'surcout', titre: TITRE_BLOC, ouvertParDefaut, role: 'surcout-fiche' }) : null;
  const element = repliable ? repliable.element : h('section', { class: 'sf-bloc', 'aria-label': TITRE_BLOC, dataset: { role: 'surcout-fiche' } });
  const registre = [];
  const liberer = () => { for (const g of registre.splice(0)) g.dispose(); };
  /** Pose le bloc : `info` (le ⓘ du titre), `corps` (sous le titre), `resume` (le chiffre clé de la ligne du titre, seulement en bloc repliable). */
  function poser(info, corps, resume) {
    if (repliable) { repliable.mettre({ info, resume, corps: corps.filter(Boolean) }); return; }
    element.replaceChildren(h('div', { class: 'sf-bloc-entete' }, h('h3', { class: 'sf-bloc-titre' }, TITRE_BLOC), info ? [' ', info] : null), ...corps.filter(Boolean));
  }
  // Un ⓘ à chaque titre : quand il n'y a pas encore de calcul à détailler, il dit ce que mesure le bloc.
  const infoGenerique = () => boutonVoirCalcul({ role: 'voir-aide-surcout', contenu: [h('p', { class: 'cs-note' }, TEXTE_INFO_COLONNE)] });
  function dessiner(p) {
    liberer();
    element.dataset.etat = p.etat;
    const sous = h('p', { class: 'aide sf-sous-titre' }, SOUS_TITRE_BLOC);
    if (p.etat === 'lecture') {
      poser(infoGenerique(), [sous, h('p', { class: 'sf-lecture', role: 'status', dataset: { role: 'surcout-lecture' } }, TEXTE_SURCOUT_LECTURE)], '…');
      return;
    }
    if (p.etat !== 'ok') {
      // Point 4 des dessins du 05/12 : le message et « Réessayer » restent DANS le cadre du bloc.
      poser(infoGenerique(), [sous, h('p', { class: 'cs-erreur', role: 'alert', dataset: { role: 'surcout-erreur' } }, h('span', { 'aria-hidden': 'true' }, '⚠'), ' ', TEXTE_CALCUL_ILLISIBLE, ' ',
        h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'reessayer-surcout' }, onclick: () => p.surReessayer?.() }, 'Réessayer'))],
      valeurManquante(TEXTE_CALCUL_ILLISIBLE, TITRE_BLOC));
      return;
    }
    const periodeMois = p.periodeMois ?? periodeAchats();
    const phrase = phraseSansMontant(p.ligne, { periodeMois });
    const totaux = totauxFournisseur(p.ligne, p.lignesMois, { periodeMois });
    const f = lireSurcoutFournisseur(p.ligne);
    const axe = phrase ? [] : moisDuGraphique(p.lignesMois, { moisCouverts: f?.mois ?? null, aujourdhui: p.aujourdhui ?? new Date() });
    const info = phrase ? null : infoBloc({ ligne: p.ligne, lignesMois: p.lignesMois, lireDetail: p.lireDetail, nomFournisseur: p.nomFournisseur ?? '', jour: p.jour ?? jourFichier() });
    const graph = axe.length
      ? graphique(registre, optionBarres(axe, couleursBarres()), 220, `${TITRE_BLOC} : deux barres par mois, au dernier prix et au prix moyen`, p.chargerGraphique ? { charger: p.chargerGraphique } : {})
      : null;
    // Le chiffre clé du bloc replié : le total payé en trop sur la période, au dernier prix (la première ligne du tableau des totaux) ; sans montant, « – ⓘ » avec la raison de la phrase.
    const premiere = totaux.lignes.find((l) => l.periode !== null && !l.raison) ?? null;
    const resume = phrase ? valeurManquante(phrase, TITRE_BLOC) : premiere ? eurosCalcul(premiere.periode) : raisonOuManque(totaux.lignes[0]?.raison ?? null, TITRE_BLOC);
    // replaceChildren écrit « null » pour un enfant null : `poser` écarte les blocs absents avant.
    poser(info ?? infoGenerique(), [sous,
      phrase ? h('p', { class: 'sf-raison sf-phrase', dataset: { role: 'surcout-phrase' } }, phrase) : null,
      graph ? h('div', { class: 'sf-legende-barres' }, caseLegende('dernier', LEGENDE_DERNIER), caseLegende('moyen', LEGENDE_MOYEN)) : null,
      graph, tableauTotaux(totaux)], resume);
  }
  return { element, dessiner, liberer };
}
