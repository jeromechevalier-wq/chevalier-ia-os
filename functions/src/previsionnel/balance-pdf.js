// Prévisionnel PR 11 : lire une balance comptable déposée en PDF. Code PUR (aucune base, aucun réseau, aucun appel d'IA).
// NON VÉRIFIÉ sur une vraie balance PDF (jamais essayé : seule une balance fabriquée a servi) ; le repli est la balance en Excel (PR 3) ou la saisie à la main.
// Montants en CENTIMES entiers. Seuls les comptes de classes 6 et 7 sont gardés ; aucun libellé de compte n'est gardé ni rendu.
//
// Entrée : `pages` = [page] ; page = [rangée] (de haut en bas) ; rangée = [{ x, w, t }] (de gauche à droite : position, largeur, texte). Les positions viennent du lecteur de PDF
// (base/previsionnel-balance-pdf.js) : sans elles, une case vide (crédit absent) décalerait les colonnes.
//   1. lireBalancePdf(pages)      → la lecture par le CODE : les comptes lus, les rangées qu'il ne sait pas ranger (`repli` : numéro de compte et nombres, rien d'autre), les comptes illisibles.
//   2. finaliserBalancePdf(lecture, reponses) → ajoute ce que l'IA a répondu pour le repli (reponses : [{ compte, debit, credit }] en centimes, ou rien), retire les sous-totaux,
//      contrôle le total imprimé, rend { comptes, avertissements, controle, nonLus, ... } au même format que lireBalance (PR 3).
import { reconnaitreColonne, texteEnCentimes, lirePeriode } from './balance.js';

