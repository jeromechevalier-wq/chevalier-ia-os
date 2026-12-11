// Prévisionnel PR 3 : lire une balance comptable (.xlsx), garder les classes 6 et 7, calculer le montant d'un mois, le ranger sur les lignes du prévisionnel.
// Code PUR (aucune base, aucun réseau). Montants en CENTIMES entiers, jamais de calcul en nombres à virgule.
// NON VÉRIFIÉ sur de vrais mois : le calcul « solde de fin de mois − solde du mois précédent » repose sur l'hypothèse d'une balance CUMULÉE depuis le début de
// l'exercice ; à confirmer avec de vraies balances avant de s'y fier.
//
//   lireBalance(octets, { nom?, moisDebutExercice? }) → { nom, nomFeuille, periode: { debut, fin } | null, comptes: [{ compte, classe, debit, credit, solde }], avertissements }
//   calculerMois(courante, precedente, { mois?, moisDebutExercice? }) → { mois, montants: [{ compte, montant, soldeCourant, soldePrecedent }], motif?, negatifs, documents, avertissements }
//   ranger(calcul, lignes, correspondances) → { lignes, absentes, sansLigne, questions }
import { ouvrirClasseur } from './classeur.js';
import { Calcul } from './calcul.js';
import { ErreurPrevisionnel } from './erreurs.js';

export const MOTIF_PRECEDENTE_ABSENTE = 'Il faut aussi la balance du mois précédent : la balance additionne depuis janvier.';
export const MESSAGE_LECTURE_IMPOSSIBLE = 'Lecture impossible : je ne trouve pas les colonnes du compte, du débit et du crédit dans cette balance.';

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[°º.\/\-_:()'’]/g, ' ').replace(/\s+/g, ' ').trim();

/** LA fonction qui reconnaît une colonne par son titre (à corriger ici si une balance a d'autres titres). Rend 'compte' | 'debit' | 'credit' | 'libelle' | null ; `solde` = vrai pour « Solde débiteur / créditeur ». */
export function reconnaitreColonne(titre) {
  const t = norm(titre);
  if (!t) return null;
  if (/(^| )(intitule|libelle|designation)( |$)/.test(t) || t === 'nom') return { type: 'libelle', solde: false };
  if (/(^| )(debit|debiteur|debiteurs)( |$)/.test(t)) return { type: 'debit', solde: /(^| )solde/.test(t) };
  if (/(^| )(credit|crediteur|crediteurs)( |$)/.test(t)) return { type: 'credit', solde: /(^| )solde/.test(t) };
  if (/(^| )(compte|cpte|numero|num)( |$)/.test(t) || /^n (de )?compte$/.test(t)) return { type: 'compte', solde: false };
  return null;
}

/** Texte → centimes entiers, sans nombre à virgule (« 1 234,56 » → 123456). null si ce n'est pas un montant. */
function texteEnCentimes(s) {
  const t = String(s).replace(/[\s ]/g, '').replace(/€/g, '');
  const m = /^([+-]?)(\d+)(?:[.,](\d{1,2}))?$/.exec(t);
  if (!m) return null;
  const c = Number(m[2]) * 100 + Number((m[3] ?? '').padEnd(2, '0') || 0);
  return m[1] === '-' ? -c : c;
}
function enCentimes(v) {
  if (v == null || v === '') return 0;
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v) : null; // le lecteur du classeur donne déjà des centimes
  if (typeof v === 'string') return texteEnCentimes(v);
  return null;
}
function enCompte(v) {
  if (typeof v === 'number') return Number.isInteger(v / 100) && v > 0 ? String(v / 100) : null;
  const t = String(v ?? '').replace(/\s+/g, '');
  return /^\d{3,}$/.test(t) ? t : null;
}

