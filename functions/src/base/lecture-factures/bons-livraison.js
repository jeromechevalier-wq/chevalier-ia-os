// Numéros de bon de livraison (BL) rattachés aux lignes d'une facture lue par l'IA, PAR LE CODE et sans appel de plus (L8).
// Beaucoup de fournisseurs livrent plusieurs fois par facture et citent le bon en tête d'un bloc de lignes (« BL n° … du … », « Bon de livraison … », « Votre livraison n° … ») :
// on repère ces rangées d'en-tête dans le texte du PDF, puis chaque ligne lue est rattachée au bloc où on la retrouve. Même forme que les fournisseurs à lecture par code :
// `extraction.bons` = [{ type, numero, date, commande, chantier, premiere_ligne, derniere_ligne }] (positions 1 à n des lignes enregistrées).
// Priorité : un BL donné par l'IA pour la ligne prime sur le texte. Un numéro ambigu, ou une ligne qu'on ne retrouve pas : pas de BL pour elle, et un avertissement (jamais de BL inventé).

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const RE_LABEL = /^\s*(?:B\.?\s?L\b\.?|bon\s+de\s+livraison|bordereau\s+de\s+livraison|votre\s+livraison|livraison\s+n[°o˚º])\s*/i;
const RE_FIN_DE_BLOC = /^(total|sous total|net a payer|montant ht|base ht|tva|recapitulatif)\b/;
const RE_DATE = /\bdu\s+(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/i;
const chiffres = (s) => (String(s).match(/\d/g) ?? []).length;

/** Une rangée d'en-tête de bloc → { numero, date, ambigu } (numero null : bloc sans numéro lisible), ou null si ce n'est pas un en-tête. */
export function enteteDeBon(rang) {
  const t = String(rang ?? '').replace(/\s*\|\s*/g, ' ').replace(/\s+/g, ' ').trim();
  const m = RE_LABEL.exec(t);
  if (!m) return null;
  let reste = t.slice(m[0].length);
  const d = RE_DATE.exec(reste);
  let date = null;
  if (d) { const a = d[3].length === 2 ? `20${d[3]}` : d[3]; date = `${a}-${d[2].padStart(2, '0')}-${d[1].padStart(2, '0')}`; reste = reste.replace(RE_DATE, ' ').trim(); }
  reste = reste.replace(/^(?:n[°o˚º]?\.?|num[eé]ro|:|\s)+/i, '');
  const jetons = reste.split(/\s+/).filter(Boolean);
  const premier = /^[A-Z0-9][A-Z0-9/-]{2,24}$/i.test(jetons[0] ?? '') && chiffres(jetons[0]) > 0 ? jetons[0] : null;
  if (!premier) return { numero: null, date, ambigu: false };
  const suite = jetons.slice(1).join(' ');
  const ambigu = /^(?:\/|,|;|&|et\b|ou\b)\s*[A-Z0-9/-]*\d{3,}/i.test(suite) || /^[A-Z0-9/-]*\d{4,}\b/i.test(jetons[1] ?? '') && !/^(?:du|le|date)$/i.test(jetons[1]);
  return { numero: premier, date, ambigu };
}

/**
 * { bons, avertissements, lignesBl } pour les `nb` premières lignes (le tableau : les frais de pied de facture ajoutés après n'en font pas partie).
 * `rangs` : les rangées de texte du PDF (vide : seuls les BL donnés par l'IA servent). `blIa` : le BL donné par l'IA pour chaque ligne (ou null).
 */
export function bonsDesLignes({ lignes, blIa = [], rangs = [], nb = lignes.length }) {
  const avertissements = new Set();
  const entetes = [];       // un par rangée d'en-tête
  const bloc = new Array(rangs.length).fill(-1);
  let courant = -1;
  rangs.forEach((r, i) => {
    const e = enteteDeBon(r);
    if (e) { entetes.push({ ...e, rang: i }); courant = entetes.length - 1; bloc[i] = -2; return; }
    if (RE_FIN_DE_BLOC.test(norm(r))) courant = -1;
    bloc[i] = courant;
  });
  const rn = rangs.map(norm);
  const trouver = (l, depuis) => {
    const ref = norm(l.reference_fournisseur);
    const des = norm(l.designation).slice(0, 30).trim();
    const ok = (i) => bloc[i] !== -2 && ((ref.length >= 3 && ` ${rn[i]} `.includes(` ${ref} `)) || (des.length >= 6 && rn[i].includes(des)));
    for (let i = depuis; i < rn.length; i += 1) if (ok(i)) return i;
    const tous = rn.map((_, i) => i).filter(ok);   // ordre différent de celui du texte : seulement si UNE seule rangée convient
    return tous.length === 1 ? tous[0] : -1;
  };
  const blLigne = [];
  let depuis = 0;
  for (let k = 0; k < nb; k += 1) {
    const ia = blIa[k] ?? null;
    let b = null;
    if (entetes.length) {
      const i = trouver(lignes[k], depuis);
      if (i >= 0) {
        depuis = Math.max(depuis, i + 1);
        const e = bloc[i] >= 0 ? entetes[bloc[i]] : null;
        if (e?.ambigu) { if (!ia) avertissements.add('bl_ambigu'); } else if (e?.numero) b = { numero: e.numero, date: e.date };
      } else if (!ia) avertissements.add('bl_a_verifier');
    }
    blLigne.push(ia ? { numero: ia, date: b?.numero === ia ? b.date : null } : b);
  }
  let premiere = blLigne.findIndex(Boolean);
  const derniere = blLigne.map(Boolean).lastIndexOf(true);
  if (premiere >= 0 && blLigne.slice(premiere, derniere + 1).some((x) => !x)) {
    avertissements.add('bl_a_verifier');   // un trou au milieu : l'affichage par groupes poserait la ligne sous le mauvais BL
    return { bons: [], avertissements: [...avertissements] };
  }
  const bons = [];
  for (let k = Math.max(premiere, 0); premiere >= 0 && k <= derniere; k += 1) {
    const x = blLigne[k];
    if (bons.length && bons.at(-1).numero === x.numero) bons.at(-1).derniere_ligne = k + 1;
    else bons.push({ type: 'BL', numero: x.numero, date: x.date, commande: null, chantier: null, premiere_ligne: k + 1, derniere_ligne: k + 1 });
  }
  return { bons, avertissements: [...avertissements] };
}
