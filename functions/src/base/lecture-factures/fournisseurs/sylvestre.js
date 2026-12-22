// ======================================================================================================
// CODE SPÉCIFIQUE AU FOURNISSEUR SYLVESTRE (négoce de matériaux) : ne concerne AUCUNE autre facture.
// Même cadre que simc.js et denier.js (décision du propriétaire du 07/12/2026 : un fichier par fournisseur, clairement repéré). Reconnu par son SIREN seulement, et la lecture par code n'a lieu
// que si ce SIREN est écrit dans le SIRET de l'en-tête du vendeur, au-dessus du titre du document (jamais une mention citée ailleurs). Le SIREN ci-dessous est imprimé sur ses factures (donnée publique).
// Constats sur ses factures : un document par PDF ; deux mises en page (« FACTURE | n° : | <numéro> » ; ou « Facture | n° : | <numéro> » puis le mot « Facture » ou « Avoir » seul sur la rangée d'après) ;
// une ligne = « article | désignation | quantité | unité | prix U HT | [éco unité] | prix HT avec éco | total HT » (la colonne éco est parfois vide : un nombre de moins) ; le total de la ligne
// COMPREND l'éco-contribution ; un montant peut sortir coupé en deux cellules (« 1 | 203,00 ») ; « Livraison : <bon> | Livrée le : jj/mm/aaaa | Réf : <texte> » ouvre un groupe de lignes, suivi
// d'une rangée « Chantier : … » toujours identique (ce n'est pas le chantier) ; des rangées de commentaire sans montant sous un article ; « Frais Fact. » écrit sur la rangée du récapitulatif de TVA ;
// un avoir est titré « Avoir » avec des montants imprimés positifs ; le nom du vendeur est imprimé lettre par lettre en tête.
// Chaque document est lu seul : son type (facture ou avoir) vient de SON titre ; aucun rapprochement avec un autre document (décision du propriétaire du 22/12/2026).
// Dans le doute, le code s'abstient : la lecture de tout le monde prend le relais (avec la consigne ci-dessous).
// L'entrée de `lire` : les pages, chacune étant la liste de ses rangées de texte, les cellules séparées par « | » (voir pdf.js).
// ======================================================================================================

const SIREN = '632620985';
const RE_NOMBRE = /^-?\d[\d ]*(?:,\d+)?$/;
const RE_DECIMAL = /^-?\d[\d ]*,\d+$/;
const RE_TITRE = /^(FACTURE|AVOIR) \| n[°º˚o] ?: \| ([A-Z]{2,5}\d{5,14})(?: \||$)/i;
const RE_BON = /^Livraison : ([A-Z]{0,4}\d{4,14}) \| Livrée le : (\d{2})\/(\d{2})\/(\d{4})(?: \| Réf : (.*))?$/;
const RE_ENTETE_TABLEAU = /^(?:Code )?Article \| Désignation \|/;
const RE_FIN_TABLEAU = /^(?:Taxe \| %|Le \| soussigné|TOTAL\b)/;
const RE_FRAIS = /\bFrais Fact\. \| (\d[\d ]*,\d\d)$/;
const RE_UNITE = /^[A-Z][A-Z0-9²³]{0,7}$/;
const LIBELLE_REF = 'Réf';
/** Le début d'une ligne d'adresse (numéro, code postal, ZA, RUE…) : sépare le nom du client de son adresse, et n'est jamais pris pour le nom du contact du vendeur. */
const RE_ADRESSE = /^(\d{1,4}[ ,]|\d{5}\b|(ZA|ZI|ZAE|ZAC|Z\.A|RUE|AVENUE|ROUTE|CHEMIN|QUARTIER|BP|LIEU[- ]DIT)\b)/i;

const nombre = (s) => Number(String(s).replace(/\s/g, '').replace(',', '.'));
const cellules = (rang) => rang.split('|').map((c) => c.trim());
const sansBarres = (s) => String(s ?? '').replace(/\s*\|\s*/g, ' ').replace(/\s+/g, ' ').trim();
const iso = (a, m, j) => `${a}-${m}-${j}`;
const proche = (a, b, marge) => Math.abs(a - b) <= marge + 1e-9;

