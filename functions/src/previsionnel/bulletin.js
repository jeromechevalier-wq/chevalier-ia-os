// Module Prévisionnel, PR 10 : lecture d'un bulletin de paie PAR NOTRE CODE, à partir des rangées du texte du PDF (le lecteur PDF commun : `rangs`, une liste de rangées par page,
// les morceaux d'une même rangée séparés par « | »). Code pur : ni réseau, ni base, ni PDF ici. Données INVENTÉES dans les tests.
//
// La méthode (décision du 11/12/2026 : d'abord le code, l'IA seulement en repli) :
//  1. une LISTE FERMÉE de libellés (majuscules, sans accents) repère les seules rangées utiles : SALAIRE BRUT, TOTAL BRUT, TOTAL PATRONAL, TOTAL DES COTISATIONS, MATRICULE, PERIODE… ;
//     les libellés sont essayés par PRIORITÉ (le total d'abord) et on garde la première rangée qui porte au moins un nombre ;
//  2. le code lit lui-même le montant quand la rangée ne porte qu'UN nombre plausible : cas normal, aucun appel à une IA ;
//  3. s'il trouve la bonne rangée mais plusieurs nombres, il les rend tous (`ambigus`) : c'est le repli IA (base/previsionnel-bulletins.js), qui ne reçoit que NOTRE libellé, ces nombres et le mois DU DÉPÔT.
// Le mois lu dans le PDF ne sert qu'à repérer un bulletin d'un autre mois ; il n'est JAMAIS envoyé. Seules une rangée PERIODE (ou « DU … AU … ») ou un nom de mois suivi de l'année le donnent : jamais une date de naissance ou de paiement.
// Le nom lu ne sert qu'à la garde (jamais rangé, jamais envoyé). Montants en CENTIMES entiers.
const MOIS = ['JANVIER', 'FEVRIER', 'MARS', 'AVRIL', 'MAI', 'JUIN', 'JUILLET', 'AOUT', 'SEPTEMBRE', 'OCTOBRE', 'NOVEMBRE', 'DECEMBRE'];

