// ======================================================================================================
// CODE SPÉCIFIQUE AU FOURNISSEUR DENIER ÉNERGIES : ne concerne AUCUNE autre facture.
// Même cadre que simc.js (décision du propriétaire du 07/12/2026 : un fichier par fournisseur, clairement repéré). Reconnu par son SIREN, et la lecture par code n'a lieu que si ce SIREN est
// écrit dans la ligne « SIRET » du pied de page du vendeur (jamais une mention citée ailleurs). JAMAIS par son nom : le nom du vendeur est un LOGO (image), le texte en gras du haut est le nom du CLIENT ;
// le nom du fournisseur est lu dans sa mention légale de pied de page (« <forme> <nom> au capital de … »), jamais écrit en dur ici.
// Mise en page constatée : « B.L N° <numéro> DU <jj/mm/aaaa> » ouvre un groupe de lignes ; une rangée « CHANTIER <nom> » peut suivre ; une ligne =
// « code | désignation | quantité | prix brut | [remise %] | prix net | total HT » (la remise est absente quand il n'y en a pas) ; un seul taux de TVA dans le pied.
// Factures de CARBURANT (22/12/2026) : colonnes en TTC (« Brut TTC … Net TTC … TTC ») et la colonne « Remise » est un MONTANT en € par litre (brut − remise = net), jamais un pourcentage.
// Chaque plein a son bon ; sous la rangée « B.L … » : le véhicule (immatriculation ou nom interne), puis, sous la ligne, « Carte: <n> » et « H: hh:mm ». Les trois sont gardés comme informations
// du bon (`vehicule`, `carte`, `heure`), jamais comme référence ni comme chantier, et jamais écrits dans un journal ni dans un message d'erreur.
// Le PDF mal encodé (police « Mac Roman ») donne « È » pour « é », « ∞ » pour « ° » : `accents` le répare dans les textes gardés.
// L'entrée de `lire` : les pages, chacune étant la liste de ses rangées de texte, les cellules séparées par « | » (voir pdf.js).
// ======================================================================================================

const SIREN = '329633028';
const NUM = /^-?\d[\d ]*,\d+$/;

const nombre = (s) => Number(String(s).replace(/\s/g, '').replace(',', '.'));
const cellules = (rang) => rang.split('|').map((c) => c.trim());
const iso = (a, m, j) => `${a}-${m}-${j}`;
// Caractères Mac Roman vus à la place des vrais (le code de l'octet Latin-1 relu en Mac Roman) : « È » = é (0xE9), « Ó » = î (0xEE), « Î » = ë (0xEB), « … » = É (0xC9), etc.
const ACCENTS = { È: 'é', Ë: 'è', Ù: 'ô', Í: 'ê', '‡': 'à', Á: 'ç', Ó: 'î', Î: 'ë', '˚': 'û', '˘': 'ù', '‚': 'â', Ô: 'ï', '…': 'É', '∞': '°', Ä: '€' };
const accents = (s) => String(s ?? '').replace(new RegExp(`[${Object.keys(ACCENTS).join('')}]`, 'g'), (c) => ACCENTS[c]).replace(/\s+/g, ' ').trim();
const RE_CODE = /^[A-Z0-9][A-Z0-9./-]{0,14}$/;

/**
 * Une rangée du tableau, ou null. 5 nombres en fin : quantité, prix brut, remise, prix net, total ; 4 nombres : sans remise (prix brut = prix net). Chaque découpe est vérifiée par le calcul.
 * Sur des colonnes en TTC (carburant), la remise est d'abord essayée comme MONTANT par unité (brut − remise = net, à 0,0005 près, remise non nulle), puis en % (brut × (1 − remise / 100) = net) :
 * `remise_pct` est alors null et le montant est rendu à part (`remise_par_unite`, tel qu'imprimé, donc TTC). Une rangée qui ne vérifie aucune des deux n'est pas une ligne.
 */