/** Le montant écrit après un libellé de pied (« TOTAL HT : | 3 370,66 », « TOTAL TTC : | EUR | 4 044,80 », « TOTAL Taxes : | 1 | 386,24 »), ou null (absent, illisible, ou deux valeurs différentes). */
function montantApres(rangs, re) {
  const valeurs = [...new Set(rangs.map((r) => re.exec(r)).filter(Boolean).map((m) => m[1].replace(/\|/g, ' ').replace(/\bEUR\b/g, '').replace(/\s/g, '')))];
  return valeurs.length === 1 && /^-?\d+,\d\d$/.test(valeurs[0]) ? nombre(valeurs[0]) : null;
}

/**
 * Les nombres de fin de rangée, après l'unité. Un montant coupé en deux cellules par le lecteur de PDF (« 1 | 203,00 ») est recollé : un entier de 1 à 3 chiffres suivi d'une cellule
 * « 3 chiffres, virgule ». Rend { debut (indice de la première cellule de fin), valeurs (textes) }, ou null.
 */
function nombresDeFin(c) {
  let k = c.length;
  while (k > 0 && RE_NOMBRE.test(c[k - 1])) k -= 1;
  const fin = c.slice(k);
  const recolles = [];
  for (let i = 0; i < fin.length; i += 1) {
    if (/^\d{1,3}$/.test(fin[i]) && /^\d{3},\d+$/.test(fin[i + 1] ?? '')) { recolles.push(`${fin[i]} ${fin[i + 1]}`); i += 1; } else recolles.push(fin[i]);
  }
  return recolles.every((v) => RE_DECIMAL.test(v)) ? { debut: k, valeurs: recolles } : null;
}

/**
 * Une rangée du tableau → une ligne, ou null. Lue DEPUIS LA FIN : total HT, prix HT avec éco, [éco unité], prix U HT, puis l'unité et, juste avant, la quantité (la quantité est toujours la cellule
 * avant l'unité : jamais un prix). Chaque découpe est vérifiée par le calcul : prix U HT + éco = prix avec éco (arrondi au centime), et quantité × (prix U HT + éco) = total HT (arrondi au centime),
 * ou quantité × prix avec éco = total HT (tolérance du contrôle de ligne de l'écran). Sinon la rangée n'est pas une ligne (et le document ne tombe pas juste : relecture habituelle).
 */
function ligneDuTableau(c) {
  const fin = nombresDeFin(c);
  if (!fin || (fin.valeurs.length !== 3 && fin.valeurs.length !== 4)) return null;
  const i = fin.debut;   // l'unité est juste avant la première valeur de fin, la quantité avant elle
  if (i < 3 || !RE_UNITE.test(c[i - 1]) || !RE_DECIMAL.test(c[i - 2])) return null;
  const v = fin.valeurs.map(nombre);
  const quantite = nombre(c[i - 2]);
  const prix = v[0];
  const eco = v.length === 4 ? v[1] : 0;
  const avecEco = v.at(-2);
  const total = v.at(-1);
  if (!proche(prix + eco, avecEco, 0.006)) return null;
  const parUnite = proche(quantite * (prix + eco), total, 0.011);
  const parPrixAvecEco = proche(quantite * avecEco, total, Math.max(0.02, Math.abs(quantite) * 0.005));
  if (!parUnite && !parPrixAvecEco) return null;
  const tete = c.slice(0, i - 2);
  const code = /^\d{6,12}$/.test(tete[0] ?? '');
  const designation = sansBarres(tete.slice(code ? 1 : 0).join(' | '));
  if (!designation) return null;
  // Prix rangé : « Prix U HT », comme la lecture d'avant. Éco-contribution en ligne à part (décision du propriétaire du 22/12/2026) : pas encore faite ici, car le repérage commun
  // cherche sur la rangée le montant de chaque ligne, et le montant de l'article seul n'est pas imprimé (voir « Suite » de la PR).
  return { reference: code ? tete[0] : null, designation, quantite, unite: c[i - 1], prix_unitaire_ht: prix, total_ht: total };
}

