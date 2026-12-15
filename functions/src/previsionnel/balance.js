// Prévisionnel PR 3 : lire une balance comptable (.xlsx), garder les classes 6 et 7, calculer le montant d'un mois, le ranger sur les lignes du prévisionnel.
// Code PUR (aucune base, aucun réseau). Montants en CENTIMES entiers, jamais de calcul en nombres à virgule.
// NON VÉRIFIÉ sur de vrais mois : le calcul « solde de fin de mois − solde du mois précédent » repose sur l'hypothèse d'une balance CUMULÉE depuis le début de
// l'exercice ; à confirmer avec de vraies balances avant de s'y fier.
//
//   lireBalance(octets, { nom?, moisDebutExercice? }) → { nom, periode: { debut, fin } | null, comptes: [{ compte, classe, debit, credit, solde }], avertissements }
//   calculerMois(courante, precedente, { mois?, moisDebutExercice? }) → { mois, montants: [{ compte, montant, soldeCourant, soldePrecedent }], motif?, negatifs, documents, avertissements }
//   ranger(calcul, lignes, correspondances) → { lignes, absentes, sansLigne, questions }
import { ouvrirClasseur } from '../excel-commun/classeur.js';
import { Calcul } from './calcul.js';
import { ErreurPrevisionnel } from '../excel-commun/erreurs.js';

export const MOTIF_PRECEDENTE_ABSENTE = 'Il faut aussi la balance du mois précédent : la balance additionne depuis janvier.';
export const MESSAGE_LECTURE_IMPOSSIBLE = 'Lecture impossible : je ne trouve pas les colonnes du compte, du débit et du crédit dans cette balance.';

const invalide = (message) => new ErreurPrevisionnel('entree_invalide', message);
const exiger = (ok, message) => { if (!ok) throw invalide(message); };
const objet = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[°º.\/\-_:()'’]/g, ' ').replace(/\s+/g, ' ').trim();
const EXCLUES = /(^| )(n 1|report|reports|a nouveau|anterieur|anterieurs|precedent|precedente)( |$)/; // colonnes d'une autre période : jamais lues

/** LA fonction qui reconnaît une colonne par son titre (à corriger ici si une balance a d'autres titres). Rend { type: 'compte' | 'debit' | 'credit' | 'libelle', solde } ou null ; `solde` = vrai pour « Solde débiteur / créditeur ». */
export function reconnaitreColonne(titre) {
  const t = norm(titre);
  if (!t) return null;
  if (/(^| )(intitule|libelle|designation)( |$)/.test(t) || t === 'nom') return { type: 'libelle', solde: false };
  if (EXCLUES.test(t)) return null;
  if (/(^| )(debit|debiteur|debiteurs)( |$)/.test(t)) return { type: 'debit', solde: /(^| )solde/.test(t) };
  if (/(^| )(credit|crediteur|crediteurs)( |$)/.test(t)) return { type: 'credit', solde: /(^| )solde/.test(t) };
  if (/(^| )(compte|cpte|numero|num)( |$)/.test(t) || /^n (de )?compte$/.test(t)) return { type: 'compte', solde: false };
  return null;
}

/** Texte → centimes entiers, sans nombre à virgule (« 1 234,56 », « 1.234,56 », « (100,00) » → négatif, « - » → 0). null si ce n'est pas un montant sûr. */
export function texteEnCentimes(s) {
  let t = String(s).replace(/[\s ]/g, '').replace(/€/g, '');
  if (t === '' || /^[-–—]+$/.test(t)) return 0;
  let signe = 1;
  const par = /^\((.*)\)$/.exec(t);
  if (par) { signe = -1; t = par[1]; }
  if (/^[-+]/.test(t)) { if (t[0] === '-') signe = -signe; t = t.slice(1); }
  const virgule = t.lastIndexOf(','), point = t.lastIndexOf('.');
  let entier = t, dec = '';
  if (virgule >= 0 && point >= 0) { const d = Math.max(virgule, point); entier = t.slice(0, d).replace(/[.,]/g, ''); dec = t.slice(d + 1); }
  else if (virgule >= 0 || point >= 0) {
    const d = Math.max(virgule, point); const sep = t[d];
    if (t.split(sep).length > 2) return null; // 1.234.567 : ambigu
    entier = t.slice(0, d); dec = t.slice(d + 1);
    if (dec.length === 3) return null; // 1.234 : millier ou décimale ? on ne devine pas
  }
  if (!/^\d+$/.test(entier || '0') || !/^\d{0,2}$/.test(dec)) return null;
  const c = Number(entier || '0') * 100 + Number(dec.padEnd(2, '0') || 0);
  return Number.isSafeInteger(c) ? signe * c : null;
}
function enCentimes(v) {
  if (v == null || v === '') return 0;
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v) : null; // le lecteur du classeur donne déjà des centimes
  if (typeof v === 'string') return texteEnCentimes(v);
  return null;
}
/** Numéro de compte : en tête de la cellule (« 601000 », « 601000 - Achats 1 », « 606.100 », « 606 100 »). { compte } | { illisible } | null (pas un compte). */
export function lireCompte(v) {
  let digits;
  if (typeof v === 'number') { const n = v / 100; if (!Number.isInteger(n) || n <= 0) return /^[67]/.test(String(Math.abs(n))) ? { illisible: true } : null; digits = String(n); }
  else if (typeof v === 'string') {
    const g = /^\s*(\d{1,3}(?:[\s.]\d{3})+)(?!\d)/.exec(v) ?? /^\s*(\d[\d.]*)/.exec(v);
    if (!g) return null;
    digits = g[1].replace(/[\s.]/g, '');
  } else return null;
  if (digits[0] !== '6' && digits[0] !== '7') return null;
  return digits.length >= 3 ? { compte: digits } : { illisible: true };
}

