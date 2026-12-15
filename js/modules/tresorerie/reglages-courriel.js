// Module Trésorerie, PR 9 : la section « E-mail hebdomadaire » de Réglages > Trésorerie. Deux lectures seules au serveur : l'état (qui reçoit, quand, l'envoi est-il branché ; jamais une adresse) et l'aperçu
// (le contenu tel qu'il partirait maintenant, écrit par le serveur : mêmes chiffres que l'écran). Aucune écriture ici : les adresses se règlent dans la fiche de la maison. Ordinateur seulement.
import { h, icone, iconeInfo, dialogue, valeurManquante } from '../../os/ui.js';
import { clientBase, verifierAcces } from '../../os/acces-base.js';
import { creerDonnees } from './donnees.js';
import { ajouterFeuille } from './feuille.js';
import { TEXTES_COURRIEL as T, etatCourriel, messageApercu, apercuValide } from './logique-courriel.js';
import { lienDossierValide } from './logique-excel.js';

/** T1b : le bloc « Copie de secours » de l'e-mail, tel que le serveur l'écrit (mêmes lignes que l'e-mail) ; un lien d'une autre forme n'est jamais rendu cliquable. */
const blocSauvegarde = (lignes) => (Array.isArray(lignes) && lignes.length
  ? [h('div', { class: 'aide', dataset: { role: 'apercu-sauvegarde' } }, ...lignes.map((l) => {
    const lien = lienDossierValide(l?.lien);
    return h('p', {}, String(l?.texte ?? ''), ...(lien ? [h('a', { href: lien, target: '_blank', rel: 'noopener noreferrer' }, String(l.lienTexte ?? ''))] : []));
  }))]
  : []);

function contenuApercu(rep) {
  const rubriques = rep.rubriques.map((r) => h('section', { class: 'tresorerie-apercu-rubrique', dataset: { role: 'apercu-rubrique', rubrique: r.id } },
    h('h3', {}, r.entete),
    r.lignes.length === 0
      ? h('p', { class: 'aide' }, r.vide)
      : h('ul', { class: 'tresorerie-apercu-lignes' }, ...r.lignes.map((l) => h('li', {}, h('span', {}, l.libelle), ' ', h('strong', { class: l.montant_absent ? 'aide' : '' }, l.montant))))));
  return h('div', { class: 'pile', dataset: { role: 'apercu' } },
    h('p', { class: 'aide' }, T.apercuAide), h('p', { class: 'aide' }, rep.objet),
    ...rubriques,
    ...(rep.delegation ? [h('p', { class: 'aide', dataset: { role: 'apercu-delegation' } }, rep.delegation)] : []),
    h('div', { dataset: { role: 'apercu-solde' } }, ...rep.solde.phrases.map((p) => h('p', {}, p))),
    ...blocSauvegarde(rep.sauvegarde));
}

/** Ouvre l'aperçu. `donnees` se remplace dans les tests. */
export async function ouvrirApercu({ donnees = creerDonnees({ client: clientBase }), verifier = () => verifierAcces() } = {}) {
  let contenu;
  try {
    if ((await verifier()).etat !== 'connecte') throw Object.assign(new Error('acces'), { codeServeur: 'acces' });
    const rep = await donnees.apercuCourriel();
    if (!apercuValide(rep)) throw new Error('reponse_incomplete');
    contenu = contenuApercu(rep);
  } catch (e) {
    console.warn('Aperçu de l’e-mail hebdomadaire impossible', e?.codeServeur ?? e?.code ?? e?.message);
    contenu = h('p', { class: 'erreur', role: 'alert', dataset: { role: 'apercu-erreur' } }, messageApercu(e));
  }
  await dialogue({ titre: T.apercuTitre, classe: 'dialogue-formulaire dialogue-tresorerie', contenu, boutons: [{ libelle: T.fermer, valeur: true }] });
}

export function reglagesCourriel(page, { donnees = creerDonnees({ client: clientBase }), verifier = () => verifierAcces() } = {}) {
  ajouterFeuille();
  const etat = h('p', { class: 'aide', dataset: { role: 'courriel-etat' } }, T.lecture);
  const refusees = h('p', { class: 'aide', hidden: true, dataset: { role: 'courriel-refusees' } }, T.refusees);
  const bouton = h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'apercu-courriel' }, onclick: () => ouvrirApercu({ donnees, verifier }) }, icone('eye', { taille: 16 }), h('span', {}, T.apercu));
  page.append(h('section', { class: 'carte-section tresorerie-courriel', id: 'reglages-courriel-tresorerie', dataset: { role: 'courriel' } },
    h('h2', {}, icone('mail', { taille: 18 }), T.titre), h('p', { class: 'aide' }, T.aide), etat, refusees, h('div', { class: 'ligne-boutons' }, bouton)));
  (async () => {
    let rep = null;
    try { if ((await verifier()).etat === 'connecte') rep = await donnees.lireCourriel(); } catch (e) { console.warn('E-mail hebdomadaire : lecture impossible', e?.codeServeur ?? e?.code ?? e?.message); }
    const c = etatCourriel(rep);
    if (c.nonLue) { etat.replaceChildren(valeurManquante(T.illisible, T.titre)); return; }
    etat.replaceChildren(c.phrase, ...(c.bulle ? [' ', iconeInfo(c.bulle, T.titre)] : []));
    etat.dataset.etat = c.pret ? 'pret' : 'rien';
    refusees.hidden = !c.refusees;
  })();
}
