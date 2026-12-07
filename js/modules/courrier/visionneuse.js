// La pièce jointe affichée SOUS les deux cadres de l'écran de tri, sur toute la largeur, dès l'arrivée. C'est toujours la pièce du cadre de décision.
// PDF : le même lecteur que la page Examiner d'une facture (achatsfactures/pdf-lecteur.js : pages dessinées en images, zoom, « Ouvrir le PDF dans un nouvel onglet »).
// Image : une balise <img> sur le lien signé. Tout autre type (tableur, XML, SVG, HTML…) n'est JAMAIS lu ni interprété ici : un message court et l'ouverture habituelle.
import { h, icone, remplir } from '../../os/ui.js';
import { creerZonePdf } from '../achatsfactures/pdf-lecteur.js';
import { TEXTES, apercuPiece, mentionPiece } from './logique.js';
import { ouvrirPiece } from './lecteur.js';

/** Les styles du lecteur de PDF vivent dans la feuille de Factures : elle est ajoutée au premier PDF montré (toutes ses classes sont propres à Factures et au lecteur). */
function feuillePdf() {
  if (document.querySelector('link[data-courrier="pdf"]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = new URL('../../../css/achatsfactures.css', import.meta.url).href;
  l.dataset.courrier = 'pdf';
  document.head.append(l);
}

/**
 * `piece` : la pièce ouverte ; `pieces` : toutes (pour « pièce 2 sur 2 ») ; `ouvrirLien(fichierPath)` : le lien signé.
 * Rend { element, arreter }, ou null quand l'e-mail n'a pas de pièce à montrer (jamais de cadre vide).
 */
export function zonePiece({ piece, pieces = [], ouvrirLien }) {
  const apercu = apercuPiece(piece.ligne);
  if (!apercu) return null;
  const mention = mentionPiece(piece, pieces);
  const corps = h('div', { class: `courrier-apercu-corps courrier-apercu-${apercu.genre}` });
  const element = h('section', { class: 'carte-section courrier-apercu', dataset: { role: 'apercu-piece', genre: apercu.genre } },
    h('h2', { class: 'courrier-apercu-titre', dataset: { role: 'apercu-titre' } },
      piece.nomFichier ?? TEXTES.pieceJointe, mention ? h('span', { class: 'courrier-mention-piece' }, ` ${mention}`) : null),
    corps);
  let vivant = true;
  let arretPdf = null;

  const boutonOuvrir = (libelle) => h('button', { type: 'button', class: 'bouton bouton-petit bouton-secondaire', dataset: { action: 'ouvrir-piece' }, onclick: () => ouvrirPiece(piece, ouvrirLien) },
    icone('external-link', { taille: 16 }), libelle);
  const message = (texte, ...actions) => h('div', { class: 'courrier-apercu-note', dataset: { role: 'apercu-message' } }, h('p', {}, texte), actions.length ? h('div', { class: 'courrier-apercu-actions' }, actions) : null);

  async function montrerImage() {
    remplir(corps, h('p', { class: 'aide', role: 'status' }, TEXTES.apercuChargement));
    const echec = () => {
      if (!vivant) return;
      remplir(corps, message(TEXTES.apercuImageIllisible,
        h('button', { type: 'button', class: 'bouton bouton-petit bouton-secondaire', dataset: { action: 'reessayer-image' }, onclick: () => montrerImage() }, icone('refresh-cw', { taille: 16 }), TEXTES.reessayer),
        boutonOuvrir(TEXTES.ouvrirImage)));
    };
    let adresse;
    try { adresse = await ouvrirLien(piece.ligne.fichier_path); } catch { echec(); return; }
    if (!vivant) return;
    const image = h('img', { class: 'courrier-apercu-photo', alt: piece.nomFichier ?? TEXTES.pieceJointe, referrerPolicy: 'no-referrer', onerror: echec });
    image.src = adresse;
    remplir(corps, boutonOuvrir(TEXTES.ouvrirImage), image);
  }

  if (apercu.genre === 'pdf') {
    feuillePdf();
    const zone = creerZonePdf({ chemin: piece.ligne.fichier_path, lienPdf: async (c) => ouvrirLien(c), nom: { zone: 'Pièce jointe en PDF', page: 'de la pièce jointe' } });
    arretPdf = zone.arreter;
    corps.append(zone.element);
    // Feuille agrandie : les flèches ← → la font défiler et ne changent pas de pièce.
    corps.addEventListener('keydown', (e) => {
      const feuille = e.target.closest?.('.pdf-defilement');
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && feuille && feuille.querySelector('.pdf-pages')?.offsetWidth > feuille.clientWidth) e.stopPropagation(); // à 100 %, la page tient dans la largeur : les flèches changent de pièce
    });
  } else if (apercu.genre === 'image') {
    void montrerImage();
  } else {
    remplir(corps, message(apercu.texte, ...(apercu.libelleOuvrir ? [boutonOuvrir(apercu.libelleOuvrir)] : [])));
  }
  return { element, arreter() { vivant = false; arretPdf?.(); } };
}