/** Majuscules, sans accents, espaces simples (les espaces insécables des PDF français sont des espaces). */
export function majuscules(texte) {
  return String(texte ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[   ]/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Les libellés de la liste fermée, PAR PRIORITÉ : la CLÉ est NOTRE libellé (c'est elle, et jamais le texte du bulletin, qui part vers l'IA). */
export const LIBELLES = Object.freeze({
  salaire_brut: [/\bTOTAL BRUT\b/, /\bSALAIRE BRUT\b/, /\bBRUT TOTAL\b/],
  charges_patronales: [/\bTOTAL PATRONAL\b/, /\bTOTAL (?:DES )?CHARGES PATRONALES?\b/, /\bCOTISATIONS PATRONALES\b/, /\bTOTAL DES COTISATIONS\b/],
});
const LIBELLES_MATRICULE = [/\bMATRICULE\b/, /\bN° ?SALARIE\b/, /\bMAT\.? /];
const LIBELLES_PERIODE = [/\bPERIODE\b/];
const LIBELLES_NOM = [/\bNOM ET PRENOM\b/, /\bSALARIE\b(?! *(?:N°|NUMERO))/, /\bNOM\b/];
const LIBELLES_SOCIETE = [/\bEMPLOYEUR\b/, /\bRAISON SOCIALE\b/, /\bSOCIETE\b/, /\bENTREPRISE\b/];
const PAS_UNE_PERIODE = /\bNAISSANCE\b|\bNE\(?E?\)? LE\b|\bPAIEMENT\b|\bENTREE\b|\bSORTIE\b|\bANCIENNETE\b|\bEMBAUCHE\b/;

/**
 * Les nombres d'une rangée, en centimes. Lit « 2 500,00 », « 2500,00 », « 2500.00 », « 2.500,00 », « 2,500.00 » et « 150,00- » (négatif) ; deux décimales exactement.
 */
export function nombresDeRangee(texte) {
  const t = String(texte ?? '').replace(/[   ]/g, ' ');
  const sortie = [];
  for (const m of t.matchAll(/(?<![\d,.])(-?)(\d[\d .,]*?)[,.](\d{2})(?!\d)(-?)/g)) {
    if (!/^(?:\d+|\d{1,3}(?:[ .,]\d{3})+)$/.test(m[2])) continue;   // un groupe de milliers fait 3 chiffres
    const entier = m[2].replace(/[ .,]/g, '');
    const valeur = Number(entier) * 100 + Number(m[3]);
    if (!Number.isSafeInteger(valeur)) continue;
    sortie.push(m[1] === '-' || m[4] === '-' ? -valeur : valeur);
  }
  return sortie;
}

/** La première rangée qui répond à un des motifs, PAR PRIORITÉ ; `avecNombre` : seulement une rangée qui porte au moins un nombre. -1 si aucune. */
function trouverRangee(rangees, motifs, { avecNombre = false } = {}) {
  for (const re of motifs) {
    const i = rangees.findIndex((r) => re.test(r.maj) && (!avecNombre || nombresDeRangee(texteApres(r, [re])).length > 0));
    if (i !== -1) return i;
  }
  return -1;
}
const texteApres = (r, motifs) => {
  for (const re of motifs) { const m = re.exec(r.maj); if (m) return r.maj.slice(m.index + m[0].length).replace(/^[\s|:.\-]+/, '').trim(); }
  return '';
};

const dateFin = (t) => {
  const d = [...t.matchAll(/(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/g)].at(-1);
  return d && Number(d[2]) >= 1 && Number(d[2]) <= 12 ? { annee: Number(d[3]), mois: Number(d[2]) } : null;
};
/**
 * Le mois d'un bulletin : la rangée PERIODE (« 01/10/2026 AU 31/10/2026 », « 10/2026 » ou le nom du mois), une rangée « DU … AU … », ou un nom de mois suivi de l'année (jamais précédé d'un jour : « 12 MARS 1985 »).
 * Jamais une date de naissance, de paiement, d'entrée. null si introuvable.
 */
export function moisDeBulletin(rangees) {
  const nomMois = new RegExp(`(?<!\\d )(?<!\\d)\\b(${MOIS.join('|')})\\s+(\\d{4})\\b`);
  const lireNom = (t) => { const n = nomMois.exec(t); return n ? { annee: Number(n[2]), mois: MOIS.indexOf(n[1]) + 1 } : null; };
  const iP = trouverRangee(rangees, LIBELLES_PERIODE);
  if (iP !== -1) {
    for (const r of [rangees[iP], rangees[iP + 1]]) {
      if (!r || PAS_UNE_PERIODE.test(r.maj)) continue;
      const court = /(?<![\d/])(\d{2})[/-](\d{4})(?![\d/])/.exec(r.maj);
      const lu = dateFin(r.maj) ?? lireNom(r.maj) ?? (court && Number(court[1]) >= 1 && Number(court[1]) <= 12 ? { annee: Number(court[2]), mois: Number(court[1]) } : null);
      if (lu) return lu;
    }
  }
  for (const r of rangees.slice(0, 14)) {
    if (PAS_UNE_PERIODE.test(r.maj)) continue;
    if (/\bDU \d{1,2}[/.-]\d{1,2}[/.-]\d{4}\b.*\bAU \d{1,2}[/.-]\d{1,2}[/.-]\d{4}\b/.test(r.maj)) { const lu = dateFin(r.maj); if (lu) return lu; }
  }
  for (const r of rangees.slice(0, 14)) { if (PAS_UNE_PERIODE.test(r.maj)) continue; const lu = lireNom(r.maj); if (lu) return lu; }
  return null;
}

/** Un matricule : au moins un chiffre, 1 à 10 lettres, chiffres, tirets ou barres (« A-12 », « 000099 »). Un mot comme « NOM » n'en est jamais un. */
const MATRICULE = /^(?=.*\d)[A-Z0-9\-/]{1,10}$/;
export const matriculeValide = (m) => typeof m === 'string' && MATRICULE.test(m);
/** La forme gardée en base : la barre devient un point (la base accepte lettres, chiffres, « . », « _ » et « - »). */
export const matriculeDeBase = (m) => String(m).replace(/\//g, '.');

/** Tous les matricules lus (« MATRICULE | 000099 », « MATRICULE : 000099 » ou, sinon, la première cellule de la rangée du dessous). */
function matriculesLus(rangees) {
  const sortie = [];
  rangees.forEach((r, i) => {
    const motif = LIBELLES_MATRICULE.find((re) => re.test(r.maj));
    if (!motif) return;
    const mots = (t) => t.split(/[\s|:]+/).filter(Boolean);
    let choisi = mots(texteApres(r, [motif])).find(() => true);
    if (!matriculeValide(choisi)) choisi = mots(rangees[i + 1]?.maj ?? '').find(() => true);
    if (matriculeValide(choisi)) sortie.push(choisi);
  });
  return sortie;
}

/**
 * Lit un bulletin d'après les rangées de son texte.
 * @param {string[][]} pages  rangées de chaque page (lirePdf(...).rangs)
 * @returns {{ texte: boolean, plusieurs: boolean, mois: {annee,mois}|null, matricule: string|null, societe: string|null, nom: string|null, brut: number|null, patronal: number|null,
 *            ambigus: { salaire_brut?: number[], charges_patronales?: number[] }, rangees: object, trouve: { salaire_brut: boolean, charges_patronales: boolean } }}
 */
export function lireBulletin(pages) {
  const rangees = [];
  (pages ?? []).forEach((page, pi) => page.forEach((brut, ri) => { const maj = majuscules(brut); if (maj) rangees.push({ brut, maj, pos: [pi, ri] }); }));   // `pos` : [page, rangée] dans `pages` (PR 12 : le surlignage retrouve la rangée lue)
  const sortie = { texte: rangees.length > 0, plusieurs: false, mois: null, matricule: null, societe: null, nom: null, brut: null, patronal: null, ambigus: {}, rangees: {}, trouve: { salaire_brut: false, charges_patronales: false } };
  if (!rangees.length) return sortie;
  sortie.mois = moisDeBulletin(rangees);
  const mats = [...new Set(matriculesLus(rangees))];
  if (mats.length > 1) { sortie.plusieurs = true; return sortie; }   // deux salariés dans un seul PDF : on ne devine rien
  sortie.matricule = mats[0] ?? null;
  const iSoc = trouverRangee(rangees, LIBELLES_SOCIETE);
  if (iSoc !== -1) { const t = texteApres(rangees[iSoc], LIBELLES_SOCIETE); if (t) sortie.societe = t.slice(0, 120); }
  const iNom = trouverRangee(rangees, LIBELLES_NOM);
  if (iNom !== -1) { const t = texteApres(rangees[iNom], LIBELLES_NOM); if (t) sortie.nom = t.slice(0, 120); }
  for (const [cle, motifs] of Object.entries(LIBELLES)) {
    let i = trouverRangee(rangees, motifs, { avecNombre: true });
    if (i === -1) i = trouverRangee(rangees, motifs);
    if (i === -1) continue;
    sortie.trouve[cle] = true;
    sortie.rangees[cle] = { index: i, pos: rangees[i].pos };
    const nombres = nombresDeRangee(texteApres(rangees[i], motifs.filter((re) => re.test(rangees[i].maj))));
    const distincts = [...new Set(nombres)];
    if (distincts.length === 1) sortie[cle === 'salaire_brut' ? 'brut' : 'patronal'] = distincts[0];
    else if (distincts.length > 1) sortie.ambigus[cle] = distincts;
  }
  sortie.rangeesTexte = rangees.map((r) => r.maj);   // pour la garde (jamais rendu à l'extérieur du serveur)
  return sortie;
}

/** Les rangées sources retenues pour un envoi : celles d'un libellé trouvé, avec la rangée d'avant et celle d'après (un numéro peut être coupé sur deux rangées). */
export function rangeesRetenues(lecture, cles) {
  const textes = lecture.rangeesTexte ?? [];
  return cles.filter((c) => lecture.rangees[c]).map((c) => {
    const i = lecture.rangees[c].index;
    return { cle: c, texte: textes[i] ?? '', avant: textes[i - 1] ?? '', apres: textes[i + 1] ?? '' };
  });
}
