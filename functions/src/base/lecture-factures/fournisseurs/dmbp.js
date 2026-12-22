// ======================================================================================================
// CODE SPÉCIFIQUE AU FOURNISSEUR DMBP (négoce de bois et panneaux) : ne concerne AUCUNE autre facture.
// Même cadre que simc.js, denier.js, sylvestre.js et durance.js (un fichier par fournisseur, clairement repéré). Reconnu par son SIREN seulement, et la lecture par code n'a lieu que si ce SIREN est
// écrit sur la rangée « … - SIREN <9 chiffres> - … » du pied de page du vendeur (jamais une mention citée ailleurs). Le SIREN ci-dessous est imprimé sur ses factures (donnée publique).
// Constats sur ses factures (vues le 22/12/2026) : un document par PDF, une ou deux pages, l'en-tête et le tableau répétés sur chaque page ;
//  - titre « Facture <numéro> du jj/mm/aaaa N° Client … | N° Intracom. : <n° de TVA> » : ce n° de TVA est celui du CLIENT ;
//  - une rangée « <AGENCE> - ATC <n°> - BON <6 ou 10 chiffres> du jj/mm/aaaa - Livré - Magasin » ouvre un bon ; elle peut être suivie de « Ref. BC Client : | <texte> » (commande) et de
//    « Chantier : <texte> » (texte de chantier du bon) ;
//  - une ligne = « code | nombre | désignation | quantité | unité | prix | montant | code TVA » ; les rangées sans chiffres qui suivent sont la suite de la désignation ; « Dont éco-contribution … »
//    et « Dont surcharge … » sont des informations, jamais des lignes ; des paragraphes d'information (garantie, espace client, facturation électronique…) suivent parfois les lignes ;
//  - une remise est une ligne à montant négatif (le moteur commun la range sans quantité ni prix) ; « Réf. document : B… du … » au-dessus d'elle n'est PAS un bon ;
//  - pied : « … | TAUX | K=20.0% | Frais Gestion | 5,0 | K » (frais de gestion, imprimés avec UNE décimale), « TOTAL HT | … », « TOTAL TVA | … », « TOTAL | TTC | EUR | 1 | 000,00 »
//    (total coupé en deux cellules), « Echéance le jj/mm/aaaa », puis les mentions du vendeur : SIREN, « N° Intracom. <n° de TVA du VENDEUR> », « IBAN … - BIC … ».
// Dans le doute (rangée chiffrée non comprise, total illisible, somme des lignes ≠ total HT au centime), le code s'abstient : la lecture de tout le monde prend le relais (avec la consigne ci-dessous).
// L'entrée de `lire` : les pages, chacune étant la liste de ses rangées de texte, les cellules séparées par « | » (voir pdf.js).
// ======================================================================================================

const SIREN = '508102159';
const NOM = 'DMBP';
const LIBELLE_CHANTIER = 'Chantier';
const MAX_TEXTE = 100;