export const MESSAGE_SCAN = 'Lecture impossible : demande la balance en Excel ou saisis les montants.';
export const MESSAGE_COLONNES = 'Lecture impossible : je ne trouve pas les colonnes du compte, du débit et du crédit dans cette balance.';
/** Au plus 8 nombres par rangée, 300 rangées de repli : au-delà, la rangée n'est pas lue (jamais deviné). */
export const NOMBRES_MAX_PAR_RANGEE = 8;
export const REPLI_MAX = 40;   // au-delà de 40 rangées ambiguës : non lues, sans appel (une lecture qui en demande davantage n'est pas fiable)

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[°º.\/\-_:()'’]/g, ' ').replace(/\s+/g, ' ').trim();
const joursDuMois = (annee, mois) => new Date(Date.UTC(annee, mois, 0)).getUTCDate();
const centre = (c) => c.x + (c.w || 0) / 2;
const texteDeRangee = (r) => r.map((c) => c.t).join(' ');
/** Un montant écrit dans une cellule, avec le signe devant, entre parenthèses ou DERRIÈRE (« 234,56- »). null si on ne le comprend pas. */
export function montantPdf(t) {
  const s = String(t).trim();
  const fin = /^(.*\d)\s*[-–]$/.exec(s);
  const c = texteEnCentimes(fin ? `-${fin[1]}` : s);
  return c;
}

/** Une cellule de compte : « 601000 », « 601000 Achats 1 » (numéro en tête, 3 à 12 chiffres). Rend le numéro ou null. */
function numeroDeCompte(texte) {
  if (/^\s*[\d\s.]+,\d{2}\s*[-–]?\s*$/.test(texte)) return null;   // « 650 000,00 » est un montant, pas le compte 650
  const m = /^\s*(\d{3,12})(?!\d)(?:[\s.,;:\-–]|$)/.exec(texte) ?? /^\s*(\d{1,3}(?:[ .]\d{3})+)(?!\d)(?:\s|$)/.exec(texte);
  if (!m) return null;
  const chiffres = m[1].replace(/[ .]/g, '');
  return /^\d{3,12}$/.test(chiffres) ? chiffres : null;
}

/** La rangée des titres de colonnes : { groupes: [{ type, solde, centre }] } ou null. Deux cellules voisines sont jointes si c'est elles ensemble qui se reconnaissent (« Solde » « débiteur »). */
function entete(rangee) {
  const groupes = [];
  for (let i = 0; i < rangee.length; i += 1) {
    const c = rangee[i];
    let r = reconnaitreColonne(c.t), fin = i;
    if (!r && i + 1 < rangee.length) { const ensemble = reconnaitreColonne(`${c.t} ${rangee[i + 1].t}`); if (ensemble) { r = ensemble; fin = i + 1; } }
    const droit = rangee[fin];
    groupes.push({ type: r?.type ?? 'autre', solde: r?.solde === true, centre: (c.x + droit.x + (droit.w || 0)) / 2 });
    i = fin;
  }
  const a = (t) => groupes.some((g) => g.type === t);
  if (!a('compte') || !a('debit') || !a('credit')) return null;
  const soldes = groupes.some((g) => g.type === 'debit' && g.solde) && groupes.some((g) => g.type === 'credit' && g.solde);
  const dernier = (t) => { const l = groupes.filter((g) => g.type === t && (soldes ? g.solde : !g.solde)); return l.at(-1) ?? groupes.filter((g) => g.type === t).at(-1); };
  return { groupes, debit: dernier('debit'), credit: dernier('credit'), plusieurs: !soldes && (groupes.filter((g) => g.type === 'debit' && !g.solde).length > 1 || groupes.filter((g) => g.type === 'credit' && !g.solde).length > 1) };
}

/** Les cellules de montant d'une rangée (après la cellule du compte), rangées dans les colonnes du titre. { debit, credit, ambigu, nombres, illisible } */
function lireMontants(rangee, e) {
  const centres = e.groupes.map((g) => g.centre);
  const argent = e.groupes.filter((g) => g.type === 'debit' || g.type === 'credit').map((g) => g.centre).sort((a, b) => a - b);
  const pas = argent.length > 1 ? Math.min(...argent.slice(1).map((v, k) => v - argent[k])) : 60;
  const gauche = argent[0] - pas / 2;   // à gauche de cette limite, on est dans les libellés : un nombre qui y traîne (« … 2026 ») n'est jamais un montant
  const sortie = { debit: [], credit: [], ambigu: false, nombres: [], illisible: false, horsColonnes: false, celluleDebit: null, celluleCredit: null };
  for (const [k, c] of rangee.slice(1).entries()) {   // la première cellule porte le compte ; `k + 1` : le rang de la cellule dans la rangée (PR 12 : le surlignage cadre CETTE cellule)
    if (!/\d/.test(c.t)) continue;
    const distances = centres.map((k, i) => ({ i, d: Math.abs(centre(c) - k) })).sort((a, b) => a.d - b.d);
    const proche = distances[0], second = distances[1];
    const groupe = e.groupes[proche.i];
    const enArgent = groupe.type === 'debit' || groupe.type === 'credit';
    if (!/^[\s\d.,()\-–€]+$/.test(c.t)) {
      // du texte mêlé de chiffres dans une colonne de débit ou de crédit (« 1 2x3,00 ») : un montant abîmé, jamais deviné ; le compte sera dit « non lu »
      const lettres = (c.t.match(/[A-Za-zÀ-ÿ]/g) ?? []).length, nb = (c.t.match(/\d/g) ?? []).length;
      if (enArgent && centre(c) >= gauche && nb >= 3 && lettres <= 2) sortie.illisible = true;
      continue;
    }
    if (centre(c) < gauche && !/,\d{2}\s*[-–]?$/.test(c.t.trim())) continue;   // morceau numérique de libellé, sans centimes
    if (groupe.type === 'compte' || groupe.type === 'libelle') continue;
    const montant = montantPdf(c.t);
    if (!enArgent) { if (montant !== null) sortie.horsColonnes = true; continue; }   // un montant d'une autre colonne (soldes d'avant…) : pas le nôtre
    if (montant === null) { sortie.illisible = true; continue; }
    sortie.nombres.push(montant);
    if (second && proche.d > 0.7 * second.d && (second.i !== proche.i) && ['debit', 'credit'].includes(e.groupes[second.i].type)) sortie.ambigu = true;
    if (groupe === e.debit) { sortie.debit.push(montant); sortie.celluleDebit ??= k + 1; }
    else if (groupe === e.credit) { sortie.credit.push(montant); sortie.celluleCredit ??= k + 1; }
    else sortie.horsColonnes = true;
  }
  if (sortie.debit.length > 1 || sortie.credit.length > 1) sortie.ambigu = true;
  return sortie;
}

/**
 * Lit la balance par le code. Rend :
 *   { scan: true } si aucun texte ; { colonnesIntrouvables: true } si aucun titre de colonnes reconnu ;
 *   sinon { periode, lus: Map compte → { compte, debit, credit }, repli: [{ compte, nombres (centimes), texte (la rangée) et pos [page, rangée] : pour la garde seulement, jamais gardés ni rendus }], nonLus: [comptes 6/7 sans montant sûr],
 *           positions: Map compte → { debit: [page, rangée, cellule] | null, credit: … } (PR 12), autres: { debit, credit } (somme des autres classes, nombres seuls), imprimes: { general, classes }, avertissements }.
 */
export function lireBalancePdf(pages, { moisDebutExercice = 1 } = {}) {
  const avertissements = [];
  const toutesLesRangees = pages.flat();
  if (!toutesLesRangees.some((r) => r.some((c) => String(c.t ?? '').trim()))) return { scan: true };
  let layout = null, premiereEntete = null;
  const textesHaut = [];
  const lus = new Map(), repli = [], nonLus = [];
  const positions = new Map();   // PR 12 : par compte lu, la cellule retenue comme débit et comme crédit : [page, rangée, cellule] (la dernière rangée du compte, comme `lus`)
  const autresParCompte = new Map();   // classes 1 à 5 : par compte, pour ne compter qu'une fois les sous-totaux
  const imprimes = { general: null, classes: new Map() };
  let plusieursColonnes = false, sansTitres = 0;
  for (let pi = 0; pi < pages.length; pi += 1) {
    const page = pages[pi];
    for (let ri = 0; ri < page.length; ri += 1) {
      const rangee = page[ri];
      if (!rangee.length) continue;
      const e = entete(rangee);
      if (e) { layout = e; premiereEntete ??= e; plusieursColonnes ||= e.plusieurs; continue; }
      const premier = norm(rangee[0].t);
      if (premiereEntete === null) { textesHaut.push(texteDeRangee(rangee)); }
      const compte = numeroDeCompte(rangee[0].t);
      // un total imprimé : « TOTAL », « TOTAL GENERAL », « TOTAL CLASSE 6 » (jamais « total page » ni « report », qui ne sont pas le total de la balance)
      if (!compte && /^tota(l|ux)\b/.test(premier) && layout) {
        const tout = norm(texteDeRangee(rangee));
        if (/\b(page|report|reports)\b/.test(tout)) continue;
        const m = lireMontants(rangee, layout);
        if (m.ambigu || m.illisible || m.debit.length !== 1 || m.credit.length !== 1) continue;
        const classe = /classe\s*(\d)/.exec(tout);
        if (classe) imprimes.classes.set(Number(classe[1]), { debit: m.debit[0], credit: m.credit[0] });
        else if (!/\d/.test(rangee.filter((c) => !/^[\s\d.,()\-–€]+$/.test(c.t)).map((c) => c.t).join(' '))) imprimes.general = { debit: m.debit[0], credit: m.credit[0] };   // « total général » seulement : un libellé avec un chiffre n'est pas LE total
        continue;
      }
      if (!compte) continue;
      const classe = Number(compte[0]);
      const interesse = classe === 6 || classe === 7;
      if (!layout) {
        // aucun titre de colonnes encore vu : on ne sait pas quelle colonne est quoi, le compte est « non lu » (aucun repli, rien n'est envoyé à une IA)
        if (interesse && compte.length >= 3 && rangee.slice(1).some((c) => /\d/.test(c.t))) { nonLus.push(compte); sansTitres += 1; }
        continue;
      }
      const m = lireMontants(rangee, layout);
      if (!m.nombres.length && !m.illisible) continue;   // un titre de compte sans montant (« 601 ACHATS »)
      if (m.illisible) { if (interesse) nonLus.push(compte); continue; }
      if (m.ambigu) {
        if (interesse) { if (m.nombres.length <= NOMBRES_MAX_PAR_RANGEE) repli.push({ compte, nombres: m.nombres, texte: texteDeRangee(rangee), pos: [pi, ri] }); else nonLus.push(compte); }
        continue;
      }
      const debit = m.debit[0] ?? 0, credit = m.credit[0] ?? 0;
      if (interesse) {
        if (lus.has(compte)) avertissements.push(`Le compte ${compte} apparaît plusieurs fois : je garde la dernière rangée.`);
        lus.set(compte, { compte, debit, credit });
        positions.set(compte, { debit: m.celluleDebit ? [pi, ri, m.celluleDebit] : null, credit: m.celluleCredit ? [pi, ri, m.celluleCredit] : null });
      } else autresParCompte.set(compte, { debit, credit });
    }
  }
  if (!premiereEntete) return { colonnesIntrouvables: true, nonLus: [...new Set(nonLus)].sort() };
  if (plusieursColonnes) avertissements.push('Plusieurs colonnes « Débit » ou « Crédit » : je lis les dernières, à vérifier.');
  if (sansTitres) avertissements.push('Je n\'ai pas reconnu les titres des colonnes sur une partie de la balance : les comptes de cette partie ne sont pas lus.');
  // la période : écrite en haut de la première page (« du … au … »)
  const periode = lirePeriode(textesHaut.slice(0, 40), []) ?? lirePeriode(pages[0]?.slice(0, 40).map(texteDeRangee) ?? [], []);
  if (periode) {
    if (periode.debut.jour !== 1 || periode.debut.mois !== moisDebutExercice) avertissements.push('La période ne commence pas au début de l\'exercice : le calcul du mois peut être faux.');
    if (periode.fin.jour !== joursDuMois(periode.fin.annee, periode.fin.mois)) avertissements.push('La période ne finit pas en fin de mois : le calcul du mois peut être faux.');
  } else avertissements.push('Je ne trouve pas la période de la balance (« du … au … » ou deux dates en haut de la première page).');
  // classes 1 à 5 : on n'ajoute que les comptes qui ne sont le début d'aucun autre (un sous-total « 40 » n'est pas compté en plus de « 401000 »)
  const noms = [...autresParCompte.keys()];
  const autres = { debit: 0, credit: 0 };
  for (const [k, v] of autresParCompte) if (!noms.some((o) => o !== k && o.startsWith(k))) { autres.debit += v.debit; autres.credit += v.credit; }
  const trop = repli.length > REPLI_MAX;   // plus de 40 rangées ambiguës : aucune n'est envoyée, toutes restent « non lues »
  return { periode, lus, positions, repli: trop ? [] : repli, nonLus: [...new Set([...nonLus, ...(trop ? repli.map((r) => r.compte) : [])])].sort(), autres, imprimes, avertissements };
}

const euros = (c) => `${(c / 100).toFixed(2).replace('.', ',')} €`;

/**
 * Termine la lecture : intègre les réponses de l'IA (`reponses` : [{ compte, debit, credit }] en centimes, déjà vérifiées par l'appelant), écarte les sous-totaux, calcule les soldes, contrôle le
 * total imprimé. Rend { periode, comptes: [{ compte, classe, debit, credit, solde }], comptesIA: [comptes lus par l'IA], nonLus, controle, avertissements }.
 * `controle` : { statut: 'egal' | 'ecart' | 'absent' | 'incomplet', texte } ; 'ecart' : le total des rangées lues n'est pas le total imprimé (avertissement qui le dit, rien n'est corrigé).
 */
export function finaliserBalancePdf(lecture, reponses = []) {
  const avertissements = [...lecture.avertissements];
  const lus = new Map(lecture.lus);
  const comptesIA = [];
  const demandes = new Set(lecture.repli.map((r) => r.compte));
  for (const r of reponses) if (demandes.has(r.compte)) { lus.set(r.compte, { compte: r.compte, debit: r.debit, credit: r.credit }); comptesIA.push(r.compte); }
  const nonLus = [...new Set([...lecture.nonLus, ...[...demandes].filter((c) => !comptesIA.includes(c))])].sort();
  // un compte qui est le début d'un autre compte de la même balance est un sous-total : écarté
  const tous = [...lus.keys()];
  const sousTotaux = tous.filter((a) => tous.some((b) => b !== a && b.startsWith(a)));
  for (const a of sousTotaux) lus.delete(a);
  if (sousTotaux.length) avertissements.push(`${sousTotaux.length} compte(s) sont le début d'un autre compte (sous-total probable) : je les écarte.`);
  if (!lus.size) avertissements.push('Aucun compte de charges (6) ni de produits (7) n\'a été lu dans cette balance.');
  const comptes = [...lus.values()].map((x) => { const classe = Number(x.compte[0]); return { ...x, classe, solde: classe === 6 ? x.debit - x.credit : x.credit - x.debit }; }).sort((a, b) => (a.compte < b.compte ? -1 : 1));
  if (nonLus.length) avertissements.push(`Comptes non lus : ${nonLus.slice(0, 20).join(', ')}${nonLus.length > 20 ? ` et ${nonLus.length - 20} autres` : ''}. Saisis ces montants à la main ou dépose la balance en Excel.`);
  // le total imprimé
  const somme = (liste, cle) => liste.reduce((n, x) => n + x[cle], 0);
  let controle;
  const { general, classes } = lecture.imprimes;
  if (nonLus.length) controle = { statut: 'incomplet', texte: 'Le total imprimé n\'est pas contrôlé : des comptes n\'ont pas pu être lus.' };
  else if (!general && !classes.size) controle = { statut: 'absent', texte: 'Je n\'ai pas trouvé le total imprimé de la balance : la lecture n\'est pas contrôlée.' };
  else {
    const ecarts = [];
    if (general) {
      const d = somme(comptes, 'debit') + lecture.autres.debit, c = somme(comptes, 'credit') + lecture.autres.credit;
      if (d !== general.debit || c !== general.credit) ecarts.push(`total général : lu ${euros(d)} au débit et ${euros(c)} au crédit, imprimé ${euros(general.debit)} et ${euros(general.credit)}`);
    }
    for (const [classe, imprime] of classes) {
      if (classe !== 6 && classe !== 7) continue;   // les autres classes ne sont pas gardées
      const liste = comptes.filter((x) => x.classe === classe);
      const d = somme(liste, 'debit'), c = somme(liste, 'credit');
      if (d !== imprime.debit || c !== imprime.credit) ecarts.push(`total de la classe ${classe} : lu ${euros(d)} et ${euros(c)}, imprimé ${euros(imprime.debit)} et ${euros(imprime.credit)}`);
    }
    controle = ecarts.length
      ? { statut: 'ecart', texte: `Le total des comptes lus ne correspond pas au total imprimé (${ecarts.join(' ; ')}). Vérifie la balance avant de t'y fier.` }
      : { statut: 'egal', texte: 'Le total des comptes lus correspond au total imprimé.' };
  }
  if (controle.statut === 'ecart' || controle.statut === 'absent') avertissements.push(controle.texte);
  return { periode: lecture.periode, comptes, comptesIA, nonLus, controle, avertissements };
}

/** La période seule d'une balance PDF (pour dire de quel mois elle est, sans rien lire d'autre). null si elle ne se lit pas. */
export function periodeBalancePdf(pages) {
  const haut = pages[0]?.slice(0, 40).map(texteDeRangee) ?? [];
  return lirePeriode(haut, []);
}
