// Écran « Prévisionnel » (PR 8) : la fenêtre « Documents d'octobre 2026 (15) » (dessin B8) et la confirmation « Retirer … ? » (dessin B9).
// Tout ce qui est écrit passe par les actions de la porte (retirer, garder celui-ci) ; la fenêtre ne calcule rien : elle dessine ce que le serveur rend (état de chaque document, doublons, mois réel d'une balance).
// Le nom d'un fichier du client n'est JAMAIS posé comme du HTML : seulement comme du texte (h() pose des nœuds de texte).
import { h, icone, dialogue, toast, confirmer } from '../../os/ui.js';
import {
  TEXTES, attendus, casesDuDocument, classerDocuments, deMois, etatLecture, genreDe, jourMois, messageGeste, montantEuros, nomMois, phraseRetrait, titreMois, titreMoisValide,
} from './logique.js';

const NB_VISIBLES = 6;

/** « Retirer « Bulletin Salarié 3.pdf » ? » : les cases qui redeviennent « à saisir », et le fichier gardé de côté. Rend true si la personne confirme. */
export async function confirmerRetrait(doc, rep) {
  const r = await dialogue({
    titre: `Retirer « ${doc.nom} » ?`,
    classe: 'previsionnel-dialogue-retrait',
    contenu: h('div', { class: 'pile', dataset: { role: 'retrait' } }, h('p', {}, phraseRetrait(doc, casesDuDocument(rep, doc.id).length)), h('p', { class: 'aide' }, TEXTES.fichierGardeDeCote)),
    boutons: [{ libelle: 'Annuler', valeur: false }, { libelle: TEXTES.retirer, valeur: true, style: 'principal' }],
  });
  return r === true;
}

/** Appelle un geste du serveur ; s'il répond « mois validé » (confirmation_requise), nomme le ou les mois et ne renvoie avec `confirme` qu'après un « Modifier quand même ». Rend la réponse, ou null si la personne renonce. */
export async function avecConfirmationMoisValide(annee, appel) {
  const r = await appel(false);
  if (r?.confirmation_requise !== true) return r;
  const mois = r.mois ?? [];
  const titre = mois.length === 1 ? titreMoisValide(annee, mois[0]) : `${mois.map((m) => titreMois(annee, m)).join(' et ')} sont déjà validés`;
  if (!(await confirmer(titre, TEXTES.documentMoisValide, { libelleOk: TEXTES.modifierQuandMeme }))) return null;
  return appel(true);
}

/** « 2 400 € de charges · 7 900 € de produits » (une balance lue en doublon, Excel ou PDF) ; vide si elle n'a pas été lue. */
const resumeDoublon = (d) => (d.resume ? ` · ${montantEuros(d.resume.charges)} de charges · ${montantEuros(d.resume.produits)} de produits` : '');

/**
 * Ouvre la fenêtre des documents du mois.
 * `rep` : l'état du mois. `relire()` : relit l'état (rend la nouvelle réponse, que l'écran garde). `donnees` : les actions. `ouvrirDocument(doc)` : montre le document dans le panneau (la fenêtre se ferme).
 * `assurerOuvert()` : sur un mois validé, demande « Rouvrir le mois » (rend faux si la personne renonce). `ajouter()` : ouvre la fenêtre d'ajout (rend vrai si des documents ont été envoyés). Rend une promesse résolue à la fermeture.
 */
