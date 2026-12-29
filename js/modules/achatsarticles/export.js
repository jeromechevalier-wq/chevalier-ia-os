// Export des données du module Articles (règle du 27/10/2026 : chaque module a son bouton) : un fichier CSV lisible dans Excel en français
// (séparateur « ; », UTF-8 avec marque d'ordre, dates JJ/MM/AAAA, nombres avec virgule). Plus de bouton sur l'écran : Réglages > Achats > « Sauvegarde des articles » (et le .zip)
// exporte TOUS les articles avec toutes les colonnes de l'écran (les lectures en plus sont remplaçables dans les tests ; chacune peut échouer sans faire échouer la sauvegarde).
import { h, icone, toast } from '../../os/ui.js';
import { construireListe, libelleEtat, statistiquesLignes } from './logique.js';
import { dateFr } from './formats.js';
import { contenuAffiche } from './contenu.js';
import { anneesDesCouts, coutArticle, entetesCout, exportCout } from '../achatscommun/cout-hausses-liste.js';
import { lireAnneesCouts, lireCoutsArticles } from '../achatscommun/cout-hausses-liste-donnees.js';
import { lireStatutsFournisseurs } from '../achatscommun/statuts-fournisseurs.js';
import { lireAvoirsListe } from '../achatscommun/negociation-fournisseur-avoir.js';
import { lireAnnuelsListe, suiviADecider } from '../achatscommun/negociation-cout-recent.js';
import { lireCarnetsOuverts } from '../achatscommun/negociation-carnets-ouverts.js';
import { MOTS_POIDS } from '../../os/poids-euros.js';
import { statutsParArticle, cellulesExport, celluleExportAvoir, celluleExportRecent } from './vue-negociations.js';

export const BOM = '\uFEFF';
export const SEPARATEUR = ';';
export const FIN_DE_LIGNE = '\r\n';
export const ENTETES = ['Fournisseur', 'Référence', 'Désignation', 'Unité', 'Dernier prix HT', 'Date du dernier prix', 'Nombre de lignes', 'Rapprochement', 'Article interne', 'Unité de l’article interne', 'Coefficient', 'Contenu (en unité de référence)'];

