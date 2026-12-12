// Module Trésorerie, PR 7 : le geste « Excel » (bouton du tableau ET section « Sauvegarde » des Réglages), « Imprimer », et la section « Sauvegarde ». UNE seule fonction `exporterExcel` : les deux
// boutons font le même appel à la porte `tresorerie_exporter_excel`, le serveur contrôle la personne ; le fichier est fabriqué par le serveur (jamais ici).
import { h, icone, toast } from '../../os/ui.js';
import { clientBase, verifierAcces } from '../../os/acces-base.js';
import { creerDonnees } from './donnees.js';
import { enregistrerOctets } from './telecharger.js';
import { texteAcces } from '../achatscommun/etat.js';
import { TYPE_XLSX, TEXTES_EXCEL, CLASSE_IMPRESSION, REGLE_PAGE, lireReponseExcel, messageExport, texteCopie } from './logique-excel.js';
import { ajouterFeuille } from './feuille.js';

/**
 * Prépare puis télécharge le fichier. `donnees`, `verifier`, `enregistrer`, `signaler` se remplacent dans les tests. `occupe(vrai|faux)` : l'état « en préparation » du bouton.
 * Rend true si le fichier est parti. Un second appel pendant le premier est ignoré (un seul fichier par clic).
 */
let enCours = false;
export async function exporterExcel({ donnees = creerDonnees({ client: clientBase }), verifier = () => verifierAcces(), enregistrer = enregistrerOctets, signaler = toast, occupe = () => {} } = {}) {
  if (enCours) return false;
  enCours = true;
  occupe(true);
  try {
    const { etat } = await verifier();
    if (etat !== 'connecte') { signaler(texteAcces(etat), { type: 'erreur' }); return false; }
    const f = lireReponseExcel(await donnees.exporterExcel());
    enregistrer(f.nom, f.octets, TYPE_XLSX);
    signaler(TEXTES_EXCEL.fait);
    return true;
  } catch (e) {
    console.warn('Export Excel de la trésorerie impossible', e?.codeServeur ?? e?.code ?? e?.message);
    signaler(messageExport(e), { type: 'erreur' });
    return false;
  } finally {
    enCours = false;
    occupe(false);
  }
}

/**
 * « Imprimer » : le navigateur imprime la page ; la feuille de style d'impression (css/tresorerie.css) ne garde que le tableau du mois affiché, en paysage A4. Juste avant l'impression : la classe
 * `impression-tresorerie` sur <body>, la règle de page et le thème CLAIR (le fond sombre ne s'imprime pas et le texte clair deviendrait invisible) ; tout est remis juste après.
 */
export function imprimer({ racine = document.documentElement, corps = document.body, fenetre = window, document: doc = document } = {}) {
  const avant = racine.dataset.theme;
  racine.dataset.theme = 'clair';
  corps.classList.add(CLASSE_IMPRESSION);
  const regle = doc.createElement('style');
  regle.dataset.impression = 'tresorerie';
  regle.textContent = REGLE_PAGE;
  doc.head.append(regle);
  let remis = false;
  const remettre = () => {
    if (remis) return;
    remis = true;
    if (avant === undefined) delete racine.dataset.theme; else racine.dataset.theme = avant;
    corps.classList.remove(CLASSE_IMPRESSION);
    regle.remove();
    fenetre.removeEventListener?.('afterprint', remettre);
  };
  fenetre.addEventListener?.('afterprint', remettre);
  try { fenetre.print(); } finally { remettre(); }
}

/** Le bouton « Excel » (barre du titre) : occupé pendant la préparation, jamais un second clic. */
export function boutonExcel(options = {}) {
  const b = h('button', { type: 'button', class: 'bouton bouton-petit bouton-secondaire', dataset: { role: 'excel' }, onclick: () => exporterExcel({ ...options, occupe: (oui) => { b.disabled = oui; b.setAttribute('aria-busy', String(oui)); b.lastChild.textContent = oui ? TEXTES_EXCEL.occupe : TEXTES_EXCEL.bouton; } }) },
    icone('download', { taille: 16 }), h('span', {}, TEXTES_EXCEL.bouton));
  return b;
}

/** La section « Sauvegarde » de Réglages > Trésorerie : le même fichier, plus la ligne de la copie de nuit (« jamais faite » tant que la copie de nuit n'existe pas). */
export function reglagesSauvegarde(page) {
  ajouterFeuille();
  const bouton = h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'exporter-excel' },
    onclick: () => exporterExcel({ occupe: (oui) => { bouton.disabled = oui; bouton.setAttribute('aria-busy', String(oui)); bouton.lastChild.textContent = oui ? TEXTES_EXCEL.occupe : TEXTES_EXCEL.sauvegardeBouton; } }) },
  icone('download', { taille: 16 }), h('span', {}, TEXTES_EXCEL.sauvegardeBouton));
  page.append(h('section', { class: 'carte-section tresorerie-sauvegarde', id: 'reglages-export-tresorerie', dataset: { role: 'sauvegarde' } },
    h('h2', {}, icone('download', { taille: 18 }), TEXTES_EXCEL.sauvegardeTitre),
    h('p', { class: 'aide' }, TEXTES_EXCEL.sauvegardeAide),
    h('p', { class: 'aide' }, TEXTES_EXCEL.sauvegardeAide2),
    h('div', { class: 'ligne-boutons' }, bouton),
    h('h3', { class: 'tresorerie-sauvegarde-sous-titre' }, TEXTES_EXCEL.copieTitre),
    h('p', { class: 'aide', dataset: { role: 'copie-derniere' } }, texteCopie(null)),
    h('p', { class: 'aide' }, TEXTES_EXCEL.copieAide)));
}
