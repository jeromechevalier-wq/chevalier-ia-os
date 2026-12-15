// API publique du module « Prévisionnel » (PR 1) : lire un prévisionnel Excel, écrire les montants d'un mois, ajouter des lignes de réserve.
// Code serveur PUR : ni base, ni réseau, ni Firebase. Montants en centimes entiers ; une case vide vaut null.
import { ouvrirClasseur, preparerPourExcel } from '../excel-commun/classeur.js';
import { Calcul, memeValeur } from './calcul.js';
import { etudier } from './structure.js';
import { controlerTotaux, ecartPublic, etudierOctets } from './controle.js';
import { poserMontant, poserCache, cellule as trouverCellule } from '../excel-commun/feuille.js';
import { referencesDe, analyser, numVersCol } from '../excel-commun/formules.js';
import { ErreurPrevisionnel } from '../excel-commun/erreurs.js';

export const euros = (c) => `${(c / 100).toFixed(2).replace('.', ',')} €`;

/** La ligne d'en-tête (PR 6, l'écran du tableau) : son numéro, le texte de chacune de ses cases (lettre de colonne → texte), la colonne des libellés (la plus à gauche) et la dernière ligne de poste. */
function enteteDe(E, calcul) {
  const textes = {};
  for (const c of E.onglet.m.parLigne.get(E.entete.ligne)?.cellules ?? []) {
    const v = calcul.brut(E.onglet, c);
    if (typeof v === 'string' && v.trim() !== '') textes[numVersCol(c.col)] = v.trim();
  }
  // Une colonne dont le titre est écrit juste au-dessus de la ligne des mois (« 12 MOIS », « % CA ») le garde : le titre le plus proche, sur deux lignes au plus.
  const toutes = new Set(E.lignes.flatMap((l) => Object.keys(l.autres ?? {})));
  for (const cle of toutes) {
    if (textes[cle]) continue;
    for (let r = E.entete.ligne - 1; r >= Math.max(1, E.entete.ligne - 2) && !textes[cle]; r--) {
      for (const c of E.onglet.m.parLigne.get(r)?.cellules ?? []) {
        if (numVersCol(c.col) !== cle) continue;
        const v = calcul.brut(E.onglet, c);
        if (typeof v === 'string' && v.trim() !== '') textes[cle] = v.trim();
      }
    }
  }
  const libelle = E.colsLibelle.length ? Math.min(...E.colsLibelle) : null;
  return { ligne: E.entete.ligne, textes, colonneLibelle: libelle ? numVersCol(libelle) : null, derniereLigne: E.lignes.reduce((m, l) => Math.max(m, l.ligne), E.entete.ligne) };
}

/** Lit la structure d'un prévisionnel. Ne modifie rien. */
export function lireClasseur(octets) {
  const cl = ouvrirClasseur(octets);
  const calcul = new Calcul(cl);
  const E = etudier(cl, calcul);
  const formulesNonCalculees = calcul.toutCalculer();
  return {
    feuille: E.onglet.chemin,
    annee: E.annee,
    nomFeuille: E.nomFeuille,
    colonnesMois: Object.fromEntries(Object.entries(E.colsMois).map(([m, c]) => [m, numVersCol(c)])),
    colonneComptes: E.colCompte ? numVersCol(E.colCompte) : null,
    rubriques: E.rubriques.map((r) => ({ ligne: r.ligne, titre: r.titre, plage: { ...r.plage }, lignes: [...r.lignes], horsSomme: [...r.horsSomme] })),
    lignes: E.lignes.map(({ colLibelle, exactes, ...l }) => ({ ...l, valeurs: { ...l.valeurs }, formules: { ...l.formules }, horsSomme: l.horsSomme ?? null })),
    entete: enteteDe(E, calcul),
    styles: E.stylesCases,
    largeurs: E.largeurs,
    fusions: E.fusions,
    formulesNonCalculees,
    ecartsExistants: E.ecarts.map(ecartPublic),
  };
}

