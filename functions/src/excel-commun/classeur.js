// Le classeur ouvert : pièces du zip, feuilles, chaînes partagées, styles, thème. Rien n'est écrit ici sauf par `remplacer` + `assembler`.
import { lireZip, ecrireZip } from './zip-classeur.js';
import { decoderOctets, lireXml, decoderEntites, lireBalise, lireAttributs, texteDe } from './xml.js';
import { ouvrirFeuille, serialiserFeuille } from './feuille.js';
import { ErreurPrevisionnel } from './erreurs.js';

const NON_CLASSEUR = () => new ErreurPrevisionnel('pas_un_classeur', 'Ce fichier n\'est pas un classeur Excel (.xlsx) lisible.');

function cheminRelatif(cible) {
  if (cible.startsWith('/')) return cible.slice(1);
  const morceaux = ['xl', ...cible.split('/')];
  const sortie = [];
  for (const m of morceaux) { if (m === '..') sortie.pop(); else if (m !== '.') sortie.push(m); }
  return sortie.join('/');
}

export function ouvrirClasseur(octets) {
  const zip = lireZip(octets);
  const originaux = new Map();
  const maj = new Map();
  const supprimes = new Set();
  const texte = (nom) => {
    if (supprimes.has(nom)) return null;
    if (maj.has(nom)) return maj.get(nom);
    if (originaux.has(nom)) return originaux.get(nom);
    const b = zip.lire(nom);
    if (!b) return null;
    if (/\.(xml|rels)$/.test(nom) && b.length >= 2 && ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff))) throw new ErreurPrevisionnel('xml_utf16', 'Ce classeur utilise un codage de texte (UTF-16) que je ne sais pas réécrire : je ne l\'ouvre pas.');
    const t = decoderOctets(b);
    originaux.set(nom, t);
    return t;
  };
  const xmlWb = texte('xl/workbook.xml');
  if (!xmlWb) throw NON_CLASSEUR();
  const wb = lireXml(xmlWb, 'xl/workbook.xml').workbook;
  if (!wb || !wb.sheets) throw NON_CLASSEUR();
  const rels = new Map();
  const xmlRels = texte('xl/_rels/workbook.xml.rels');
  if (xmlRels) for (const r of lireXml(xmlRels, 'xl/_rels/workbook.xml.rels').Relationships?.Relationship ?? []) rels.set(r['@_Id'], { cible: r['@_Target'], type: r['@_Type'] ?? '' });

  const feuilles = [];
  for (const s of wb.sheets.sheet ?? []) {
    const rel = rels.get(s['@_r:id']);
    if (!rel || !/\/worksheet$/.test(rel.type)) continue; // les feuilles de graphique ne sont pas des feuilles de calcul
    const chemin = cheminRelatif(rel.cible);
    feuilles.push({ nom: decoderEntites(s['@_name']), chemin, modele: null });
  }
  if (!feuilles.length) throw NON_CLASSEUR();
  const modeleDe = (f) => {
    if (!f.modele) {
      const xml = texte(f.chemin);
      if (xml == null) throw NON_CLASSEUR();
      lireXml(xml, f.chemin); // vérifie (pas de DTD, pas trop gros, bien formé)
      f.modele = ouvrirFeuille(xml);
    }
    return f.modele;
  };

  // Chaînes partagées
  let chaines = null;
  const lesChaines = () => {
    if (chaines) return chaines;
    const x = texte('xl/sharedStrings.xml');
    chaines = x ? (lireXml(x, 'xl/sharedStrings.xml').sst?.si ?? []).map(texteDe) : [];
    return chaines;
  };

  return {
    zip, feuilles, wb, modeleDe, lesChaines,
    texte,
    existe: (nom) => !supprimes.has(nom) && !!zip.trouver(nom),
    noms: () => zip.entrees.map((e) => e.nom).filter((n) => !supprimes.has(n)),
    remplacer: (nom, t) => { maj.set(nom, t); },
    supprimer: (nom) => { supprimes.add(nom); maj.delete(nom); },
    /** Fabrique le .xlsx : toute pièce non modifiée est recopiée octet pour octet. */
    assembler() {
      for (const f of feuilles) if (f.modele) { const t = serialiserFeuille(f.modele); if (t !== f.modele.original) maj.set(f.chemin, t); }
      const elements = [];
      for (const e of zip.entrees) {
        if (supprimes.has(e.nom)) continue;
        if (maj.has(e.nom)) {
          const t = maj.get(e.nom);
          if (originaux.get(e.nom) === t) { elements.push({ copie: e }); continue; }
          elements.push({ nom: e.nom, octets: Buffer.from(t, 'utf8'), modele: e });
        } else elements.push({ copie: e });
      }
      return ecrireZip(elements);
    },
  };
}

