// Module Prévisionnel, PR 12 : où est écrit sur le PDF le chiffre d'une case ? (action `previsionnel_reperer_document`, appelée par base/previsionnel-base.js, dans une transaction en LECTURE SEULE.)
// L'action relit le PDF rangé (le chemin vient de la base, jamais de la demande), lit son texte AVEC les positions, refait la lecture du bulletin ou de la balance (les MÊMES lecteurs que le dépôt, par notre code,
// sans aucune IA) et laisse la règle du repérage (previsionnel/reperage.js, module pur) décider des cadres. Rien n'est écrit en base (les colonnes `page` et `position_page` restent inutilisées : une case de balance
// additionne plusieurs comptes, une seule position ne suffit pas) ; aucun coût, aucun appel réseau.
// La réponse ne contient que des NOMBRES de position et un rôle : jamais un texte du PDF (libellé, nom, matricule, adresse), jamais un montant. Rien n'est journalisé de ce qui est lu.
import { lire, centimes, octetsDe, ligneDe, ciblesMatricule, estExcel } from './previsionnel-gestes.js';
import { extrairePages } from './previsionnel-balance-pdf.js';
import { lireBulletin } from '../previsionnel/bulletin.js';
import { lireBalancePdf, montantPdf } from '../previsionnel/balance-pdf.js';
import { repererBulletin, repererBalance } from '../previsionnel/reperage.js';
import { refus } from './previsionnel-erreurs.js';

/** Le temps accordé à la lecture du PDF : la transaction (lecture seule) reste ouverte pendant ce temps, la base en coupe une inactive à 60 secondes. */
export const DELAI_REPERAGE_MS = 15_000;
const SANS_REPERE = Object.freeze({ statut: 'introuvable', reperes: [] });
/** Une réponse : la forme est fermée (statut, cadres, et la page probable pour `plusieurs`) ; rien d'autre ne sort. */
const reponse = (r) => ({ statut: r.statut, reperes: r.reperes.map(({ page, x, y, l, h, role }) => ({ page, x, y, l, h, role })), ...(r.statut === 'plusieurs' && Number.isInteger(r.page) ? { page: r.page } : {}) });

/**
 * Les cadres du chiffre de la case (`ligneId`, `mois`) dans le document `documentId` : le document d'où vient la valeur lue de la case, ou le document du mois d'avant dont elle dépend. Sinon `document_introuvable`,
 * AVANT toute lecture de fichier. Le nombre cherché est la VALEUR LUE (jamais la valeur corrigée à la main). Rend { statut, reperes, page? }.
 */
export async function reperer(cx, env, { documentId, ligneId, mois }) {
  const d = (await lire(cx, 'document_un', [documentId]))[0];
  if (!d) throw refus(404, 'document_introuvable');
  const l = await ligneDe(cx, ligneId);
  const lue = (await lire(cx, 'valeur_lue_une', [ligneId, mois]))[0];
  if (!lue || (lue.document_id !== documentId && lue.document_precedent_id !== documentId)) throw refus(404, 'document_introuvable');
  if (estExcel(d) || (d.genre !== 'bulletin' && d.genre !== 'balance')) return reponse(SANS_REPERE);   // le tableau des comptes de la balance Excel garde sa ligne éclairée : rien ne change
  const e = await extrairePages(await octetsDe(env, d.chemin), { cadres: true, delaiMs: env.delaiReperageMs ?? DELAI_REPERAGE_MS });
  if (e.illisible) return reponse(SANS_REPERE);   // trop long à lire, plus de 80 pages, illisible : la phrase seule, le PDF reste affiché
  try {
    if (d.genre === 'bulletin') {
      if (lue.document_id !== documentId) return reponse(SANS_REPERE);
      const lecture = lireBulletin(e.pages.map((page) => page.map((rangee) => rangee.map((m) => m.t).join(' | '))));   // le même texte que la lecture du dépôt
      if (!lecture.texte) return reponse({ statut: 'scan', reperes: [] });
      if (lecture.plusieurs || !d.matricule_lu) return reponse(SANS_REPERE);
      const { brut, charges } = await ciblesMatricule(cx, l.annee, d.matricule_lu);
      const cle = ligneId === brut ? 'salaire_brut' : ligneId === charges ? 'charges_patronales' : null;
      return reponse(repererBulletin({ pages: e.pages, lecture, cle, valeur: centimes(lue.montant) }));
    }
    const lecture = lireBalancePdf(e.pages);
    if (lecture.scan) return reponse({ statut: 'scan', reperes: [] });
    if (lecture.colonnesIntrouvables) return reponse(SANS_REPERE);
    const soldes = new Map((await lire(cx, 'soldes', [d.id])).map((r) => [r.compte, { compte: r.compte, debit: centimes(r.debit) ?? 0, credit: centimes(r.credit) ?? 0 }]));
    const attendus = (Array.isArray(lue.comptes) ? lue.comptes : []).map((c) => soldes.get(c)).filter(Boolean);   // chaque compte de la case, tel que la base l'a gardé pour CE document
    return reponse(repererBalance({ pages: e.pages, lecture, attendus, valeurDeCellule: montantPdf }));
  } catch (erreur) {
    if (erreur?.statut) throw erreur;   // un refus de la base reste un refus ; une lecture qui plante n'est qu'un « repère non trouvé »
    return reponse(SANS_REPERE);
  }
}
