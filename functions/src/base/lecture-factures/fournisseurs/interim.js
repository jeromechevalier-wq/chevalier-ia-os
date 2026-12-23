// ======================================================================================================
// CODE SPÉCIFIQUE À DEUX SOCIÉTÉS D'INTÉRIM (Interim Nation 13 et Epsilone) : ne concerne AUCUNE autre facture.
// Voulu par le propriétaire le 22/12/2026 : une seule règle pour les deux (même structure), dans SON fichier. Même cadre qu'armafer.js.
// Reconnues par leurs deux SIREN seulement (lus, ou écrits dans le texte comme un numéro isolé), jamais par un nom : l'une est parfois rangée sous un second nom.
// Les SIREN ci-dessous sont imprimés sur leurs factures (données publiques).
// Constats sur leurs factures (22/12/2026) : la plupart sont des SCANS ; tableau « Commande / Référence » ou « Chantier / Référence » | « Nom / Qualification / Prestation » | « Qté ou Hres » | « Taux / P.Unit » | « Montant HT ».
// Un BLOC = une personne intérimaire pour une semaine :
//  - un en-tête : le chantier à gauche (nom, parfois adresse, sur plusieurs rangées), « NOM PRÉNOM : QUALIFICATION », « Semaine AAAA.SS » ;
//  - des rangées de détail (heures, primes, indemnités) : chacune est UNE ligne ; « Ctr:NNNN » (numéro de contrat) est imprimé à gauche de la première ;
//  - parfois une rangée « Semaine AAAA.SS | total », puis la rangée de fin, en gras : « NOM PRÉNOM Semaine AAAA.SS | heures | total » : jamais des lignes ;
//  - un bloc peut commencer en bas d'une page et continuer en haut de la suivante. À la fin : le total du chantier, puis le tableau de TVA : jamais des lignes.
// Ce fichier fournit : sa consigne pour l'IA (scans relus avec elle par le moteur, `relireLesScans`), le rangement des blocs lus (`bonsDeLaLecture`, appelé par moteur.js) et les cadres jaunes
// des rangées de détail (`cadresDeLignes`, appelé par reperes.js). Pas de lecture par le code (`lire`). Aucune valeur lue n'est jamais corrigée : dans le doute, aucun bloc n'est rangé et un
// avertissement le dit ; ou, pour les cadres, la règle commune travaille seule comme avant. Aucun texte lu sur la facture n'est écrit dans un journal.
// ======================================================================================================

const SIRENS = Object.freeze(['949152375', '943451872']);
const NUMERO_MAX = 80;      // la base refuse un numéro de bon plus long (affectations)
const BLOCS_MAX = 300;      // au-delà, le moteur refuserait la liste
const ECART_CENTIMES = 5;   // le même écart d'arrondi que les comptes du moteur
const RE_SEMAINE = /^\d{4}\.(?:0[1-9]|[1-4]\d|5[0-3])$/;
/** « Semaine 2026.11 » ou « S2026.11 » dans une désignation. Jamais un simple « S11 » : trop court pour ne pas se tromper. */
const RE_SEMAINE_ECRITE = /(?<![\p{L}\d])S(?:emaine)?\s*\d{4}\.\d{2}(?!\d)/iu;

const cts = (v) => Math.round(Math.abs(Number(v)) * 100);
/** Un texte sur une seule ligne, coupé à `max` caractères ; null si vide. */
const texteCourt = (v, max) => {
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  const t = String(v).replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim();
  return t ? Array.from(t).slice(0, max).join('').trim() : null;
};
/** Un nombre lu (nombre, ou texte « 1 234,50 ») ; null si absent ou illisible. */
const nombreLu = (v) => {
  if (typeof v !== 'number' && typeof v !== 'string') return null;
  const t = String(v).replace(/\s/g, '').replace(',', '.');
  return /^-?\d+(?:\.\d+)?$/.test(t) && Math.abs(Number(t)) < 1e9 ? Number(t) : null;
};
/** Sans accents, sans casse, ponctuation et séparateurs de cellules changés en espaces. */
const normaliser = (v) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Le nom et la semaine sont-ils écrits dans le texte du PDF ? Chaque mot du nom (le prénom peut être dans une cellule à part), et la semaine telle quelle. */
function ecritsDansLeTexte(blocs, texte) {
  const mots = new Set(normaliser(texte).split(' '));
  const semaines = new Set([...String(texte).matchAll(/(?<!\d)\d{4}\.\d{2}(?!\d)/g)].map((m) => m[0]));
  return blocs.every((b) => semaines.has(b.semaine) && normaliser(b.interimaire).split(' ').every((m) => mots.has(m)));
}