/** Le bon qui ouvre un groupe de lignes : { type, numero, date, commande, chantier, libelle_chantier }. La « Réf » est gardée comme texte (commande ET chantier, même texte, même coupe) ; jamais une affectation. */
function bon(m) {
  const [, numero, jour, mois, annee, ref] = m;
  const texte = sansBarres(ref).slice(0, 100) || null;
  return { type: 'BL', numero, date: iso(annee, mois, jour), commande: texte, chantier: texte, libelle_chantier: LIBELLE_REF };
}

/**
 * Une rangée de texte du PDF (cellules « a | b | c ») qui ouvre un bon : « Livraison : <numéro> | Livrée le : jj/mm/aaaa | Réf : … ». Rend { type, numero, jour, mois, commande, chantier }, ou null.
 * Point d'entrée « règles de repères du fournisseur » : reperes.js s'en sert pour poser le cadre du bon (et de sa Réf, sur la même rangée) sur le PDF. Même regex que `lire`.
 * La rangée « Livraison n° : | Livrée le : » laissée vide n'est pas un bon (pas de numéro).
 */
function rangeeDeBon(texte) {
  const m = RE_BON.exec(String(texte ?? '').trim());
  if (!m) return null;
  const b = bon(m);
  return { type: b.type, numero: b.numero, jour: m[2], mois: m[3], commande: b.commande, chantier: b.chantier };
}

/** Le nom du vendeur, imprimé lettre par lettre en tête de la première page (« A B C D E | F g h | e t | C i e ») : chaque cellule recollée, en entier. Null si la rangée n'a pas cette forme. */
function nomDuVendeur(rang) {
  const c = cellules(String(rang ?? ''));
  if (c.length < 2 || !c.every((x) => /^\p{L}(?: \p{L})*$/u.test(x)) || !c.some((x) => x.length >= 5)) return null;
  return c.map((x) => x.replace(/ /g, '')).join(' ');
}

/** Le client : le cadre de droite, entre la rangée « Date : » et « Identification CEE ». Les libellés de gauche (« Code client : », « Chargé clientèle : », « Tel : », « Mail : ») et leur valeur sont retirés. */
function destinataire(rangs) {
  const vide = { nom: null, adresse: null, siret: null, siren: null };
  const i = rangs.findIndex((r) => /^Date : \| \d{2}\/\d{2}\/\d{4}/.test(r));
  const j = rangs.findIndex((r, k) => k > i && /^Identification CEE :/.test(r));
  if (i < 0 || j < 0 || j - i > 15) return vide;
  const gardes = [];
  for (const rang of rangs.slice(i, j)) {
    const c = cellules(rang);
    for (let k = 0; k < c.length; k += 1) {
      if (/:$/.test(c[k])) { if (k + 1 < c.length && !/:$/.test(c[k + 1])) k += 1; continue; }   // un libellé et sa valeur
      if (!c[k] || /@|^\d{2}\/\d{2}\/\d{4}$|^(?:Facture|Avoir)$/i.test(c[k]) || /^(?:Mail|Tel|Date) ?:/i.test(c[k])) continue;
      gardes.push(c[k]);
    }
  }
  const a = gardes.findIndex((x) => RE_ADRESSE.test(x));
  const nom = sansBarres((a < 0 ? gardes.slice(0, 1) : gardes.slice(0, a)).join(' ')) || null;
  const adresse = a < 0 ? null : sansBarres(gardes.slice(a).join(' ')) || null;
  const cee = rangs[j];
  const siren = /\bsiret ?:\s*(\d{9})(?!\d)/i.exec(cee)?.[1] ?? null;
  const siret = /\bsiret ?:\s*(\d{14})(?!\d)/i.exec(cee)?.[1] ?? null;
  const tva = /\b(FR[0-9A-Z]{2}\d{9})\b/.exec(cee)?.[1] ?? null;
  return { nom, adresse, siret, siren, ...(tva ? { tva } : {}) };
}

