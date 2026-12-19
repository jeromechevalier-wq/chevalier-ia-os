// Numéros de bon de livraison (BL) rattachés aux lignes d'une facture lue par l'IA, PAR LE CODE et sans appel de plus (L8).
// Beaucoup de fournisseurs livrent plusieurs fois par facture et citent le bon en tête d'un bloc de lignes (« BL n° … du … », « Bon de livraison … », « Votre livraison n° … ») :
// on repère ces rangées d'en-tête dans le texte du PDF, puis chaque ligne lue est rattachée au bloc où on la retrouve. Même forme que les fournisseurs à lecture par code :
// `extraction.bons` = [{ type, numero, date, commande, chantier, premiere_ligne, derniere_ligne }] (positions 1 à n des lignes enregistrées).
// Prudence (relecture Fable du 13/12/2026) : une ligne n'est retrouvée que si sa référence est la PREMIÈRE cellule d'une rangée qui porte aussi son montant HT (ou sa quantité) ;
// une ligne retrouvée avant le premier en-tête (BL cité en pied de bloc), un trou, ou un BL de l'IA qui contredit le texte : AUCUN BL n'est rangé et `bl_a_verifier` est posé.
// Un BL donné par l'IA n'est accepté que s'il figure dans le texte (quand il y en a un) et ne contredit pas le code.

