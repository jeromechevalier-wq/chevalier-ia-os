// Module Prévisionnel, PR 12b : le RATTRAPAGE des repères des documents lus AVANT la migration 125 (action `previsionnel_rattraper_reperes`, titulaires seulement, écriture, navigateur seulement).
// Elle relit CE document par le code seul (aucune IA, aucun coût, le PDF ne quitte jamais le serveur), compare avec ce que la base a gardé, puis range les cadres par `previsionnel_noter_reperes`.
// Le PDF est lu AVANT la transaction d'écriture (comme un dépôt : la lecture peut durer, la transaction ne doit pas attendre) ; la transaction revérifie que le document est le même.
// Garde : bulletin = la relecture doit redonner EXACTEMENT la valeur lue (sinon aucun repère pour ce chiffre) ; balance = compte par compte, avec les soldes gardés (un compte qui diffère n'a pas de repère).
// Aucune valeur lue n'est créée, aucun montant ne change. La réponse ne contient que des NOMBRES : jamais un nom, un libellé, un montant ou un compte.
import { lire, centimes, octetsDe, ligneDe, ciblesMatricule, estExcel } from './previsionnel-gestes.js';
import { lireParLeCode as lireBulletinParLeCode } from './previsionnel-bulletins.js';
import { lireParLeCode as lireBalanceParLeCode } from './previsionnel-balance-pdf.js';
import { noterReperes, reperesBulletin, reperesBalance, reperesInstalles } from './previsionnel-reperes.js';
import { refus } from './previsionnel-erreurs.js';

/** Avant la transaction d'écriture : le document à rattraper (chemin, genre, format) ; une lecture seule. null = rien à rattraper (introuvable n'est pas distingué ici : la transaction d'écriture refuse). */
export async function cibleDuRattrapage(cx, documentId) {
  const d = (await lire(cx, 'document_un', [documentId]))[0];
  if (!d) throw refus(404, 'document_introuvable');
  if (d.etat !== 'actif' || estExcel(d) || (d.genre !== 'bulletin' && d.genre !== 'balance')) return null;
  return { chemin: d.chemin, genre: d.genre };
}

/** Lit le PDF par le code seul, AVANT la transaction d'écriture. null si rien à lire. */
export async function prelireRattrapage(env, cible) {
  if (!cible) return null;
  const octets = await octetsDe(env, cible.chemin);
  if (cible.genre === 'bulletin') return { ...cible, ...(await lireBulletinParLeCode(octets)) };
  return { ...cible, ...(await lireBalanceParLeCode(octets)) };
}

/** Les repères d'un bulletin : une valeur lue (la plus récente de chaque ligne) dont la relecture redonne exactement le même chiffre. */
async function listeBulletin(cx, d, prelu) {
  if (prelu.statut !== 'ok' || !d.matricule_lu) return [];
  const vues = new Set(), valeurs = [];
  const lignes = (await lire(cx, 'valeurs_lues_document', [d.id])).filter((v) => !vues.has(v.ligne_id) && vues.add(v.ligne_id));   // les plus récentes d'abord
  if (!lignes.length) return [];
  const { annee } = await ligneDe(cx, lignes[0].ligne_id);
  const { brut, charges } = await ciblesMatricule(cx, annee, d.matricule_lu);
  for (const v of lignes) {
    const cle = v.ligne_id === brut ? 'salaire_brut' : v.ligne_id === charges ? 'charges_patronales' : null;
    const lu = cle === 'salaire_brut' ? prelu.lecture.brut : cle === 'charges_patronales' ? prelu.lecture.patronal : null;
    const garde = centimes(v.montant);
    if (cle && Number.isSafeInteger(lu) && lu === garde) valeurs.push({ cle, centimes: garde, valeurLueId: v.id });
  }
  return reperesBulletin({ pages: prelu.positions, lecture: prelu.lecture, valeurs });
}

/** Les repères d'une balance : compte par compte, avec ce que la base a gardé (la garde est dans la règle). */
async function listeBalance(cx, d, prelu) {
  if (prelu.statut !== 'ok') return [];
  const comptes = (await lire(cx, 'soldes', [d.id])).map((r) => ({ compte: r.compte, debit: centimes(r.debit) ?? 0, credit: centimes(r.credit) ?? 0 }));
  return reperesBalance({ pages: prelu.pages, lecture: prelu.lecture, comptes });
}

/**
 * La transaction d'écriture du rattrapage d'UN document. `env.prelu` : la lecture faite avant la transaction. `essai` : rien n'est écrit (la réponse dit seulement combien de repères seraient rangés) ;
 * `refaire` : archive d'abord les repères actifs du document puis range les nouveaux (après un correctif de cadrage). Rend { ok, document_id, essai, reperes, notes?, archives? } : des nombres seulement.
 */
export async function rattraperReperes(cx, env, { documentId, essai = false, refaire = false }) {
  const d = (await lire(cx, 'document_un', [documentId]))[0];
  if (!d) throw refus(404, 'document_introuvable');
  const sortie = { ok: true, document_id: documentId, essai: essai === true };
  const prelu = env.prelu;
  if (d.etat !== 'actif' || estExcel(d) || !prelu || prelu.chemin !== d.chemin || prelu.genre !== d.genre) return { ...sortie, reperes: 0, lecture: 'sans_objet' };
  if (!(await reperesInstalles(cx))) return { ...sortie, reperes: 0, lecture: 'table_absente' };
  const liste = d.genre === 'bulletin' ? await listeBulletin(cx, d, prelu) : await listeBalance(cx, d, prelu);
  if (essai === true) return { ...sortie, reperes: liste.length, lecture: 'essai' };
  // `refaire` n'archive que si la relecture d'aujourd'hui a bien rendu des repères (un PDF illisible ce jour-là ne doit pas effacer les cadres rangés).
  const r = await noterReperes(cx, d.id, liste, { remplacer: refaire === true && prelu.statut === 'ok' && liste.length > 0, strict: true });
  return { ...sortie, reperes: liste.length, notes: r.notes, archives: r.archives, lecture: 'rangee' };
}
