// L'étape « Comptes » de la fiche d'une facture (23/12/2026, migration 181) : les mots et les petites règles d'AFFICHAGE. LOGIQUE PURE, sans réseau. Quel compte est proposé, hérité ou à choisir se
// décide dans la base (comptes_de_facture) : ici on compte, on nomme, on range la liste. Aucun numéro de compte dans le code : chaque espace a les siens.
import { correspondSaisie, exact } from '../crm/recherche-texte.js';
import { construireCsv } from './export-csv.js';
import { motCategorie } from './affectation-mots.js';
import { dateFr } from './logique.js';
import { ETIQUETTES_ETAT, MOTS_LIEN_COMPTE_ARTICLE, MOTS_LIEN_COMPTE_FACTURE } from '../regles/textes.js';
import { parQui } from '../achatscommun/qui-quand.js';

export const MOTS_COMPTES = Object.freeze({
  rond: '4 · Comptes',
  rondEteint: 'Comptes',
  pasCharges: 'La liste des comptes n’est pas encore chargée dans cet espace.',
  sansMontant: 'Pas de montant lu sur cette facture : le pourcentage ne se calcule pas.',
  titre: 'Les lignes · étape Comptes',
  chargement: 'Lecture des comptes…',
  erreur: 'Les comptes de cette facture n’ont pas pu être lus.',
  toute: 'Toute la facture',
  compteFacture: 'Compte de la facture',
  aChoisir: 'À choisir',
  revenir: '↺ Revenir à la proposition',
  commeFacture: 'Comme toute la facture',
  parLigne: 'Chaque ligne a son compte',
  chercher: 'Chercher un numéro ou un nom',
  aucun: 'Aucun compte trouvé.',
  tous: 'Voir tous les comptes',
  moins: 'Voir seulement les comptes utiles',
  complet: 'Toutes les lignes ont un compte',
  sansNom: 'Ligne sans désignation',
  compteInconnu: 'Compte retiré de la liste',
  retenu: 'retenu pour ce fournisseur',
  dHabitude: (compte) => `D’habitude : ${compte}`,
  echec: 'Le compte n’a pas pu être enregistré. Réessaie.',
  valider: (n) => `✓ Valider les propositions (${n})`,
  enCours: 'Enregistrement…',
  legendePropose: 'Pointillés : proposé, rien n’est enregistré avant la coche.',
  legendeAChoisir: 'Trait plein : rien n’est proposé, à toi de choisir.',
  legendeValide: 'Bord fin : choisi. Rouvre la liste pour changer.',
  legendeHerite: 'Texte gris : la ligne suit le compte de toute la facture.',
});
const SOURCES = Object.freeze({ carnet: 'retenu du dernier choix', habituel: 'd’après la catégorie', suggestion: 'suggéré', fournisseur: 'toujours pour ce fournisseur' });
const RAISONS = Object.freeze({ plusieurs: 'plusieurs comptes possibles', sans_ia: 'pas de remplissage' });
export const marqueProposition = (source) => (SOURCES[source] ? `(${SOURCES[source]})` : null);

export const libelleCompte = (c) => (c ? `${c.numero} · ${c.libelle}` : MOTS_COMPTES.compteInconnu);

/** « Catégorie : Matériaux · retenu du dernier choix » ; sans catégorie : la raison seule ; rien à dire : null. */
export function sousTitreCompte(r) {
  const cat = r.categorie ? `Catégorie : ${motCategorie(r.categorie) ?? 'inconnue'}` : null;
  const suite = r.etat === 'propose' && r.source !== 'fournisseur' ? SOURCES[r.source] : r.etat === 'a_choisir' ? RAISONS[r.raison] : null;
  return [cat, suite].filter(Boolean).join(' · ') || null;
}

export const rangeeFacture = (rangees) => rangees.find((r) => r.endroit === 'facture') ?? null;
export const rangeesLignes = (rangees) => rangees.filter((r) => r.endroit !== 'facture');
/** Les propositions que « Valider les propositions » enregistre : toute la facture d'abord, puis les lignes, dans l'ordre. */
export const propositionsComptes = (rangees) => [rangeeFacture(rangees), ...rangeesLignes(rangees)].filter((r) => r?.etat === 'propose' && r.compte_id);

/**
 * Combien de lignes n'ont aucun compte, ni choisi ni proposé. Une ligne qui suit une facture « à choisir » en fait partie. Facture sans ligne lue : elle compte pour une.
 */