const joursDuMois = (annee, mois) => new Date(Date.UTC(annee, mois, 0)).getUTCDate();
function lireDates(valeur) {
  const sortie = [];
  if (typeof valeur === 'number') {
    const n = valeur / 100;
    if (Number.isInteger(n) && n > 36500 && n < 73000) { const d = new Date(Date.UTC(1899, 11, 30) + n * 86400000); sortie.push({ annee: d.getUTCFullYear(), mois: d.getUTCMonth() + 1, jour: d.getUTCDate() }); }
    return sortie;
  }
  if (typeof valeur !== 'string') return sortie;
  for (const m of valeur.matchAll(/(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4}|\d{2})(?!\d)/g)) sortie.push({ annee: m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]), mois: Number(m[2]), jour: Number(m[1]) });
  for (const m of valeur.matchAll(/(\d{4})-(\d{2})-(\d{2})/g)) sortie.push({ annee: Number(m[1]), mois: Number(m[2]), jour: Number(m[3]) });
  return sortie.filter((d) => d.mois >= 1 && d.mois <= 12 && d.jour >= 1 && d.jour <= 31);
}

function trouverEntete(calcul, f) {
  const lignes = f.m.lignes.slice(0, 60);
  for (const l of lignes) {
    const col = { compte: [], debit: [], credit: [], libelle: [] };
    for (const c of l.cellules) {
      const v = calcul.valeur(f.nom, c.col, l.num);
      if (typeof v !== 'string') continue;
      const r = reconnaitreColonne(v);
      if (r) col[r.type].push({ col: c.col, solde: r.solde });
    }
    if (!col.compte.length || !col.debit.length || !col.credit.length) continue;
    // si les deux « Solde débiteur / créditeur » existent on les prend (ils tiennent compte de tout), sinon les colonnes de mouvements
    const soldes = col.debit.some((x) => x.solde) && col.credit.some((x) => x.solde);
    const choisir = (liste) => (soldes ? liste.find((x) => x.solde) : liste.find((x) => !x.solde) ?? liste[0]);
    return { num: l.num, compte: col.compte[0].col, debit: choisir(col.debit).col, credit: choisir(col.credit).col };
  }
  return null;
}

/** Lit une balance. Ne garde que les comptes des classes 6 et 7 (le reste est jeté dès la lecture) ; les libellés de comptes ne sont pas gardés. */
export function lireBalance(octets, { nom = null, moisDebutExercice = 1 } = {}) {
  const cl = ouvrirClasseur(octets);
  const calcul = new Calcul(cl);
  for (const f of calcul.feuilles.values()) {
    const e = trouverEntete(calcul, f);
    if (!e) continue;
    const avertissements = [];
    // la période : deux dates écrites au-dessus du tableau (ou dans le nom de l'onglet)
    const dates = [];
    for (const l of f.m.lignes) { if (l.num >= e.num) break; for (const c of l.cellules) dates.push(...lireDates(calcul.valeur(f.nom, c.col, l.num))); }
    if (dates.length < 2) dates.push(...lireDates(f.nom));
    const cle = (d) => d.annee * 10000 + d.mois * 100 + d.jour;
    let periode = null;
    if (dates.length >= 2) { const tri = [...dates].sort((a, b) => cle(a) - cle(b)); periode = { debut: tri[0], fin: tri[tri.length - 1] }; }
    else avertissements.push('Je ne trouve pas la période de la balance (deux dates au-dessus du tableau).');
    if (periode) {
      if (periode.debut.jour !== 1 || periode.debut.mois !== moisDebutExercice) avertissements.push('La période ne commence pas au début de l\'exercice : le calcul du mois peut être faux.');
      if (periode.fin.jour !== joursDuMois(periode.fin.annee, periode.fin.mois)) avertissements.push('La période ne finit pas en fin de mois : le calcul du mois peut être faux.');
    }
    const parCompte = new Map();
    let illisibles = 0;
    for (const l of f.m.lignes) {
      if (l.num <= e.num) continue;
      const c = enCompte(calcul.valeur(f.nom, e.compte, l.num));
      if (!c || (c[0] !== '6' && c[0] !== '7')) continue; // tiers, banque, salariés, totaux : jetés
      const d = enCentimes(calcul.valeur(f.nom, e.debit, l.num)), k = enCentimes(calcul.valeur(f.nom, e.credit, l.num));
      if (d === null || k === null) { illisibles++; continue; }
      const x = parCompte.get(c) ?? { compte: c, classe: Number(c[0]), debit: 0, credit: 0 };
      x.debit += d; x.credit += k; parCompte.set(c, x);
    }
    if (illisibles) avertissements.push(`${illisibles} ligne(s) de la balance ont un montant illisible : elles sont ignorées.`);
    const comptes = [...parCompte.values()].map((x) => ({ ...x, solde: x.classe === 6 ? x.debit - x.credit : x.credit - x.debit }));
    return { nom, nomFeuille: f.nom, periode, comptes, avertissements };
  }
  throw new ErreurPrevisionnel('balance_illisible', MESSAGE_LECTURE_IMPOSSIBLE);
}

