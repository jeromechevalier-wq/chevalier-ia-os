// Module « Visites » : le HTML du compte rendu en PDF (dessin 6 de la spec). Module PUR : aucun réseau, aucun fichier ; TOUT texte reçu est échappé.
// Les couleurs sont celles du document imprimé (comme le devis), pas de l'interface. Ni audio, ni localisation, ni texte d'origine, ni élément retiré (la base ne les rend pas).

export const PHOTOS_PAR_RANG = 3;
const INTERDITS_NOM = /[\\/:*?"<>|\u0000-\u001f\u007f]/g;
const CLIENT_MAX_NOM = 80;

export const echapper = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const lignesDe = (v) => echapper(v).replace(/\r\n|\r|\n/g, '<br>');
export const dateFr = (j) => (/^\d{4}-\d{2}-\d{2}/.test(j ?? '') ? `${j.slice(8, 10)}/${j.slice(5, 7)}/${j.slice(0, 4)}` : '');

/** « AAAA-MM-JJ Compte rendu de visite N - <client>.pdf » ; les caractères interdits dans un nom de fichier sont retirés. */
export function nomFichierCompteRendu({ jour, numero, client_nom: client }) {
  const nom = String(client ?? '').replace(INTERDITS_NOM, ' ').replace(/\s+/g, ' ').trim().slice(0, CLIENT_MAX_NOM).replace(/[ .]+$/, '');
  return `${String(jour ?? '').slice(0, 10)} Compte rendu de visite ${numero}${nom ? ` - ${nom}` : ''}.pdf`;
}

/** Les blocs, dans l'ordre d'envoi (la même règle que l'écran, js/modules/visites/logique.js : un test le vérifie). */
export function blocsDuCompteRendu(elements = []) {
  const blocs = [];
  let photos = [];
  for (const e of elements) {
    if (e.genre === 'photo') photos.push(e);
    else if (e.genre === 'texte') { blocs.push({ photos, texte: e }); photos = []; }
  }
  if (photos.length) blocs.push({ photos, texte: null });
  return blocs;
}

/** Pied de page de Chromium : le nom du fichier à gauche, « Page n sur N » à droite. */
export const piedDuCompteRendu = (nom) => '<div style="font-size:8px;font-family:Arial,Helvetica,sans-serif;color:#666;width:100%;margin:0 16mm;padding-top:2mm;border-top:0.2mm solid #ddd;display:flex;justify-content:space-between">'
  + `<span>${echapper(nom)}</span><span>Page <span class="pageNumber"></span> sur <span class="totalPages"></span></span></div>`;

const STYLE = `
* { box-sizing: border-box; }
html { font-family: Helvetica, Arial, sans-serif; font-size: 10pt; color: #1b1b1b; }
body { margin: 0; padding: 0 6mm; }
.serif, h1, .emetteur .nom, .client .nom, .numero-bloc { font-family: Georgia, 'Times New Roman', Times, serif; }
.court { text-align: right; font-size: 8.5pt; color: #666; }
.haut { display: flex; justify-content: space-between; align-items: flex-start; gap: 10mm; margin: 4mm 0 9mm; }
.logo { display: block; width: 26mm; height: 26mm; object-fit: contain; object-position: left top; }
h1 { margin: 0 0 0 auto; text-align: right; font-size: 27pt; font-weight: normal; letter-spacing: 1.4mm; line-height: 1.15; text-transform: uppercase; color: #2a8fdb; }
.parties { display: flex; justify-content: space-between; gap: 8mm; margin-bottom: 9mm; }
.emetteur { flex: 1; min-width: 0; color: #444; font-size: 9pt; line-height: 1.5; }
.emetteur .nom { font-size: 13pt; font-weight: bold; color: #1b1b1b; }
.client { width: 90mm; background: #eef3f8; border-radius: 1.5mm; padding: 4mm 5mm; line-height: 1.45; overflow-wrap: anywhere; }
.client .etiquette { font-size: 7.5pt; font-weight: bold; letter-spacing: 0.4mm; text-transform: uppercase; color: #2a8fdb; }
.client .nom { font-size: 13pt; font-weight: bold; }
.infos { display: grid; grid-template-columns: 1fr 1fr; gap: 2mm 8mm; margin-bottom: 8mm; overflow-wrap: anywhere; }
.bloc { break-inside: avoid; margin-bottom: 8mm; }
.numero-bloc { font-size: 11pt; font-weight: bold; color: #14284b; border-bottom: 0.6mm solid #2a8fdb; padding-bottom: 2mm; margin-bottom: 3mm; break-after: avoid; }
.rang { display: flex; gap: 4mm; margin-bottom: 4mm; break-inside: avoid; }
.rang img { width: calc((100% - 8mm) / 3); aspect-ratio: 4 / 3; object-fit: contain; background: #f1f1f1; border-radius: 1mm; }
.texte { line-height: 1.5; overflow-wrap: anywhere; }
.vide { color: #666; }
`;

const paragraphe = (v) => (v ? `<div>${echapper(v)}</div>` : '');

/**
 * `visite` : ligne de v_visites ; `elements` : ceux de `lire_pour_pdf` ; `images` : Map element_id -> « data:image/… » ; `client` : { adresse, code_postal, ville } ou null ;
 * `emetteur` : { nom, adresse: [lignes], logo } (ce qui manque n'est pas écrit) ; `faitePar` : le nom à écrire.
 */
export function compteRenduHtml({ visite, elements = [], images = new Map(), client = null, emetteur = {}, faitePar = '' }) {
  const court = `Compte rendu de visite · ${visite.client_nom} · n° ${visite.numero}`;
  const villeClient = [client?.code_postal, client?.ville].filter(Boolean).join(' ');
  const info = (libelle, valeur) => (valeur ? `<div>${libelle} : ${echapper(valeur)}</div>` : '<div></div>');
  const blocs = blocsDuCompteRendu(elements).map((b, i) => {
    const rangs = [];
    for (let n = 0; n < b.photos.length; n += PHOTOS_PAR_RANG) {
      rangs.push(`<div class="rang">${b.photos.slice(n, n + PHOTOS_PAR_RANG).map((p) => `<img src="${echapper(images.get(p.element_id))}" alt="">`).join('')}</div>`);
    }
    return `<section class="bloc"><div class="numero-bloc">${i + 1}</div>${rangs.join('')}${b.texte ? `<div class="texte">${lignesDe(b.texte.texte)}</div>` : ''}</section>`;
  }).join('');
  return '<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8">'
    + `<title>${echapper(court)}</title><style>${STYLE}</style></head><body>`
    + `<div class="court">${echapper(court)}</div>`
    + `<div class="haut">${emetteur.logo ? `<img class="logo" src="${echapper(emetteur.logo)}" alt="">` : ''}<h1>Compte rendu<br>de visite</h1></div>`
    + '<div class="parties">'
    + `<div class="emetteur">${emetteur.nom ? `<div class="nom">${echapper(emetteur.nom)}</div>` : ''}${(emetteur.adresse ?? []).map(paragraphe).join('')}</div>`
    + `<div class="client"><div class="etiquette">Client</div><div class="nom">${echapper(visite.client_nom)}</div>${paragraphe(client?.adresse)}${paragraphe(villeClient)}</div>`
    + '</div>'
    + `<div class="infos">${info('Visite n°', String(visite.numero))}${info('Date', dateFr(visite.jour))}${info('Adresse de la visite', visite.adresse)}${info('Faite par', faitePar)}</div>`
    + blocs
    + '</body></html>';
}