export function ouvrirDocuments({ rep: initiale, relire, donnees, ouvrirDocument, ajouter, assurerOuvert = async () => true }) {
  let rep = initiale;
  let occupe = false;
  let fermerFenetre = () => {};
  const corps = h('div', { class: 'pile previsionnel-documents', dataset: { role: 'documents' } });
  const compteur = h('span', { dataset: { role: 'documents-compte' } });
  const titre = h('span', {}, `Documents ${deMois(rep.mois)} ${rep.annee} `, compteur);

  async function actualiser() {
    try { rep = await relire(); } catch (e) { toast(messageGeste(e), { type: 'erreur' }); }
    dessiner();
  }
  async function faire(action, apres = null) {
    if (occupe) return;
    occupe = true; dessiner();
    try { const r = await action(); if (apres) apres(r); } catch (e) { toast(messageGeste(e), { type: 'erreur' }); }
    occupe = false;
    await actualiser();
  }
  async function retirer(d) {
    if (occupe) return;
    if (!(await confirmerRetrait(d, rep))) return;
    if (!(await assurerOuvert())) return;
    rep = await relire();
    await faire(() => avecConfirmationMoisValide(rep.annee, (confirme) => donnees.retirerDocument({ documentId: d.id, confirme })));
  }
  const croix = (d) => h('button', { type: 'button', class: 'bouton-icone', title: TEXTES.retirerCroix, 'aria-label': `${TEXTES.retirerCroix} : ${d.nom}`, disabled: occupe, dataset: { action: 'retirer-document', document: d.id }, onclick: () => retirer(d) }, icone('x', { taille: 16 }));
  const nomDocument = (d) => h('button', { type: 'button', class: 'previsionnel-document-nom', title: `Voir ${d.nom}`, dataset: { action: 'ouvrir-document', document: d.id }, onclick: () => { ouvrirDocument(d); fermerFenetre(); } }, icone('file-text', { taille: 16 }), h('span', {}, d.nom));
  const rangee = (d, ...milieu) => h('div', { class: 'previsionnel-document', dataset: { document: d.id, etat: d.etat, genre: d.genre } }, nomDocument(d), h('span', { class: 'previsionnel-document-droite' }, ...milieu, croix(d)));

  // Le mois réel d'une balance « autre mois » se lit à la demande (jamais à chaque lecture de l'état) ; en attendant, « d'un autre mois ».
  const moisReels = new Map();
  const demandes = new Set();
  function chargerMoisReels(docs) {
    for (const d of docs) {
      if (d.etat !== 'autre_mois' || d.genre !== 'balance' || moisReels.has(d.id) || demandes.has(d.id)) continue;
      demandes.add(d.id);
      Promise.resolve(donnees.lireMoisDocument({ documentId: d.id })).then((r) => { if (r?.mois_reel?.mois) { moisReels.set(d.id, r.mois_reel.mois); dessiner(); } }, () => {});
    }
  }

  function dessiner() {
    const { utilises, doublons, autresMois } = classerDocuments(rep);
    const total = utilises.length + autresMois.length + doublons.reduce((n, g) => n + g.documents.length, 0);
    compteur.textContent = `(${total})`;
    const blocs = [];
    for (const g of doublons) {
      const quoi = `deux ${genreDe({ genre: g.genre }).pluriel} de ${nomMois(g.mois)}`;
      blocs.push(h('section', { class: 'previsionnel-document-cadre', dataset: { role: 'doublon', genre: g.genre } },
        h('p', { class: 'previsionnel-document-alerte' }, icone('triangle-alert', { taille: 14 }), ` Doublon : ${quoi}. Lequel garder ?`),
        ...g.documents.map((d) => h('div', { class: 'previsionnel-document', dataset: { document: d.id, etat: d.etat } },
          nomDocument(d), h('span', { class: 'aide previsionnel-document-detail' }, `reçu le ${jourMois(d.depose_le)}${resumeDoublon(d)}`),
          h('span', { class: 'previsionnel-document-droite' },
            h('button', { type: 'button', class: 'bouton bouton-petit bouton-secondaire', disabled: occupe, 'aria-label': `${TEXTES.garderCelui} : ${d.nom}, reçu le ${jourMois(d.depose_le)}`, dataset: { action: 'garder-celui-ci', document: d.id }, onclick: async () => { if (!(await assurerOuvert())) return; rep = await relire(); await faire(() => avecConfirmationMoisValide(rep.annee, (confirme) => donnees.choisirDoublon({ documentId: d.id, confirme }))); } }, TEXTES.garderCelui),
            croix(d))))));
    }
    if (autresMois.length) {
      blocs.push(h('section', { class: 'previsionnel-document-cadre', dataset: { role: 'autre-mois' } },
        ...autresMois.map((d) => [
          h('p', { class: 'previsionnel-document-alerte' }, icone('triangle-alert', { taille: 14 }), d.etat === 'ecarte_doublon' ? ` ${TEXTES.dejaDeposeAilleurs}` : ` Mauvais mois : ce document est ${moisReels.get(d.id) ? `de ${nomMois(moisReels.get(d.id))}` : 'd’un autre mois'}. Il n’est pas utilisé.`),
          rangee(d, h('span', { class: 'aide' }, TEXTES.pasUtilise))]).flat()));
      chargerMoisReels(autresMois);
    }
    const visibles = utilises.slice(0, NB_VISIBLES), reste = utilises.slice(NB_VISIBLES);
    if (utilises.length) {
      blocs.push(h('section', { dataset: { role: 'utilises' } },
        h('h3', { class: 'previsionnel-documents-titre' }, TEXTES.utilisesPour(nomMois(rep.mois))),
        ...visibles.map((d) => rangee(d, h('span', { class: 'aide previsionnel-document-etat', dataset: { role: 'etat-lecture' } }, etatLecture(d)))),
        reste.length ? h('details', { class: 'previsionnel-documents-plus', dataset: { role: 'autres-documents' } }, h('summary', {}, `${reste.length} ${reste.length > 1 ? 'autres documents' : 'autre document'}`),
          ...reste.map((d) => rangee(d, h('span', { class: 'aide previsionnel-document-etat', dataset: { role: 'etat-lecture' } }, etatLecture(d))))) : null));
    } else if (!doublons.length && !autresMois.length) blocs.push(h('p', { class: 'aide', dataset: { etat: 'vide' } }, TEXTES.aucunDocument));
    const manque = attendus(rep).filter((a) => !a.present);
    if (manque.length) blocs.push(h('p', { class: 'previsionnel-document-manque', dataset: { role: 'manque' } }, icone('triangle-alert', { taille: 14 }), ` Il manque : ${manque.map((a) => a.libelle.replace(/^./, (c) => c.toLowerCase())).join(', ')}.`));
    blocs.push(h('button', { type: 'button', class: 'bouton bouton-secondaire previsionnel-documents-ajouter', disabled: occupe, dataset: { action: 'ajouter-documents' },
      onclick: async () => { if (occupe || !(await assurerOuvert())) return; rep = await relire(); if (await ajouter()) await actualiser(); } }, icone('plus', { taille: 16 }), TEXTES.ajouterDocuments));
    corps.replaceChildren(...blocs);
  }

  dessiner();
  return dialogue({
    titre,
    classe: 'dialogue-formulaire previsionnel-dialogue-documents',
    contenu: corps,
    boutons: [{ libelle: TEXTES.fermerFenetre, valeur: true, style: 'principal' }],
    auMontage: ({ fermer }) => { fermerFenetre = () => fermer(true); },
  });
}