const RE_TITRE = /^Facture ([0-9A-Z]{6,20}) du (\d{2})\/(\d{2})\/(\d{4})\b/;
const RE_TVA_CLIENT = /N° Intracom\. : (FR[0-9A-Z]{2}\d{9})\b/;
const RE_ENTETE_TABLEAU = /^ARTICLE \| UNITAIRE \| H\.T\.$/;
const RE_FIN_TABLEAU = /^(?:A \| reporter\b|Conditions de règlement\b)/;
const RE_BON = /^\S.*? - ATC \d{1,6} - BON (\d{6}|\d{10}) du (\d{2})\/(\d{2})\/(\d{4}) - \S/;
// Une rangée qui RESSEMBLE à un bon sans avoir la forme vue (autre longueur de numéro, mot manquant) : la règle s'abstient (jamais avalée dans une désignation, jamais ses lignes au bon d'avant).
const RE_BON_SUPPOSE = /\bBON\s*\d+\s+du\s+\d{2}\/\d{2}\/\d{4}\b|\bATC\s*\d/i;
const RE_REF_BC = /^Ref\. BC Client :(.*)$/;
const RE_CHANTIER = /^Chantier : (.+)$/;
const RE_REF_DOCUMENT = /^Réf\. document :/;
// Les rangées d'information sous une ligne (éco-contribution, surcharge) : jamais une ligne, jamais dans une désignation.
const RE_DONT = /^Dont\b/;
// Les paragraphes d'information imprimés sous les lignes (vus sur ses factures) : ils ferment la désignation en cours, rien n'est recopié.
const RE_INFORMATION = /^(?:A conserver pour\b|Gagnez du temps\b|Espace Client\b|IMPORTANT\b|Les éventuels écarts\b|Numéro CDC\b|Retrouvez vos\b)/;
// Les lignes « hors articles » de son tableau, reconnues par le premier mot de leur désignation : livraison et participation (énergie).
// Seulement les trois formes vues : « Livré déchargé … », « Livraison … », « Participation … » (« Livre … » sans accent n'en est pas une).
const RE_FRAIS = /^(?:LIVR[ÉE] D[ÉE]CHARG[ÉE]|LIVRAISON|PARTICIPATION)(?![\p{L}\d])/iu;
const RE_DECIMAL = /^-?\d+,\d+$/;

const nombre = (s) => Number(String(s).replace(/\s/g, '').replace(',', '.'));
const cellules = (rang) => String(rang ?? '').split('|').map((c) => c.trim()).filter((c) => c !== '');
const sansBarres = (s) => String(s ?? '').replace(/\s*\|\s*/g, ' ').replace(/\s+/g, ' ').trim();
const cts = (v) => Math.round(Number(v) * 100);
const iso = (a, m, j) => `${a}-${m}-${j}`;
const texte = (s) => sansBarres(s).slice(0, MAX_TEXTE) || null;
const unique = (valeurs) => { const s = [...new Set(valeurs)]; return s.length === 1 ? s[0] : null; };

/** Une rangée du tableau → une ligne { reference, designation, quantite, unite, prix, total, codeTva }, ou null (forme inconnue : la rangée n'est pas comprise). */
function ligneDuTableau(c) {
  if (c.length < 8) return null;
  const [code, nombrePieces] = c;
  const [quantite, unite, prix, montant, codeTva] = c.slice(-5);
  if (!/^\d{5,10}$/.test(code) || !/^-?\d+,\d{4}$/.test(nombrePieces) || !/^[A-Z]$/.test(codeTva)) return null;
  if (!/^-?\d{1,7},\d{2}$/.test(montant) || !/^\d{1,7},\d{2,4}$/.test(prix) || !/^[A-Z][A-Z0-9²³]{0,5}$/.test(unite) || !/^-?\d{1,7},\d{3,4}$/.test(quantite)) return null;
  const designation = sansBarres(c.slice(2, -5).join(' | '));
  // Une cellule de désignation faite d'un seul nombre décimal : une colonne de plus ou de moins, on ne choisit pas.
  if (!designation || c.slice(2, -5).some((x) => RE_DECIMAL.test(x))) return null;
  return { reference: code, designation, quantite: nombre(quantite), unite, prix: nombre(prix), total: nombre(montant), codeTva };
}

/** Le bon ouvert par cette rangée : { numero, jour, mois, annee }, ou null. */
function bonDeLaRangee(rang) {
  const m = RE_BON.exec(sansBarres(rang));
  return m ? { numero: m[1], jour: m[2], mois: m[3], annee: m[4] } : null;
}

/** La référence de commande d'une rangée « Ref. BC Client : | … » : le texte, null s'il est vide (« . », « - »), `undefined` si la rangée n'en est pas une. */
function refDeCommande(rang) {
  const m = RE_REF_BC.exec(sansBarres(rang));
  if (!m) return undefined;
  const t = sansBarres(m[1]);
  return /^[.\-–\s]*$/.test(t) ? null : t.slice(0, MAX_TEXTE);
}