const joursDuMois = (annee, mois) => new Date(Date.UTC(annee, mois, 0)).getUTCDate();
const ANNEES = [2000, 2100];
const dateOk = (d) => d.mois >= 1 && d.mois <= 12 && d.jour >= 1 && d.jour <= joursDuMois(d.annee, d.mois) && d.annee >= ANNEES[0] && d.annee <= ANNEES[1];
const MOTIF_DATE = '(?<![\\d./-])(?:(\\d{4})-(\\d{2})-(\\d{2})|(\\d{1,2})[/.\\-](\\d{1,2})[/.\\-](\\d{4}|\\d{2}))(?![\\d]|[./-]\\d)';
/** Les dates écrites dans un texte (ISO d'abord ; un chiffre ou un point collé avant ou après : ce n'est pas une date). */
function datesDuTexte(texte) {
  const sortie = [];
  for (const m of String(texte).matchAll(new RegExp(MOTIF_DATE, 'g'))) {
    const d = m[1] ? { annee: Number(m[1]), mois: Number(m[2]), jour: Number(m[3]) } : { annee: m[6].length === 2 ? 2000 + Number(m[6]) : Number(m[6]), mois: Number(m[5]), jour: Number(m[4]) };
    if (dateOk(d)) sortie.push(d);
  }
  return sortie;
}
function dateExcel(valeur) {
  if (typeof valeur !== 'number') return null;
  const n = valeur / 100;
  if (!Number.isInteger(n) || n < 42005 || n > 54787) return null; // 2015 à 2049
  const d = new Date(Date.UTC(1899, 11, 30) + n * 86400000);
  return { annee: d.getUTCFullYear(), mois: d.getUTCMonth() + 1, jour: d.getUTCDate() };
}
const cleDate = (d) => d.annee * 10000 + d.mois * 100 + d.jour;
/** La période : « du … au … » d'abord, sinon exactement deux dates ; à défaut null. */
export function lirePeriode(textes, serials) {
  for (const t of textes) {
    const m = /(?:^|\s)du\s+(.*?)\s+au\s+(.*)$/i.exec(t);
    if (m) { const d1 = datesDuTexte(m[1]), d2 = datesDuTexte(m[2]); if (d1.length && d2.length) return { debut: d1[0], fin: d2[0] }; }
  }
  const dates = textes.flatMap(datesDuTexte);
  const toutes = dates.length ? dates : serials;
  if (toutes.length !== 2) return null;
  const tri = [...toutes].sort((a, b) => cleDate(a) - cleDate(b));
  return { debut: tri[0], fin: tri[1] };
}