/** Montant du mois de chaque compte : solde de fin de mois − solde de fin du mois précédent (premier mois de l'exercice : le solde tel quel). Une différence négative est signalée, jamais corrigée. */
export function calculerMois(courante, precedente, { mois, moisDebutExercice = 1 } = {}) {
  const m = mois ?? courante.periode?.fin.mois ?? null;
  const avertissements = [...(courante.avertissements ?? [])];
  const documents = { courante: courante.nom ?? null, precedente: precedente?.nom ?? null };
  if (!m) return { mois: null, montants: [], motif: 'Je ne sais pas de quel mois il s\'agit : indique le mois.', negatifs: [], documents, avertissements };
  if (courante.periode && courante.periode.fin.mois !== m) avertissements.push('La balance ne s\'arrête pas à la fin du mois demandé.');
  const premier = m === moisDebutExercice;
  if (!premier && !precedente) return { mois: m, montants: [], motif: MOTIF_PRECEDENTE_ABSENTE, negatifs: [], documents, avertissements };
  if (!premier) {
    avertissements.push(...(precedente.avertissements ?? []));
    const attendu = m === 1 ? 12 : m - 1;
    if (precedente.periode && precedente.periode.fin.mois !== attendu) avertissements.push('La balance précédente ne s\'arrête pas à la fin du mois d\'avant.');
  }
  const soldes = (b) => new Map((b?.comptes ?? []).map((c) => [c.compte, c.solde]));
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
 *   correspondances : [{ compte, ligneId }] apprises par réponse : elles l'emportent sur le préfixe.
 * Un compte va sur la ligne dont un numéro est un PRÉFIXE du sien ; le plus long gagne ; à égalité entre deux lignes : une question. Un compte n'est compté qu'une fois.
 */
export function ranger(calcul, lignes, correspondances = []) {
  const parLigne = new Map(lignes.map((l) => [l.id, { ligneId: l.id, montant: 0, comptes: [], soldeCourant: 0, soldePrecedent: calcul.montants.some((x) => x.soldePrecedent !== null) ? 0 : null, negatif: false, absent: false, documents: calcul.documents }]));
  const sansLigne = [], questions = [], vus = new Set();
  const numeros = lignes.map((l) => ({ id: l.id, liste: [l.numero, ...(l.numerosAppris ?? [])].map((n) => String(n ?? '').replace(/\s+/g, '')).filter(Boolean) }));
  for (const x of calcul.montants) {
    if (vus.has(x.compte)) continue; // un compte n'est compté qu'une fois
    vus.add(x.compte);
    let cible = null;
    const appris = correspondances.find((c) => c.compte === x.compte && parLigne.has(c.ligneId));
    if (appris) cible = appris.ligneId;
    else {
      let meilleur = 0, ex = [];
      for (const n of numeros) {
        const longueur = Math.max(0, ...n.liste.filter((p) => x.compte.startsWith(p)).map((p) => p.length));
        if (longueur > meilleur) { meilleur = longueur; ex = [n.id]; } else if (longueur === meilleur && longueur > 0) ex.push(n.id);
      }
      if (ex.length > 1) { questions.push({ id: `compte:${x.compte}`, type: 'compte-sur-ligne', compte: x.compte, montant: x.montant, lignesCandidates: ex, texte: `Le compte ${x.compte} correspond à ${ex.length} lignes : laquelle ?` }); continue; }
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
    if (aUnNumero) absentes.push({ ligneId: l.id, montant: null, absent: true, motif: 'Aucun compte de cette ligne dans la balance.' });
  }
  return { lignes: rangees, absentes, sansLigne, questions };
}

/** La réponse à une question « compte sur ligne », sous forme enregistrable. */
export function repondreCompte(question, ligneId) {
  if (!question.lignesCandidates.includes(ligneId)) throw new Error('Cette ligne n\'est pas une des lignes proposées.');
  return { compte: question.compte, ligneId };
}