/** Le texte de chantier d'une rangée « Chantier : … », ou `undefined`. */
function texteDeChantier(rang) {
  const m = RE_CHANTIER.exec(sansBarres(rang));
  return m ? texte(m[1]) : undefined;
}

/** Le montant écrit après un libellé de pied, le même sur toutes les pages (milliers coupés en cellules recollés), ou null (absent, illisible ou deux valeurs différentes). */
function montantApres(rangs, re) {
  const v = unique(rangs.map((r) => re.exec(r)).filter(Boolean).map((m) => m[1].replace(/[|\s]/g, '')));
  return v && /^\d+,\d{2}$/.test(v) ? nombre(v) : null;
}

/** Le document (toutes ses pages) → ce que `mettreEnForme` attend, ou null (mise en page, SIREN du vendeur, titre non reconnus, ou lecture qui ne tombe pas juste : la lecture de tout le monde prend le relais). */
function lireDocument(pages) {
  const rangs = pages.flat().map((r) => String(r ?? ''));
  // Le SIREN du vendeur, sur la rangée de ses mentions légales (« … - SIREN <9 chiffres> - … ») : jamais un numéro cité ailleurs.
  if (!rangs.some((r) => new RegExp(`(?:^| )- SIREN ${SIREN} -`).test(sansBarres(r)))) return null;
  // Le titre : même numéro et même date sur toutes les pages (un « Avoir » n'a pas cette forme : aucun n'a été vu, pas de supposition).
  const titres = rangs.map((r) => RE_TITRE.exec(r)).filter(Boolean);
  if (!titres.length || unique(titres.map((t) => `${t[1]} ${t[4]}-${t[3]}-${t[2]}`)) === null) return null;
  const [, numero, jourF, moisF, anneeF] = titres[0];
  // Le n° de TVA de la rangée du titre est celui du CLIENT.
  const tvaClient = unique(rangs.filter((r) => RE_TITRE.test(r)).map((r) => RE_TVA_CLIENT.exec(r)?.[1] ?? null));
  // Le pied : codes de TVA (« K=20.0% ») et frais imprimés sur la rangée « … | TAUX | … ».
  const taux = new Map();
  const fraisPied = [];
  for (const r of rangs.filter((x) => /\| TAUX \|/.test(x))) {
    for (const m of r.matchAll(/\b([A-Z])=(\d{1,2}(?:\.\d+)?)%/g)) {
      if (taux.has(m[1]) && taux.get(m[1]) !== Number(m[2])) return null;
      taux.set(m[1], Number(m[2]));
    }
    for (const m of r.matchAll(/\bFrais ([A-Za-zÀ-ÿ]+) \| (\d{1,6},\d{1,2}) \| ([A-Z])\b/g)) fraisPied.push(`Frais ${m[1]}|${m[2]}|${m[3]}`);
  }
  // Le même frais répété sur plusieurs pages n'est compté qu'une fois ; deux frais différents : on ne choisit pas.
  const frais = [...new Set(fraisPied)];
  if (frais.length > 1) return null;
  const lignes = [];
  const bons = [];
  const imprimes = {};
  let nonComprises = 0;
  for (const page of pages) {
    const p = page.map((r) => String(r ?? ''));
    const debut = p.findIndex((r) => RE_ENTETE_TABLEAU.test(r));
    if (debut < 0) continue;
    const fin = p.findIndex((r, i) => i > debut && RE_FIN_TABLEAU.test(r));
    if (fin < 0) return null;
    let suite = false;        // la rangée d'avant est une ligne (ou sa suite) : une rangée sans chiffres prolonge sa désignation
    let apresBon = 0;         // 1 : la rangée d'avant ouvre un bon ; 2 : la rangée d'avant est sa « Ref. BC Client »
    for (const rang of p.slice(debut + 1, fin)) {
      const c = cellules(rang);
      const etaitApresBon = apresBon;
      apresBon = 0;
      if (/^Report\b/.test(rang)) { suite = false; continue; }
      const b = bonDeLaRangee(rang);
      if (b) {
        bons.push({ type: 'BL', numero: b.numero, date: iso(b.annee, b.mois, b.jour), commande: null, chantier: null, libelle_chantier: LIBELLE_CHANTIER, premiere_ligne: lignes.length + 1, derniere_ligne: lignes.length });
        suite = false; apresBon = 1;
        continue;
      }
      if (RE_BON_SUPPOSE.test(sansBarres(rang))) return null;
      if (etaitApresBon === 1 && refDeCommande(rang) !== undefined) { bons.at(-1).commande = refDeCommande(rang); apresBon = 2; continue; }
      if (etaitApresBon && texteDeChantier(rang) !== undefined) { bons.at(-1).chantier = texteDeChantier(rang); continue; }
      // Information sous la ligne (« Dont éco-contribution … », « Dont surcharge … 0,00 ? ») : testée AVANT les chiffres ; la désignation peut continuer après.
      if (RE_DONT.test(rang)) continue;
      if (c.some((x) => RE_DECIMAL.test(x))) {
        const l = ligneDuTableau(c);
        if (!l) { nonComprises += 1; suite = false; continue; }
        // Un code de TVA absent du pied : pas de taux supposé, la règle s'abstient.
        if (!taux.has(l.codeTva)) return null;
        const estFrais = RE_FRAIS.test(l.designation);
        lignes.push({ reference: l.reference, designation: l.designation, quantite: l.quantite, unite: l.unite, prix_unitaire_ht: l.prix, total_ht: l.total,
          taux_tva: taux.get(l.codeTva), ...(estFrais ? { frais: true } : {}) });
        // Livraison et participation : « hors articles » (le moteur leur retire quantité et prix), mais la quantité et le prix imprimés sont gardés à part, par position, pour l'écran.
        if (estFrais) (imprimes.frais_imprimes ??= {})[lignes.length] = { quantite: l.quantite, prix_unitaire_ht: l.prix };
        if (bons.length) bons.at(-1).derniere_ligne = lignes.length;
        // Jamais de suite recollée sous une ligne de livraison ou de participation : sur ses factures, ce sont elles qui précèdent les paragraphes d'information.
        suite = !estFrais;
        continue;
      }
      if (RE_INFORMATION.test(rang) || RE_REF_DOCUMENT.test(rang) || RE_REF_BC.test(sansBarres(rang)) || RE_CHANTIER.test(sansBarres(rang))) { suite = false; continue; }
      if (suite && lignes.length) lignes.at(-1).designation = `${lignes.at(-1).designation} ${sansBarres(rang)}`.slice(0, 500);
    }
  }
  if (!lignes.length || nonComprises) return null;
  if (frais.length) {
    const [designation, montant, code] = frais[0].split('|');
    if (!taux.has(code)) return null;
    lignes.push({ designation, total_ht: nombre(montant), frais: true, taux_tva: taux.get(code) });
  }
  const ht = montantApres(rangs, /\bTOTAL HT \| (\d{1,3}(?: \d{3})*,\d{2}|\d+,\d{2})(?: \||$)/);
  const tva = montantApres(rangs, /\bTOTAL TVA \| (\d{1,3}(?: \d{3})*,\d{2}|\d+,\d{2})(?: \||$)/);
  const ttc = montantApres(rangs, /^TOTAL \| TTC \| EUR \| ([\d |]+,\d{2})$/);
  // Juste au centime, sinon abstention : HT + TVA = TTC, et la somme des lignes (remise et frais compris) = HT.
  if (ht === null || tva === null || ttc === null || cts(ht) + cts(tva) !== cts(ttc)) return null;
  if (lignes.reduce((t, l) => t + cts(l.total_ht), 0) !== cts(ht)) return null;
  const echeance = unique(rangs.map((r) => /^Echéance le (\d{2})\/(\d{2})\/(\d{4})$/.exec(r)).filter(Boolean).map((m) => iso(m[3], m[2], m[1])));
  // Les mentions du vendeur : son n° de TVA (gardé seulement si ses 9 derniers chiffres sont son SIREN) et son IBAN (rangée qui COMMENCE par « IBAN » : jamais « Votre IBAN », celui du client).
  const tvaVendeur = unique(rangs.map((r) => /^N° Intracom\. (FR[0-9A-Z]{2}(\d{9})) - /.exec(sansBarres(r))).filter((m) => m && m[2] === SIREN).map((m) => m[1]));
  const iban = unique(rangs.map((r) => /^IBAN (FR\d{2}(?: [0-9A-Z]{4}){5} [0-9A-Z]{3}) - BIC\b/.exec(sansBarres(r))?.[1]).filter(Boolean));
  return {
    numero, avoir: false, bons, nonComprises, avertissements: [], imprimes,
    lu: {
      fournisseur: NOM, adresse_fournisseur: null, siret: null, siren: SIREN, ...(tvaVendeur ? { fournisseur_tva: tvaVendeur } : {}), numero,
      date: iso(anneeF, moisF, jourF), echeance, iban,
      total_ht: ht, total_tva: tva, total_ttc: ttc,
      // Le client : seulement son n° de TVA, imprimé sur la rangée du titre (son nom et son adresse sont mêlés au contact de l'agence : rien n'est deviné).
      destinataire: { nom: null, adresse: null, siret: null, siren: null, tva: tvaClient },
      lignes,
    },
  };
}