/** « <semaine> <NOM PRÉNOM> », 80 caractères au plus ; un numéro déjà pris reçoit « (2) », « (3) »… C'est la clé des affectations : deux blocs n'ont jamais le même. */
function numeroUnique(b, pris) {
  for (let n = 1; ; n += 1) {
    const suffixe = n === 1 ? '' : ` (${n})`;
    const numero = Array.from(`${b.semaine} ${b.interimaire}`).slice(0, NUMERO_MAX - suffixe.length).join('').trim() + suffixe;
    if (!pris.has(numero)) { pris.add(numero); return numero; }
  }
}

/**
 * Point d'entrée « bons fournis par la règle » (moteur.js) : les blocs rendus par l'IA (`json.blocs`, et pour chaque ligne le rang de son bloc : `groupes`) deviennent des bons de type « INT ».
 * `texte` : le texte du PDF, vide pour un scan. `ht` : le total HT de la facture. Rend { bons, avertissements }. Aucun bon, et un avertissement fermé, dès qu'un doute touche le rangement :
 *  - `ligne_total_de_bloc` : une désignation porte encore la semaine ou le nom (rangée de fin de bloc prise pour une ligne, ou texte collé) ;
 *  - `blocs_incoherents` : blocs et lignes ne s'accordent pas dans l'ordre, nom vide, semaine illisible ;
 *  - `bloc_non_verifie` : sur un PDF texte, un nom ou une semaine que le texte ne porte pas.
 * Blocs gardés, avec un avertissement, quand seul un total ne tombe pas juste : `bloc_total_different`, `blocs_somme_differente`. Pas de clé `blocs`, ou une liste vide : rien, sans avertissement.
 */
function bonsDeLaLecture({ json, lignes, groupes, nbTableau, texte = '', ht = null }) {
  const lus = json?.blocs;
  if (!Array.isArray(lus) || !lus.length) return { bons: [], avertissements: [] };
  const aucun = (code) => ({ bons: [], avertissements: [code] });
  const noms = lus.map((b) => normaliser(b?.interimaire)).filter(Boolean);
  const duTableau = lignes.slice(0, nbTableau);
  if (duTableau.some((l) => RE_SEMAINE_ECRITE.test(l.designation) || noms.some((n) => ` ${normaliser(l.designation)} `.includes(` ${n} `)))) return aucun('ligne_total_de_bloc');

  // Chaque ligne du tableau porte le rang de son bloc : 1, puis le même ou le suivant, jusqu'au dernier bloc. Un rang absent, sauté ou qui recule : rien n'est rangé.
  const rangs = groupes.slice(0, nbTableau);
  const suivis = rangs.length === nbTableau && rangs[0] === 1 && rangs.at(-1) === lus.length && rangs.every((g, i) => i === 0 || g === rangs[i - 1] || g === rangs[i - 1] + 1);
  if (!suivis || lus.length > BLOCS_MAX) return aucun('blocs_incoherents');
  const blocs = lus.map((b) => ({
    interimaire: texteCourt(b?.interimaire, 120), qualification: texteCourt(b?.qualification, 120), semaine: texteCourt(b?.semaine, 20), contrat: texteCourt(b?.contrat, 40),
    chantier: texteCourt(b?.chantier, 200), heures: nombreLu(b?.heures), total_ht: nombreLu(b?.total_ht),
  }));
  if (blocs.some((b) => !/\p{L}/u.test(b.interimaire ?? '') || !RE_SEMAINE.test(b.semaine ?? ''))) return aucun('blocs_incoherents');
  if (texte && !ecritsDansLeTexte(blocs, texte)) return aucun('bloc_non_verifie');

  const avertissements = [];
  const pris = new Set();
  const bons = blocs.map(({ chantier, ...b }, k) => {
    const premiere = rangs.indexOf(k + 1);
    const derniere = rangs.lastIndexOf(k + 1);
    const somme = duTableau.slice(premiere, derniere + 1).reduce((t, l) => t + (l.montant_ht ?? 0), 0);
    if (b.total_ht !== null && Math.abs(cts(somme) - cts(b.total_ht)) > ECART_CENTIMES && !avertissements.includes('bloc_total_different')) avertissements.push('bloc_total_different');
    return { type: 'INT', numero: numeroUnique(b, pris), date: null, commande: null, ...(chantier ? { chantier } : {}), premiere_ligne: premiere + 1, derniere_ligne: derniere + 1, ...b };
  });
  // Un total manquant (un bloc, ou la facture) : l'addition n'est pas faite.
  if (ht !== null && blocs.every((b) => b.total_ht !== null) && Math.abs(cts(blocs.reduce((t, b) => t + b.total_ht, 0)) - cts(ht)) > ECART_CENTIMES) avertissements.push('blocs_somme_differente');
  return { bons, avertissements };
}