/**
 * B3 (22/12/2026) : le contact du vendeur imprimé dans le même cadre que le client (entre « Date : » et « Identification CEE ») : « Chargé clientèle : | <nom> », « Tel : | <numéro> »,
 * « Mail : <adresse> » (ou « Mail : | <adresse> »). Rend { nom, fonction, telephone, email } tels qu'imprimés (fonction = le libellé, sans les deux-points), null (cadre trouvé, rien d'écrit),
 * ou undefined (cadre introuvable : pas cherché, la clé n'est pas posée). Le nom n'est jamais une cellule avec un chiffre ou une forme d'adresse (celle du client, seconde mise en page).
 * Ces libellés restent retirés du client (`destinataire`) : ils ne sont jamais pris pour lui.
 */
function contactDuVendeur(rangs) {
  const i = rangs.findIndex((r) => /^Date : \| \d{2}\/\d{2}\/\d{4}/.test(r));
  const j = rangs.findIndex((r, k) => k > i && /^Identification CEE :/.test(r));
  if (i < 0 || j < 0 || j - i > 15) return undefined;
  const c = { nom: null, fonction: null, telephone: null, email: null };
  for (const rang of rangs.slice(i, j)) {
    const x = cellules(rang);
    for (let k = 0; k < x.length; k += 1) {
      const suivante = k + 1 < x.length && !/:$/.test(x[k + 1]) ? x[k + 1] : null;
      const charge = /^(Charg[ée] client[èe]le) ?:$/i.exec(x[k]);
      if (charge && suivante && !c.nom && !/\d/.test(suivante) && !RE_ADRESSE.test(suivante)) { c.nom = suivante; c.fonction = charge[1]; k += 1; continue; }
      if (/^T[ée]l ?:$/i.test(x[k]) && suivante && /^[0-9 +.()-]+$/.test(suivante) && !c.telephone) { c.telephone = suivante; k += 1; continue; }
      const mail = /^Mail ?:\s*(\S+@\S+)$/i.exec(x[k]);
      if (mail && !c.email) { c.email = mail[1]; continue; }
      if (/^Mail ?:$/i.test(x[k]) && suivante && /@/.test(suivante) && !c.email) { c.email = suivante; k += 1; }
    }
  }
  return c.nom || c.telephone || c.email ? c : null;
}

/** La clé `contact_fournisseur` seulement si le cadre a été trouvé (undefined : pas cherché, clé absente). */
const contactPose = (c) => (c === undefined ? {} : { contact_fournisseur: c });

