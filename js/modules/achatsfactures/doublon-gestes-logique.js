// A21 (22/12/2026, dessin v3 validé par le propriétaire) : « Comparer les deux factures » et les deux gestes de décision dans l'alerte « Une facture de ce fournisseur porte déjà ce numéro ».
// LOGIQUE PURE, sans écran (testée par node, tests/achatsfactures-doublon-gestes.test.js) : les mots, l'état des boutons, les corps envoyés aux portes qui existent déjà
// (`rejeter_facture` de 113), les adresses des deux onglets et la petite mémoire « ouvertes par Comparer ».
// Aucune règle métier neuve : qui compte, quel état, le motif « Doublon », l'original et l'annulation sont ceux des portes ; l'écran appelle la porte puis relit.
// Pas de bouton d'acquittement ici (décision du propriétaire du 22/12/2026) : il attend l'écran « Acquitter 2 », qui saura lire les acquittements.
import { euros, dateFr } from './logique.js';
import { corpsRejet } from './rejet-logique.js';
import { posteDeLigne } from './onglets-liens.js';

export const TEXTES_DOUBLON = Object.freeze({
  comparer: 'Comparer les deux factures',
  garder: 'Garder celle-ci',
  rejeter: 'Rejeter celle-ci',
  autreDisparue: 'L’autre facture n’existe plus.',
  autreRejetee: 'L’autre facture est déjà rejetée.',
  dejaRejetee: 'Déjà rejetée',
  lectureImpossible: 'L’autre facture n’a pas pu être lue. Réessaie.',
  titreGarder: 'Garder celle-ci',
  titreRejeter: 'Rejeter celle-ci',
  okGarder: 'Oui, garder celle-ci',
  okRejeter: 'Oui, rejeter celle-ci',
  annulable: 'Tu pourras annuler le rejet.',
  lecteur: 'Compte en lecture seule : ce geste n’est pas permis.',
  erreurGeste: 'Le geste n’a pas pu être enregistré. Réessaie.',
});

/** Les bulles « – ⓘ » d'une donnée manquante (règle du 02/12/2026). */
export const BULLES_DOUBLON = Object.freeze({
  numero: 'Numéro non lu sur cette facture',
  date: 'Date non lue sur cette facture',
  montant: 'Montant non lu sur cette facture',
});

const texte = (v) => (typeof v === 'string' ? v.trim() : typeof v === 'number' && Number.isFinite(v) ? String(v) : '');
const nombre = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

/**
 * Le résumé d'une facture pour la confirmation : trois morceaux dans l'ordre « N° … du … , … HT ». Chaque morceau rend sa valeur affichée, ou null avec sa bulle
 * (l'écran met alors « – ⓘ »). Jamais de case vide.
 */
export function resumeFacture(f) {
  const numero = texte(f?.numero) || null;
  const d = f?.date_facture ? dateFr(f.date_facture) : null;
  const date = d && d !== '—' ? d : null;
  const ht = nombre(f?.montant_ht);
  const montant = ht !== null && Number.isFinite(ht) ? `${euros(ht)} HT` : null;
  return Object.freeze([
    Object.freeze({ cle: 'numero', avant: 'N° ', valeur: numero, bulle: BULLES_DOUBLON.numero, nom: 'N°' }),
    Object.freeze({ cle: 'date', avant: ' du ', valeur: date, bulle: BULLES_DOUBLON.date, nom: 'Date' }),
    Object.freeze({ cle: 'montant', avant: ', ', valeur: montant, bulle: BULLES_DOUBLON.montant, nom: 'Total HT' }),
  ]);
}

/** Ce qu'on sait de l'autre facture : 'inconnue' (pas encore lue : on ne la lit qu'au clic), 'disparue' (lue : introuvable), 'rejetee', ou 'ok'. */
export function etatAutre(lue) {
  if (lue === undefined) return 'inconnue';
  if (lue === null) return 'disparue';
  return lue.statut === 'refusee' ? 'rejetee' : 'ok';
}