// ---------------------------------------------------------------- cadres jaunes des rangées de détail
const RE_NOMBRE = /^-?\d{1,3}(?:[ \u00a0\u202f]?\d{3})*[.,]\d{2}$/;
const RE_FIN_DU_TABLEAU = /^(?:.*\|)?\s*(?:Nb\s*Heures|Total\s*TTC)\b/i;
const estEnTete = (t) => /Qualification/i.test(t) && /Prestation/i.test(t) && /Montant\s*HT/i.test(t);

/**
 * Les rangées de détail du tableau, dans l'ordre imprimé : [{ i (indice dans `rangees`), montant (nombre, ou null quand la rangée n'en imprime pas) }], ou null si une rangée a une forme inconnue.
 * Le tableau s'ouvre à son en-tête, répété sur chaque page, et se ferme au tableau de TVA ou à la fin de la page. Détail : un libellé puis « quantité | taux | montant », ou une quantité seule.
 * Libellé puis deux nombres (heures et total) : une fin de bloc ou le total du chantier. Une rangée qui porte « Semaine AAAA.SS » n'est jamais un détail.
 */
function rangeesDeDetail(rangees) {
  const sortie = [];
  let page = null;
  let ouvert = false;
  for (const [i, r] of rangees.entries()) {
    if (r.page !== page) { page = r.page; ouvert = false; }
    const texte = String(r.texte ?? '');
    if (estEnTete(texte)) { ouvert = true; continue; }
    if (RE_FIN_DU_TABLEAU.test(texte)) { ouvert = false; continue; }
    if (!ouvert) continue;
    const cellules = texte.split('|').map((c) => c.trim()).filter(Boolean);
    const nombres = [];
    while (cellules.length && RE_NOMBRE.test(cellules.at(-1))) nombres.unshift(cellules.pop());
    if (!nombres.length || RE_SEMAINE_ECRITE.test(texte)) continue;
    const libelle = cellules.filter((c) => !/^Ctr\s*:/i.test(c)).join(' ');
    if (!/\p{L}/u.test(libelle) || nombres.length > 3) return null;
    if (nombres.length === 2) continue;
    sortie.push({ i, montant: nombres.length === 3 ? nombreLu(nombres[2]) : null });
  }
  return sortie.length ? sortie : null;
}

/**
 * Point d'entrée « cadres des lignes fournis par la règle du fournisseur » (reperes.js). Les libellés se répètent d'un bloc à l'autre : c'est l'ORDRE qui dit quelle rangée est quelle ligne.
 * Des cadres seulement si TOUT est prouvé : autant de rangées de détail que de lignes lues et, dans l'ordre, le même montant au centime (une ligne sans montant va avec une rangée sans montant).
 * Rend Map(position → cadre de la rangée), ou null (la règle commune travaille seule, comme avant). Reçoit aussi les rangées d'un scan lues par OCR : une forme inattendue rend null.
 */
function cadresDeLignes({ rangees, lignes, cadreDeRangee }) {
  if (!Array.isArray(rangees) || !Array.isArray(lignes) || !lignes.length || typeof cadreDeRangee !== 'function') return null;
  const details = rangeesDeDetail(rangees);
  if (!details || details.length !== lignes.length) return null;
  const lues = [...lignes].sort((a, b) => Number(a.position) - Number(b.position));
  const sortie = new Map();
  for (const [k, d] of details.entries()) {
    const position = Number(lues[k].position);
    const montant = nombreLu(lues[k].montant_ht);
    if (!Number.isInteger(position) || sortie.has(position)) return null;
    if (d.montant === null ? (montant ?? 0) !== 0 : montant === null || cts(montant) !== cts(d.montant)) return null;
    const cadre = cadreDeRangee(rangees[d.i]);
    if (!cadre) return null;
    sortie.set(position, cadre);
  }
  return sortie;
}