/** Rafraîchit les valeurs gardées des formules qui ont changé (le moteur d'avant contre le moteur d'après). */
export function rafraichirCaches(cl, valeursAvant) {
  const apres = new Calcul(cl);
  apres.toutCalculer();
  for (const f of apres.feuilles.values()) for (const l of f.m.lignes) for (const c of l.cellules) {
    if (!c.f) continue;
    const cle = `${f.nom.toLowerCase()}!${c.col}:${c.ligne}`;
    const n = apres.memo.get(cle), a = valeursAvant.get(cle);
    if (!n?.calculee || !a?.calculee) continue;
    if (!memeValeur(n.valeur, a.valeur)) poserCache(c, n.valeur);
  }
}

/** Écrit des montants (centimes) dans la colonne d'un mois. Une case remplie ne change qu'avec `ecraser: true`. */
export function ecrireMontants(octets, mois, montants, { ecraser = false } = {}) {
  if (!Number.isInteger(mois) || mois < 1 || mois > 12) throw new ErreurPrevisionnel('mois_invalide', 'Le mois doit être un nombre de 1 (janvier) à 12 (décembre).');
  const { cl, calcul, E } = etudierOctets(octets);
  const col = E.colsMois[mois];
  const f = E.onglet;
  const valeursAvant = new Map(calcul.memo);
  const refusees = [], plan = [], avertissements = [];
  const vus = new Set();
  for (const it of montants ?? []) {
    const ligne = it?.ligne;
    if (!Number.isInteger(ligne)) { refusees.push({ ligne: ligne ?? null, raison: 'ligne_invalide' }); continue; }
    if (it.montant !== null && !Number.isSafeInteger(it.montant)) { refusees.push({ ligne, raison: 'montant_invalide' }); continue; }
    if (vus.has(ligne)) { refusees.push({ ligne, raison: 'ligne_en_double' }); continue; }
    vus.add(ligne);
    const L = E.parNum.get(ligne);
    if (!L) { refusees.push({ ligne, raison: 'ligne_introuvable' }); continue; }
    if (L.calculee) { refusees.push({ ligne, raison: 'ligne_calculee' }); continue; }
    const c = trouverCellule(f.m, col, ligne);
    if (c?.f) { refusees.push({ ligne, raison: 'case_calculee' }); continue; }
    const actuel = c ? calcul.brut(f, c) : null;
    if (actuel != null && typeof actuel !== 'number') { refusees.push({ ligne, raison: 'case_texte' }); continue; }
    const rempli = typeof actuel === 'number';
    const ancien = rempli ? Math.round(actuel) : null;
    if (rempli && !ecraser) { refusees.push({ ligne, raison: 'case_remplie', actuel: ancien, propose: it.montant }); continue; }
    if (!rempli && it.montant === null) continue; // rien à vider
    plan.push({ ligne, montant: it.montant, ancien });
  }
  if (!plan.length) return { octets: Buffer.from(octets), ecrites: [], refusees, avertissements };

  // Avertissements d'avant écriture
  for (const p of plan) {
    const L = E.parNum.get(p.ligne);
    if (p.ancien != null) avertissements.push(`La ligne ${p.ligne}${L.libelle ? ` (« ${L.libelle} »)` : ''} contenait ${euros(p.ancien)} ; elle ${p.montant === null ? 'a été vidée' : `contient maintenant ${euros(p.montant)}`}.`);
    if (L.horsSomme != null) avertissements.push(`La ligne ${p.ligne}${L.libelle ? ` (« ${L.libelle} »)` : ''} est sous un bloc mais n'est pas dans sa somme.`);
    for (const e of E.ecarts) if (e.type === 'total' && e.lignes.includes(p.ligne)) { avertissements.push(`Déjà avant moi : ${e.message}`); break; }
  }
  for (const w of avertissementsSommesUneAUne(E, calcul, plan.map((p) => p.ligne), col)) avertissements.push(w);
  if (calcul.nonCalculees.size) {
    const liste = [...calcul.nonCalculees.values()];
    avertissements.push(`${liste.length} formule(s) ne sont pas recalculées par moi (valeur gardée, Excel les recalculera à l'ouverture) : ${liste.slice(0, 5).map((x) => x.cellule).join(', ')}${liste.length > 5 ? '…' : ''}.`);
  }

  // Écriture
  for (const p of plan) {
    const voisine = [col - 1, col + 1, ...Object.values(E.colsMois)].map((k) => trouverCellule(f.m, k, p.ligne)).find((x) => x && x.s != null);
    poserMontant(f.m, col, p.ligne, p.montant, voisine?.s ?? null);
  }
  rafraichirCaches(cl, valeursAvant);
  preparerPourExcel(cl);
  const apres = cl.assembler();

  const controle = controlerTotaux(octets, apres);
  if (controle.nouveaux.length) {
    const phrase = controle.nouveaux.map((e) => e.message).join(' ');
    const echec = () => ({
      octets: null, ecrites: [],
      refusees: [...refusees, ...plan.map((p) => ({ ligne: p.ligne, raison: 'ecart_total' }))],
      avertissements: [...avertissements, `Je n'écris rien : ${phrase}`],
      ecarts: controle.nouveaux,
    });
    // « On avertit, on ne bloque pas » : on ne refuse que les lignes dont le bloc créerait un écart ; les autres lignes s'écrivent.
    if (controle.nouveaux.some((e) => e.type !== 'total')) return echec();
    const rubs = new Set(controle.nouveaux.map((e) => e.rubriqueLigne));
    const dansBloc = (p) => E.rubriques.some((r) => rubs.has(r.ligne) && r.bloc.includes(p.ligne));
    let fautives = plan.filter((p) => { const L = E.parNum.get(p.ligne); return L.horsSomme != null && rubs.has(L.horsSomme); });
    if (!fautives.length) fautives = plan.filter(dansBloc);
    const reste = plan.filter((p) => !fautives.includes(p));
    if (!fautives.length || !reste.length) return echec();
    const sous = ecrireMontants(octets, mois, reste.map((p) => ({ ligne: p.ligne, montant: p.montant })), { ecraser });
    const refusFautives = fautives.map((p) => ({ ligne: p.ligne, raison: 'ecart_total' }));
    return {
      ...sous,
      refusees: [...refusees, ...refusFautives, ...sous.refusees],
      avertissements: [...new Set([...avertissements.filter((a) => !a.startsWith('Déjà avant moi')), `Je n'ai pas écrit ${fautives.length > 1 ? 'les lignes' : 'la ligne'} ${fautives.map((p) => p.ligne).join(', ')} : ${phrase}`, ...sous.avertissements])],
      ...(sous.octets === null ? { ecarts: sous.ecarts } : { ecarts: controle.nouveaux }),
    };
  }
  for (const e of controle.existants) avertissements.push(`Déjà avant moi : ${e.message}`);
  return { octets: apres, ecrites: plan.map((p) => ({ ligne: p.ligne, montant: p.montant, ancien: p.ancien })), refusees, avertissements: [...new Set(avertissements)] };
}

