// Comprendre un prévisionnel : quel onglet, quelles colonnes de mois, quelles lignes, quelles rubriques (un titre dont une formule additionne le bloc qui suit).
import { Calcul, enCentimes } from './calcul.js';
import { analyser, referencesDe, numVersCol } from '../excel-commun/formules.js';
import { cellule as trouverCellule } from '../excel-commun/feuille.js';
import { ErreurPrevisionnel } from '../excel-commun/erreurs.js';
import { lireStyles } from './couleurs.js';
import { lireAttributs, lireBalise } from '../excel-commun/xml.js';

export const MOIS = ['JANVIER', 'FEVRIER', 'MARS', 'AVRIL', 'MAI', 'JUIN', 'JUILLET', 'AOUT', 'SEPTEMBRE', 'OCTOBRE', 'NOVEMBRE', 'DECEMBRE'];
export const MESSAGE_MOIS = 'Je ne retrouve pas les colonnes des mois : rien n\'a été écrit.';
const sansAccent = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toUpperCase();

/** Numéro du mois (1 à 12) si le texte est un nom de mois (« Février », « AOÛT », « décembre 2026 »), sinon 0. */
export function numeroDuMois(texte) {
  const t = sansAccent(texte);
  for (let i = 0; i < 12; i++) {
    if (t === MOIS[i]) return i + 1;
    if (t.startsWith(MOIS[i]) && /[\s\d\-/.]/.test(t[MOIS[i].length])) return i + 1;
  }
  return 0;
}

function trouverEnteteMois(calcul, f) {
  for (const l of f.m.lignes) {
    const col = {};
    for (const c of l.cellules) {
      const v = calcul.brut(f, c);
      if (typeof v !== 'string') continue;
      const n = numeroDuMois(v);
      if (n && col[n] === undefined) col[n] = c.col;
    }
    if (Object.keys(col).length === 12) return { ligne: l.num, colonnes: col };
  }
  return null;
}

/** Choisit l'onglet du prévisionnel : celui qui a les 12 mois dans une même ligne. */
export function choisirOnglet(calcul) {
  const candidats = [];
  for (const f of calcul.feuilles.values()) { const e = trouverEnteteMois(calcul, f); if (e) candidats.push({ f, entete: e }); }
  if (!candidats.length) throw new ErreurPrevisionnel('mois_introuvables', MESSAGE_MOIS);
  if (candidats.length > 1) {
    const noms = candidats.map((c) => `« ${c.f.nom} »`);
    throw new ErreurPrevisionnel('plusieurs_onglets', `Plusieurs onglets ont les colonnes des mois (${noms.join(' et ')}) : dis-moi lequel utiliser. Rien n'a été écrit.`, { onglets: candidats.map((c) => c.f.nom) });
  }
  return candidats[0];
}

const texteNormal = (v) => (typeof v === 'string' ? v.trim() : '');
function valeurCompte(calcul, f, c) {
  if (!c) return null;
  const v = calcul.brut(f, c);
  if (typeof v === 'number') return Number.isInteger(v / 100) && v >= 0 ? String(v / 100) : null;
  const t = texteNormal(v).replace(/\s+/g, '');
  return /^\d{3,10}$/.test(t) ? t : null;
}