/** Les pages d'un PDF → { documents, releve, pagesInconnues }. Un seul document par PDF ; aucun si la mise en page n'est pas reconnue (la lecture de tout le monde prend alors le relais). */
function lire(pages) {
  const doc = Array.isArray(pages) && pages.length ? lireDocument(pages) : null;
  return { documents: doc ? [doc] : [], releve: false, pagesInconnues: [] };
}

/**
 * Point d'entrée « règles de repères du fournisseur » (reperes.js, cadres jaunes des bons) : la rangée « <agence> - ATC <n°> - BON <n°> du jj/mm/aaaa - … » ouvre un bon.
 * Rend { type, numero, jour, mois, commande, chantier, chantierSurRangeeSuivante }, ou null pour toute autre rangée (ligne du tableau, pied, titre, « Réf. document : B… du … »).
 * `suivante` = la rangée d'après : « Ref. BC Client : … » (la commande) ou « Chantier : … » (le texte de chantier, encadré sur cette rangée-là).
 */
function rangeeDeBon(texteRangee, suivante = '') {
  const b = bonDeLaRangee(texteRangee);
  if (!b) return null;
  const commande = refDeCommande(suivante);
  return { type: 'BL', numero: b.numero, jour: b.jour, mois: b.mois, commande: commande ?? null, chantier: commande === undefined ? (texteDeChantier(suivante) ?? null) : null, chantierSurRangeeSuivante: true };
}