export function resteComptes(rangees) {
  const lignes = rangeesLignes(rangees);
  if (!lignes.length) return rangeeFacture(rangees)?.etat === 'a_choisir' ? 1 : 0;
  return lignes.filter((r) => !r.compte_id).length;
}
export const phraseResteComptes = (n) => (n === 0 ? MOTS_COMPTES.complet : `Reste : ${n} ligne${n > 1 ? 's' : ''} à choisir`);

/** Le pourcentage du rond : la part du montant dont le compte est CHOISI (une proposition ne compte pas). 100 seulement quand tout l'est. */
export function pourcentageComptes(rangees) {
  const lignes = rangeesLignes(rangees);
  const facture = rangeeFacture(rangees);
  if (!lignes.length) { const ok = facture?.confirme === true; return { pct: ok ? 100 : 0, complet: ok }; }
  const complet = lignes.every((r) => r.confirme === true) && (facture?.confirme === true || facture?.etat === 'par_ligne');
  // En centimes entiers, et la multiplication AVANT la division : sinon 29 sur 50 donne 57,999… puis 57 %.
  const montants = lignes.map((r) => (r.montant_ht === null || r.montant_ht === undefined ? NaN : Math.abs(Math.round(Number(r.montant_ht) * 100))));
  if (montants.some((m) => !Number.isFinite(m))) return { pct: complet ? 100 : null, complet };
  const total = montants.reduce((a, b) => a + b, 0);
  if (!(total > 0)) return { pct: complet ? 100 : null, complet };
  const fait = montants.reduce((a, m, i) => a + (lignes[i].confirme === true ? m : 0), 0);
  return { pct: complet ? 100 : Math.min(99, Math.floor((fait * 100) / total)), complet };
}

/** Le compte retenu, tel qu'il s'écrit dans le menu de l'étoile ; null : pas dans la liste lue. */
const valeurDuCompte = (comptes, id) => { const c = comptes.find((x) => x.id === id); return c ? libelleCompte(c) : null; };

/** Le lien du compte de toute la facture, pour l'étoile : ses phrases et sa clé d'attente (jamais celle d'un article). */
export const LIEN_FACTURE = Object.freeze({ cle: 'toute-la-facture', texte_lu: MOTS_COMPTES.compteFacture, mots: MOTS_LIEN_COMPTE_FACTURE });
/**
 * Ce que l'étoile demande (etoile-lien.js) : toute la facture (le lien du fournisseur, migration 186), puis une rangée par ligne, où le « texte lu » est l'article. Base avec 181 seule : la facture n'est
 * jamais « retenable », son étoile est grise et sans menu.
 */
export const liensDesComptes = (rangees, comptes = []) => [rangeeFacture(rangees), ...rangeesLignes(rangees)].filter(Boolean).map((r) => ({ endroit: r.endroit,
  ...(r.endroit === 'facture' ? LIEN_FACTURE : { texte_lu: r.designation || MOTS_COMPTES.sansNom, article: r.designation || null, mots: MOTS_LIEN_COMPTE_ARTICLE }),
  valeur: r.lien_id ? valeurDuCompte(comptes, r.lien_compte_id) : null, lien_id: r.lien_id, choix_id: r.lien_compte_id, mode_ia: r.mode_ia,
  validations_de_suite: r.validations_de_suite, retenable: r.retenable }));

/** Le compte que la règle du fournisseur propose ; null : pas de lien, étoile grise, ou compte retiré de la liste. */
export function compteDuFournisseur(r, comptes) {
  if (r?.endroit !== 'facture' || !r.lien_id || r.mode_ia === 'sans_ia') return null;
  return comptes.find((c) => c.id === r.lien_compte_id && !c.archive) ?? null;
}
/** Le petit mot à droite du titre. `moi` : l'adresse de la personne connectée. */
export function motEtatCompte(r, comptes, moi = '') {
  if (r.etat === 'propose') return 'proposé, à valider';
  if (r.etat === 'a_choisir') return 'à choisir';
  if (r.etat === 'herite') return 'comme toute la facture';
  if (r.etat !== 'valide') return '';
  if (r.origine === 'automatique') return ETIQUETTES_ETAT.auto;
  const retenu = compteDuFournisseur(r, comptes)?.id === r.compte_id;
  return `choisi ${parQui(r.choisi_par, moi)}${retenu ? ` · ${MOTS_COMPTES.retenu}` : ''}`;
}
/** Sous la liste de la facture, quand une personne a choisi autre chose que la règle du fournisseur : « D’habitude : … » ; sinon null. */
export function phraseDHabitude(r, comptes) {
  const c = r.etat === 'valide' && r.origine !== 'automatique' ? compteDuFournisseur(r, comptes) : null;
  return c && c.id !== r.compte_id ? MOTS_COMPTES.dHabitude(libelleCompte(c)) : null;
}