function trouverEntete(calcul, f) {
  for (const l of f.m.lignes.slice(0, 60)) {
    const col = { compte: [], debit: [], credit: [] };
    for (const c of l.cellules) {
      const v = calcul.valeur(f.nom, c.col, l.num);
      if (typeof v !== 'string') continue;
      const r = reconnaitreColonne(v);
      if (r && col[r.type]) col[r.type].push({ col: c.col, solde: r.solde });
    }
    if (!col.compte.length || !col.debit.length || !col.credit.length) continue;
    const avertissements = [];
    // si les deux « Solde débiteur / créditeur » existent on les prend (ils tiennent compte de tout), sinon la DERNIÈRE paire de colonnes de mouvements
    const soldes = col.debit.some((x) => x.solde) && col.credit.some((x) => x.solde);
    const choisir = (liste) => { const l2 = soldes ? liste.filter((x) => x.solde) : liste.filter((x) => !x.solde); return l2[l2.length - 1] ?? liste[liste.length - 1]; };
    if (!soldes && (col.debit.filter((x) => !x.solde).length > 1 || col.credit.filter((x) => !x.solde).length > 1)) avertissements.push('Plusieurs colonnes « Débit » ou « Crédit » : je lis les dernières, à vérifier.');
    return { num: l.num, compte: col.compte[0].col, debit: choisir(col.debit).col, credit: choisir(col.credit).col, avertissements };
  }
  return null;
}

/** Lit une balance. Ne garde que les comptes des classes 6 et 7 (le reste est jeté dès la lecture) ; les libellés de comptes ne sont pas gardés. */
export function lireBalance(octets, { nom = null, moisDebutExercice = 1 } = {}) {
  exiger(octets instanceof Uint8Array && octets.length > 0, 'Il me faut le fichier de la balance.');
  exiger(Number.isInteger(moisDebutExercice) && moisDebutExercice >= 1 && moisDebutExercice <= 12, 'Le mois de début d\'exercice doit être un numéro de 1 à 12.');
  const cl = ouvrirClasseur(octets);
  const calcul = new Calcul(cl);
  const trouvees = [];
  for (const f of calcul.feuilles.values()) { const e = trouverEntete(calcul, f); if (e) trouvees.push({ f, e }); }
  if (!trouvees.length) throw new ErreurPrevisionnel('balance_illisible', MESSAGE_LECTURE_IMPOSSIBLE);
  const { f, e } = trouvees[0];
  const avertissements = [...e.avertissements];
  if (trouvees.length > 1) avertissements.push('Plusieurs onglets ressemblent à une balance : je lis le premier.');
  // la période : écrite au-dessus du tableau (ou dans le nom de l'onglet)
  const textes = [], serials = [];
  for (const l of f.m.lignes) { if (l.num >= e.num) break; for (const c of l.cellules) { const v = calcul.valeur(f.nom, c.col, l.num); if (typeof v === 'string') textes.push(v); else { const d = dateExcel(v); if (d) serials.push(d); } } }
  textes.push(f.nom);
  const periode = lirePeriode(textes, serials);
  if (periode) {
    if (periode.debut.jour !== 1 || periode.debut.mois !== moisDebutExercice) avertissements.push('La période ne commence pas au début de l\'exercice : le calcul du mois peut être faux.');
    if (periode.fin.jour !== joursDuMois(periode.fin.annee, periode.fin.mois)) avertissements.push('La période ne finit pas en fin de mois : le calcul du mois peut être faux.');
  } else avertissements.push('Je ne trouve pas la période de la balance (« du … au … » ou deux dates au-dessus du tableau).');
  const parCompte = new Map();
  let illisibles = 0, numerosIllisibles = 0, doublons = 0;
  for (const l of f.m.lignes) {
    if (l.num <= e.num) continue;
    const c = lireCompte(calcul.valeur(f.nom, e.compte, l.num));
    if (!c) continue; // tiers, banque, salariés, totaux : jetés
    if (c.illisible) { numerosIllisibles++; continue; }
    const d = enCentimes(calcul.valeur(f.nom, e.debit, l.num)), k = enCentimes(calcul.valeur(f.nom, e.credit, l.num));
    if (d === null || k === null) { illisibles++; continue; }
    if (parCompte.has(c.compte)) doublons++; // saut de page, report : on garde la dernière rangée
    parCompte.set(c.compte, { compte: c.compte, classe: Number(c.compte[0]), debit: d, credit: k });
  }
  if (illisibles) avertissements.push(`${illisibles} ligne(s) de la balance ont un montant illisible : elles sont ignorées.`);
  if (numerosIllisibles) avertissements.push(`${numerosIllisibles} ligne(s) de classe 6 ou 7 ont un numéro de compte illisible : elles sont ignorées.`);
  if (doublons) avertissements.push(`${doublons} compte(s) apparaissent plusieurs fois : je garde la dernière ligne de chacun.`);
  // un compte qui est le début d'un autre compte de la même balance est un sous-total : écarté
  const tous = [...parCompte.keys()];
  const sousTotaux = tous.filter((a) => tous.some((b) => b !== a && b.startsWith(a)));
  for (const a of sousTotaux) parCompte.delete(a);
  if (sousTotaux.length) avertissements.push(`${sousTotaux.length} compte(s) sont le début d'un autre compte (sous-total probable) : je les écarte.`);
  if (!parCompte.size) avertissements.push('Aucun compte de charges (6) ni de produits (7) n\'a été lu dans cette balance.');
  const comptes = [...parCompte.values()].map((x) => ({ ...x, solde: x.classe === 6 ? x.debit - x.credit : x.credit - x.debit }));
  return { nom, periode, comptes, avertissements };
}

