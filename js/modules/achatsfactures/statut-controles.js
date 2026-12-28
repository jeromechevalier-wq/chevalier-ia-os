// 138 (statut des contrôles des factures, PR A1a, 21/12/2026) : le calcul du STATUT rangé dans la base. Fichier PUR (aucun appel réseau à lui seul : les lectures passent par `d`,
// l'objet de donnees.js), partagé par l'écran ET par le serveur (remplissage, functions/src/base/controles-factures.js ; copié tel quel dans functions/partage/modules/ par
// scripts/preparer-fonctions.js, comme lectures-page.js). Il ne contient AUCUNE règle de contrôle : il lit la liste comme l'écran (ecran.js, `charger`) et appelle
// `calculerPastilles`, la fonction de l'écran ; le statut est la pastille de l'écran, telle quelle, avec son état (etatDePastille) et sa clé de groupe (cleFournisseurControles).
// Rien ne lit encore ce statut à l'écran (interrupteur `controles_factures_source` endormi : « ecran »).
import { calculerPastilles, lignesContenuDeLaListe, etatDePastille, cleFournisseurControles } from './pastilles.js';
import { indexerIbansReconnus, indexerPointsAcquittes, indexerBonsAilleurs, reconnusValables, VERSION_REGLE } from './controles.js';
import { agenceRetenue } from './agences.js';
import { originesDeLaListe } from './donnees.js';
import { MARQUE_LECTURE_DIFFEREE } from './logique.js';

export { VERSION_REGLE };
export { identiteDestinataire, IDENTITE_ILLISIBLE } from '../achatscommun/identite-destinataire.js';

/** Au plus ce nombre de lignes par écriture (factures_controles_ecrire refuse au-delà de 1 000). */
export const PAQUET_STATUTS = 1000;

/**
 * Les pastilles de toute la liste, lues et calculées EXACTEMENT comme l'écran (ecran.js, `charger`) : mêmes lectures, mêmes replis (une lecture facultative en échec = son repli),
 * même appel à calculerPastilles. `d` : l'objet de creerDonnees ; `identite` : l'identité de l'espace (même règle que l'écran, ou IDENTITE_ILLISIBLE).
 * Rend { liste, complete, analysesLues, pastilles }. Une erreur de la lecture des factures remonte (rien n'est calculé sans la liste).
 * `strict` (le serveur, brief §3.3 point 3) : une lecture en échec ARRÊTE le calcul (ErreurLecturePartielle) au lieu de prendre le repli de l'écran : jamais un statut rangé
 * d'après des données partielles (analyses, nombre de lignes, lignes à comparer ; les autres lectures, qui avalent leurs pannes, sont surveillées par le serveur).
 * L'écran garde ses replis (strict = false).
 */
