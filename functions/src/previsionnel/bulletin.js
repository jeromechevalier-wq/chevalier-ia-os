// Module Prévisionnel, PR 10 : lecture d'un bulletin de paie PAR NOTRE CODE, à partir des rangées du texte du PDF (le lecteur PDF commun : `rangs`, une liste de rangées par page,
// les morceaux d'une même rangée séparés par « | »). Code pur : ni réseau, ni base, ni PDF ici. Données INVENTÉES dans les tests.
//
// La méthode (décision du 11/12/2026 : d'abord le code, l'IA seulement en repli) :
//  1. une LISTE FERMÉE de libellés (majuscules, sans accents) repère les seules rangées utiles : SALAIRE BRUT, TOTAL BRUT, TOTAL PATRONAL, TOTAL DES COTISATIONS, MATRICULE, PERIODE… ;
//  2. le code lit lui-même le montant quand la rangée ne porte qu'UN nombre plausible : cas normal, aucun appel à une IA ;
//  3. s'il trouve la bonne rangée mais plusieurs nombres, il les rend tous (`ambigus`) : c'est le repli IA (base/previsionnel-bulletins.js), qui ne reçoit que NOTRE libellé et ces nombres.
// Le nom, la société et le matricule lus servent seulement à proposer une ligne et à repérer un doublon ou un autre mois ; le nom n'est jamais gardé (voir `nom` : en mémoire, le temps de la demande).
// Montants en CENTIMES entiers.
const MOIS = ['JANVIER', 'FEVRIER', 'MARS', 'AVRIL', 'MAI', 'JUIN', 'JUILLET', 'AOUT', 'SEPTEMBRE', 'OCTOBRE', 'NOVEMBRE', 'DECEMBRE'];