/** Une formule qui additionne des cases une par une (un contrôle) et ne compte pas une ligne écrite qui se trouve parmi celles qu'elle additionne. */
function avertissementsSommesUneAUne(E, calcul, lignesEcrites, col) {
  const sortie = [];
  for (const L of E.lignes) {
    const texte = L.formules[Object.keys(E.colsMois).find((m) => E.colsMois[m] === col)];
    if (!texte || !L.calculee) continue;
    let ast; try { ast = analyser(texte); } catch { continue; }
    const refs = referencesDe(texte);
    if (refs.length < 3 || refs.some((r) => r.feuille != null || r.c1 !== col || r.c2 !== col || r.l1 !== r.l2 || E.parNum.get(r.l1)?.calculee !== false) || !uniquementPlus(ast)) continue;
    const lignes = refs.map((r) => r.l1);
    const min = Math.min(...lignes), max = Math.max(...lignes);
    for (const w of lignesEcrites) if (w > min && w < max && !lignes.includes(w)) sortie.push(`La formule de la ligne ${L.ligne}${L.libelle ? ` (« ${L.libelle} »)` : ''} additionne des cases une par une et ne compte pas la ligne ${w} : à vérifier.`);
  }
  return sortie;
}
function uniquementPlus(n) { return n.t === 'ref' || (n.t === 'bin' && n.op === '+' && uniquementPlus(n.a) && uniquementPlus(n.b)); }

export { controlerTotaux };
