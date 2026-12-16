// Module Trésorerie, PR 7 : le geste « Excel » (bouton du tableau ET section « Sauvegarde » des Réglages), « Imprimer », et la section « Sauvegarde ». UNE seule fonction `exporterExcel` : les deux
// boutons appellent la même porte `tresorerie_exporter_excel`, le serveur contrôle la personne ; le fichier est fabriqué par le serveur (jamais ici). T1a : la section « Sauvegarde » demande la
// sauvegarde COMPLÈTE (`complet: true`) ; le bouton « Excel » du tableau, le fichier d'avant.
import { h, icone, iconeInfo, toast, valeurManquante } from '../../os/ui.js';
import { clientBase, verifierAcces } from '../../os/acces-base.js';
import { creerDonnees } from './donnees.js';
import { enregistrerOctets } from './telecharger.js';
import { texteAcces } from '../achatscommun/etat.js';
import { TYPE_XLSX, TEXTES_EXCEL, CLASSE_IMPRESSION, REGLE_PAGE, lireReponseExcel, messageExport, texteCopie, etatCopie, nomFichierExcel } from './logique-excel.js';
import { TEXTES } from './logique.js';
import { ajouterFeuille } from './feuille.js';

/**
 * Prépare puis télécharge le fichier. `donnees`, `verifier`, `enregistrer`, `signaler` se remplacent dans les tests. `occupe(vrai|faux)` : l'état « en préparation » du bouton.
 * Rend true si le fichier est parti. Un second appel pendant le premier est ignoré (un seul fichier par clic).
 */