const REF = 'PR F1';
const DEPUIS = '2026-12-22';
export default Object.freeze({
  id: 'dmbp',
  nom: NOM,
  sirens: Object.freeze([SIREN]),
  motsNom: Object.freeze([]),   // jamais par le nom
  entetes: Object.freeze([]),   // jamais par une mention de texte : le SIREN seul (champ lu, ou écrit comme numéro isolé)
  lire,
  rangeeDeBon,   // cadres jaunes des bons et de leur texte de chantier (reperes.js)
  consigne: [
    'Consigne propre à ce fournisseur (DMBP) :',
    '- Le n° de TVA imprimé sur la rangée du titre « Facture … du … » est celui du CLIENT ; le n° de TVA et le SIREN du vendeur sont dans le pied de page.',
    '- Chaque rangée « … - ATC … - BON <numéro> du jj/mm/aaaa - … » ouvre un bon ; « Chantier : … » qui la suit est le texte de chantier de ce bon. « Réf. document : … » n\'est pas un bon.',
    '- Dans chaque ligne, la quantité est la colonne avant l\'unité (UV), jamais la colonne « NOMBRE » ; les rangées « Dont éco-contribution … » ne sont pas des lignes.',
    '- Le montant de gestion imprimé dans le pied de page (rangée « … | TAUX | … ») est une ligne à part, comprise dans le total HT.',
  ].join('\n'),
  // Ce que fait ce fichier, dit simplement (lecture seule, Réglages › Lecture IA › « Règles de lecture ») : même cadre que simc.js. AUCUNE logique ne s'en sert.
  regles: Object.freeze([
    { code: 'reconnaissance', nom: 'Reconnaissance', quoi: 'Reconnu seulement par son SIREN (lu, ou écrit comme un numéro isolé), jamais par son nom.', depuis: DEPUIS, ref: REF },
    { code: 'lecture_par_code', nom: 'Lecture par le code', quoi: 'Lues par le code, sans IA, si son SIREN est dans ses mentions du pied ; mise en page inconnue ou lignes qui ne font pas le total HT : lecture commune.', depuis: DEPUIS, ref: REF },
    { code: 'nom_fixe', nom: 'Nom du fournisseur', quoi: 'Le fournisseur est toujours écrit de la même façon, avec son SIREN ; le n° de TVA du titre est celui du client, celui du vendeur est lu dans le pied.', depuis: DEPUIS, ref: REF },
    { code: 'colonnes', nom: 'Colonnes d\'une ligne', quoi: 'Code, nombre, désignation, quantité, unité, prix, montant, code TVA ; la quantité est celle de la colonne avant l\'unité ; le taux vient du code TVA du pied.', depuis: DEPUIS, ref: REF },
    { code: 'designation_suite', nom: 'Désignation sur plusieurs rangées', quoi: 'Les rangées sans chiffres sous un article sont la suite de sa désignation (jamais sous une livraison) ; un paragraphe d\'information inconnu y entrerait.', depuis: DEPUIS, ref: REF },
    { code: 'remise', nom: 'Remise', quoi: 'Une remise (montant négatif) est une ligne telle qu\'imprimée ; elle reste dans le total, sans quantité ni prix, hors des prix d\'articles.', depuis: DEPUIS, ref: REF },
    { code: 'livraison', nom: 'Livraison et participation', quoi: '« Livré déchargé … », « Livraison … » et « Participation … » sont hors articles ; leur quantité et leur prix imprimés sont montrés dans Qté et Prix.', depuis: DEPUIS, ref: REF },
    { code: 'gestion_pied', nom: 'Montant de gestion en pied', quoi: 'Le montant de gestion imprimé dans le pied de page est une ligne à part, comptée une seule fois, placée en dernier, comprise dans le total HT, pas un article.', depuis: DEPUIS, ref: REF },
    { code: 'bons', nom: 'Bons de livraison', quoi: 'Chaque rangée « … - BON <numéro> du jj/mm/aaaa - … » ouvre un bon (6 ou 10 chiffres) ; « Chantier : … » est son texte de chantier, jamais une affectation.', depuis: DEPUIS, ref: REF },
    { code: 'cadres_bons', nom: 'Cadres jaunes des bons', quoi: 'Le bon est surligné sur sa rangée, et son texte de chantier sur la rangée d\'après ; « Réf. document : … » n\'est jamais un bon.', depuis: DEPUIS, ref: REF },
    { code: 'total_coupe', nom: 'Total coupé en deux', quoi: 'Un total que le PDF sort en deux morceaux (« 1 | 000,00 ») est recollé.', depuis: DEPUIS, ref: REF },
    { code: 'consigne_ia', nom: 'Consigne à l\'IA', quoi: 'Quand l\'IA lit ses factures, elle reçoit une consigne propre : n° de TVA du client, bons, quantité, montant de gestion du pied.', depuis: DEPUIS, ref: REF },
  ].map(Object.freeze)),
});