/** PR 12c-1 : exportées sans changer leur comportement (la recherche des repères d'une facture s'en sert : mêmes règles que `bonsDesLignes`). */
export const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const compact = (s) => norm(s).replace(/ /g, '');
const RE_LABEL = /^\s*(?:B\.?\s?L\b\.?|bon\s+de\s+livraison|bordereau\s+de\s+livraison|votre\s+livraison|livraison\s+n[°o˚º])\s*/i;
// Ferment un bloc : les totaux de la facture. « Total page », « Total à reporter », « Sous-total » NE ferment PAS (le bloc continue après un saut de page).
export const RE_FIN_DE_BLOC = /^(total ht|total tva|total ttc|total general|total facture|net a payer|montant ht|base ht|tva|recapitulatif)\b/;
const RE_DATE = /\bdu\s+(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/i;
const RE_CELLULE_NOMBRE = /^-?\d[\d ]*(?:[.,]\d+)?$/;
const chiffres = (s) => (String(s).match(/\d/g) ?? []).length;

/** Une rangée d'en-tête de bloc → { numero, date, ambigu } (numero null : bloc sans numéro lisible), ou null si ce n'est pas un en-tête (une rangée de tableau n'en est pas un). */
export function enteteDeBon(rang) {
  const cellules = String(rang ?? '').split('|').map((c) => c.trim()).filter(Boolean);
  if (cellules.filter((c) => RE_CELLULE_NOMBRE.test(c)).length >= 2) return null;   // des colonnes de quantité / prix : une ligne du tableau
  const t = cellules.join(' ').replace(/\s+/g, ' ').trim();
  const m = RE_LABEL.exec(t);
  if (!m) return null;
  let reste = t.slice(m[0].length);
  const d = RE_DATE.exec(reste);
  let date = null;
  if (d) { const a = d[3].length === 2 ? `20${d[3]}` : d[3]; date = `${a}-${d[2].padStart(2, '0')}-${d[1].padStart(2, '0')}`; reste = reste.replace(RE_DATE, ' ').trim(); }
  const prefixe = /^(?:n[°o˚º]\.?|num[eé]ro|:)\s*/i.exec(reste);
  reste = reste.replace(/^(?:n[°o˚º]?\.?|num[eé]ro|:|\s)+/i, '');
  const jetons = reste.split(/\s+/).filter(Boolean);
  const premier = /^[A-Z0-9][A-Z0-9/-]{2,24}$/i.test(jetons[0] ?? '') && chiffres(jetons[0]) > 0 ? jetons[0] : null;
  // « BL » seul (sans « n° ») : il faut au moins 4 chiffres pour y voir un numéro (« BL 200 parpaing » n'est pas un en-tête).
  const sansN = /^B\.?\s?L\b\.?\s*$/i.test(m[0].trim()) && !prefixe && !/^(?:n[°o˚º]|num)/i.test(t.slice(m[0].length));
  if (!premier || (sansN && chiffres(premier) < 4)) return { numero: null, date, ambigu: false };
  const suite = jetons.slice(1).join(' ');
  const ambigu = /^\d{4,}\/\d{4,}$/.test(premier)   // « 100201/100202 » : deux numéros collés
    || /^(?:\/|,|;|&|et\b|ou\b)\s*[A-Z0-9/-]*\d{3,}/i.test(suite) || (/^[A-Z0-9/-]*\d{4,}\b/i.test(jetons[1] ?? '') && !/^(?:du|le|date)$/i.test(jetons[1]));
  return { numero: premier, date, ambigu };
}

/** Le BL donné par l'IA, nettoyé (« BL n° 100201 » → « 100201 ») ; null pour vide, « null », « - », ou sans chiffre. */
export function blDeLIa(v) {
  const t = String(v ?? '').replace(/^\s*(?:bon\s+de\s+livraison|b\.?\s?l\b\.?)\s*(?:n[°o˚º]?\.?|num[eé]ro)?\s*:?\s*/i, '').trim();
  return t.length >= 3 && t.length <= 40 && chiffres(t) > 0 && !/^(null|none|n\/a|nan|undefined)$/i.test(t) ? t : null;
}

export const nombresDe = (rang) => {
  const out = [];
  for (const c of String(rang).split('|')) {
    for (const x of [c.replace(/\s/g, ''), ...c.split(/\s+/)]) {
      const v = x.replace(/[^\d,.-]/g, '').replace(',', '.');
      if (/\d/.test(v) && Number.isFinite(Number(v))) out.push(Math.abs(Number(v)));
    }
  }
  return out;
};
const porte = (rang, l) => {
  const n = nombresDe(rang);
  return [l.montant_ht, l.quantite].some((v) => v !== null && v !== undefined && n.some((x) => Math.abs(x - Math.abs(Number(v))) < 0.005));
};

/**
 * { bons, avertissements } pour les `nb` premières lignes (le tableau : les frais de pied de facture ajoutés après n'en font pas partie).
 * `rangs` : les rangées de texte du PDF (vide : seuls les BL donnés par l'IA servent). `blIa` : le BL donné par l'IA pour chaque ligne (ou null). `numeroFacture` : jamais pris pour un BL.
 */
export function bonsDesLignes({ lignes, blIa = [], rangs = [], nb = lignes.length, numeroFacture = null }) {
  const avertissements = new Set();
  const entetes = [];
  const bloc = new Array(rangs.length).fill(-1);
  let courant = -1;
  rangs.forEach((r, i) => {
    const e = enteteDeBon(r);
    if (e) { entetes.push({ ...e, rang: i }); courant = entetes.length - 1; bloc[i] = -2; return; }
    if (RE_FIN_DE_BLOC.test(norm(r))) courant = -1;
    bloc[i] = courant;
  });
  const avecNumero = entetes.some((e) => e.numero);
  const texteCompact = compact(rangs.join(' '));
  const abandon = () => { avertissements.add('bl_a_verifier'); return { bons: [], avertissements: [...avertissements] }; };
  const rn = rangs.map(norm);
  const premiereCellule = rangs.map((r) => norm(String(r).split('|')[0]));
  const trouver = (l, depuis) => {
    const ref = norm(l.reference_fournisseur);
    const des = norm(l.designation);
    const ok = (i) => bloc[i] !== -2 && porte(rangs[i], l) && ((ref.length >= 1 && (premiereCellule[i] === ref || premiereCellule[i].startsWith(`${ref} `)))
      || (!ref && des.length >= 6 && rn[i].includes(des)));
    for (let i = depuis; i < rn.length; i += 1) if (ok(i)) return i;
    const tous = rn.map((_, i) => i).filter(ok);   // ordre différent de celui du texte : seulement si UNE seule rangée convient
    return tous.length === 1 ? tous[0] : -1;
  };
  const blLigne = [];
  let depuis = 0;
  let horsBloc = false;
  for (let k = 0; k < nb; k += 1) {
    let ia = blDeLIa(blIa[k]);
    if (ia && (compact(ia) === compact(numeroFacture) || (rangs.length && !texteCompact.includes(compact(ia))))) ia = null;   // numéro de facture, ou BL absent du texte : jamais retenu
    let b = null;
    if (avecNumero) {
      const i = trouver(lignes[k], depuis);
      if (i >= 0) {
        depuis = Math.max(depuis, i + 1);
        const e = bloc[i] >= 0 ? entetes[bloc[i]] : null;
        if (!e) horsBloc = true;
        else if (e.ambigu) { if (!ia) avertissements.add('bl_ambigu'); } else if (e.numero) b = { numero: e.numero, date: e.date };
      } else if (!ia) avertissements.add('bl_a_verifier');
    }
    if (ia && b && compact(ia) !== compact(b.numero)) return abandon();   // l'IA contredit le texte : on ne choisit pas
    blLigne.push(ia ? { numero: ia, date: b?.numero === ia ? b.date : null } : b);
  }
  if (horsBloc) return abandon();   // une ligne avant le premier en-tête (BL cité en pied de bloc) ou hors de tout bloc : les BL seraient décalés
  const premiere = blLigne.findIndex(Boolean);
  const derniere = blLigne.map(Boolean).lastIndexOf(true);
  if (premiere >= 0 && blLigne.slice(premiere, derniere + 1).some((x) => !x)) return abandon();   // un trou au milieu : l'affichage par groupes poserait la ligne sous le mauvais BL
  const bons = [];
  for (let k = Math.max(premiere, 0); premiere >= 0 && k <= derniere; k += 1) {
    const x = blLigne[k];
    if (bons.length && bons.at(-1).numero === x.numero) bons.at(-1).derniere_ligne = k + 1;
    else bons.push({ type: 'BL', numero: x.numero, date: x.date, commande: null, chantier: null, premiere_ligne: k + 1, derniere_ligne: k + 1 });
  }
  return { bons, avertissements: [...avertissements] };
}
