// A21 (22/12/2026, dessin v3 validé par le propriétaire) : « Comparer les deux factures » et les trois gestes de décision dans l'alerte « Une facture de ce fournisseur porte déjà ce numéro ».
// LOGIQUE PURE, sans écran (testée par node, tests/achatsfactures-doublon-gestes.test.js) : les mots, l'état des boutons, les corps envoyés aux portes qui existent déjà
// (`rejeter_facture` de 113, `acquitter_point_facture` de 142), les adresses des deux onglets et la petite mémoire « ouvertes par Comparer ».
// Aucune règle métier neuve : qui compte, quel état, le motif « Doublon », l'original et l'annulation sont ceux des portes ; l'écran appelle la porte puis relit.
import { euros, dateFr } from './logique.js';
import { constatDe, normaliserConstat } from './controles.js';
import { PHRASE_DOUBLON } from './corrections-logique.js';
import { corpsRejet } from './rejet-logique.js';
import { posteDeLigne } from './onglets-liens.js';

export const TEXTES_DOUBLON = Object.freeze({
  comparer: 'Comparer les deux factures',
  garder: 'Garder celle-ci',
  rejeter: 'Rejeter celle-ci',
  lesDeux: 'Les deux comptent : acquitter',
  autreDisparue: 'L’autre facture n’existe plus.',
  autreRejetee: 'L’autre facture est déjà rejetée.',
  dejaRejetee: 'Déjà rejetée',
  lectureImpossible: 'L’autre facture n’a pas pu être lue. Réessaie.',
  titreGarder: 'Garder celle-ci',
  titreRejeter: 'Rejeter celle-ci',
  okGarder: 'Oui, garder celle-ci',
  okRejeter: 'Oui, rejeter celle-ci',
  annulable: 'Tu pourras annuler le rejet.',
  acquitte: 'Alerte acquittée',
  lecteur: 'Compte en lecture seule : ce geste n’est pas permis.',
  acquittementAnnule: 'Acquittement annulé : l’alerte revient',
  annulationAcquittementRatee: 'L’acquittement n’a pas pu être annulé. Réessaie.',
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
 * `lecteur` : compte en lecture seule (relecture Fable de la PR 1343) : les trois gestes d'écriture sont grisés, « Comparer » reste (il ne fait que lire).
 * Le reste (facture déjà traitée, panne) : c'est la porte qui refuse, la phrase est dite dans l'alerte (comme les autres boutons de la fiche).
 */
export function boutonsGrises({ statutCelleCi = null, autre = 'inconnue', lecteur = false } = {}) {
  const raisonAutre = autre === 'disparue' ? TEXTES_DOUBLON.autreDisparue : autre === 'rejetee' ? TEXTES_DOUBLON.autreRejetee : null;
  const ecriture = (raison) => (lecteur ? TEXTES_DOUBLON.lecteur : raison);
  return Object.freeze({
    comparer: raisonAutre,
    garder: ecriture(raisonAutre),
    rejeter: ecriture(statutCelleCi === 'refusee' ? TEXTES_DOUBLON.dejaRejetee : null),
    lesDeux: ecriture(raisonAutre), // relecture Fable : l'autre rejetée, il n'y a plus deux factures qui comptent
  });
}

export const corpsRejeterCelleCi = (f, autreId) => corpsRejet({ f, code: 'doublon', phrase: null, autreId });
/** « Garder celle-ci » : c'est L'AUTRE facture qui part comme doublon, l'original est celle-ci (aucune porte neuve). `autre` : l'autre facture lue au clic (son statut vu). */
export const corpsGarder = (autre, celleCiId) => corpsRejet({ f: autre, code: 'doublon', phrase: null, autreId: celleCiId });

/**
 * « Les deux comptent : acquitter » : le corps de la porte `acquitter_point_facture` (142) pour le point « Doublon ». Le constat est celui du contrôle « Doublon » de la fiche
 * quand il désigne la même autre facture (même calcul que celui de la porte, `constatDe`) ; sinon (le contrôle ne l'a pas vue : clés différentes), le constat de l'alerte elle-même.
 */
export function corpsAcquitter({ factureId, autreId, controle = null }) {
  const autreDuControle = controle?.autreId ?? controle?.autreFactureId ?? null;
  const memeAutre = controle && autreDuControle === autreId && (controle.etat === 'alerte' || controle.etat === 'anomalie');
  const c = memeAutre ? constatDe(controle) : { etat_constate: 'alerte', constat: normaliserConstat(PHRASE_DOUBLON), autre_facture_id: autreId };
  return { facture_id: factureId, controle: 'doublon', etat_constate: c.etat_constate, constat: c.constat, autre_facture_id: autreId };
}

// « Les deux comptent » réussi : l'alerte de cette paire s'éteint à l'écran. La vue des acquittements (142) n'est pas encore lisible par l'écran (elle s'ouvre avec la PR
// « Acquitter 2 », test AB-8) : on garde ici, le temps de la session, les paires acquittées par ce geste ; « Annuler » les retire. Rien n'est lu ni écrit nulle part.
let pairesAcquittees = new Set();
const cleDePaire = (factureId, autreId) => `${String(factureId)}|${String(autreId)}`;
export function noterAcquittement(factureId, autreId) { pairesAcquittees = new Set([...pairesAcquittees, cleDePaire(factureId, autreId)]); }
export const doublonAcquitte = (factureId, autreId) => pairesAcquittees.has(cleDePaire(factureId, autreId));
export function oublierAcquittement(factureId, autreId) { const c = cleDePaire(factureId, autreId); pairesAcquittees = new Set([...pairesAcquittees].filter((x) => x !== c)); }

/**
 * Les adresses des deux sous-onglets ouverts par « Comparer », dans l'onglet du fournisseur de la facture affichée (les deux factures ont le même fournisseur, par définition
 * du doublon de numéro) : { autre, celleCi } ; null si la facture n'a pas d'identifiant. On ouvre l'autre d'abord, puis celle-ci : la facture regardée reste l'onglet actif.
 */
export function adressesComparer(f, autreId) {
  if (!f || autreId === null || autreId === undefined || String(autreId) === '' || String(autreId) === String(f.id)) return null;
  const celleCi = posteDeLigne(f, { fichesLues: true });
  const autre = posteDeLigne({ ...f, id: autreId }, { fichesLues: true });
  return celleCi && autre ? { autre: autre.adresse, celleCi: celleCi.adresse } : null;
}

// Les factures ouvertes par « Comparer » : leur alerte reste celle d'aujourd'hui (texte + lien, AUCUN bouton : dessin v3, page 3 ; décision du 22/12).
// Une facture rouverte depuis la liste (ouverture normale) sort de cette mémoire ; l'arrêt du module la vide. Rien n'est lu ni écrit nulle part.
let ouvertesParComparer = new Set();
export function noterComparaison(ids) { ouvertesParComparer = new Set([...ouvertesParComparer, ...ids.filter((x) => x !== null && x !== undefined).map(String)]); }
export const ouverteParComparer = (id) => ouvertesParComparer.has(String(id));
export function oublierComparaison(id) { if (ouvertesParComparer.has(String(id))) ouvertesParComparer = new Set([...ouvertesParComparer].filter((x) => x !== String(id))); }
/** Arrêt du module (déconnexion, changement d'espace) : les deux mémoires sont vidées. */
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
export function oublierComparaisons() { ouvertesParComparer = new Set(); pairesAcquittees = new Set(); }
