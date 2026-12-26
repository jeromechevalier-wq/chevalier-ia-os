// ÉCRANS du module « Échéances » : chargés à la demande par index.js.
import { vider } from '../../os/ui.js';
import { naviguer, requeteCourante } from '../../os/router.js';
import { noterCompte } from '../achatscommun/compte-lecteur.js';
import { rendreListe } from './ecran-liste.js';
import { rendreFiche } from './fiche.js';
import { rendreMateriel, VUES_MATERIEL } from './ecran-materiel.js';
import { sectionsReglages } from './reglages.js';
import { fenetreEcheance, fenetreObjetNeuf } from './fenetres.js';
import { verifierAcces } from '../../os/acces-base.js';
import { direErreur } from './commun.js';
import { rendreSalaries } from './salaries.js';
import { rendreFicheSalarie } from './fiche-salarie.js';
import { fenetreSalarieNeuf } from './salaries-creer.js';
import { vueSalariesParId } from './salaries-logique.js';
import { vueParId, VUE_DEPART } from './vues-regles.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
let montee = null; // { genre, page, arreter, regler?, recharger? }

function ajouterFeuille() {
  // La fiche d'une échéance est la fiche commune (classes af-… et ff-… dans css/achatsfactures-appli.css), chargée ici aussi.
  if (!document.querySelector('link[data-echeances-fiche]')) {
    const f = document.createElement('link');
    f.rel = 'stylesheet';
    f.href = new URL('../../../css/achatsfactures-appli.css', import.meta.url).href;
    f.dataset.echeancesFiche = '1';
    document.head.append(f);
  }
  if (document.querySelector('link[data-echeances]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = new URL('../../../css/echeances.css', import.meta.url).href;
  l.dataset.echeances = '1';
  document.head.append(l);
}

function quitter() { montee?.arreter(); montee = null; }

export function afficher(conteneur, segs = [], ctx = {}) {
  noterCompte(ctx?.compte);
  ajouterFeuille();
  const [page = 'liste', suite] = segs;
  if (page === 'liste' && suite && UUID.test(suite)) { naviguer(`echeances/fiche/${suite}`, { remplacer: true }); return quitter; }
  if (page === 'liste' || page === 'materiel' || page === 'salaries') {
    const vue = suite ?? { liste: VUE_DEPART, materiel: 'tout', salaries: 'tous' }[page];
    const connue = page === 'liste' ? Boolean(vueParId(vue)) : page === 'salaries' ? Boolean(vueSalariesParId(vue)) : VUES_MATERIEL.some((v) => v.id === vue);
    if (!connue) { naviguer(`echeances/${page}`, { remplacer: true }); return quitter; }
    if (montee?.genre === page && conteneur.firstChild === montee.page) { montee.regler(vue, requeteCourante()); return quitter; }
    quitter();
    vider(conteneur);
    const rendre = { liste: rendreListe, materiel: rendreMateriel, salaries: rendreSalaries }[page];
    montee = { genre: page, ...rendre(conteneur, { vue, requete: requeteCourante() }) };
    conteneur.scrollTop = 0;
    return quitter;
  }
  if (page === 'fiche' && suite && UUID.test(suite)) {
    quitter();
    vider(conteneur);
    const arret = rendreFiche(conteneur, { id: suite, poste: ctx.poste ?? null });
    montee = { genre: 'fiche', arreter: arret };
    conteneur.scrollTop = 0;
    return quitter;
  }
  if (page === 'salarie' && suite && UUID.test(suite)) {
    quitter();
    vider(conteneur);
    const arret = rendreFicheSalarie(conteneur, { id: suite, poste: ctx.poste ?? null });
    montee = { genre: 'salarie', arreter: arret };
    conteneur.scrollTop = 0;
    return quitter;
  }
  naviguer('echeances/liste', { remplacer: true });
  return quitter;
}

/** « + Nouveau » : la fenêtre d'ajout, depuis n'importe quel écran ; la liste affichée est relue. */
export async function creerEcheance() {
  ajouterFeuille();
  if (await fenetreEcheance()) await montee?.recharger?.();
}

/** « + Nouveau » : un véhicule ou du matériel, depuis n'importe quel écran (la connexion d'abord). */
export async function creerObjet() {
  ajouterFeuille();
  try { await verifierAcces(); } catch (e) { direErreur(e); return; }
  if (await fenetreObjetNeuf()) await montee?.recharger?.();
}

/** « + Nouveau » : un salarié, depuis n'importe quel écran. */
export async function creerSalarie() {
  ajouterFeuille();
  try { await verifierAcces(); } catch (e) { direErreur(e); return; }
  if (await fenetreSalarieNeuf({ avecPoste: true })) await montee?.recharger?.();
}

export function reglages(page, ctx) {
  noterCompte(ctx?.compte);
  ajouterFeuille();
  sectionsReglages(page);
}

export function arreterEcrans() { quitter(); }