/** Majuscules, sans accents, espaces simples (les espaces insécables des PDF français sont des espaces). */
export function majuscules(texte) {
  return String(texte ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[   ]/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Les libellés de la liste fermée : la CLÉ est NOTRE libellé (c'est elle, et jamais le texte du bulletin, qui part vers l'IA). */
export const LIBELLES = Object.freeze({
  salaire_brut: [/\bSALAIRE BRUT\b/, /\bTOTAL BRUT\b/, /\bBRUT TOTAL\b/],
  charges_patronales: [/\bTOTAL PATRONAL\b/, /\bTOTAL (?:DES )?CHARGES PATRONALES?\b/, /\bCOTISATIONS PATRONALES\b/, /\bTOTAL DES COTISATIONS\b/],
});
const LIBELLES_MATRICULE = [/\bMATRICULE\b/, /\bN° ?SALARIE\b/, /\bMAT\.? /];
const LIBELLES_PERIODE = [/\bPERIODE\b/, /\bBULLETIN DE PAIE\b/, /\bBULLETIN DE SALAIRE\b/];
const LIBELLES_NOM = [/\bNOM ET PRENOM\b/, /\bSALARIE\b(?! *(?:N°|NUMERO))/, /\bNOM\b/];
const LIBELLES_SOCIETE = [/\bEMPLOYEUR\b/, /\bRAISON SOCIALE\b/, /\bSOCIETE\b/, /\bENTREPRISE\b/];

/** Les nombres d'une rangée, en centimes : « 2 500,00 », « 2500,00 », « 2500.00 » ; deux décimales exactement. */
export function nombresDeRangee(texte) {
  const t = String(texte ?? '').replace(/[   ]/g, ' ');
  const sortie = [];
  for (const m of t.matchAll(/(?<![\d,.])(-?\d{1,3}(?: \d{3})+|-?\d+)[,.](\d{2})(?![\d])/g)) {
    const entier = m[1].replace(/ /g, '');
    const centimes = Number(entier) * 100 + (entier.startsWith('-') ? -Number(m[2]) : Number(m[2]));
    if (Number.isSafeInteger(centimes)) sortie.push(centimes);
  }
  return sortie;
}

const premiereRangee = (rangees, motifs) => rangees.findIndex((r) => motifs.some((re) => re.test(r.maj)));
const texteApres = (r, motifs) => {
  for (const re of motifs) { const m = re.exec(r.maj); if (m) return r.maj.slice(m.index + m[0].length).replace(/^[\s|:.\-]+/, '').trim(); }
  return '';
};

/** Le mois d'un bulletin : « PERIODE : 01/10/2026 AU 31/10/2026 », « OCTOBRE 2026 » ou « 10/2026 ». null si introuvable. */
export function moisDeBulletin(rangees) {
  const ordre = [];
  const periode = premiereRangee(rangees, LIBELLES_PERIODE);
  if (periode !== -1) ordre.push(rangees[periode].maj, rangees[periode + 1]?.maj ?? '');
  for (const r of rangees.slice(0, 12)) ordre.push(r.maj);
  for (const t of ordre) {
    const dates = [...t.matchAll(/(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/g)];
    if (dates.length) { const d = dates.at(-1); const mois = Number(d[2]), annee = Number(d[3]); if (mois >= 1 && mois <= 12) return { annee, mois }; }
    const nom = new RegExp(`\\b(${MOIS.join('|')})\\s+(\\d{4})\\b`).exec(t);
    if (nom) return { annee: Number(nom[2]), mois: MOIS.indexOf(nom[1]) + 1 };
    const court = /(?<![\d/])(\d{2})[/-](\d{4})(?![\d/])/.exec(t);
    if (court && Number(court[1]) >= 1 && Number(court[1]) <= 12) return { annee: Number(court[2]), mois: Number(court[1]) };
  }
  return null;
}

const MATRICULE = /^[A-Z0-9]{1,10}$/;
/** Un matricule : au plus 10 lettres ou chiffres. */
export const matriculeValide = (m) => typeof m === 'string' && MATRICULE.test(m);

/**
 * Lit un bulletin d'après les rangées de son texte.
 * @param {string[][]} pages  rangées de chaque page (lirePdf(...).rangs)
 * @returns {{ texte: boolean, mois: {annee,mois}|null, matricule: string|null, societe: string|null, nom: string|null, brut: number|null, patronal: number|null,
 *            ambigus: { salaire_brut?: number[], charges_patronales?: number[] }, rangees: object, trouve: { salaire_brut: boolean, charges_patronales: boolean } }}
 */
export function lireBulletin(pages) {
  const rangees = [];
  for (const page of pages ?? []) for (const brut of page) { const maj = majuscules(brut); if (maj) rangees.push({ brut, maj }); }
  const sortie = { texte: rangees.length > 0, mois: null, matricule: null, societe: null, nom: null, brut: null, patronal: null, ambigus: {}, rangees: {}, trouve: { salaire_brut: false, charges_patronales: false } };
  if (!rangees.length) return sortie;
  sortie.mois = moisDeBulletin(rangees);
  const iMat = premiereRangee(rangees, LIBELLES_MATRICULE);
  if (iMat !== -1) {
    // « MATRICULE | 000099 » ou « MATRICULE : 000099 » ; le mot qui suit le libellé, jamais un nom.
    const mot = texteApres(rangees[iMat], LIBELLES_MATRICULE).split(/[\s|:]+/).find((x) => x);
    if (matriculeValide(mot)) sortie.matricule = mot;
  }
  const iSoc = premiereRangee(rangees, LIBELLES_SOCIETE);
  if (iSoc !== -1) { const t = texteApres(rangees[iSoc], LIBELLES_SOCIETE); if (t) sortie.societe = t.slice(0, 120); }
  const iNom = premiereRangee(rangees, LIBELLES_NOM);
  if (iNom !== -1) { const t = texteApres(rangees[iNom], LIBELLES_NOM); if (t) sortie.nom = t.slice(0, 120); }
  for (const [cle, motifs] of Object.entries(LIBELLES)) {
    const i = premiereRangee(rangees, motifs);
    if (i === -1) continue;
    sortie.trouve[cle] = true;
    sortie.rangees[cle] = { index: i };
    const nombres = nombresDeRangee(texteApres(rangees[i], motifs.filter((re) => re.test(rangees[i].maj))));
    const distincts = [...new Set(nombres)];
    if (distincts.length === 1) sortie[cle === 'salaire_brut' ? 'brut' : 'patronal'] = distincts[0];
    else if (distincts.length > 1) sortie.ambigus[cle] = distincts;
  }
  sortie.rangeesTexte = rangees.map((r) => r.maj);   // pour la garde (jamais rendu à l'extérieur du serveur)
  return sortie;
}

/** Les rangées sources retenues pour un envoi : celles d'un libellé trouvé, avec la rangée d'avant et celle d'après (un numéro coupé sur deux rangées). */
export function rangeesRetenues(lecture, cles) {
  const textes = lecture.rangeesTexte ?? [];
  return cles.filter((c) => lecture.rangees[c]).map((c) => {
    const i = lecture.rangees[c].index;
    return { cle: c, texte: textes[i] ?? '', avant: textes[i - 1] ?? '', apres: textes[i + 1] ?? '' };
  });
}