/** Le document du PDF (toutes ses pages) → ce que `mettreEnForme` attend, ou null (mise en page, SIREN du vendeur, titre ou type non reconnus : la lecture de tout le monde prend le relais). */
function lireDocument(pages) {
  const premiere = pages[0] ?? [];
  const rangs = pages.flat();
  const iTitre = premiere.findIndex((r) => RE_TITRE.test(r));
  if (iTitre < 0) return null;
  // Le SIREN doit être celui du SIRET de l'en-tête du vendeur, au-dessus du titre (« Siret | 63… » ; une espace avant le dernier chiffre est tolérée).
  const siret = premiere.slice(0, iTitre).map((r) => /\bSiret[ |:]+((?:\d[ |]?){13}\d)(?!\d)/.exec(r)?.[1].replace(/\D/g, '')).find(Boolean) ?? null;
  if (!siret || !siret.startsWith(SIREN)) return null;
  const fournisseur = nomDuVendeur(premiere[0]);
  if (!fournisseur) return null;
  // Le titre : le même numéro et le même mot sur toutes les pages ; le mot seul de la rangée d'après (seconde mise en page) ne doit pas le contredire.
  const titres = rangs.map((r) => RE_TITRE.exec(r)).filter(Boolean);
  const numero = titres[0][2];
  const genre = titres[0][1].toLowerCase();
  if (titres.some((t) => t[2] !== numero || t[1].toLowerCase() !== genre)) return null;
  const seul = /^(Facture|Avoir)$/i.exec(premiere[iTitre + 1] ?? '')?.[1].toLowerCase();
  if (seul && seul !== genre) return null;
  const avoir = genre === 'avoir';
  const date = /^Date : \| (\d{2})\/(\d{2})\/(\d{4})/.exec(premiere.find((r) => /^Date : \|/.test(r)) ?? '');
  const lignes = [];
  const bons = [];
  let nonComprises = 0;
  let bonIllisible = false;   // une rangée « Livraison … » qui n'a pas la forme d'un bon (ni la rangée vide) : les groupes de lignes ne sont plus sûrs
  for (const p of pages) {
    let dedans = false;
    for (const rang of p) {
      if (RE_ENTETE_TABLEAU.test(rang)) { dedans = true; continue; }
      if (RE_FIN_TABLEAU.test(rang)) { dedans = false; continue; }
      if (!dedans || /^unité \| avec ECO$/.test(rang)) continue;
      const b = RE_BON.exec(rang);
      if (b) { bons.push({ ...bon(b), premiere_ligne: lignes.length + 1, derniere_ligne: lignes.length }); continue; }
      if (/^Livraison\b/.test(rang)) { if (!/^Livraison n[°º˚o] ?: \| Livrée le :$/.test(rang)) bonIllisible = true; continue; }
      const ligne = ligneDuTableau(cellules(rang));
      // Une rangée qui finit par un montant sans être comprise : signalée, jamais perdue en silence (les commentaires sans montant, une quantité sans prix, ne sont pas des lignes).
      if (!ligne) { if (/\d,\d\d$/.test(rang)) nonComprises += 1; continue; }
      lignes.push(ligne);
      if (bons.length) bons.at(-1).derniere_ligne = lignes.length;
    }
  }
  // Pied : un seul taux de TVA attendu (rangées du récapitulatif sous « Taxe | % ») ; « Frais Fact. » écrit sur l'une d'elles est une ligne de frais, placée en dernier.
  const taux = [];
  let frais = null;
  for (const p of pages) {
    const k = p.findIndex((r) => /^Taxe \| %/.test(r));
    if (k < 0) continue;
    for (const r of p.slice(k + 1)) {
      const t = /^(\d{1,2},\d\d) \| /.exec(r);
      if (!t) break;
      taux.push(nombre(t[1]));
      const f = RE_FRAIS.exec(r);
      if (f) {
        if (frais !== null) return null;   // deux montants de frais : on ne choisit pas
        frais = nombre(f[1]);
      }
    }
  }
  const unTaux = new Set(taux).size === 1 ? taux[0] : null;
  // Désignation telle qu'imprimée (la fiche reflète le PDF). Le repérage commun pose son cadre sur toute la rangée du récapitulatif de TVA, comme avant cette règle : un cadre serré demanderait
  // un changement du code commun, hors de ce fichier (signalé, pas fait ici).
  if (frais !== null) lignes.push({ designation: 'Frais Fact.', total_ht: frais, frais: true });
  const ht = montantApres(rangs, /^TOTAL HT : \| (.+)$/);
  const tva = montantApres(rangs, /^TOTAL Taxes : \| (.+)$/);
  const ttc = montantApres(rangs, /^TOTAL TTC : \| (.+)$/);
  const iEch = rangs.findIndex((r) => /^Echéance \| Mode de règlement/.test(r));
  // L'échéance : la première date de la rangée sous l'en-tête du coupon, ou de celle d'après (le numéro de la facture peut s'intercaler).
  const ech = iEch < 0 ? null : rangs.slice(iEch + 1, iEch + 3).map((r) => /^(\d{2})\/(\d{2})\/(\d{4}) \|/.exec(r)).find(Boolean) ?? null;
  const iban = /IBAN[ |:-]*(FR\d{2}(?: ?[0-9A-Z]{4}){5} ?[0-9A-Z]{3})/.exec(rangs.join('\n'))?.[1] ?? null;
  const siege = /Si[eè]ge social : (.*?\d{5} .*?)(?: S\. ?A\. ?S\.| au Capital|$)/i.exec(sansBarres(premiere.slice(0, iTitre).join(' | ')))?.[1] ?? null;
  // Un bon illisible : AUCUN bon n'est rendu (des lignes resteraient sous le bon d'avant), et c'est signalé. Le code s'abstient plutôt que de grouper faux.
  const avertissements = [...(new Set(taux).size > 1 ? ['taux_tva_multiples'] : []), ...(nonComprises || bonIllisible ? ['lecture_par_code_incomplete'] : [])];
  return {
    numero, avoir, bons: bonIllisible ? [] : bons, nonComprises, avertissements, imprimes: {},
    lu: {
      fournisseur, adresse_fournisseur: siege ? siege.trim() : null, siret, numero,
      date: date ? iso(date[3], date[2], date[1]) : null, echeance: ech ? iso(ech[3], ech[2], ech[1]) : null, iban,
      total_ht: ht, total_tva: tva, total_ttc: ttc, destinataire: destinataire(premiere), ...contactPose(contactDuVendeur(premiere)),
      lignes: lignes.map((l) => ({ ...l, taux_tva: unTaux })),
    },
  };
}