const moisEntier = (n) => Number.isInteger(n) && n >= 1 && n <= 12;
function verifierBalance(b, ou) {
  exiger(objet(b) && Array.isArray(b.comptes), `La balance ${ou} est illisible (comptes attendus).`);
  for (const c of b.comptes) exiger(objet(c) && c.compte !== undefined && c.compte !== null && Number.isSafeInteger(c.solde), `Un compte de la balance ${ou} est illisible.`);
}

/** Montant du mois de chaque compte : solde de fin de mois − solde de fin du mois précédent (premier mois de l'exercice : le solde tel quel). Une différence négative est signalée, jamais corrigée. */
export function calculerMois(courante, precedente, { mois, moisDebutExercice = 1 } = {}) {
  verifierBalance(courante, 'du mois');
  if (precedente !== null && precedente !== undefined) verifierBalance(precedente, 'précédente');
  exiger(moisEntier(moisDebutExercice), 'Le mois de début d\'exercice doit être un numéro de 1 à 12.');
  exiger(mois === undefined || mois === null || moisEntier(mois), 'Le mois doit être un numéro de 1 à 12.');
  const m = mois ?? courante.periode?.fin.mois ?? null;
  const avertissements = [...(courante.avertissements ?? [])];
  const documents = { courante: courante.nom ?? null, precedente: precedente?.nom ?? null };
  if (!m) return { mois: null, montants: [], motif: 'Je ne sais pas de quel mois il s\'agit : indique le mois.', negatifs: [], documents, avertissements };
  if (courante.periode && courante.periode.fin.mois !== m) avertissements.push('La balance ne s\'arrête pas à la fin du mois demandé.');
  const premier = m === moisDebutExercice;
  if (!premier && !precedente) return { mois: m, montants: [], motif: MOTIF_PRECEDENTE_ABSENTE, negatifs: [], documents, avertissements };
  if (!premier) {
    avertissements.push(...(precedente.avertissements ?? []));
    const pc = courante.periode, pp = precedente.periode;
    if (pc && pp) {
      if (pp.fin.annee * 12 + pp.fin.mois !== pc.fin.annee * 12 + pc.fin.mois - 1) avertissements.push('La balance précédente ne s\'arrête pas à la fin du mois d\'avant.');
      if (cleDate(pp.debut) !== cleDate(pc.debut)) avertissements.push('Les deux balances ne commencent pas le même jour : elles ne sont peut-être pas du même exercice.');
    }
  }
  const soldes = (b) => new Map((b?.comptes ?? []).map((c) => [String(c.compte), c.solde]));
  const sc = soldes(courante), sp = premier ? new Map() : soldes(precedente);
  const montants = [];
  for (const compte of [...new Set([...sc.keys(), ...sp.keys()])].sort()) {
    const soldeCourant = sc.get(compte) ?? 0, soldePrecedent = premier ? null : (sp.get(compte) ?? 0);
    montants.push({ compte, montant: soldeCourant - (soldePrecedent ?? 0), soldeCourant, soldePrecedent });
  }
  const negatifs = montants.filter((x) => x.montant < 0).map((x) => ({ compte: x.compte, montant: x.montant }));
  if (negatifs.length) avertissements.push(`${negatifs.length} compte(s) ont une différence négative : je la laisse telle quelle, à vérifier.`);
  return { mois: m, montants, negatifs, documents, avertissements };
}