/** Retire de `xml` les balises `<nom …/>` (ou paires) dont le prédicat sur les attributs est vrai. */
export function retirerBalises(xml, nomBalise, predicat) {
  let sortie = '';
  let depuis = 0;
  const motif = `<${nomBalise}`;
  let i = xml.indexOf(motif);
  while (i !== -1) {
    const b = lireBalise(xml, i);
    if (b && b.nom === nomBalise && predicat(lireAttributs(b.attrs))) {
      let fin = b.fin;
      if (!b.auto) { const f = xml.indexOf(`</${nomBalise}>`, b.fin); if (f !== -1) fin = f + nomBalise.length + 3; }
      sortie += xml.slice(depuis, i); depuis = fin; i = xml.indexOf(motif, fin);
    } else i = xml.indexOf(motif, i + motif.length);
  }
  return sortie + xml.slice(depuis);
}

/** Retire la chaîne de calcul, et demande à Excel de tout recalculer à l'ouverture. */
export function preparerPourExcel(cl) {
  cl.supprimer('xl/calcChain.xml');
  const types = cl.texte('[Content_Types].xml');
  if (types) cl.remplacer('[Content_Types].xml', retirerBalises(types, 'Override', (a) => /calcChain/i.test(a.PartName ?? '')));
  const rels = cl.texte('xl/_rels/workbook.xml.rels');
  if (rels) cl.remplacer('xl/_rels/workbook.xml.rels', retirerBalises(rels, 'Relationship', (a) => /calcChain/i.test(a.Target ?? '') || /calcChain/i.test(a.Type ?? '')));
  let wb = cl.texte('xl/workbook.xml');
  const i = wb.indexOf('<calcPr');
  if (i !== -1) {
    const b = lireBalise(wb, i);
    const brut = wb.slice(i, b.fin);
    const nouveau = /\sfullCalcOnLoad\s*=/.test(brut) ? brut.replace(/(\sfullCalcOnLoad\s*=\s*)(?:"[^"]*"|'[^']*')/, '$1"1"') : brut.replace(/^<calcPr/, '<calcPr fullCalcOnLoad="1"');
    wb = wb.slice(0, i) + nouveau + wb.slice(b.fin);
  } else {
    // calcPr vient juste après le dernier de ces éléments (ordre du schéma), qu'il soit écrit <x>…</x> ou <x/>.
    let k = -1;
    for (const nom of ['sheets', 'functionGroups', 'externalReferences', 'definedNames']) {
      const m = new RegExp(`<${nom}(?=[\\s/>])`).exec(wb);
      if (!m) continue;
      const bal = lireBalise(wb, m.index);
      if (!bal) continue;
      let fin = bal.fin;
      if (!bal.auto) { const f = wb.indexOf(`</${nom}>`, bal.fin); if (f === -1) continue; fin = f + nom.length + 3; }
      if (fin > k) k = fin;
    }
    if (k < 0) throw NON_CLASSEUR();
    wb = wb.slice(0, k) + '<calcPr fullCalcOnLoad="1"/>' + wb.slice(k);
  }
  cl.remplacer('xl/workbook.xml', wb);
}