/**
 * Pourquoi chaque bouton est grisé (texte de son ⓘ), ou null quand il est actif. `statutCelleCi` : le statut de la facture affichée ; `autre` : `etatAutre(...)` ;
 * `lecteur` : compte en lecture seule (relecture Fable de la PR 1343) : les deux gestes d'écriture sont grisés, « Comparer » reste (il ne fait que lire).
 * Le reste (facture déjà traitée, panne) : c'est la porte qui refuse, la phrase est dite dans l'alerte (comme les autres boutons de la fiche).
 */
export function boutonsGrises({ statutCelleCi = null, autre = 'inconnue', lecteur = false, textes = TEXTES_DOUBLON } = {}) {
  const raisonAutre = autre === 'disparue' ? textes.autreDisparue : autre === 'rejetee' ? textes.autreRejetee : null;
  const ecriture = (raison) => (lecteur ? textes.lecteur : raison);
  return Object.freeze({
    comparer: raisonAutre,
    garder: ecriture(raisonAutre),
    rejeter: ecriture(statutCelleCi === 'refusee' ? textes.dejaRejetee : null),
  });
}

export const corpsRejeterCelleCi = (f, autreId) => corpsRejet({ f, code: 'doublon', phrase: null, autreId });
/** « Garder celle-ci » : c'est L'AUTRE facture qui part comme doublon, l'original est celle-ci (aucune porte neuve). `autre` : l'autre facture lue au clic (son statut vu). */
export const corpsGarder = (autre, celleCiId) => corpsRejet({ f: autre, code: 'doublon', phrase: null, autreId: celleCiId });

/**
 * Les adresses des deux sous-onglets ouverts par « Comparer », dans l'onglet du fournisseur de la facture affichée (fiche, sinon nom lu) : { autre, celleCi } ; null si la facture
 * n'a pas d'identifiant. L'autre facture est rangée dans CE même onglet pour être voisine, même si son nom de fournisseur diffère (soupçon « même numéro et même total » sans SIREN). On ouvre l'autre d'abord, puis celle-ci : la facture regardée reste l'onglet actif.
 */
export function adressesComparer(f, autreId) {
  if (!f || autreId === null || autreId === undefined || String(autreId) === '' || String(autreId) === String(f.id)) return null;
  const celleCi = posteDeLigne(f, { fichesLues: true });
  const autre = posteDeLigne({ ...f, id: autreId }, { fichesLues: true });
  return celleCi && autre ? { autre: autre.adresse, celleCi: celleCi.adresse } : null;
}

// Les factures ouvertes par « Comparer » : leur alerte et leurs lignes de contrôle restent texte + lien, AUCUN bouton (dessin v3, page 3 ; décision du 22/12).
// Une facture rouverte depuis la liste (ouverture normale) sort de cette mémoire ; l'arrêt du module la vide. Rien n'est lu ni écrit nulle part.
let ouvertesParComparer = new Set();
export function noterComparaison(ids) { ouvertesParComparer = new Set([...ouvertesParComparer, ...ids.filter((x) => x !== null && x !== undefined).map(String)]); }
export const ouverteParComparer = (id) => ouvertesParComparer.has(String(id));
export function oublierComparaison(id) { if (ouvertesParComparer.has(String(id))) ouvertesParComparer = new Set([...ouvertesParComparer].filter((x) => x !== String(id))); }
/**
 * L'identifiant de la facture que montre une adresse (« #/achatsfactures/examiner/<id> », ou « …/<fournisseur|fournisseur-sans-fiche|chantier|article|article-seul>/<x>/<id> »), sinon null.
 * Sert à rendre les boutons à une facture rouverte autrement que par « Comparer » (lien, « ‹ n sur N › », recherche, adresse tapée : relecture Fable de la PR 1343).
 */
export function idFactureDeAdresse(adresse) {
  const segs = String(adresse ?? '').replace(/^#?\/?/, '').split(/[?#]/)[0].split('/');
  if (segs[0] !== 'achatsfactures') return null;
  const brut = segs[1] === 'examiner' && segs.length === 3 ? segs[2]
    : ['fournisseur', 'fournisseur-sans-fiche', 'chantier', 'article', 'article-seul'].includes(segs[1]) && segs.length === 4 ? segs[3] : null;
  if (!brut) return null;
  try { return decodeURIComponent(brut); } catch { return null; }
}
/** Arrêt du module (déconnexion, changement d'espace) : la mémoire est vidée. */
export function oublierComparaisons() { ouvertesParComparer = new Set(); }