function colonneComptes(calcul, f, entete, colsMois) {
  const m = new Set(Object.values(colsMois));
  const premierMois = Math.min(...m);
  for (let r = Math.max(1, entete.ligne - 2); r <= entete.ligne; r++) {
    for (const c of f.m.parLigne.get(r)?.cellules ?? []) if (c.col < premierMois && !m.has(c.col) && /COMPTE/.test(sansAccent(calcul.brut(f, c) ?? ''))) return c.col;
  }
  // Sans le mot « compte » : une colonne à gauche des mois, dont les cases (sans formule) ont presque toutes la forme d'un numéro de compte (au moins 4 chiffres).
  const compte = new Map(), remplies = new Map();
  for (const l of f.m.lignes) {
    if (l.num <= entete.ligne) continue;
    for (const c of l.cellules) {
      if (c.col >= premierMois || c.f) continue;
      const v = calcul.brut(f, c);
      if (v == null || (typeof v === 'string' && v.trim() === '')) continue;
      remplies.set(c.col, (remplies.get(c.col) ?? 0) + 1);
      const n = valeurCompte(calcul, f, c);
      if (n && n.length >= 4) compte.set(c.col, (compte.get(c.col) ?? 0) + 1);
    }
  }
  const meilleur = [...compte.entries()].filter(([col, n]) => n >= 3 && n * 2 >= remplies.get(col)).sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
  return meilleur ? meilleur[0] : null;
}

function trouverAnnee(calcul, f, entete) {
  for (const l of f.m.lignes) {
    if (l.num > entete.ligne) break;
    for (const c of l.cellules) {
      const v = calcul.brut(f, c);
      if (typeof v === 'number' && Number.isInteger(v / 100) && v / 100 >= 2000 && v / 100 <= 2100) return v / 100;
      if (typeof v === 'string') { const m = /(?<!\d)(20\d\d)(?!\d)/.exec(v); if (m) return Number(m[1]); }
    }
  }
  const m = /(?<!\d)(20\d\d)(?!\d)/.exec(f.nom);
  return m ? Number(m[1]) : null;
}

function lireLargeurs(pied, entete) {
  const xml = entete;
  const i = xml.indexOf('<cols>');
  const sortie = {};
  if (i === -1) return sortie;
  const fin = xml.indexOf('</cols>', i);
  let p = i + 6;
  while (p < fin) {
    const lt = xml.indexOf('<col', p);
    if (lt === -1 || lt >= fin) break;
    const b = lireBalise(xml, lt);
    if (!b) break;
    if (b.nom === 'col') {
      const a = lireAttributs(b.attrs);
      const min = Number(a.min), max = Number(a.max), w = Number(a.width);
      if (Number.isInteger(min) && Number.isInteger(max) && Number.isFinite(w) && max - min < 200) for (let k = min; k <= max; k++) sortie[numVersCol(k)] = w;
    }
    p = b.fin;
  }
  return sortie;
}
function lireFusions(pied) {
  const sortie = [];
  let i = pied.indexOf('<mergeCell ');
  while (i !== -1) { const b = lireBalise(pied, i); const a = lireAttributs(b.attrs); if (a.ref) sortie.push(a.ref); i = pied.indexOf('<mergeCell ', b.fin); }
  return sortie;
}