let enCours = false;
export async function exporterExcel({ donnees = creerDonnees({ client: clientBase }), verifier = () => verifierAcces(), enregistrer = enregistrerOctets, signaler = toast, occupe = () => {}, complet = false } = {}) {
  if (enCours) return false;
  enCours = true;
  occupe(true);
  try {
    const { etat } = await verifier();
    if (etat !== 'connecte') { signaler(texteAcces(etat), { type: 'erreur' }); return false; }
    const f = lireReponseExcel(await (complet === true ? donnees.exporterExcel({ complet: true }) : donnees.exporterExcel()));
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
 * L'état « on imprime » : la classe `impression-tresorerie` sur <body>, la règle de page A4 paysage et le thème CLAIR (le fond sombre ne s'imprime pas et le texte clair deviendrait invisible).
 * Posé UNE seule fois (le bouton « Imprimer » ET l'événement `beforeprint` du navigateur, donc Ctrl+P, passent par ici) ; remis par `remettre()`.
 */
let etatImpression = null;
export function poserImpression({ racine = document.documentElement, corps = document.body, document: doc = document } = {}) {
  if (etatImpression) return etatImpression;
  const avant = racine.dataset.theme;
  racine.dataset.theme = 'clair';
  corps.classList.add(CLASSE_IMPRESSION);
  const regle = doc.createElement('style');
  regle.dataset.impression = 'tresorerie';
  regle.textContent = REGLE_PAGE;
  doc.head.append(regle);
  const nettoyages = [];
  const etat = {
    remettre() {
      if (etatImpression !== etat) return;
      etatImpression = null;
      if (avant === undefined) delete racine.dataset.theme; else racine.dataset.theme = avant;
      corps.classList.remove(CLASSE_IMPRESSION);
      regle.remove();
      nettoyages.splice(0).forEach((f) => f());
    },
    surNettoyage: (f) => nettoyages.push(f),
  };
  etatImpression = etat;
  return etat;
}
/** Remet l'état d'avant l'impression (sans effet s'il n'y en a pas). */
export const remettreImpression = () => etatImpression?.remettre();

/** Pendant que l'écran est monté : `beforeprint` pose l'état, `afterprint` le remet (Ctrl+P, menu du navigateur). Rend la fonction qui arrête la surveillance (et remet l'état). */
export function surveillerImpression({ fenetre = window, ...options } = {}) {
  const avant = () => poserImpression(options);
  const apres = () => remettreImpression();
  fenetre.addEventListener?.('beforeprint', avant);
  fenetre.addEventListener?.('afterprint', apres);
  return () => { fenetre.removeEventListener?.('beforeprint', avant); fenetre.removeEventListener?.('afterprint', apres); remettreImpression(); };
}

/** Deux images dessinées (le graphique relit les couleurs du thème clair avant que la page ne soit figée). */
const deuxImages = (fenetre) => new Promise((fini) => {
  if (typeof fenetre.requestAnimationFrame !== 'function') { setTimeout(fini, 50); return; }
  fenetre.requestAnimationFrame(() => fenetre.requestAnimationFrame(() => fini()));
});

/**
 * « Imprimer » : pose l'état d'impression, attend que le thème clair soit dessiné (deux images), puis ouvre l'impression du navigateur. L'état est remis sur `afterprint` (impression faite OU annulée) ;
 * si `print()` plante, tout de suite ; filet : au premier `focus` ou clic de retour dans la page, pour un navigateur qui n'enverrait pas `afterprint`.
 */
export async function imprimer({ fenetre = window, attendre = deuxImages, ...options } = {}) {
  const etat = poserImpression(options);
  try {
    await attendre(fenetre);
    fenetre.print();
  } catch (e) {
    etat.remettre();
    throw e;
  }
  const filet = () => etat.remettre();
  fenetre.addEventListener?.('afterprint', filet, { once: true });
  fenetre.addEventListener?.('focus', filet, { once: true });
  fenetre.addEventListener?.('pointerdown', filet, { once: true });
  etat.surNettoyage(() => ['afterprint', 'focus', 'pointerdown'].forEach((n) => fenetre.removeEventListener?.(n, filet)));
}

/** Le bouton « Excel » (barre du titre) : occupé pendant la préparation, jamais un second clic. */
export function boutonExcel(options = {}) {
  const b = h('button', { type: 'button', class: 'bouton bouton-petit bouton-secondaire', dataset: { role: 'excel' }, onclick: () => exporterExcel({ ...options, occupe: (oui) => { b.disabled = oui; b.setAttribute('aria-busy', String(oui)); b.lastChild.textContent = oui ? TEXTES_EXCEL.occupe : TEXTES_EXCEL.bouton; } }) },
    icone('download', { taille: 16 }), h('span', {}, TEXTES_EXCEL.bouton));
  return b;
}

/**
 * PR C (16/12/2026, décision de Jérôme) : le bouton d'export de l'Échéancier et de « Solde à venir » porte le NOM du fichier, « ⬇ 2026-12-16 tresorerie.xlsx », pour qu'on sache qu'on
 * télécharge le fichier Excel. Même geste que le bouton « Excel » d'avant (`exporterExcel` : tous les mois et le Solde à venir, PAS la sauvegarde complète des Réglages), même état « occupé »,
 * mêmes erreurs. `majNom(aujourdhui)` pose le nom (la date vient de la réponse du serveur) ; avant, « ⬇ Fichier Excel ». Rend { element, majNom }.
 */
export function boutonFichierExcel(options = {}) {
  let texte = TEXTES_EXCEL.boutonSansNom;
  const mot = h('span', { dataset: { role: 'nom-fichier' } }, texte);
  const b = h('button', { type: 'button', class: 'bouton bouton-secondaire', title: TEXTES_EXCEL.boutonTitre, dataset: { role: 'excel' },
    onclick: () => exporterExcel({ ...options, occupe: (oui) => { b.disabled = oui; b.setAttribute('aria-busy', String(oui)); mot.textContent = oui ? TEXTES_EXCEL.occupe : texte; } }) },
  icone('download', { taille: 16 }), mot);
  const majNom = (aujourdhui) => {
    texte = /^\d{4}-\d{2}-\d{2}$/.test(String(aujourdhui ?? '')) ? nomFichierExcel(aujourdhui) : TEXTES_EXCEL.boutonSansNom;
    if (b.getAttribute('aria-busy') !== 'true') mot.textContent = texte;
  };
  return { element: b, majNom };
}

/**
 * La section « Sauvegarde » de Réglages > Trésorerie : le même fichier, plus la copie de nuit (PR 8) : la date de la dernière copie réussie (ou « jamais faite » + ⓘ) et le dernier échec avec sa cause.
 * Une lecture seule au serveur (`tresorerie_lire_copie`) ; si elle échoue, les deux lignes restent et disent « – ⓘ » avec la raison (jamais une ligne qui disparaît ni une case vide).
 */
export function reglagesSauvegarde(page, { donnees = creerDonnees({ client: clientBase }), verifier = () => verifierAcces() } = {}) {
  ajouterFeuille();
  const bouton = h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'exporter-excel' },
    onclick: () => exporterExcel({ complet: true, occupe: (oui) => { bouton.disabled = oui; bouton.setAttribute('aria-busy', String(oui)); bouton.lastChild.textContent = oui ? TEXTES_EXCEL.occupe : TEXTES_EXCEL.sauvegardeBouton; } }) },
    icone('download', { taille: 16 }), h('span', {}, TEXTES_EXCEL.sauvegardeBouton));
  // Avant la réponse : un état NEUTRE (« lecture… »), jamais « jamais faite » à tort (la lecture suit la vérification de l'accès).
  const derniere = h('p', { class: 'aide', dataset: { role: 'copie-derniere' } }, `Copie de secours : ${TEXTES_EXCEL.copieLecture}`);
  const echec = h('p', { class: 'aide', dataset: { role: 'copie-echec' } }, `${TEXTES_EXCEL.echecTitre} : ${TEXTES_EXCEL.copieLecture}`);
  const rotation = h('p', { class: 'aide', dataset: { role: 'copie-rotation' } }, TEXTES_EXCEL.copieLecture);
  const dossier = h('p', { class: 'aide', dataset: { role: 'copie-dossier' } }, `${TEXTES_EXCEL.dossierTitre} : ${TEXTES_EXCEL.copieLecture}`);
  const aide = h('p', { class: 'aide', dataset: { role: 'copie-aide' } }, TEXTES_EXCEL.copieAide);
  page.append(h('section', { class: 'carte-section tresorerie-sauvegarde', id: 'reglages-export-tresorerie', dataset: { role: 'sauvegarde' } },
    h('h2', {}, icone('download', { taille: 18 }), TEXTES_EXCEL.sauvegardeTitre),
    h('p', { class: 'aide' }, TEXTES_EXCEL.sauvegardeAide),
    h('p', { class: 'aide' }, TEXTES_EXCEL.sauvegardeAide2),
    h('div', { class: 'ligne-boutons' }, bouton),
    h('h3', { class: 'tresorerie-sauvegarde-sous-titre' }, TEXTES_EXCEL.copieTitre),
    derniere, rotation, echec, dossier, aide));
  const poser = (el, ...contenu) => { el.replaceChildren(...contenu); };
  (async () => {
    let rep = null;
    try { if ((await verifier()).etat === 'connecte') rep = await donnees.lireCopie(); } catch (e) { console.warn('Copie de nuit : lecture impossible', e?.codeServeur ?? e?.code ?? e?.message); }
    const c = etatCopie(rep);
    if (c.nonLue) {
      poser(derniere, 'Copie de secours : ', valeurManquante(TEXTES_EXCEL.copieIllisible, 'Dernière copie'));
      poser(echec, `${TEXTES_EXCEL.echecTitre} : `, valeurManquante(TEXTES_EXCEL.copieIllisible, 'Dernier échec'));
      poser(rotation, `${TEXTES_EXCEL.gardeTitre} : `, valeurManquante(TEXTES_EXCEL.gardeIllisible, TEXTES_EXCEL.gardeTitre));
      poser(dossier, `${TEXTES_EXCEL.dossierTitre} : `, valeurManquante(TEXTES_EXCEL.copieIllisible, TEXTES_EXCEL.dossierTitre));
      return;
    }
    // T1b : la phrase de rotation (écrite par le serveur) et le lien du dossier des copies, ou « – ⓘ » qui dit pourquoi il manque.
    if (c.rotation) poser(rotation, c.rotation); else poser(rotation, `${TEXTES_EXCEL.gardeTitre} : `, valeurManquante(TEXTES_EXCEL.gardeIllisible, TEXTES_EXCEL.gardeTitre));
    if (c.dossier) {
      poser(dossier, h('a', { href: c.dossier, target: '_blank', rel: 'noopener noreferrer', dataset: { role: 'copie-dossier-lien' } }, icone('external-link', { taille: 14 }), ' ', TEXTES_EXCEL.dossierLien));
      dossier.dataset.etat = 'branche';
      aide.remove();   // dossier branché : la phrase « doit être rangée dans le dossier » doublerait la phrase de rotation
    } else {
      poser(dossier, `${TEXTES_EXCEL.dossierTitre} : `, valeurManquante(TEXTES_EXCEL.dossierAbsentInfo, TEXTES_EXCEL.dossierTitre));
      dossier.dataset.etat = 'absent';
    }
    if (c.jamais) { poser(derniere, texteCopie(null), ' ', iconeInfo(TEXTES.copieInfo, TEXTES.copie)); aide.append(` ${TEXTES_EXCEL.copieJamais}`); }
    else if (c.derniere === null) { poser(derniere, TEXTES_EXCEL.copieAucuneReussie, ' ', iconeInfo(TEXTES_EXCEL.copieAucuneReussieInfo, TEXTES_EXCEL.copieAucuneReussie)); }
    else { poser(derniere, c.derniere); }
    poser(echec, c.echec);
    echec.dataset.etat = c.echec === TEXTES_EXCEL.echecAucun ? 'aucun' : 'echec';
  })();
}