function ligneDuTableau(c, ttc = false) {
  let k = 0;
  while (k < c.length && NUM.test(c.at(-1 - k))) k += 1;
  for (const n of [5, 4]) {
    if (k < n || c.length - n < 2) continue;
    const v = c.slice(-n).map(nombre);
    const [quantite, brut, ...reste] = v;
    const remise = n === 5 ? reste[0] : null;
    const net = reste.at(-2);
    const total = reste.at(-1);
    // Colonnes imprimées en TTC (en-tête « TTC ») : le prix unitaire est arrondi à quelques décimales, l'écart avec le total grandit avec la quantité (gazole : des centaines de litres).
    const marge = ttc ? Math.abs(quantite) * 0.0005 : 0;
    if (Math.abs(quantite * net - total) > 0.02 + marge) continue;
    // Colonnes en TTC : le montant par unité est essayé AVANT le % (une petite remise, 0,010 € par litre ou moins, passerait aussi pour un % à l'arrondi près) ; une remise 0 reste 0 %, comme avant.
    const parUnite = n === 5 && ttc && remise > 0 && Math.abs(brut - remise - net) <= 0.0005;
    const enPourcent = n === 5 && !parUnite && Math.abs(brut * (1 - remise / 100) - net) <= 0.01 + (ttc ? 0.0005 : 0);
    if (n === 5 && !enPourcent && !parUnite) continue;
    if (n === 4 && Math.abs(brut - net) > 0.0005) continue;
    const code = RE_CODE.test(c[0]);   // une ligne sans code (« Frais livraison ») : pas de référence, tout le texte est la désignation
    return { reference: code ? c[0] : null, designation: accents(c.slice(code ? 1 : 0, c.length - n).join(' ')), quantite, prix_unitaire_ht: net, remise_pct: parUnite ? null : remise, total_ht: total, prix_catalogue: brut,
      ...(parUnite ? { remise_par_unite: remise } : {}) };
  }
  return null;
}

// Une rangée de bon : « B.L N° <numéro> DU <jj/mm/aaaa> » (« ° » parfois cassé en « ∞ » par le PDF : toute suite sans espace après « N » est tolérée). Même expression pour la lecture et les cadres.
const RE_BON = /^B\.L[ |]+N\S*[ |]+(\S+)[ |]+DU[ |]+(\d{2})\/(\d{2})\/(\d{4})/;
const RE_CHANTIER = /^CHANTIER[ |]+(.+)$/;
const texteDeChantier = (t) => accents(t.replace(/\s*\|\s*/g, ' ')).slice(0, 100) || null;
// Sous un plein de carburant : « Carte: | <n> » et « H: hh:mm » (l'espace est parfois un caractère cassé). Jamais des lignes du tableau.
const RE_CARTE = /^Carte\s*:[ |]*([0-9A-Z][0-9A-Z -]{0,38})$/i;
const RE_HEURE = /^H\s*:[^\d|]{0,3}[ |]*([01]?\d|2[0-3]):([0-5]\d)$/;
// Le véhicule : la rangée seule sous le bon, 1 à 3 mots de lettres, chiffres et tirets (« AB-123-CD », « NOM1 », « NOM 2 »), 40 caractères au plus, sans nombre décimal. Sinon rien (le logiciel ne suppose pas).
const RE_VEHICULE = /^[A-Za-z0-9][A-Za-z0-9-]*(?: [A-Za-z0-9-]+){0,2}$/;
function vehiculeDe(rang) {
  const t = String(rang ?? '').replace(/\s*\|\s*/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t || t.length > 40 || /\d,\d/.test(t) || !RE_VEHICULE.test(t) || !/[A-Za-z]/.test(t)) return null;
  if (RE_BON.test(rang) || RE_CHANTIER.test(rang) || /^(?:Carte|H|norme|Article|Code|TOTAL)\b/i.test(t)) return null;
  return t;
}

/**
 * Une rangée de texte du PDF (cellules « a | b | c ») qui ouvre un bon : « B.L N° <numéro> DU <jj/mm/aaaa> ». Rend { type, numero, jour, mois, commande, chantier, chantierSurRangeeSuivante }, ou null.
 * `suivante` = le texte de la rangée d'après : une rangée « CHANTIER <nom> » y donne le chantier (null sinon : sur le carburant, la rangée d'après est le véhicule, jamais un chantier).
 * Point d'entrée « règles de repères du fournisseur » : reperes.js s'en sert pour poser le cadre du bon et de son chantier sur le PDF. Même expression que `lire`.
 */
function rangeeDeBon(texte, suivante = '') {
  const m = RE_BON.exec(String(texte ?? '').trim());
  if (!m) return null;
  const ch = RE_CHANTIER.exec(String(suivante ?? '').trim());
  return { type: 'BL', numero: m[1], jour: m[2], mois: m[3], commande: null, chantier: ch ? texteDeChantier(ch[1]) : null, chantierSurRangeeSuivante: true };
}

