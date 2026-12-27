// Module « Prévisionnel » (PR 7) : l'EXPORT du module, en LOGIQUE PURE (aucun réseau, aucun écran). Entrée : ce que rend l'action `previsionnel_exporter` (centimes entiers) ; sortie : les fichiers CSV du zip
// (Excel français : « ; », UTF-8 avec BOM, virgule décimale). Les montants repassent en euros ici, au bord seulement. Aucun libellé écrit en dur sur le classeur : tout vient des données.
import { construireCsv } from '../achatscommun/csv.js';
import { creerZip } from '../../os/zip.js';
import { dateServeur } from './logique.js';

const euros = (c) => (Number.isInteger(c) ? c / 100 : null);
const t_ = (n) => (n === null || n === undefined ? '' : String(n));   // un entier qui n'est pas un montant (année, mois, compte) s'écrit tel quel : jamais « 2026,00 »
// La base écrit ses horodatages en temps universel (« 2026-12-12 10:11:12.123456+00 ») : le fichier donne l'heure de Paris, en « AAAA-MM-JJ HH:MM:SS ». Sans fuseau écrit, le texte reste tel quel.
const HEURE_PARIS = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
function dateHeure(iso) {
  if (!iso) return '';
  const texte = String(iso).trim().replace('T', ' ');
  if (/\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d(:?\d\d)?)$/.test(texte)) {
    const d = dateServeur(texte);
    if (!Number.isNaN(d.getTime())) return HEURE_PARIS.format(d);
  }
  return texte.replace(/(\.\d+)?(Z|[+-]\d\d(:?\d\d)?)?$/, '');
}
const GENRES = Object.freeze({ saisie: 'saisie à la main', correction: 'correction à la main', retour_valeur_lue: 'valeur lue remise', fichier_client: 'changement dans le fichier du client', retour_ancien: 'ancien chiffre remis', doublon_tranche: 'doublon tranché' });
const ORIGINES = Object.freeze({ document: 'document', main: 'à la main', fichier_client: 'fichier du client', vide: 'vide' });
const REPONSES = Object.freeze({ c_est_bon: 'C’est bon', revenir: 'Revenir à l’ancien' });

/** Nom du zip : « previsionnel-export-2026-12-12.zip » (la date vient de l'appelant, jamais de l'horloge ici). */
export const nomZipExport = (jour) => `previsionnel-export-${jour}.zip`;

/** Les fichiers CSV : valeurs par mois et ligne, toutes les corrections, les réponses du récapitulatif, les mois validés. Rend [{ nom, contenu }]. */
export function fichiersCsvExport(t) {
  const lignes = new Map((t.lignes ?? []).map((l) => [l.id, l]));
  const rubriques = new Map((t.rubriques ?? []).map((r) => [r.id, r]));
  const ligneDe = (id) => lignes.get(id) ?? {};
  const rubrique = (l) => rubriques.get(l.rubrique_id)?.titre ?? '';

  const valeurs = construireCsv(['Année', 'Mois', 'Rubrique', 'Ligne', 'Compte', 'Montant (€)', 'Origine', 'Valeur lue (€)', 'Nombre de changements'],
    (t.cases ?? []).map((c) => { const l = ligneDe(c.ligne_id); return [t_(c.annee), t_(c.mois), rubrique(l), l.libelle ?? '', l.compte ?? '', euros(c.montant), ORIGINES[c.origine] ?? c.origine ?? '', euros(c.valeur_lue), t_(c.nb_changements ?? 0)]; }));

  const corrections = construireCsv(['Quand', 'Qui', 'Année', 'Mois', 'Rubrique', 'Ligne', 'Avant (€)', 'Après (€)', 'Genre', 'Origine avant', 'Origine après', 'Par où'],
    (t.changements ?? []).map((c) => { const l = ligneDe(c.ligne_id); return [dateHeure(c.cree_le), c.cree_par ?? '', t_(l.annee), t_(c.mois), rubrique(l), l.libelle ?? '', euros(c.ancienne), euros(c.nouvelle), GENRES[c.genre] ?? c.genre, ORIGINES[c.origine_avant] ?? c.origine_avant ?? '', ORIGINES[c.origine] ?? c.origine ?? '', c.par_ou ?? '']; }));

  const changements = new Map((t.changements ?? []).map((c) => [c.id, c]));
  const reponses = construireCsv(['Quand', 'Qui', 'Réponse', 'Année', 'Mois', 'Ligne', 'Ancien chiffre (€)', 'Chiffre du fichier (€)'],
    (t.confirmations ?? []).map((k) => { const c = changements.get(k.changement_id) ?? {}; const l = ligneDe(c.ligne_id); return [dateHeure(k.cree_le), k.cree_par ?? '', REPONSES[k.reponse] ?? k.reponse, t_(l.annee), t_(c.mois), l.libelle ?? '', euros(c.ancienne), euros(c.nouvelle)]; }));

  const mois = construireCsv(['Année', 'Mois', 'État', 'Validé le', 'Validé par', 'Modifié après validation'],
    (t.mois ?? []).map((m) => [t_(m.annee), t_(m.mois), m.etat === 'valide' ? 'validé' : 'ouvert', dateHeure(m.valide_le), m.valide_par ?? '', m.modifie_apres_validation ? 'oui' : 'non']));

  return [{ nom: 'valeurs.csv', contenu: valeurs }, { nom: 'corrections.csv', contenu: corrections }, { nom: 'reponses-recapitulatif.csv', contenu: reponses }, { nom: 'mois.csv', contenu: mois }];
}

/** Y a-t-il quelque chose à exporter ? (aucun fichier déposé et aucune donnée = rien) */
export const exportVide = (t, fichier) => !fichier && !(t?.cases?.length || t?.changements?.length || t?.confirmations?.length || t?.mois?.length);

/** « UEsDB… » (base64) → octets. */
export const octetsDeBase64 = (contenu) => Uint8Array.from(atob(contenu), (c) => c.charCodeAt(0));

/** Dit quand le classeur n'a pas pu être lu (panne, pas « aucun fichier ») : le zip est alors incomplet. */
export const MESSAGE_SANS_EXCEL = 'Sauvegarde téléchargée sans le fichier Excel : il n’a pas pu être lu. Réessaie.';

/** Fabrique le zip : { nom, octets, message? } ou null s'il n'y a rien à exporter. `donnees` se remplace dans les tests. */
export async function fabriquerExport({ donnees, jour }) {
  const t = await donnees.exporter();
  let f = null;
  let echec = null;
  try { f = await donnees.telecharger(); } catch (e) { echec = e; }   // le fichier Excel ne se lit pas : le zip part quand même, avec les CSV seuls, et le dit
  const fichier = f?.contenu ? f : null;
  if (exportVide(t, fichier)) { if (echec) throw echec; return null; }
  const fichiers = fichiersCsvExport(t);
  if (fichier) fichiers.push({ nom: String(fichier.nom || 'previsionnel.xlsx').replace(/[\\/]/g, '_'), contenu: octetsDeBase64(fichier.contenu) });
  return { nom: nomZipExport(jour), octets: creerZip(fichiers), ...(echec ? { message: MESSAGE_SANS_EXCEL } : {}) };
}