const REF = 'PR Intérim';
const DEPUIS = '2026-12-22';
export default Object.freeze({
  id: 'interim',
  nom: 'Interim Nation 13 et Epsilone',
  sirens: SIRENS,
  motsNom: Object.freeze([]),   // jamais par le nom
  entetes: Object.freeze([]),   // jamais par une mention de texte : le SIREN seul
  relireLesScans: true,         // un scan n'est reconnu qu'après une première lecture : le moteur le relit UNE fois avec la consigne ci-dessous
  bonsDeLaLecture,              // les blocs lus deviennent des bons « INT » (moteur.js en contrôle la forme)
  // Les seuls codes que `bonsDeLaLecture` peut donner (liste fermée, une phrase pour chacun dans controles.js).
  avertissementsBons: Object.freeze(['bloc_total_different', 'blocs_somme_differente', 'bloc_non_verifie', 'blocs_incoherents', 'ligne_total_de_bloc']),
  cadresDeLignes,
  consigne: [
    'Consigne propre à ces fournisseurs (sociétés d\'intérim) :',
    '- Lis seulement la facture dont le numéro est celui de la case « Numéro » de la première page : si le document contient les pages d\'une autre facture (un autre numéro), ne les lis pas.',
    '- Le tableau a cinq colonnes : « Commande / Référence » ou « Chantier / Référence », « Nom / Qualification / Prestation », « Qté ou Hres », « Taux / P.Unit », « Montant HT ». Il est fait de BLOCS : un bloc = une personne intérimaire pour une semaine. Un bloc peut commencer en bas d\'une page et continuer en haut de la suivante : c\'est le même bloc.',
    '- Un bloc commence par son en-tête (à gauche le chantier ; au milieu « NOM PRÉNOM : QUALIFICATION » puis « Semaine AAAA.SS »), continue par ses rangées de détail (heures normales, heures supplémentaires, primes, indemnités, intempérie, remboursement de frais…) et finit par sa rangée de total.',
    '- Chaque rangée de détail donne UNE ligne de "lignes" : "designation" = le libellé imprimé de la rangée seul, dates entre parenthèses comprises (« Hrs normales (jj-jj/mm) »), SANS le nom de la personne, SANS la semaine, SANS « Ctr: », SANS la qualification ; "quantite" = « Qté ou Hres », "prix_unitaire_ht" = « Taux / P.Unit », "total_ht" = « Montant HT ».',
    '- Recopie chaque nombre tel qu\'imprimé, même si quantité × taux ne retombe pas sur le montant : ne corrige rien. Une rangée sans taux ni montant (par exemple « Remboursement frais ») est gardée, avec "prix_unitaire_ht" et "total_ht" à null.',
    '- Une prime, une indemnité ou un remboursement est une rangée de détail comme les autres : ne mets jamais "frais": true sur elle et garde sa quantité et son taux.',
    '- La rangée de fin de bloc n\'est JAMAIS une ligne : c\'est la dernière rangée du bloc, souvent en gras, faite du nom de l\'en-tête du bloc suivi de « Semaine AAAA.SS », puis d\'un nombre d\'heures et d\'un total, sans taux.',
    '- La rangée « Semaine AAAA.SS » suivie d\'un total, sans nom, juste avant la rangée de fin de bloc, n\'est JAMAIS une ligne.',
    '- Le total du chantier (à la fin : le chantier, un nombre d\'heures, un montant) n\'est JAMAIS une ligne ; ni les rangées « Nb Heures | Base exo | Base HT | Taux | TVA » et « Total TTC ».',
    '- "unite" = "h" sur chaque rangée d\'heures (libellé qui commence par « Hrs » ou « Heures » : normales, supplémentaires, fériés, visite médicale…), parce que la colonne « Qté ou Hres » y compte des heures ; null sur toutes les autres rangées (prime, indemnité, panier, repas, trajet, déplacement, intempérie, remboursement).',
    '- "reference" reste null sur chaque ligne : « Ctr:NNNN » est le numéro de contrat du bloc, pas la référence d\'une ligne.',
    '- "bon_livraison" reste null sur chaque ligne : ces factures n\'ont pas de bon de livraison.',
    '- Ajoute la clé "blocs" : la liste des blocs dans l\'ordre du document, un élément par bloc, même quand la même personne ou le même chantier revient : {"interimaire":texte,"qualification":texte ou null,"semaine":texte,"contrat":texte ou null,"chantier":texte ou null,"heures":nombre ou null,"total_ht":nombre ou null}.',
    '- Dans un bloc : "interimaire" = « NOM PRÉNOM » de l\'en-tête (ce qui est avant « : ») ; "qualification" = ce qui suit « : » ; "semaine" = « AAAA.SS » entre guillemets, sans le mot « Semaine » (par exemple "2026.10") ; "contrat" = le numéro écrit après « Ctr: » ; "heures" et "total_ht" = les deux nombres de la rangée de fin du bloc.',
    '- "chantier" = le texte de la colonne de gauche de l\'en-tête du bloc, tel qu\'imprimé, ses rangées jointes par un espace, nom et adresse ensemble, sans « Ctr: » ; null s\'il n\'y en a pas. Ne choisis et n\'invente jamais un chantier.',
    '- Chaque ligne de "lignes" porte la clé "groupe" : le rang de son bloc dans "blocs" (1 pour le premier, 2 pour le deuxième…). Chaque bloc a au moins une ligne.',
    '- Pour départager deux rangées qui se ressemblent, regarde celle du dessus et celle du dessous : l\'en-tête est la première rangée du bloc, le total est la dernière.',
  ].join('\n'),
  // Ce que fait ce fichier, dit simplement (lecture seule, Réglages › Lecture IA › « Règles de lecture »). AUCUNE logique ne s'en sert.
  regles: Object.freeze([
    { code: 'reconnaissance', nom: 'Reconnaissance', quoi: 'Reconnues seulement par leurs deux SIREN (lus, ou écrits comme un numéro isolé), jamais par leur nom.' },
    { code: 'scans_relus', nom: 'Scans relus avec leur consigne', quoi: 'Un scan dont la lecture donne un de ces SIREN est relu une fois avec la consigne ; gardé seulement si juste, avec les mêmes totaux.' },
    { code: 'detail', nom: 'Une rangée, une ligne', quoi: 'Chaque rangée de détail (heures, prime, indemnité) = une ligne ; la désignation est le libellé seul, sans le nom ni la semaine.' },
    { code: 'totaux_de_bloc', nom: 'Totaux jamais des lignes', quoi: 'Le total d\'un bloc (en gras), la rangée « Semaine … | total » et le total du chantier ne sont jamais des lignes.' },
    { code: 'blocs', nom: 'Blocs', quoi: 'Un bloc = une personne intérimaire pour une semaine ; il est rangé avec la facture, avec ses heures et son total.' },
    { code: 'interimaire', nom: 'Personne intérimaire', quoi: 'Le nom et la qualification sont lus dans l\'en-tête du bloc ; rangés dans les achats, jamais dans les contacts.' },
    { code: 'semaine', nom: 'Semaine', quoi: 'La semaine du bloc, « AAAA.SS » (année et numéro de semaine), telle qu\'imprimée.' },
    { code: 'contrat', nom: 'Numéro de contrat', quoi: '« Ctr:NNNN » est le contrat du bloc, plus la référence d\'une ligne.' },
    { code: 'chantier', nom: 'Chantier', quoi: 'Le texte de la colonne de gauche, nom et adresse ensemble, tel qu\'imprimé : un indice, jamais un chantier choisi d\'office.' },
    { code: 'controles', nom: 'Contrôles des blocs', quoi: 'Lignes et total de chaque bloc, somme des blocs et total HT comparés ; nom et semaine cherchés dans le texte ; un doute = un avertissement.' },
    { code: 'cadres_lignes', nom: 'Cadres jaunes des lignes', quoi: 'Un cadre par rangée de détail, trouvée par l\'ordre et le montant ; sans preuve complète, la règle commune.' },
    { code: 'consigne_ia', nom: 'Consigne à l\'IA', quoi: 'L\'IA reçoit une consigne propre : blocs, rangées de détail, totaux à ne pas prendre, contrat, chantier, une seule facture.' },
  ].map((x) => Object.freeze({ ...x, depuis: DEPUIS, ref: REF }))),
});