/** Le client : les rangées du haut jusqu'à l'adresse (première rangée qui commence par un chiffre ou un mot de voie). */
function destinataire(haut) {
  const i = haut.findIndex((r) => /^(\d{1,4}[ ,]|\d{5}\b|(ZA|ZI|Z\.A|RUE|AVENUE|ROUTE|CHEMIN|QUARTIER|BP|LIEU[- ]DIT)\b)/i.test(r));
  const nom = accents((i < 0 ? haut.slice(0, 1) : haut.slice(0, i)).join(' ').replace(/\s*\|\s*/g, ' '));
  const adresse = i < 0 ? null : accents(haut.slice(i).join(' ').replace(/\s*\|\s*/g, ' '));
  return { nom: nom || null, adresse: adresse || null, siret: null, siren: null };
}

function lireDocument(pages) {
  const rangs = pages.flat();
  const tout = rangs.join('\n');
  const entete = rangs.map((r) => /^(\d{2})\/(\d{2})\/(\d{4}) \| (\d+) \| (\d+) \|.*\| (\d{2})\/(\d{2})\/(\d{4}) \|/.exec(r)).find(Boolean);
  // Le SIREN du fournisseur doit être écrit sur la ligne « SIRET » de son pied de page : une mention citée ailleurs (chantier, texte libre) ne suffit pas.
  const rangSiret = rangs.find((r) => /^SIRET\b/.test(r) && new RegExp(`(?<!\\d)${SIREN.slice(0, 3)}[ .|]{0,3}${SIREN.slice(3, 6)}[ .|]{0,3}${SIREN.slice(6)}(?!\\d)`).test(r));
  const mention = rangs.map((r) => /^(SARL|SAS|SASU|EURL|SA)[ |]+(.+?)[ |]+au[ |]+capital\b/i.exec(r)).find(Boolean);
  const fournisseur = mention ? `${mention[1]} ${mention[2].replace(/\s*\|\s*/g, ' ')}`.replace(/\s+/g, ' ').trim() : null;
  // Un avoir (mot « AVOIR », montants négatifs) : le format réel est inconnu, la lecture de tout le monde décide.
  if (!rangSiret || !fournisseur || /\bAVOIR\b/.test(tout)) return null;
  const numero = entete?.[5] ?? /FACTURE[ |]+:[ |]+(\d+)/.exec(tout)?.[1] ?? null;
  if (!numero) return null;
  const i0 = rangs.findIndex((r) => /^Date \|/.test(r));
  const lignes = [];
  const bons = [];
  let dedans = false;
  let colonnesTtc = false;   // en-tête du tableau écrit « TTC » : prix et totaux de ligne en TTC (le moteur les ramène en HT et le dit)
  // Carburant seulement : le bon qui attend son véhicule (la rangée d'après, en sautant l'en-tête répété d'une nouvelle page). Une seule rangée est regardée : sinon rien.
  let attendVehicule = null;
  let enTeteDePage = false;
  for (const [p, page] of pages.entries()) {
    if (p > 0) enTeteDePage = true;   // le haut d'une nouvelle page répète le client et l'en-tête jusqu'à la rangée « Code | Désignation »
    for (const [k, rang] of page.entries()) {
      if (/^Code \| D\S*signation/.test(rang)) { dedans = true; enTeteDePage = false; colonnesTtc = /TTC/.test(`${rang} ${/^Article\b/.test(page[k + 1] ?? '') ? page[k + 1] : ''}`); continue; }
      if (/^TOTAL HT/.test(rang)) { dedans = false; attendVehicule = null; continue; }
      if (!dedans || enTeteDePage || /^Article\b/.test(rang)) continue;
      const b = RE_BON.exec(rang);
      if (b) {
        bons.push({ type: 'BL', numero: b[1], date: iso(b[4], b[3], b[2]), commande: null, chantier: null, premiere_ligne: lignes.length + 1, derniere_ligne: lignes.length });
        attendVehicule = colonnesTtc ? bons.at(-1) : null;
        continue;
      }
      const vu = attendVehicule;
      attendVehicule = null;
      const ch = RE_CHANTIER.exec(rang);
      if (ch && bons.length) { bons.at(-1).chantier = texteDeChantier(ch[1]); continue; }
      if (colonnesTtc && bons.length) {
        const carte = RE_CARTE.exec(rang);
        if (carte) { if (bons.at(-1).carte === undefined) bons.at(-1).carte = carte[1].trim(); continue; }
        const h = RE_HEURE.exec(rang);
        if (h) { if (bons.at(-1).heure === undefined) bons.at(-1).heure = `${h[1].padStart(2, '0')}:${h[2]}`; continue; }
      }
      const l = ligneDuTableau(cellules(rang), colonnesTtc);
      if (!l) {
        const v = vu ? vehiculeDe(rang) : null;
        if (v) vu.vehicule = v;
        continue;
      }
      lignes.push(l);
      if (bons.length) bons.at(-1).derniere_ligne = lignes.length;
    }
  }
  const montant = (re) => { const m = re.exec(tout)?.[1]; return m === undefined ? null : nombre(m); };
  const ht = montant(/TOTAL HT:[ |]+(-?[\d ]*,\d\d)/);
  if (ht !== null && ht < 0) return null;
  const tva = montant(/TOTAL TVA:[ |]+(-?[\d ]*,\d\d)/);
  const ttc = montant(/TOTAL TTC:[ |]+(-?[\d ]*,\d\d)/);
  const taux = [...new Set([...tout.matchAll(/^-?[\d ]*,\d\d \| (\d{1,2},\d\d) \| -?[\d ]*,\d\d$/gm)].map((m) => nombre(m[1])))];
  const siret = new RegExp(`(?<!\\d)${SIREN.slice(0, 3)}[ .|]{0,3}${SIREN.slice(3, 6)}[ .|]{0,3}${SIREN.slice(6)}[ .|]{0,3}(\\d{5})(?!\\d)`).exec(rangSiret);
  const iban = /IBAN[ |:-]*(FR\d{2}(?: ?[0-9A-Z]{4}){5} ?[0-9A-Z]{3})/.exec(tout)?.[1] ?? null;
  // Colonnes en TTC (carburant) : la conversion en HT est PROUVÉE ici quand la facture n'a qu'un taux de TVA et que la somme des totaux TTC imprimés fait le TOTAL TTC au centime. Alors chaque ligne est
  // ramenée en HT (montant, prix net et prix brut, au même taux, 4 décimales pour les prix) et le dernier centime d'arrondi va sur la plus grosse ligne, pour retomber sur le TOTAL HT imprimé (10 centimes au
  // plus, comme le moteur) : la facture tombe juste sans conversion du moteur, donc sans l'avertissement « lus en TTC ». Sans cette preuve (deux taux, somme fausse), rien n'est converti ici : le moteur
  // garde sa conversion et son avertissement, comme avant. Les valeurs imprimées (TTC) restent gardées à part, ligne par ligne.
  const cts = (v) => Math.round(v * 100);
  const ttcProuve = colonnesTtc && lignes.length > 0 && taux.length === 1 && taux[0] > 0 && ht !== null && ttc !== null && cts(lignes.reduce((t, l) => t + l.total_ht, 0)) === cts(ttc);
  const totauxTtc = colonnesTtc ? Object.fromEntries(lignes.map((l, i) => [i + 1, l.total_ht])) : {};
  const netsTtc = colonnesTtc ? Object.fromEntries(lignes.map((l, i) => [i + 1, l.prix_unitaire_ht])) : {};
  let enHt = lignes;
  if (ttcProuve) {
    const r = 1 + taux[0] / 100;
    const p4 = (v) => (v === null || v === undefined ? v : Math.round((v / r) * 10000) / 10000);
    const nouvelles = lignes.map((l) => ({ ...l, total_ht: Math.round((l.total_ht / r) * 100) / 100, prix_unitaire_ht: p4(l.prix_unitaire_ht), prix_catalogue: p4(l.prix_catalogue) }));
    const reste = Math.round((ht - nouvelles.reduce((t, l) => t + l.total_ht, 0)) * 100) / 100;
    if (Math.abs(reste) <= Math.min(0.1, 0.005 * nouvelles.length + 0.01) + 1e-9) {
      const k = nouvelles.reduce((m, l, i) => (Math.abs(l.total_ht) > Math.abs(nouvelles[m].total_ht) ? i : m), 0);
      nouvelles[k] = { ...nouvelles[k], total_ht: Math.round((nouvelles[k].total_ht + reste) * 100) / 100 };
      enHt = nouvelles;
    }
  }
  const prix = Object.fromEntries(enHt.map((l, i) => [i + 1, l.prix_catalogue]));   // le prix brut, ligne par ligne (le tableau reflète le PDF ; en HT quand la ligne est en HT)
  // Carburant : la remise en € par litre, telle qu'imprimée (TTC), ligne par ligne ; jamais un pourcentage (aucun champ de la base ne la range en € : elle reste à part, non affichée).
  const remises = Object.fromEntries(lignes.flatMap((l, i) => (l.remise_par_unite === undefined ? [] : [[i + 1, l.remise_par_unite]])));
  // Colonnes en TTC : le total et le prix net de chaque ligne TELS QU'IMPRIMÉS (la ligne rangée est en HT, calculée) ; le repérage des cadres cherche ce total sur la rangée, au centime.
  const imprimes = { ...(Object.keys(prix).length ? { prix_catalogue: prix } : {}), ...(Object.keys(remises).length ? { remises_par_unite: remises } : {}),
    ...(Object.keys(totauxTtc).length ? { totaux_imprimes: totauxTtc, prix_nets_imprimes: netsTtc } : {}) };
  return {
    numero, avoir: false, bons, avertissements: taux.length > 1 ? ['taux_tva_multiples'] : [], imprimes,
    lu: {
      fournisseur, adresse_fournisseur: null, siret: siret ? `${SIREN}${siret[1]}` : null, numero,
      date: entete ? iso(entete[3], entete[2], entete[1]) : null, echeance: entete ? iso(entete[8], entete[7], entete[6]) : null, iban,
      total_ht: ht, total_tva: tva, total_ttc: ttc, destinataire: destinataire(i0 > 0 ? rangs.slice(0, i0) : []),
      lignes: enHt.map(({ prix_catalogue, remise_par_unite, ...l }) => ({ ...l, taux_tva: taux.length === 1 ? taux[0] : null })),
    },
  };
}