/**
 * Range les comptes sur les lignes du prévisionnel.
 *   lignes : [{ id, numero, numerosAppris?: [] }] (numero = écrit dans le fichier, parfois court ; absent s'il n'y en a pas)
 *   correspondances : [{ compte, ligneId }] apprises par réponse : elles l'emportent sur le préfixe ; deux pour un même compte : la plus récente (la dernière de la liste) gagne.
 * Un compte va sur la ligne dont un numéro est un PRÉFIXE du sien ; le plus long gagne ; à égalité entre deux lignes : une question. Un compte n'est compté qu'une fois.
 * Si le calcul du mois n'a donné aucun montant (`motif`), on rend ce motif et rien d'autre : pas de « absent » inventé.
 */
export function ranger(calcul, lignes, correspondances = []) {
  exiger(objet(calcul) && Array.isArray(calcul.montants), 'Le calcul du mois est illisible.');
  exiger(Array.isArray(lignes) && lignes.every((l) => objet(l) && l.id !== undefined && l.id !== null), 'Les lignes du prévisionnel sont illisibles.');
  exiger(Array.isArray(correspondances) && correspondances.every((c) => objet(c) && c.compte != null && c.ligneId != null), 'Les correspondances apprises sont illisibles.');
  if (calcul.motif) return { lignes: [], absentes: [], sansLigne: [], questions: [], motif: calcul.motif };
  const parLigne = new Map(lignes.map((l) => [l.id, { ligneId: l.id, montant: 0, comptes: [], soldeCourant: 0, soldePrecedent: calcul.montants.some((x) => x.soldePrecedent !== null) ? 0 : null, negatif: false, absent: false, documents: calcul.documents }]));
  const sansLigne = [], questions = [], vus = new Set();
  const numeros = lignes.map((l) => ({ id: l.id, liste: [l.numero, ...(l.numerosAppris ?? [])].map((n) => String(n ?? '').replace(/\s+/g, '')).filter(Boolean) }));
  const enQuestion = new Set();
  for (const x0 of calcul.montants) {
    const x = { ...x0, compte: String(x0.compte) };
    if (vus.has(x.compte)) continue; // un compte n'est compté qu'une fois
    vus.add(x.compte);
    let cible = null;
    const appris = [...correspondances].reverse().find((c) => String(c.compte) === x.compte && parLigne.has(c.ligneId));
    if (appris) cible = appris.ligneId;
    else {
      let meilleur = 0, ex = [];
      for (const n of numeros) {
        const longueur = Math.max(0, ...n.liste.filter((p) => x.compte.startsWith(p)).map((p) => p.length));
        if (longueur > meilleur) { meilleur = longueur; ex = [n.id]; } else if (longueur === meilleur && longueur > 0) ex.push(n.id);
      }
      if (ex.length > 1) { questions.push({ id: `compte:${x.compte}`, type: 'compte-sur-ligne', compte: x.compte, montant: x.montant, lignesCandidates: ex, texte: `Le compte ${x.compte} correspond à ${ex.length} lignes : laquelle ?` }); ex.forEach((i) => enQuestion.add(i)); continue; }
      if (ex.length === 1) cible = ex[0];
    }
    if (cible === null) { sansLigne.push({ compte: x.compte, montant: x.montant }); continue; }
    const l = parLigne.get(cible);
    l.montant += x.montant; l.soldeCourant += x.soldeCourant;
    if (x.soldePrecedent !== null) l.soldePrecedent = (l.soldePrecedent ?? 0) + x.soldePrecedent;
    l.comptes.push({ compte: x.compte, montant: x.montant, soldeCourant: x.soldeCourant, soldePrecedent: x.soldePrecedent });
    if (x.montant < 0) l.negatif = true;
  }
  const rangees = [], absentes = [];
  for (const l of lignes) {
    const r = parLigne.get(l.id);
    const aUnNumero = numeros.find((n) => n.id === l.id).liste.length > 0 || correspondances.some((c) => c.ligneId === l.id);
    if (r.comptes.length) { rangees.push(r); continue; }
    if (aUnNumero && !enQuestion.has(l.id)) absentes.push({ ligneId: l.id, montant: null, absent: true, motif: 'Ce compte n\'apparaît pas dans la balance de ce mois.' });
  }
  return { lignes: rangees, absentes, sansLigne, questions };
}

/** La réponse à une question « compte sur ligne », sous forme enregistrable. */
export function repondreCompte(question, ligneId) {
  exiger(objet(question) && Array.isArray(question.lignesCandidates), 'Cette question est illisible.');
  exiger(question.lignesCandidates.includes(ligneId), 'Cette ligne n\'est pas une des lignes proposées.');
  return { compte: question.compte, ligneId };
}