/** Les pages d'un PDF → { documents, releve, pagesInconnues }. Un seul document par PDF ; aucun si la mise en page n'est pas reconnue (la lecture de tout le monde prend alors le relais). */
function lire(pages) {
  const doc = Array.isArray(pages) && pages.length ? lireDocument(pages) : null;
  return { documents: doc ? [doc] : [], releve: false, pagesInconnues: [] };
}

const REF = 'PR 1291';
const REF_CONTACT = 'PR 1308';
export default Object.freeze({
  id: 'sylvestre',
  nom: 'Sylvestre',
  sirens: Object.freeze([SIREN]),
  motsNom: Object.freeze([]),   // jamais par le nom
  entetes: Object.freeze([]),   // jamais par une mention de texte : le SIREN seul (champ lu, ou écrit comme numéro isolé)
  lire,
  rangeeDeBon,   // règles de repères (cadres jaunes des bons et de leur Réf), voir reperes.js
  consigne: [
    'Consigne propre à ce fournisseur (Sylvestre) :',
    '- Dans chaque ligne, la quantité est écrite AVANT l\'unité, puis viennent les prix : ne confonds jamais la quantité et le prix unitaire.',
    '- Le prix unitaire (prix_unitaire_ht) est la colonne « Prix U HT », sans l\'éco-contribution ; le total de la ligne est la colonne « Total HT ».',
    '- Un document titré « Avoir » est un avoir : ses montants sont négatifs, même s\'ils sont imprimés sans signe.',
    '- Chaque rangée « Livraison : <numéro> | Livrée le : … » ouvre un groupe de lignes ; la rangée « Chantier : … » qui la suit n\'est pas un chantier.',
    '- Les rangées sans montant sous un article (commentaires) ne sont pas des lignes.',
  ].join('\n'),
  // Ce que fait ce fichier, dit simplement (lecture seule, Réglages › Lecture IA › « Règles de lecture ») : même cadre que simc.js. AUCUNE logique ne s'en sert.
  regles: Object.freeze([
    { code: 'reconnaissance', nom: 'Reconnaissance', quoi: 'Reconnu seulement par son SIREN (lu, ou écrit comme un numéro isolé, même coupé par une espace), jamais par son nom.', depuis: '2026-12-22', ref: REF },
    { code: 'lecture_par_code', nom: 'Lecture par le code', quoi: 'Ses factures et avoirs sont lus par le code, sans IA ; une mise en page inconnue, ou des lignes qui ne font pas le total HT, passent à la lecture commune.', depuis: '2026-12-22', ref: REF },
    { code: 'siret_en_tete', nom: 'SIRET de l\'en-tête', quoi: 'Lu par le code seulement si son SIREN est dans le SIRET de l\'en-tête du vendeur, au-dessus du titre ; jamais s\'il est cité ailleurs.', depuis: '2026-12-22', ref: REF },
    { code: 'deux_mises_en_page', nom: 'Deux mises en page', quoi: 'Les deux mises en page du titre sont lues ; le mot « Facture » ou « Avoir » seul sous le titre ne doit pas le contredire, sinon le code s\'abstient.', depuis: '2026-12-22', ref: REF },
    { code: 'avoir', nom: 'Avoir', quoi: 'Un document titré « Avoir » est un avoir, même imprimé sans signe ; un mot « avoir » dans une désignation ne suffit jamais. Chaque document est lu seul.', depuis: '2026-12-22', ref: REF },
    { code: 'colonnes', nom: 'Colonnes d\'une ligne', quoi: 'Quantité (avant l\'unité), prix U HT, éco-contribution par unité (parfois vide), prix avec éco, total HT ; chaque découpe est vérifiée par le calcul.', depuis: '2026-12-22', ref: REF },
    { code: 'montant_coupe', nom: 'Montant coupé en deux', quoi: 'Un montant que le PDF sort en deux morceaux (« 1 | 203,00 ») est recollé : la rangée est lue depuis la fin.', depuis: '2026-12-22', ref: REF },
    { code: 'commentaires', nom: 'Commentaires sous un article', quoi: 'Les rangées sans montant sous un article (texte libre, quantité sans prix) ne sont pas des lignes ; une rangée avec un montant non comprise est signalée.', depuis: '2026-12-22', ref: REF },
    { code: 'bons', nom: 'Bons de livraison', quoi: 'Chaque « Livraison : <numéro> | Livrée le : … | Réf : … » ouvre un groupe de lignes ; la « Réf » est gardée comme texte et montrée « Réf : … ».', depuis: '2026-12-22', ref: REF },
    { code: 'ref_pas_chantier', nom: 'La Réf n\'est pas un chantier', quoi: 'La « Réf » d\'un bon n\'est jamais une affectation à un chantier, et la rangée « Chantier : … » qui suit (toujours le même texte) est ignorée.', depuis: '2026-12-22', ref: REF },
    { code: 'bon_vide', nom: 'Rangée de bon vide', quoi: 'Une rangée « Livraison n° : | Livrée le : » sans numéro n\'est pas un bon et ne reçoit aucun cadre.', depuis: '2026-12-22', ref: REF },
    { code: 'cadres_bons', nom: 'Cadres jaunes des bons', quoi: 'Le bon et sa « Réf » sont surlignés sur la rangée « Livraison : … » du PDF ; sans preuve sûre, aucun cadre.', depuis: '2026-12-22', ref: REF },
    { code: 'montant_pied', nom: 'Montant fixe en pied', quoi: 'Le montant « Fact. » écrit sur la rangée du récapitulatif de TVA est une ligne à part, placée en dernier, comprise dans le total HT, pas un article.', depuis: '2026-12-22', ref: REF },
    { code: 'nom_vendeur', nom: 'Nom du vendeur', quoi: 'Le nom imprimé lettre par lettre en tête est recollé et lu en entier ; le client est lu dans le cadre de droite, jamais pris pour le vendeur.', depuis: '2026-12-22', ref: REF },
    { code: 'un_taux_tva', nom: 'Un seul taux de TVA', quoi: 'Un seul taux de TVA est attendu en pied ; s\'il y en a plusieurs, la facture est signalée et le taux des lignes reste vide.', depuis: '2026-12-22', ref: REF },
    { code: 'contact_vendeur', nom: 'Contact du vendeur', quoi: 'Le « Chargé clientèle », son « Tel » et son « Mail » du cadre du client sont lus comme le contact du fournisseur, jamais comme le client.', depuis: '2026-12-22', ref: REF_CONTACT },
    { code: 'consigne_ia', nom: 'Consigne à l\'IA', quoi: 'Quand l\'IA lit ses factures, elle reçoit une consigne propre : quantité avant le prix, prix sans éco-contribution, avoir négatif, groupes de bons.', depuis: '2026-12-22', ref: REF },
  ].map(Object.freeze)),
});
