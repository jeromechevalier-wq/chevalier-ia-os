// Code partagé des modules Achats (Négociations, 22/12/2026) : la liste « Factures à joindre », sous le message à envoyer au fournisseur. LOGIQUE PURE : aucun réseau, aucun écran.
// Ce fichier ne connaît ni le message ni la façon dont ses factures sont trouvées : il range des { factureId, numero, date } et les met en mots.
import { formater } from './formats-prix.js';
import { numeroFacture } from './contestations.js';

export const TEXTES_FACTURES_CITEES = Object.freeze({
  titre: 'Factures à joindre',
  telecharger: '↓ télécharger',
  sansFichier: 'Pas de fichier pour cette facture',
  illisible: 'Pas disponible pour l’instant : les fichiers des factures n’ont pas pu être lus.',
  recherche: 'Recherche du fichier…',
  echec: 'Le fichier n’a pas pu être téléchargé.',
  echecOuverture: 'Le fichier n’a pas pu être ouvert.',
  reessayer: 'Réessayer',
});

const texte = (v) => (v === null || v === undefined || String(v).trim() === '' ? null : String(v).trim());
const jour = (v) => { const j = v instanceof Date ? v.toISOString() : String(v ?? ''); return /^\d{4}-\d{2}-\d{2}/.test(j) ? j.slice(0, 10) : null; };

/**
 * Les factures à montrer, sans doublon (même `factureId` = une seule ligne), par date puis par numéro ; une facture sans date est à la fin. Une facture sans identifiant (non retrouvée) reste :
 * une ligne par numéro et date. `sources` : [{ factureId, numero, date }] (les vides sont ignorés). Rend [{ factureId (texte ou null), numero, date (AAAA-MM-JJ ou null) }].
 */
export function facturesCitees(sources) {
  const vues = new Map();
  for (const s of sources ?? []) {
    if (!s) continue;
    const f = { factureId: texte(s.factureId), numero: texte(s.numero), date: jour(s.date) };
    if (!f.factureId && !f.numero) continue;
    const cle = f.factureId ? `id:${f.factureId}` : `sans:${f.numero}|${f.date ?? ''}`;
    const deja = vues.get(cle);
    if (!deja) vues.set(cle, f);
    else vues.set(cle, { ...deja, numero: deja.numero ?? f.numero, date: deja.date ?? f.date });
  }
  return [...vues.values()].sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999') || (a.numero ?? '').localeCompare(b.numero ?? '', 'fr', { numeric: true }));
}

/** « FA-2026-0488 du 20/04/26 » ; sans date : le numéro seul. */
export const libelleFacture = ({ numero, date }) => `${numeroFacture(numero)}${date ? ` du ${formater(date, 'date').replace(/\d\d(\d\d)$/, '$1')}` : ''}`;

const EXTENSIONS = new Set(['pdf', 'jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'heif', 'tif', 'tiff', 'bmp', 'xml']);
const EXTENSION_DU_TYPE = Object.freeze({ 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'image/heic': 'heic', 'image/heif': 'heif', 'image/tiff': 'tif', 'image/bmp': 'bmp',
  'application/xml': 'xml', 'text/xml': 'xml' });
/** L'extension du fichier rangé : celle de son chemin (liste fermée), sinon celle de son type, sinon « pdf ». */
function extensionDe(chemin, type) {
  const e = /\.([a-z0-9]+)$/i.exec(String(chemin ?? '').trim())?.[1].toLowerCase();
  return EXTENSIONS.has(e) ? e : (EXTENSION_DU_TYPE[String(type ?? '').split(';')[0].trim().toLowerCase()] ?? 'pdf');
}

/**
 * Le nom du fichier enregistré : « 2026-04-20-FA-2026-0488.pdf » (barres obliques, espaces et caractères interdits dans un nom de fichier : « - »). Sans date : le numéro seul.
 * `fichier` : { chemin, type } du fichier rangé ; une facture rangée en image garde son extension.
 */
export function nomFichier({ numero, date }, { chemin = null, type = null } = {}) {
  const propre = numeroFacture(numero).replace(/[\s\u0000-\u001f\u007f/\\:*?"<>|]+/g, '-').replace(/-{2,}/g, '-').replace(/^[-.]+|[-.]+$/g, '') || 'sans-numero';
  const j = jour(date);
  return `${j ? `${j}-` : ''}${propre}.${extensionDe(chemin, type)}`;
}
