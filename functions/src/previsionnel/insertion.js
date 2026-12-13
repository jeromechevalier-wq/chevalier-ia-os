// Insertion de lignes « Réserve pour les futurs salariés » à l'intérieur d'un bloc, quand c'est sans risque.
// Seulement dans la plage additionnée (avant la dernière ligne du bloc) : les sommes s'agrandissent toutes seules par le décalage des références.
import { preparerPourExcel } from '../excel-commun/classeur.js';
import { controlerTotaux, etudierOctets } from './controle.js';
import { Calcul, memeValeur } from './calcul.js';
import { deplierPartagees, poserCache } from '../excel-commun/feuille.js';
import { analyser, decalerLignes, deplacerRelatives, transformerRefs, referencesDe, numVersCol } from '../excel-commun/formules.js';
import { modifierAttribut, decoderEntites, encoderTexte, lireBalise } from '../excel-commun/xml.js';

export const LIBELLE_RESERVE = 'Réserve pour les futurs salariés';
export const NOMBRE_MAX_PAR_BLOC = 50;

const OBSTACLES = [
  [/^xl\/(drawings|charts|chartsheets|diagrams|embeddings|activeX|ctrlProps)\//, 'graphique', 'un graphique ou un dessin'],
  [/^xl\/tables\//, 'tableau_structure', 'un tableau structuré (« Tableau » d\'Excel)'],
  [/^xl\/(pivotTables|pivotCache)\//, 'tableau_croise', 'un tableau croisé dynamique'],
  [/^xl\/(comments[^/]*\.xml|threadedComments\/|persons\/)/, 'commentaire', 'des commentaires'],
  [/^xl\/externalLinks\//, 'lien_externe', 'un lien vers un autre classeur'],
  [/^xl\/(slicers|slicerCaches|timelines|timelineCaches|queryTables|connections\.xml)/, 'objet_interactif', 'des segments, une chronologie ou une requête de données'],
];
const phraseRefus = (quoi) => `Je n'ajoute pas de ligne : le classeur contient ${quoi}, et déplacer des lignes pourrait le casser. Ajoute la ligne dans Excel ; écrire les montants reste possible.`;
const refus = (code, motif, details) => ({ code, motif, ...(details ? { details } : {}) });

function chercherObstacle(cl, E, pMin) {
  const nomEchappe = E.nomFeuille.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  for (const nom of cl.noms()) for (const [re, code, quoi] of OBSTACLES) if (re.test(nom)) return refus(code, phraseRefus(quoi));
  for (const f of cl.feuilles) {
    const m = cl.modeleDe(f);
    const reste = m.entete + m.pied;
    if (/<(drawing|legacyDrawing|oleObjects|controls)[\s/>]/.test(reste)) return refus('graphique', phraseRefus('un graphique, un dessin ou un objet'));
    if (/<tableParts[\s/>]/.test(reste)) return refus('tableau_structure', phraseRefus('un tableau structuré (« Tableau » d\'Excel)'));
    if (/<extLst[\s>][\s\S]*(?:x14:|<xm:)/.test(reste)) return refus('extension_excel', phraseRefus('des réglages avancés d\'Excel (mises en forme ou validations étendues)'));
    if (/<hyperlink\b[^>]*\blocation\s*=/.test(reste)) return refus('lien_interne', phraseRefus('un lien vers une autre case du classeur'));
    if (/<(sortState|customSheetViews)[\s/>]/.test(reste)) return refus('tri_ou_vue', phraseRefus('un tri enregistré ou des vues personnalisées'));
    if (f.chemin !== E.onglet.chemin && new RegExp(`${nomEchappe}'?!`, 'i').test(reste.replace(/<c\b[\s\S]*?<\/c>/g, ''))) return refus('autre_onglet_cite', phraseRefus(`des mises en forme ou des validations de l'onglet « ${f.nom} » qui citent l'onglet du prévisionnel`));
    for (const l of m.lignes) for (const c of l.cellules) if (c.f?.type === 'dataTable') return refus('table_de_donnees', phraseRefus(`une table de données (case ${c.ref})`));
    for (const l of m.lignes) for (const c of l.cellules) if (c.f?.type === 'array') {
      const fin = Number((/(\d+)$/.exec(c.f.ref ?? '') ?? [])[1] ?? c.ligne);
      if (f.chemin !== E.onglet.chemin || fin >= pMin - 1) return refus('formule_matricielle', phraseRefus(`une formule matricielle (case ${c.ref})`));
    }
  }
  return null;
}

const decalerTexteXml = (texte, params) => encoderTexte(decalerLignes(decoderEntites(texte), params));

function decalerPied(xml, p, n, nomFeuille) {
  const sur = { nomFeuille, surFeuille: true, p, n };
  const dec = (v) => decalerLignes(v, sur);
  let x = xml;
  for (const [balise, attribut] of [['dimension', 'ref'], ['mergeCell', 'ref'], ['autoFilter', 'ref'], ['conditionalFormatting', 'sqref'], ['dataValidation', 'sqref'], ['hyperlink', 'ref'], ['ignoredError', 'sqref'], ['protectedRange', 'sqref']]) {
    x = modifierAttribut(x, balise, attribut, (v) => { const r = dec(v); return r === v ? null : r; });
  }
  const i = x.indexOf('<rowBreaks');
  if (i !== -1) {
    const j = x.indexOf('</rowBreaks>', i);
    if (j !== -1) { const bloc = modifierAttribut(x.slice(i, j), 'brk', 'id', (v) => (Number(v) >= p ? String(Number(v) + n) : null)); x = x.slice(0, i) + bloc + x.slice(j); }
  }
  return x.replace(/(<(formula|formula1|formula2)>)([^<]*)(<\/\2>)/g, (t, o, nom, texte, f) => o + decalerTexteXml(texte, sur) + f);
}

function renommerLigne(l, nouveauNum) {
  l.num = nouveauNum; l.attrs.r = String(nouveauNum); l.modifie = true;
  for (const c of l.cellules) {
    const ref = numVersCol(c.col) + nouveauNum;
    c.ligne = nouveauNum; c.ref = ref; c.attrs.r = ref;
    if (!c.modifie) { const b = lireBalise(c.brut, 0); c.brut = c.brut.slice(0, b.fin).replace(/(\sr\s*=\s*)(?:"[^"]*"|'[^']*')/, `$1"${ref}"`) + c.brut.slice(b.fin); }
  }
}

/** Cases (ex. « Synthèse!C12 ») dont la formule d'avant n'a plus la même valeur à sa place d'après. `plan` : { p, n } des insertions (numéros d'avant). */
export function formulesQuiOntChange(avantOctets, apresOctets, nomOnglet, plan) {
  const A = etudierOctets(avantOctets).calcul, B = etudierOctets(apresOctets).calcul;
  const nouvelleLigne = (r) => r + plan.reduce((s, x) => s + (x.p <= r ? x.n : 0), 0);
  const mal = [];
  for (const fa of A.feuilles.values()) {
    const estOnglet = fa.nom.toLowerCase() === nomOnglet.toLowerCase();
    for (const l of fa.m.lignes) for (const c of l.cellules) {
      if (!c.f) continue;
      const ligne = estOnglet ? nouvelleLigne(c.ligne) : c.ligne;
      const fb = B.feuille(fa.nom);
      if (!fb) continue;
      const va = A.valeur(fa.nom, c.col, c.ligne), vb = B.valeur(fa.nom, c.col, ligne);
      if (!memeValeur(va, vb)) mal.push(`${surOnglet(fa, nomOnglet)}${numVersCol(c.col)}${ligne}`);
    }
  }
  return mal;
}
const surOnglet = (f, nomOnglet) => (f.nom.toLowerCase() === nomOnglet.toLowerCase() ? '' : `${f.nom}!`);

/**
 * @param {Uint8Array} octets
 * @param {{ rubriqueLigne: number, nombre: number }[]} demandes
 * @returns {{ octets: Buffer|null, inserees: { rubriqueLigne: number, lignes: number[] }[], refus?: { code: string, motif: string } }}
 */
export function insererLignesReserve(octets, demandes) {
  const vide = (r) => ({ octets: null, inserees: [], refus: r });
  const { cl, E } = etudierOctets(octets);
  const f = E.onglet;
  const fm = f.m;
  // Demandes : une par rubrique
  const parRubrique = new Map();
  for (const d of demandes ?? []) {
    if (!d || !Number.isInteger(d.nombre) || d.nombre < 1 || d.nombre > NOMBRE_MAX_PAR_BLOC) return vide(refus('nombre_invalide', `Le nombre de lignes à ajouter doit être un entier de 1 à ${NOMBRE_MAX_PAR_BLOC}.`));
    const r = E.rubriques.find((x) => x.ligne === d.rubriqueLigne);
    if (!r) return vide(refus('rubrique_introuvable', `La ligne ${d.rubriqueLigne} n'est pas le titre d'une rubrique : je n'ajoute rien.`));
    parRubrique.set(r.ligne, { r, nombre: (parRubrique.get(r.ligne)?.nombre ?? 0) + d.nombre });
  }
  if (!parRubrique.size) return vide(refus('rien_a_faire', 'Aucune ligne à ajouter.'));
  const plan = [...parRubrique.values()].map(({ r, nombre }) => ({ r, n: nombre, p: r.plage.fin })).sort((a, b) => b.p - a.p);
  if (new Set(plan.map((x) => x.p)).size < plan.length) return vide(refus('rubriques_confondues', 'Deux des rubriques demandées finissent sur la même ligne : je n\'ajoute rien (demande une seule rubrique à la fois pour ce bloc).'));
  const obstacle = chercherObstacle(cl, E, Math.min(...plan.map((x) => x.p)));
  if (obstacle) return vide(obstacle);

  // La somme de chaque rubrique doit pouvoir s'agrandir ; la dernière ligne du bloc doit être une vraie ligne (modèle de style).
  for (const { r } of plan) {
    const L = E.parNum.get(r.ligne);
    for (let mois = 1; mois <= 12; mois++) {
      if (L.formules[mois] == null) continue;
      const col = E.colsMois[mois];
      const ast = analyser(L.formules[mois]);
      const ok = ast.t === 'fn' && ast.nom === 'SUM' && ast.args.length === 1 && ast.args[0].t === 'ref' && ast.args[0].genre === 'plage' && !ast.args[0].feuille
        && ast.args[0].a.c === col && ast.args[0].b.c === col && ast.args[0].a.l === r.plage.debut && ast.args[0].b.l === r.plage.fin;
      if (!ok) return vide(refus('somme_non_extensible', `Je n'ajoute pas de ligne au bloc « ${r.titre} » : sa somme (ligne ${r.ligne}) n'est pas une simple somme de ses lignes (par exemple elle additionne les cases une par une). Ajoute la ligne dans Excel.`, { rubriqueLigne: r.ligne }));
    }
    const modele = E.parNum.get(r.plage.fin);
    if (!modele || modele.calculee) return vide(refus('derniere_ligne_calculee', `Je n'ajoute pas de ligne au bloc « ${r.titre} » : sa dernière ligne est une ligne calculée.`, { rubriqueLigne: r.ligne }));
  }

  // Tout se passe en mémoire sur les modèles ; on ne rend un fichier que si tout est passé.
  const modeles = cl.feuilles.map((x) => ({ x, m: cl.modeleDe(x) }));
  for (const { m } of modeles) deplierPartagees(m, (t, dl, dc) => deplacerRelatives(t, dl, dc));
  const nouvelles = []; // cases de formule des nouvelles lignes : leur valeur gardée est calculée à la fin
  const resultat = [];
  for (const { r, n, p } of plan) {
    // 1. toutes les formules de toutes les feuilles
    for (const { x, m } of modeles) for (const l of m.lignes) for (const c of l.cellules) {
      if (!c.f || c.f.texte === '') continue;
      const nouveau = decalerLignes(c.f.texte, { nomFeuille: f.nom, surFeuille: x.chemin === f.chemin, p, n });
      if (nouveau !== c.f.texte) { c.f = { ...c.f, texte: nouveau }; c.modifie = true; }
    }
    // 2. lignes et cases de la feuille
    for (const l of [...fm.lignes].sort((a, b) => b.num - a.num)) if (l.num >= p) renommerLigne(l, l.num + n);
    fm.parLigne = new Map(fm.lignes.map((l) => [l.num, l]));
    // 3. le reste de la feuille et le classeur (fusions, impression, filtre, validations…)
    fm.entete = decalerPied(fm.entete, p, n, f.nom);
    fm.pied = decalerPied(fm.pied, p, n, f.nom);
    const wb = cl.texte('xl/workbook.xml');
    cl.remplacer('xl/workbook.xml', wb.replace(/(<definedName\b[^>]*>)([^<]*)(<\/definedName>)/g, (t, o, texte, fin) => o + decalerTexteXml(texte, { nomFeuille: f.nom, surFeuille: false, p, n }) + fin));
    // 4. la somme de la rubrique englobe les nouvelles lignes (même quand le bloc n'avait qu'une ligne)
    const titre = fm.parLigne.get(r.ligne);
    for (const c of titre.cellules) {
      if (!c.f || c.f.texte === '') continue;
      const mois = Object.keys(E.colsMois).find((k) => E.colsMois[k] === c.col);
      if (!mois) continue;
      const nouveau = transformerRefs(c.f.texte, (j) => { if (j.genre === 'plage' && !j.feuille) { j.a.l = r.plage.debut; j.b.l = r.plage.fin + n; } });
      if (nouveau !== c.f.texte) { c.f = { ...c.f, texte: nouveau }; c.modifie = true; }
    }
    // 5. les nouvelles lignes, sur le modèle de la dernière ligne du bloc (maintenant juste sous elles)
    const modele = fm.parLigne.get(p + n);
    const modeleInfo = E.parNum.get(p);
    const colLibelle = modeleInfo.colLibelle ?? E.colsLibelle[0];
    const lignesNouvelles = [];
    for (let k = 0; k < n; k++) {
      const num = p + k;
      const attrs = { ...modele.attrs, r: String(num) };
      const cellules = modele.cellules.map((c) => {
        const ref = numVersCol(c.col) + num;
        const a = { r: ref }; if (c.attrs.s !== undefined) a.s = c.attrs.s;
        const nc = { ref, col: c.col, ligne: num, attrs: a, s: a.s ?? null, t: null, f: null, v: null, is: null, brut: '', modifie: true };
        if (c.col === colLibelle) { a.t = 'inlineStr'; nc.t = 'inlineStr'; nc.is = `<t>${encoderTexte(LIBELLE_RESERVE)}</t>`; }
        else if (c.f && c.f.texte !== '' && referencesDe(c.f.texte).every((q) => q.feuille == null && q.l1 === modele.num && q.l2 === modele.num)) {
          nc.f = { type: null, ref: null, si: null, texte: deplacerRelatives(c.f.texte, num - modele.num, 0), attrs: '' };
          nouvelles.push(nc);
        }
        return nc;
      });
      if (!cellules.some((c) => c.col === colLibelle)) { // le modèle n'avait pas de case de libellé : on la crée
        const ref = numVersCol(colLibelle) + num;
        const nc = { ref, col: colLibelle, ligne: num, attrs: { r: ref, t: 'inlineStr' }, s: null, t: 'inlineStr', f: null, v: null, is: `<t>${encoderTexte(LIBELLE_RESERVE)}</t>`, brut: '', modifie: true };
        const i = cellules.findIndex((c) => c.col > colLibelle); if (i === -1) cellules.push(nc); else cellules.splice(i, 0, nc);
      }
      lignesNouvelles.push({ num, attrs, cellules, brut: '', modifie: true });
    }
    fm.lignes.push(...lignesNouvelles);
    fm.lignes.sort((a, b) => a.num - b.num);
    fm.parLigne = new Map(fm.lignes.map((l) => [l.num, l]));
    resultat.push({ rubriqueLigne: r.ligne, p, n });
  }
  // valeur gardée des nouvelles formules (lignes vides : 0)
  if (nouvelles.length) { const calc = new Calcul(cl); for (const c of nouvelles) { const ff = calc.feuille(f.nom); poserCache(c, calc.valeurFormule(ff, c).valeur); } }
  preparerPourExcel(cl);
  const apres = cl.assembler();

  // Chaque formule d'avant doit garder sa valeur à sa nouvelle place (ancien numéro de ligne → nouveau) : sinon un décalage est faux, on ne rend rien.
  const mal = formulesQuiOntChange(octets, apres, f.nom, plan);
  if (mal.length) return vide(refus('formule_decalee', `Je n'ajoute rien : après l'ajout, la formule de ${mal.length === 1 ? 'la case' : 'les cases'} ${mal.slice(0, 5).join(', ')}${mal.length > 5 ? '…' : ''} ne donne plus le même résultat. Ajoute la ligne dans Excel.`, { cases: mal }));
  const controle = controlerTotaux(octets, apres);
  if (controle.nouveaux.length) return vide(refus('ecart_total', `Je n'ajoute rien : ${controle.nouveaux.map((e) => e.message).join(' ')}`));

  // Numéros finaux des lignes ajoutées (les blocs plus haut ont décalé les blocs plus bas).
  const inserees = resultat.map(({ rubriqueLigne, p, n }) => {
    const avant = resultat.filter((x) => x.p < p).reduce((s, x) => s + x.n, 0);
    return { rubriqueLigne, lignes: Array.from({ length: n }, (_, k) => p + avant + k) };
  }).sort((a, b) => a.rubriqueLigne - b.rubriqueLigne);
  return { octets: apres, inserees };
}
