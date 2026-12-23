// LE MÊME MONTANT ÉCRIT PLUSIEURS FOIS autour d'une ligne d'un scan (23/12/2026) : module PUR (aucune base, aucun réseau), appelé par `cadresDuScan` (ocr.js) une fois les cadres choisis.
// Cause des faux cadres mesurés : le montant de la ligne est aussi imprimé sur le titre de sa rubrique ou sur le sous-total de la personne (intérim), et c'est cette rangée-là qui avait été retenue.
// RÈGLE D'OR (héritée de la 12c) : un faux cadre est pire que pas de cadre. Rien n'est déplacé sans une preuve entière ; deux rangées possibles = aucun cadre.
import { norm } from './bons-livraison.js';
import { estEcoContribution } from './eco-contribution.js';
import { cadreDeRangee, decimauxDuTexte, motsPreuve } from './ocr-rangees.js';

const compact = (s) => norm(s).replace(/ /g, '');
const egal = (a, b) => Math.abs(a - b) < 0.005;
const cts = (v) => Math.round(Math.abs(Number(v)) * 100);
/** Les titres de colonne : une rangée qui en porte deux est un titre de rubrique, jamais une ligne (« Abonnement | Période | Prix unitaire HT | 12,00 € | Taux de TVA »). */
const TITRES_DE_COLONNE = ['periode', 'quantite', 'designation', 'prix unitaire', 'taux de tva', 'montant ht'];
/** Rangée de total, de report ou de règlement : jamais la rangée d'une ligne. */
const RE_TOTAL = /(?:^| )(?:t[o0]ta[l1]|t[o0]ta[l1]s|t[o0]taux|net a payer|report|a reporter|acompte|reglement|solde)(?: |$)/;

/** Les rangées lues, dans l'ordre de lecture : texte normalisé, morceaux compacts (références), nombres écrits seuls dans un mot, montants. */
function rangeesLues(pages) {
  return pages.flatMap((rangs, p) => (rangs ?? []).filter((r) => Array.isArray(r) && r.length).map((morceaux) => {
    const nombres = morceaux.flatMap((m) => String(m.t).replace(/€/g, ' ').split(/\s+/)).map((x) => x.replace(/[.,;:]+$/, '')).filter((x) => /^\d+(?:[.,]\d{1,5})?$/.test(x)).map((x) => Number(x.replace(',', '.')));
    return { page: p + 1, n: norm(morceaux.map((m) => m.t).join(' ')), entiers: morceaux.map((m) => compact(m.t)), nombres, montants: morceaux.flatMap((m) => decimauxDuTexte(String(m.t).replace(/[,;:]+$/, ''))), cadre: cadreDeRangee({ page: p + 1, morceaux }) };
  })).filter((r) => r.cadre);
}
/** Le cadre est-il posé sur cette rangée ? Même page, et la moitié au moins de la plus petite des deux surfaces en commun. */
function surLaRangee(c, r) {
  if (c.page !== r.page) return false;
  const l = Math.min(c.x + c.largeur, r.cadre.x + r.cadre.largeur) - Math.max(c.x, r.cadre.x), h = Math.min(c.y + c.hauteur, r.cadre.y + r.cadre.hauteur) - Math.max(c.y, r.cadre.y);
  return l > 0 && h > 0 && l * h >= 0.5 * Math.min(c.largeur * c.hauteur, r.cadre.largeur * r.cadre.hauteur);
}

/**
 * Pour chaque ligne encadrée sur une rangée qui porte son montant :
 *   1. TITRE DE RUBRIQUE : la rangée porte deux titres de colonne, et la rangée juste dessous porte le même montant et un mot de la désignation : le cadre descend sur elle ;
 *   2. SOUS-TOTAL : quantité × prix unitaire fait le montant ; la rangée encadrée n'a ni la référence ni le prix unitaire ; plus haut sur la page, sans la rangée d'une autre ligne entre les deux,
 *      une rangée libre porte la référence ET la quantité, et aucun autre montant (l'OCR n'a pas lu le sien) : c'est elle la rangée de la ligne. S'il y en a plusieurs : aucun cadre.
 * Une autre ligne au même montant : rien ne bouge ici (`jumellesDansLOrdre` décide). `deja` : jamais touchés. Rend la liste des cadres (la même si rien ne change).
 */
export function montantRepete({ pages, lignes, cadres, deja = [] }) {
  if (!Array.isArray(pages) || !Array.isArray(lignes)) return cadres;
  const rs = rangeesLues(pages);
  const L = lignes.filter((l) => l && !l.ajoutee_a_la_main && !estEcoContribution(l.designation) && cts(l.montant_ht) > 0);
  const deLigne = cadres.filter((c) => c.nature === 'ligne');
  const libre = (r) => !deLigne.some((c) => surLaRangee(c, r));
  const intouchables = new Set(deja);
  const remplaces = new Map();
  for (const l of L) {
    const cadre = deLigne.find((c) => Number(c.position) === Number(l.position));
    if (!cadre || intouchables.has(cadre) || L.some((x) => x !== l && cts(x.montant_ht) === cts(l.montant_ht))) continue;
    const [q, pu, ht] = [l.quantite, l.prix_unitaire ?? l.pu, l.montant_ht].map((v) => Math.abs(Number(v)));
    const siennes = rs.filter((r) => surLaRangee(cadre, r));
    if (siennes.length !== 1 || !siennes[0].montants.some((v) => egal(v, ht))) continue;
    const [r] = siennes;
    const i = rs.indexOf(r);
    const des = ` ${norm(l.designation)} `;
    const titres = (x) => TITRES_DE_COLONNE.filter((t) => ` ${x.n} `.includes(` ${t} `) && !des.includes(` ${t} `)).length;
    const dessous = rs[i + 1];
    if (titres(r) >= 2) {
      if (dessous?.page === r.page && libre(dessous) && titres(dessous) === 0 && !RE_TOTAL.test(dessous.n) && dessous.montants.some((v) => egal(v, ht))
        && motsPreuve(l.designation).some((m) => ` ${dessous.n} `.includes(` ${m} `))) remplaces.set(cadre, dessous);
      continue;
    }
    const ref = compact(l.reference_fournisseur);
    const aLaReference = (x) => x.entiers.includes(ref);
    if (ref.length < 3 || !(q > 0 && pu > 0) || cts(q * pu) !== cts(ht) || egal(pu, ht) || egal(q, ht) || aLaReference(r) || r.nombres.some((v) => egal(v, pu))) continue;
    const plusHaut = [];
    for (let k = i - 1; k >= 0 && rs[k].page === r.page && libre(rs[k]); k -= 1) {
      const x = rs[k];
      if (aLaReference(x) && !RE_TOTAL.test(x.n) && x.nombres.some((v) => Math.abs(v - q) < 0.0005) && x.montants.every((v) => egal(v, q) || egal(v, pu))) plusHaut.push(x);
    }
    if (plusHaut.length) remplaces.set(cadre, plusHaut.length === 1 ? plusHaut[0] : null);
  }
  if (!remplaces.size) return cadres;
  const voulues = [...remplaces.values()];
  return cadres.flatMap((c) => {
    if (!remplaces.has(c)) return [c];
    const r = remplaces.get(c);
    return r && voulues.filter((x) => x === r).length === 1 ? [{ nature: 'ligne', position: c.position, ...r.cadre }] : [];   // deux lignes pour la même rangée : aucune des deux
  });
}
