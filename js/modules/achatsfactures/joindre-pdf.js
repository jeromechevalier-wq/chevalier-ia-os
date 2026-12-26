// « Joindre le PDF » (migration 194) : à la place du lecteur, sur la fiche d'une facture saisie à la main qui n'a pas encore son PDF. Cadre en pointillés, bouton jaune, glisser-déposer
// SUR LE CADRE seulement. Contrôles du fichier, empreinte et base64 : ceux de « + Facture » (upload.js). La question (taille, empreinte) puis l'envoi (nom, contenu), par la porte.
import { h, icone, remplir } from '../../os/ui.js';
import { lien } from '../../os/router.js';
import { verifierFichierPdf, enBase64, FORMAT_REFUSE } from './upload.js';
import { ressemblePhoto, preparerPhoto, fichierDesPhotos, ordreNaturel } from './photos-factures.js';
import { adresseFacture } from './onglets-liens.js';

export const TEXTES_JOINDRE = Object.freeze({
  vide: 'Pas encore de PDF. Glisse ici le PDF ou la photo de la facture, ou',
  sansGeste: 'Pas encore de PDF.',
  bouton: 'Joindre un PDF ou une photo',
  envoi: 'Envoi en cours…',
  plusieurs: 'Un seul PDF, ou des photos de cette facture.',
  reseau: 'La connexion a coupé. Réessaie : il ne sera pas dupliqué.',
  pasInstalle: 'Joindre le PDF n’est pas encore installé dans la base de cette maison.',
  voir: 'Voir la facture',
});
/** Ces refus disent que le geste n'existe pas ici : la phrase seule, sans bouton. */
const SANS_BOUTON = new Set(['lecture_n8n', 'pdf_joint_pas_installe']);

const empreinte = async (f) => [...new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', await f.arrayBuffer()))].map((o) => o.toString(16).padStart(2, '0')).join('');

/**
 * Le cadre d'UNE facture, gardé d'un dessin à l'autre (le message et l'envoi en cours ne se perdent pas).
 * `actions()` = actions du métier ; `surJoint()` = la fiche à relire. `dessiner(peut)` : `peut` faux (lecteur, facture rejetée) = ni bouton ni dépôt.
 */
export function creerCadreJoindre({ factureId, actions, surJoint }) {
  let peut = false;
  let envoi = false;
  let message = '';
  let autre = null;       // la facture qui porte déjà ce PDF
  let ferme = false;      // le geste n'existe pas dans cette maison
  const choix = h('input', { type: 'file', accept: '.pdf,application/pdf,image/jpeg,image/png,.jpg,.jpeg,.png,.heic,.heif', multiple: true, hidden: true, dataset: { role: 'choix-pdf-joint' } });
  const element = h('div', { class: 'joindre-pdf', dataset: { role: 'joindre-pdf' } });
  const actif = () => peut && !ferme;

  function rendre() {
    element.toggleAttribute('data-actif', actif());
    element.toggleAttribute('data-envoi', envoi);
    if (!actif()) element.removeAttribute('data-survol');
    remplir(element,
      h('p', { class: 'joindre-pdf-phrase' }, ferme ? message : actif() ? TEXTES_JOINDRE.vide : TEXTES_JOINDRE.sansGeste),
      actif() ? h('button', { type: 'button', class: 'bouton bouton-principal', disabled: envoi, occupe: false, dataset: { action: 'joindre-pdf' }, onclick: () => choix.click() },
        icone('upload', { taille: 16 }), envoi ? TEXTES_JOINDRE.envoi : TEXTES_JOINDRE.bouton) : null,
      actif() && message ? h('p', { class: 'joindre-pdf-refus', role: 'alert', dataset: { role: 'refus-pdf-joint' } }, message, autre ? ' ' : null,
        autre ? h('a', { href: lien(adresseFacture(autre)), dataset: { action: 'voir-facture-du-pdf' } }, TEXTES_JOINDRE.voir) : null) : null,
      choix);
  }

  const dire = (texte, id = null) => { message = texte; autre = id; rendre(); };

  async function envoyer(fichiers) {
    if (!actif() || envoi || !fichiers.length) return;
    const photos = fichiers.every(ressemblePhoto);
    if (fichiers.length > 1 && !photos) { dire(TEXTES_JOINDRE.plusieurs); return; }
    let f = fichiers[0];
    envoi = true; dire('');
    try {
      if (photos) {
        // Une fiche = une facture : plusieurs photos sont ses pages, dans l'ordre des noms.
        const pretes = [];
        for (const p of [...fichiers].sort((a, b) => ordreNaturel(a.name, b.name))) pretes.push(await preparerPhoto(p));
        f = await fichierDesPhotos(pretes);
      } else if (!/\.pdf$/i.test(f.name) && f.type !== 'application/pdf') { dire(FORMAT_REFUSE); return; }
      const refus = await verifierFichierPdf(f);
      if (refus) { dire(refus); return; }
      const a = actions();
      const question = await a.joindrePdfFacture?.({ facture_id: factureId, taille: f.size, empreinte: await empreinte(f) });
      let reponse = question ?? null;
      if (question && !question.facture_id) reponse = await a.joindrePdfFacture({ facture_id: factureId, nom: f.name, contenu: await enBase64(f) });
      if (!reponse) { ferme = true; dire(TEXTES_JOINDRE.pasInstalle); return; }
      await surJoint();
    } catch (e) {
      if (SANS_BOUTON.has(e?.code)) ferme = true;
      const id = e?.code === 'pdf_deja_connu' && typeof e?.detail === 'string' ? e.detail : null;
      dire(e?.code === 'reseau' ? TEXTES_JOINDRE.reseau : e?.message || TEXTES_JOINDRE.reseau, id);
    } finally { envoi = false; rendre(); }
  }

  choix.addEventListener('change', () => { const fichiers = [...(choix.files ?? [])]; choix.value = ''; void envoyer(fichiers); });
  const porteUnFichier = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files');
  element.addEventListener('dragover', (e) => { if (!porteUnFichier(e)) return; e.preventDefault(); if (actif() && !envoi) element.toggleAttribute('data-survol', true); });
  element.addEventListener('dragleave', (e) => { if (!element.contains(e.relatedTarget)) element.removeAttribute('data-survol'); });
  element.addEventListener('drop', (e) => { if (!porteUnFichier(e)) return; e.preventDefault(); element.removeAttribute('data-survol'); void envoyer([...e.dataTransfer.files]); });

  return { element, factureId, dessiner: (autorise) => { peut = autorise === true; rendre(); return element; } };
}