/** Enveloppe complète de l'étude d'un classeur (sans rien écrire). */
export function etudier(cl, calcul = new Calcul(cl)) {
  const { f, entete } = choisirOnglet(calcul);
  const nomFeuille = f.nom;
  const colsMois = entete.colonnes;
  const lesCols = Object.values(colsMois);
  const premierMois = Math.min(...lesCols);
  const colCompte = colonneComptes(calcul, f, entete, colsMois);
  const colsLibelle = [];
  const ensembleMois = new Set(lesCols);

  const styles = lireStyles(cl.texte('xl/styles.xml'), cl.existe('xl/theme/theme1.xml') ? cl.texte('xl/theme/theme1.xml') : null);
  // Lignes
  const lignes = [];
  const parNum = new Map();
  for (const l of f.m.lignes) {
    if (l.num <= entete.ligne) continue;
    let libelle = '';
    let colLibelle = null;
    for (const c of l.cellules) {
      if (c.col >= premierMois || ensembleMois.has(c.col) || c.col === colCompte) continue;
      const v = calcul.brut(f, c);
      if (typeof v === 'string' && v.trim() !== '') { libelle = v.trim(); colLibelle = c.col; if (!colsLibelle.includes(c.col)) colsLibelle.push(c.col); break; }
    }
    const compte = valeurCompte(calcul, f, colCompte ? trouverCellule(f.m, colCompte, l.num) : null);
    const valeurs = {}, formules = {}, exactes = {};
    let contenu = false, calculee = false;
    for (let mois = 1; mois <= 12; mois++) {
      const c = trouverCellule(f.m, colsMois[mois], l.num);
      valeurs[mois] = null; formules[mois] = null; exactes[mois] = null;
      if (!c) continue;
      if (c.f) {
        const texte = calcul.texteFormule(f, c);
        formules[mois] = texte;
        contenu = true;
        if (referencesDe(texte).some((r) => (r.feuille != null && r.feuille.toLowerCase() !== nomFeuille.toLowerCase()) || r.l1 == null || r.l1 !== l.num || r.l2 !== l.num)) calculee = true;
        const v = calcul.valeurFormule(f, c).valeur;
        valeurs[mois] = enCentimes(v);
        exactes[mois] = typeof v === 'number' && Number.isFinite(v) ? v : null;
      } else {
        const v = calcul.brut(f, c);
        if (v != null) contenu = true;
        valeurs[mois] = enCentimes(v);
        exactes[mois] = typeof v === 'number' && Number.isFinite(v) ? v : null;
      }
    }
    if (!libelle && !compte && !contenu) continue;
    // Toutes les AUTRES colonnes du fichier (« % CA », « 12 MOIS », « TOTAL REALISE »… et les mois : l'écran montre tout le fichier du client). Valeur lue ou calculée ; le format (pourcentage ou non) vient du style de la case.
    const autres = {};
    for (const c of l.cellules) {
      if (c.col === colCompte || c.col === colLibelle) continue;
      const v = c.f ? calcul.valeurFormule(f, c).valeur : calcul.brut(f, c);
      const cle = numVersCol(c.col);
      if (typeof v === 'number' && Number.isFinite(v)) autres[cle] = { v, pct: c.s != null && styles.pourcentage(c.s) };
      else if (typeof v === 'string' && v.trim() !== '') autres[cle] = { t: v.trim() };
    }
    const ligne = { ligne: l.num, rubriqueLigne: null, libelle, compte, calculee, valeurs, formules, exactes, colLibelle, autres };
    lignes.push(ligne); parNum.set(l.num, ligne);
  }

  // Rubriques : une ligne calculée dont la formule additionne seulement des cases de sa colonne, dans les lignes qui la suivent.
  const rubriques = [];
  for (const L of lignes) {
    if (!L.calculee) continue;
    const mois = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].find((m) => L.formules[m] != null);
    if (!mois) continue;
    const col = colsMois[mois];
    const texte = L.formules[mois];
    let ast;
    try { ast = analyser(texte); } catch { continue; }
    if (!additionSeulement(ast)) continue;
    const refs = referencesDe(texte);
    if (!refs.length || refs.some((r) => (r.feuille != null && r.feuille.toLowerCase() !== nomFeuille.toLowerCase()) || r.c1 !== col || r.c2 !== col || r.l1 == null)) continue;
    let min = Infinity, max = -Infinity;
    for (const r of refs) { if (r.l1 < min) min = r.l1; if (r.l2 > max) max = r.l2; }
    if (min <= L.ligne) continue;
    // Entre le titre et la première ligne additionnée, il ne doit rien y avoir.
    let propre = true;
    for (let k = L.ligne + 1; k < min; k++) if (parNum.has(k)) propre = false;
    if (!propre) continue;
    const dedans = lignes.filter((x) => x.ligne >= min && x.ligne <= max && x.ligne !== L.ligne);
    if (!dedans.some((x) => !x.calculee)) continue;
    rubriques.push({ ligne: L.ligne, titre: L.libelle, plage: { debut: min, fin: max }, lignes: dedans.filter((x) => !x.calculee).map((x) => x.ligne), mois, somme: ast });
  }
  rubriques.sort((a, b) => a.ligne - b.ligne);
  // Rubrique englobante de chaque ligne (la plus proche) ; bloc visible = lignes de poste qui se suivent sous le titre.
  for (const L of lignes) {
    const r = rubriques.filter((x) => x.ligne !== L.ligne && L.ligne >= x.plage.debut && L.ligne <= x.plage.fin).sort((a, b) => b.plage.debut - a.plage.debut)[0];
    L.rubriqueLigne = r ? r.ligne : null;
  }
  for (const r of rubriques) {
    // Somme attendue : toutes les lignes de la plage (calculées comprises ; une ligne absente vaut 0), plus les lignes de poste qui se suivent juste après la plage.
    const bloc = [];
    for (let k = r.plage.debut; k <= r.plage.fin; k++) if (parNum.has(k)) bloc.push(k);
    r.horsSomme = [];
    for (let k = r.plage.fin + 1; parNum.has(k) && !parNum.get(k).calculee; k++) { r.horsSomme.push(k); bloc.push(k); }
    r.bloc = bloc;
    for (const k of r.horsSomme) parNum.get(k).horsSomme = r.ligne;
  }

  // Écarts : le total d'une rubrique doit être la somme de son bloc ; une ligne sous le bloc, hors de la somme, est signalée.
  const ecarts = [];
  rubriques.forEach((r, indice) => {
    const L = parNum.get(r.ligne);
    for (let mois = 1; mois <= 12; mois++) {
      if (L.formules[mois] == null) continue;
      const totalExact = L.exactes[mois] ?? 0;
      const sommeExacte = r.bloc.reduce((s, k) => s + (parNum.get(k).exactes[mois] ?? 0), 0);
      if (Math.abs(totalExact - sommeExacte) < 1e-6) continue;
      const total = Math.round(totalExact), somme = Math.round(sommeExacte);
      const diff = totalExact - sommeExacte;
      ecarts.push({ type: 'total', cle: `total|${indice}|${mois}`, rubriqueLigne: r.ligne, titre: r.titre, mois, total, somme, ecart: Math.sign(diff) * Math.round(Math.abs(diff)), lignes: r.bloc, message: `Le total de « ${r.titre || 'ligne ' + r.ligne} » (ligne ${r.ligne}) ne retombe pas sur la somme de ses lignes ${r.bloc[0]} à ${r.bloc[r.bloc.length - 1]} (mois ${mois}).` });
    }
    for (const k of r.horsSomme) {
      const x = parNum.get(k);
      ecarts.push({ type: 'ligne_hors_somme', cle: `hs|${indice}|${x.libelle}|${x.compte ?? ''}`, rubriqueLigne: r.ligne, titre: r.titre, ligne: k, libelle: x.libelle, ecart: 0, lignes: [k], message: `La ligne ${k}${x.libelle ? ` (« ${x.libelle} »)` : ''} est juste sous le bloc « ${r.titre || 'ligne ' + r.ligne} » mais n'est pas dans sa somme (lignes ${r.plage.debut} à ${r.plage.fin}).` });
    }
  });

  // Styles, largeurs, fusions
  const stylesCases = {};
  for (const l of f.m.lignes) for (const c of l.cellules) if (c.s != null) { const s = styles.style(c.s); if (s) stylesCases[numVersCol(c.col) + l.num] = s; }

  return {
    onglet: f, nomFeuille, calcul, entete, colsMois, colCompte, colsLibelle, lignes, parNum, rubriques, ecarts,
    annee: trouverAnnee(calcul, f, entete), stylesCases,
    largeurs: lireLargeurs(f.m.pied, f.m.entete), fusions: lireFusions(f.m.pied),
  };
}

function additionSeulement(n) {
  if (n.t === 'ref') return true;
  if (n.t === 'bin') return n.op === '+' && additionSeulement(n.a) && additionSeulement(n.b);
  if (n.t === 'fn') return n.nom === 'SUM' && n.args.every((a) => a.t === 'ref' || (a.t === 'bin' && additionSeulement(a)));
  return false;
}