/** La liste d'une case : la proposition, puis les comptes utiles, puis (demandés, ou pendant une recherche) les autres. Un compte retiré ne se choisit plus. */
export function comptesDuMenu(comptes, { saisie = '', proposeId = null, tous = false } = {}) {
  const lus = comptes.filter((c) => !c.archive && correspondSaisie(saisie, [exact(c.numero), c.libelle]));
  const propose = lus.find((c) => c.id === proposeId) ?? null;
  const reste = lus.filter((c) => c !== propose);
  return { propose, utiles: reste.filter((c) => c.utile), autres: tous || saisie.trim() ? reste.filter((c) => !c.utile) : [] };
}

/** Le corps de l'action affecter_compte pour une rangée de l'étape. */
export const corpsCompte = (factureId, r, { reponse, compteId = null }) => ({ facture_id: factureId, niveau: r.ligne_id ? 'ligne' : 'facture', ligne_id: r.ligne_id ?? null, reponse, compte_id: compteId,
  ordre_vu: Number(r.ordre) > 0 ? Number(r.ordre) : null });

/** Le carnet des Réglages, fournisseur par fournisseur dans l'ordre lu ; le lien « toute la facture » (sans désignation) en tête des articles de son fournisseur. */
export function carnetRange(liens) {
  const parFournisseur = new Map();
  for (const n of liens) { if (!parFournisseur.has(n.fournisseur_id)) parFournisseur.set(n.fournisseur_id, []); parFournisseur.get(n.fournisseur_id)[n.designation === null ? 'unshift' : 'push'](n); }
  return [...parFournisseur.values()].flat();
}

// ------------------------------------------------------------ le tableau à télécharger (Réglages › Achats)
export const ENTETES_COMPTES = ['Mois', 'Date', 'Facture', 'Type', 'Fournisseur', 'Compte', 'Nom du compte', 'Montant HT', 'Chantier', 'Catégorie', 'État du compte'];
const ETATS = Object.freeze({ valide: 'Choisi', propose: 'Proposé, à valider', a_choisir: 'À choisir' });
const OU = Object.freeze({ aucun: 'Aucun chantier', stock: 'Stock' });

/** Les bornes [du, au[ d'un mois (« 2026-12 ») ou d'une année (« 2026 »). */
export function bornesPeriode(annee, mois = null) {
  const deux = (n) => String(n).padStart(2, '0');
  if (!mois) return { du: `${annee}-01-01`, avant: `${annee + 1}-01-01` };
  return { du: `${annee}-${deux(mois)}-01`, avant: mois === 12 ? `${annee + 1}-01-01` : `${annee}-${deux(mois + 1)}-01` };
}

/**
 * Une rangée par facture, compte, état, chantier et catégorie : les morceaux de même destination sont additionnés (en centimes, sans erreur d'arrondi). Un avoir est en moins (la base l'a déjà
 * fait). Les factures de test ne sortent pas.
 */
export function lignesComptes(montants) {
  const groupes = new Map();
  for (const m of montants) {
    if (m.test === true || m.montant_ht === null || m.montant_ht === undefined) continue;
    const cle = JSON.stringify([m.facture_id, m.compte_id, m.etat_compte, m.ou, m.chantier_id, m.categorie]);
    const g = groupes.get(cle);
    if (g) g.somme += Number(m.montant_ht); else groupes.set(cle, { m, somme: Number(m.montant_ht) });
  }
  return [...groupes.values()].map(({ m, somme }) => ({ ...m, montant_ht: Math.round(somme * 100) / 100 }));
}

export function comptesCsv(montants) {
  return construireCsv(ENTETES_COMPTES, lignesComptes(montants).map((m) => [String(m.mois ?? '').slice(0, 7), m.date_facture ? dateFr(m.date_facture) : '', m.numero, m.type_document === 'avoir' ? 'Avoir' : 'Facture',
    m.fournisseur, m.compte_numero, m.compte_libelle, m.montant_ht, m.chantier_nom ?? OU[m.ou] ?? '', motCategorie(m.categorie) ?? '', ETATS[m.etat_compte] ?? '']));
}
/** Ce qui manque encore dans le tableau, pour le dire avant l'envoi au comptable (null : tout est choisi). */
export function phraseIncomplet(montants) {
  const factures = new Set(lignesComptes(montants).filter((m) => m.etat_compte !== 'valide').map((m) => m.facture_id)).size;
  return factures ? `${factures} facture${factures > 1 ? 's' : ''} avec un compte à valider ou à choisir : regarde la dernière colonne.` : null;
}