/** Nombre : au plus 6 décimales, virgule décimale, sans espace de milliers. */
export const nombreCsv = (n) => String(Math.round(n * 1e6) / 1e6).replace('.', ',');
/** Un texte qui commence par =, +, - ou @ (ou une tabulation, un retour chariot) serait lu comme une formule par Excel : on le fait précéder d'une apostrophe. */
export const protegerFormule = (t) => (/^[=+\-@\t\r]/.test(t) ? `'${t}` : t);
export const echapper = (t) => (/[;"\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t);
export function formaterCellule(c) {
  if (c === null || c === undefined) return '';
  if (typeof c === 'number') return Number.isFinite(c) ? nombreCsv(c) : '';
  return echapper(protegerFormule(String(c)));
}
export const construireCsv = (entetes, lignes) => BOM + [entetes, ...lignes].map((l) => l.map(formaterCellule).join(SEPARATEUR)).join(FIN_DE_LIGNE) + FIN_DE_LIGNE;

/** Un article de la liste affichée → une ligne du fichier. */
export function ligneCsv(x) {
  return [
    x.fournisseur, x.article.reference ?? '', x.article.designation, x.article.unite ?? '',
    x.stats.dernierPrix, x.stats.derniereDate ? dateFr(x.stats.derniereDate) : '', x.stats.nbLignes,
    libelleEtat(x.etat), x.reference?.nom ?? '', x.reference?.unite_reference ?? '',
    x.rapprochement ? x.rapprochement.coefficient : null,
    x.rapprochement ? contenuAffiche(x.rapprochement.coefficient) : null, // C3-2b : le contenu (1 ÷ coefficient), la colonne brute du coefficient reste
  ];
}
/** `couts` (facultatif) : { annees, coutDe(x, annee) } ; ajoute « Coût de la hausse depuis le 01/01/.. (€) » et « (%) » pour chaque date (vides s'ils manquent) et « Remarque coût de la hausse » (pourquoi). */
export const ENTETE_REMARQUE_COUT = 'Remarque coût de la hausse';
export const ENTETES_NEGOCIATION = ['État', 'Sans nouvelles depuis (jours)'];
/** `negociationDe` (facultatif) : x → { etat, jours } ; ajoute les deux colonnes de négociation. */
export const ENTETES_AVOIR = ['Avoir envisageable (€)', 'Remarque avoir'];
export const ENTETES_RECENT = ['Coût de la hausse récente (€)', 'Remarque coût de la hausse récente'];
/** `recentDe` : pareil pour « Coût de la hausse récente », tout à la fin. `avoirDe` (facultatif) : x → { valeur, remarque } ; deux colonnes à la fin. `poidsDe` : x → « Fort » | « Moyen » | « Faible » | '' (avant le coût des hausses). */
export const articlesCsv = (liste, couts = null, negociationDe = null, avoirDe = null, poidsDe = null, recentDe = null) => construireCsv(
  [...ENTETES, ...(negociationDe ? ENTETES_NEGOCIATION : []), ...(poidsDe ? ['Poids'] : []), ...(couts ? [...entetesCout(couts.annees), ENTETE_REMARQUE_COUT] : []), ...(avoirDe ? ENTETES_AVOIR : []), ...(recentDe ? ENTETES_RECENT : [])],
  liste.map((x) => {
    const c = couts ? exportCout((annee) => couts.coutDe(x, annee), couts.annees) : null, n = negociationDe?.(x), v = avoirDe?.(x), r = recentDe?.(x);
    return [...ligneCsv(x), ...(n ? [n.etat, n.jours] : []), ...(poidsDe ? [poidsDe(x)] : []), ...(c ? [...c.valeurs, c.remarque] : []), ...(v ? [v.valeur, v.remarque] : []), ...(r ? [r.valeur, r.remarque] : [])];
  }));

/** Nom du fichier : articles-AAAA-MM-JJ.csv (date de Paris). */
export function nomFichier(maintenant = new Date()) {
  const [j, m, a] = maintenant.toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' }).split('/');
  return `articles-${a}-${m}-${j}.csv`;
}

export function telechargerCsv(nom, contenu) {
  const blob = new Blob([contenu], { type: 'text/csv;charset=utf-8' });
  const a = h('a', { href: URL.createObjectURL(blob), download: nom });
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}

/** Liste complète à partir de ce qui a été lu (même construction que l'écran). */
export const listeDepuisDonnees = (d) => construireListe(d.articles, d.rapprochements, d.references, statistiquesLignes(d.lignes), d.poids);

const LECTURES = Object.freeze({
  lireStatuts: () => lireStatutsFournisseurs(null, new Date(), { consommateur: 'articles' }),
  lireAnnees: () => lireAnneesCouts(),
  lireCouts: (annees) => lireCoutsArticles(annees),
  lireAvoirs: () => lireAvoirsListe(),
  lireOuverts: () => lireCarnetsOuverts(),
  lireAnnuels: (ids) => lireAnnuelsListe(ids),
});

/** Les colonnes que l'écran montre en plus (état, sans nouvelles, poids, coût des hausses, avoir, coût récent), lues pour TOUS les articles. Une lecture en échec laisse les cases vides, « Remarque » le dit. */
async function colonnesDeLEcran(donnees, lectures) {
  const l = { ...LECTURES, ...lectures };
  const essayer = async (lire, sinon) => { try { return await lire(); } catch (e) { console.warn('Sauvegarde des articles : une lecture a échoué', e?.code ?? e?.message); return sinon; } };
  const statuts = statutsParArticle((await essayer(l.lireStatuts, null)) ?? null);
  const annees = (await essayer(l.lireAnnees, [])) ?? [];
  const lus = (await essayer(() => l.lireCouts(anneesDesCouts({ annees })), null)) ?? { lecture: 'panne', lignes: [] };
  const couts = { ...lus, annees };
  const avoirs = (await essayer(l.lireAvoirs, null)) ?? { lecture: 'panne' };
  const suivi = suiviADecider({ lire: l.lireAnnuels, lireOuverts: l.lireOuverts, surLu: () => {} });
  if (statuts) await suivi.assurer(statuts, [...statuts].filter(([, s]) => s.statut === 'a_decider').map(([id]) => id));
  return {
    couts: { annees: anneesDesCouts(couts), coutDe: (x, annee) => coutArticle(couts, x.article.id, annee) },
    negociationDe: (x) => cellulesExport(statuts, x),
    poidsDe: (x) => (donnees.poids ? MOTS_POIDS[x.poids?.classe] ?? '' : 'non lu'),
    avoirDe: (x) => celluleExportAvoir(statuts, avoirs, x),
    recentDe: (x) => celluleExportRecent(statuts, suivi.ouverts(), suivi.lus(), x),
  };
}


const TEXTE_TRONQUE = 'La liste des articles est trop longue pour être lue en entier : le fichier est incomplet.';

/** Lit tous les articles et fabrique le fichier de sauvegarde, sans le télécharger : { nom, contenu, message, nombre }. Lève l'erreur de lecture des articles.
 *  Sert au bouton ci-dessous ET à la sauvegarde complète des achats (.zip) : même contenu, mêmes colonnes. */
export async function fichierArticles({ lire, lectures = {}, maintenant = new Date() } = {}) {
  const donnees = await lire();
  const liste = listeDepuisDonnees(donnees);
  const c = await colonnesDeLEcran(donnees, lectures);
  return { nom: nomFichier(maintenant), contenu: articlesCsv(liste, c.couts, c.negociationDe, c.avoirDe, c.poidsDe, c.recentDe), message: donnees.tronque ? TEXTE_TRONQUE : '', nombre: liste.length };
}

/** Réglages > Achats > « Sauvegarde des articles » : relit tous les articles puis les exporte. `lire` et `lectures` se remplacent dans les tests. */
export async function exporterTout({ lire, lectures = {}, telecharger = telechargerCsv, maintenant = new Date(), prevenir = toast } = {}) {
  try {
    const f = await fichierArticles({ lire, lectures, maintenant });
    if (f.message) prevenir('La liste est trop longue pour être lue en entier : le fichier est incomplet.', { type: 'erreur', duree: 6000 });
    telecharger(f.nom, f.contenu);
    prevenir(`${f.nombre} article${f.nombre > 1 ? 's' : ''} exporté${f.nombre > 1 ? 's' : ''}`);
    return true;
  } catch (e) {
    console.warn(e);
    prevenir('Export impossible : vérifie ta connexion à la base, puis réessaie.', { type: 'erreur' });
    return false;
  }
}

export function reglagesExportArticles(page, { lire }) {
  page.append(h('section', { class: 'carte-section', id: 'reglages-export-achatsarticles' },
    h('h2', {}, icone('download', { taille: 18 }), 'Sauvegarde des articles'),
    h('p', { class: 'aide' }, 'Télécharge tous les articles, avec leur rapprochement, leur contenu, leur état de négociation, leur poids, le coût des hausses et l’avoir envisageable, dans un fichier lisible dans Excel.'),
    h('div', { class: 'ligne-boutons' },
      h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'exporter-achatsarticles', lecteurPermis: '' }, onclick: () => exporterTout({ lire }) }, icone('download', { taille: 16 }), 'Exporter mes données'))));
}