export class ErreurLecturePartielle extends Error {
  constructor(quoi) { super(`Lecture incomplète : ${quoi}`); this.code = 'lecture_partielle'; this.quoi = quoi; }
}
export async function calculerPastillesListe(d, identite, { strict = false } = {}) {
  const lue = await d.chargerFactures({ avecBl: false }); // la colonne « BL » ne sert à aucun contrôle
  if (strict && lue.analysesLues !== true) throw new ErreurLecturePartielle('analyses');
  if (strict && lue.sansPdfLu === false) throw new ErreurLecturePartielle('saisies sans PDF'); // A4
  if (strict && !Array.isArray(lue.agences)) throw new ErreurLecturePartielle('agences'); // B1a : le contrôle « Agence » serait gris pour toute la liste
  const [nb, es, ct, ir, pa, ba] = await Promise.allSettled([
    d.chargerNombreLignes(lue.liste),
    typeof d.chargerEssais === 'function' ? d.chargerEssais() : Promise.resolve(null),
    lignesContenuDeLaListe(d, lue.liste, { analysesLues: lue.analysesLues, complete: lue.complete }),
    typeof d.chargerIbansReconnus === 'function' ? d.chargerIbansReconnus() : Promise.resolve([]),
    typeof d.chargerPointsAcquittes === 'function' ? d.chargerPointsAcquittes() : Promise.resolve(null), // Acquitter 2
    typeof d.chargerBonsAilleurs === 'function' ? d.chargerBonsAilleurs() : Promise.resolve(undefined), // 179
  ]);
  if (strict) {
    if (nb.status !== 'fulfilled' || nb.value === null) throw new ErreurLecturePartielle('nombre de lignes');
    if (ct.status !== 'fulfilled' || ct.value === null) throw new ErreurLecturePartielle('lignes à comparer');
    // Les IBAN reconnus, les points acquittés, les factures et fournisseurs de test et les SIREN corrigés : leurs lectures AVALENT les pannes (liste vide, null) ; c'est le serveur qui les surveille
    // (controles-factures.js, surveillerLectures) et arrête le remplissage.
  }
  const essais = es.status === 'fulfilled' ? es.value : null;
  const reconnus = indexerIbansReconnus(reconnusValables(ir.status === 'fulfilled' ? ir.value : [], originesDeLaListe(lue.liste)));
  const pastilles = calculerPastilles(lue.liste, nb.status === 'fulfilled' ? nb.value : null, lue.complete, lue.analysesLues, identite, essais, ct.status === 'fulfilled' ? ct.value : null, reconnus, lue.agences ?? null, agenceRetenue, indexerPointsAcquittes(pa.status === 'fulfilled' ? pa.value : null), indexerBonsAilleurs(ba.status === 'fulfilled' ? ba.value : null), !lue.testsLus);
  return { liste: lue.liste, complete: lue.complete, analysesLues: lue.analysesLues, pastilles };
}

/**
 * Les lignes à ranger (une par facture À VALIDER de la liste : le statut ne concerne que les factures à traiter) : { facture_id, cle, etat, nb_anomalies, nb_a_verifier, pastille, version_regle }. La pastille est rangée telle quelle
 * (niveau, rouge, texte, points, remarque) : l'écran la relira sans rien recalculer. Une facture sans pastille (ne devrait pas arriver) reçoit la pastille grise « contrôles non faits ».
 */
export function lignesDeStatut(liste, pastilles, version = VERSION_REGLE) {
  return (liste ?? []).filter((f) => f?.statut === 'a_valider').map((f) => {
    const p = pastilles?.[f.id] ?? { niveau: 'neutre', rouge: false, texte: 'Contrôles non faits : à regarder à la main' };
    return { facture_id: f.id, cle: cleFournisseurControles(f), ...etatDePastille(p), pastille: p, version_regle: version };
  });
}

/** Les lignes coupées en paquets de PAQUET_STATUTS (une écriture par paquet). */
export function enPaquets(lignes, taille = PAQUET_STATUTS) {
  const paquets = [];
  for (let i = 0; i < lignes.length; i += taille) paquets.push(lignes.slice(i, i + taille));
  return paquets;
}

/**
 * Un statut rangé est-il PÉRIMÉ (à recalculer avant d'être montré) ? Oui s'il manque, s'il vient d'une autre version des règles, s'il reste une demande de re-contrôle qui le
 * concerne (`demande_en_attente` de la vue factures_controles_etat), ou si la facture attend sa lecture différée : sa pastille dépend alors de l'heure et de l'état de la lecture
 * (lecturePasFinie, problemeLecture), qu'un statut rangé ne peut pas suivre. JAMAIS d'après l'âge du calcul seul (une pastille ne vieillit pas).
 */
export function statutPerime(ligne, facture = null, version = VERSION_REGLE) {
  if (!ligne || typeof ligne !== 'object') return true;
  if (ligne.version_regle !== version) return true;
  if (ligne.demande_en_attente === true) return true;
  if (facture && facture.extraction_erreur === MARQUE_LECTURE_DIFFEREE) return true;
  return false;
}