/** Les pages d'un PDF → { documents, releve, pagesInconnues }. Un seul document par PDF ; aucun si le numéro de facture n'est pas reconnu (la lecture de tout le monde prend alors le relais). */
function lire(pages) {
  const doc = lireDocument(pages);   // null : mise en page, SIREN du pied de page ou avoir non reconnus
  return { documents: doc ? [doc] : [], releve: false, pagesInconnues: [] };
}

export default Object.freeze({
  id: 'denier',
  nom: 'Denier Énergies',
  sirens: Object.freeze([SIREN]),
  motsNom: Object.freeze([]),   // jamais par le nom : il est dans un logo, et le texte en gras du haut est celui du client
  entetes: Object.freeze([]),   // jamais par une mention de texte : le SIREN seul (champ lu ou écrit comme numéro isolé)
  lire,
  rangeeDeBon,
  consigne: [
    'Consigne propre à ce fournisseur (Denier Énergies) :',
    `- Le nom du vendeur est un logo : lis-le dans les mentions légales du pied de page (SIREN ${SIREN}). Le nom en gras en haut de la page est celui du CLIENT.`,
    '- Chaque « B.L N° … DU … » ouvre un groupe de lignes ; une rangée « CHANTIER … » qui la suit concerne ces lignes.',
    '- Colonnes d\'une ligne : quantité, prix unitaire brut, remise %, prix unitaire net, total HT ; prix_unitaire_ht = le prix NET.',
    '- Sur le carburant (colonnes en TTC), la colonne « Remise » est un montant par litre, pas un pourcentage : remise_pct = null. Le véhicule, la carte et l\'heure sous un plein ne sont ni une référence ni un chantier.',
  ].join('\n'),
  // Ce que fait ce fichier, dit simplement (lecture seule, Réglages › Lecture IA › « Règles de lecture », PR R-D) : même cadre que simc.js. AUCUNE logique ne s'en sert.
  regles: Object.freeze([
    { code: 'reconnaissance', nom: 'Reconnaissance', quoi: 'Reconnu seulement par son SIREN (lu, ou écrit comme un numéro isolé), jamais par son nom : son nom est un logo.', depuis: '2026-12-13', ref: 'PR 1121' },
    { code: 'lecture_par_code', nom: 'Lecture par le code', quoi: 'Ses factures sont lues par le code, sans IA ; si le numéro ou la mise en page ne sont pas reconnus, la lecture commune prend le relais.', depuis: '2026-12-13', ref: 'PR 1121' },
    { code: 'siret_pied_de_page', nom: 'SIRET du pied de page', quoi: 'Lu par le code seulement si son SIREN est sur la ligne « SIRET » du pied de page du vendeur, jamais s\'il est cité ailleurs.', depuis: '2026-12-13', ref: 'PR 1121' },
    { code: 'nom_du_client', nom: 'Nom du client en haut', quoi: 'Le nom en gras en haut de la page est celui du client ; le nom du vendeur est lu dans sa mention légale du pied de page.', depuis: '2026-12-13', ref: 'PR 1121' },
    { code: 'avoir', nom: 'Avoir', quoi: 'Un avoir (mot « AVOIR » ou total HT négatif) n\'est pas lu par le code : c\'est la lecture commune à tous qui le lit.', depuis: '2026-12-13', ref: 'PR 1121' },
    { code: 'accents', nom: 'Accents réparés', quoi: 'Les accents mal encodés du PDF sont réparés : « È » redevient « é », « ∞ » redevient « ° ».', depuis: '2026-12-13', ref: 'PR 1121' },
    { code: 'bons_chantier', nom: 'Bons et chantier', quoi: 'Chaque « B.L N° … DU … » ouvre un groupe de lignes ; une rangée « CHANTIER … » qui la suit nomme le chantier de ces lignes.', depuis: '2026-12-13', ref: 'PR 1121' },
    { code: 'colonnes', nom: 'Colonnes d\'une ligne', quoi: 'Quantité, prix brut, remise % (quand il y en a une), prix net et total HT ; chaque découpe est vérifiée par le calcul.', depuis: '2026-12-13', ref: 'PR 1121' },
    { code: 'ligne_sans_code', nom: 'Ligne sans code', quoi: 'Une ligne sans code, comme une livraison, n\'a pas de référence : tout son texte est la désignation.', depuis: '2026-12-13', ref: 'PR 1121' },
    { code: 'prix_brut', nom: 'Prix brut imprimé', quoi: 'Le prix brut imprimé de chaque ligne est gardé tel que sur le PDF, à côté du prix net.', depuis: '2026-12-13', ref: 'PR 1121' },
    { code: 'colonnes_ttc', nom: 'Colonnes en TTC', quoi: 'Quand l\'en-tête du tableau dit « TTC », les prix et totaux des lignes sont ramenés en HT, et c\'est signalé.', depuis: '2026-12-13', ref: 'PR 1127' },
    { code: 'ttc_prouve', nom: 'TTC ramené en HT, prouvé', quoi: 'Un seul taux et totaux TTC des lignes = TOTAL TTC : lignes ramenées en HT ici, sans alerte ; TTC imprimés gardés à part. Sinon, conversion signalée.', depuis: '2026-12-22', ref: 'PR 1295' },
    { code: 'un_taux_tva', nom: 'Un seul taux de TVA', quoi: 'Un seul taux de TVA est attendu en pied ; s\'il y en a plusieurs, la facture est signalée et le taux des lignes reste vide.', depuis: '2026-12-13', ref: 'PR 1121' },
    { code: 'remise_par_litre', nom: 'Remise par litre (carburant)', quoi: 'Colonnes en TTC : la remise peut être un montant par litre (brut − remise = net), gardé tel qu\'imprimé, TTC, jamais comme un pourcentage.', depuis: '2026-12-22', ref: 'PR 1295' },
    { code: 'plein_vehicule', nom: 'Véhicule, carte et heure', quoi: 'Sous chaque plein de carburant : le véhicule, le numéro de carte et l\'heure sont gardés avec le bon, jamais comme référence ni comme chantier.', depuis: '2026-12-22', ref: 'PR 1295' },
    { code: 'totaux_ttc_imprimes', nom: 'Total et prix TTC imprimés', quoi: 'Colonnes en TTC : le total et le prix net de chaque ligne tels qu\'imprimés sont gardés ; le total sert à retrouver sa rangée sur le PDF, au centime.', depuis: '2026-12-22', ref: 'PR 1295' },
    { code: 'cadres_bons', nom: 'Cadres des bons', quoi: 'La rangée « B.L N° … DU … » (« ° » cassé toléré) reçoit le cadre de son bon ; la rangée « CHANTIER … » qui la suit, celui de son chantier.', depuis: '2026-12-22', ref: 'PR 1295' },
    { code: 'consigne_ia', nom: 'Consigne à l\'IA', quoi: 'Quand l\'IA lit ses factures, elle reçoit une consigne propre : vendeur lu en pied de page, groupes de bons, prix net.', depuis: '2026-12-13', ref: 'PR 1121' },
  ].map(Object.freeze)),
});
