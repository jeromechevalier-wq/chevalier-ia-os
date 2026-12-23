// ======================================================================================================
// CODE SPÉCIFIQUE AU « FOURNISSEUR FACTUR-X » (un négociant en matériaux qui envoie ses factures en Factur-X : PDF + XML intégré) : ne concerne AUCUNE autre facture.
// Même cadre que simc.js et denier.js (un fichier par fournisseur, clairement repéré). Reconnu par son SIREN, lu dans le XML Factur-X (jamais par son nom, jamais dans le texte du PDF).
// Le SIREN d'un fournisseur est une donnée publique imprimée sur ses factures : il est écrit ici comme dans simc.js et denier.js (décision du 07/12/2026).
//
// Mise en page constatée :
//  - XML : chaque ligne d'article porte, dans sa description, « ... N° BL:<chiffres> » (le caractère « ° » arrive abîmé : la recherche est tolérante) ; la référence de commande du client
//    (« Ref. BC Client », texte libre, « . » quand elle est vide) est dans BuyerOrderReferencedDocument de la ligne. DespatchAdviceReferencedDocument n'est JAMAIS lu : il répète le premier BL sur toutes les lignes.
//    Une ligne « Frais de gestion » termine la facture : elle n'appartient à aucun bon (le XML lui donne pourtant le BL de la première ligne : c'est faux).
//  - PDF : chaque bon s'ouvre par une rangée « <AGENCE> - ATC <code> - BON <numéro> du <jj/mm/aaaa> - Enlevé - Magasin » (parfois « ATC » et « - » dans deux cellules, « Enlevé » mal encodé),
//    suivie d'une rangée « Ref. BC Client : | <texte libre ou .> » (pas toujours), puis d'une rangée « Chantier : <numéro> <nom> » (pas toujours). La date du bon et ce chantier ne se lisent que dans le PDF.
//    Le chantier du bon = « Chantier : … » quand il est imprimé (22/12/2026) ; sinon la référence de commande, comme avant.
//  - Unité (22/12/2026) : le XML écrit le code « C62 » (pièce) sur presque toutes les lignes ; l'unité vraie (« CT », « SA », « PI »...) n'est imprimée que dans la colonne « UV » du PDF.
// Cette règle fournit : `lireBonsFacturX` (les bons et leurs lignes, rangés dans `extraction.bons`), `lireUnitesFacturX` (l'unité imprimée de chaque ligne) et `rangeeDeBon` (les cadres jaunes du bon et de sa référence de commande, voir reperes.js).
// ======================================================================================================

const SIREN = '057802753';

const MAX_TEXTE = 100;
const sansBarres = (s) => String(s ?? '').replace(/\s*\|\s*/g, ' ').replace(/\s+/g, ' ').trim();
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// Le texte de la rangée : « ATC | - BON ... » devient « ATC - BON ... ».
const RE_BON = /\bATC\b.*?-\s*BON\s*(\d{6,15})\s+du\s+(\d{2})\/(\d{2})\/(\d{4})\b/i;
// « N° BL:1234567890 » : le « ° » est abîmé dans le XML (« N� ») ; trois caractères au plus entre « N » et « BL ».
const RE_BL_XML = /N.{0,3}\s*BL\s*:\s*(\d{6,15})(?!\d)/gi;
const RE_REF_BC = /^Ref\.?\s*BC\s*Client\s*:?\s*(.*)$/i;
const RE_CHANTIER = /^Chantier\s*:\s*(.*)$/i;

/** La référence de commande lue après « Ref. BC Client » (ou sur la ligne du XML) : le texte, ou null quand elle est vide (« . », « - »). */
function refDeCommande(brut) {
  const t = sansBarres(brut).replace(/^[|:\s]+/, '');
  return /^[.\-–\s]*$/.test(t) ? null : t.slice(0, MAX_TEXTE);
}

/** La date d'un bon « du jj/mm/aaaa » : AAAA-MM-JJ si c'est un vrai jour du calendrier, sinon null. */
function dateIso(jj, mm, aaaa) {
  const d = new Date(Date.UTC(Number(aaaa), Number(mm) - 1, Number(jj)));
  return d.getUTCFullYear() === Number(aaaa) && d.getUTCMonth() === Number(mm) - 1 && d.getUTCDate() === Number(jj) ? `${aaaa}-${mm}-${jj}` : null;
}

/** Le texte de la rangée qui suit un bon : sa référence de commande (« Ref. BC Client : ... »), `undefined` si la rangée suivante n'en est pas une. */
function refDeLaRangeeSuivante(suivante) {
  const m = RE_REF_BC.exec(sansBarres(suivante));
  return m ? refDeCommande(m[1]) : undefined;
}

/**
 * Le chantier imprimé sous un bon (« Chantier : <numéro> <nom> ») : sur la rangée d'après, ou sur celle qui suit « Ref. BC Client : ... » ; jamais plus loin (ce serait une ligne ou un autre bon).
 * Rend { texte, decalage (1 ou 2 rangées sous le bon) }, ou null s'il n'est pas imprimé ou s'il est vide.
 */
function chantierImprime(suivante, apres) {
  const decalage = refDeLaRangeeSuivante(suivante) === undefined ? 1 : 2;
  const m = RE_CHANTIER.exec(sansBarres(decalage === 1 ? suivante : apres));
  const texte = m ? refDeCommande(m[1]) : null;
  return texte ? { texte, decalage } : null;
}

/**
 * Une rangée de texte du PDF qui ouvre un bon : « <agence> - ATC <code> - BON <numéro> du <jj/mm/aaaa> - ... ». Rend { type, numero, jour, mois, commande, chantier, chantierSurRangeeSuivante, chantierDecalage }, ou null.
 * `suivante` et `apres` = le texte des deux rangées d'après : `chantier` = « Chantier : ... » s'il est imprimé, sinon la référence de commande (« Ref. BC Client : ... », null si vide ou absente) ;
 * `chantierDecalage` = sur quelle rangée sous le bon il est écrit (1 ou 2).
 * Point d'entrée « règles de repères du fournisseur » : reperes.js s'en sert pour poser le cadre du bon et de sa référence sur le PDF.
 */
function rangeeDeBon(texte, suivante = '', apres = '') {
  const m = RE_BON.exec(sansBarres(texte));
  if (!m) return null;
  const imprime = chantierImprime(suivante, apres);
  return { type: 'BL', numero: m[1], jour: m[2], mois: m[3], commande: null, chantier: imprime?.texte ?? refDeLaRangeeSuivante(suivante) ?? null, chantierSurRangeeSuivante: true, chantierDecalage: imprime?.decalage ?? 1 };
}

// Toute ligne de frais (« Frais de gestion », « Frais de port »…) est hors bon : son numéro de bon dans le XML n'est pas fiable (celui de la première ligne). Au milieu des bons : aucun bon rangé.
const estFrais = (l) => /^frais\b/.test(norm(l.designation));
const blsDeLaLigne = (l) => [...new Set([...String(l.description ?? '').matchAll(RE_BL_XML)].map((m) => m[1]))];

/**
 * Les bons de la facture : { bons, avertissements, diagnostic }. `lignes` : les lignes du XML ({ designation, description, commande_client }), dans l'ordre ; `rangs` : les pages du PDF, chacune la liste de ses rangées.
 * Un bon = { type: 'BL', numero, date, commande: null, chantier, premiere_ligne, derniere_ligne } (positions 1 à n). `chantier` = « Chantier : … » imprimé sous le bon ; s'il ne l'est pas,
 * la référence de commande « Ref. BC Client », seulement quand le XML et le PDF la lisent pareil ; la date vient de la rangée du PDF. Prudence : au moindre doute (une ligne sans bon, un bon du XML sans rangée dans le PDF, un numéro répété ailleurs, un ordre différent),
 * AUCUN bon n'est rangé : `bons` est vide et `diagnostic` dit pourquoi (les lignes lues et leur total ne changent jamais).
 */
function lireBonsFacturX({ lignes = [], rangs = [] } = {}) {
  const abandon = (raison) => ({ bons: [], avertissements: ['bl_a_verifier'], diagnostic: { bons: 'abandon', raison } });
  if (!Array.isArray(lignes) || !lignes.length) return { bons: [], avertissements: [], diagnostic: { bons: 'aucune_ligne' } };
  const rows = (Array.isArray(rangs) ? rangs : []).flat().map((r) => String(r ?? ''));
  const ouvertures = [];
  rows.forEach((r, i) => { const m = RE_BON.exec(sansBarres(r)); if (m) ouvertures.push({ i, numero: m[1], date: dateIso(m[2], m[3], m[4]), ref: refDeLaRangeeSuivante(rows[i + 1] ?? ''), imprime: chantierImprime(rows[i + 1] ?? '', rows[i + 2] ?? '') }); });
  if (!ouvertures.length) return abandon('pdf_sans_rangee_de_bon');
  // 1. Le bon de chaque ligne (lu dans le XML) ; les lignes de frais n'ont aucun bon.
  const parLigne = [];
  for (const l of lignes) {
    if (estFrais(l)) { parLigne.push({ frais: true }); continue; }
    const bls = blsDeLaLigne(l);
    if (bls.length !== 1) return abandon(bls.length ? 'ligne_avec_plusieurs_bl' : 'ligne_sans_bl');
    parLigne.push({ bl: bls[0], ref: refDeCommande(l.commande_client) });
  }
  const dedans = parLigne.map((x, k) => (x.frais ? -1 : k)).filter((k) => k >= 0);
  if (!dedans.length) return abandon('que_des_frais');
  const premiere = dedans[0];
  const derniere = dedans.at(-1);
  if (parLigne.slice(premiere, derniere + 1).some((x) => x.frais)) return abandon('frais_au_milieu_des_bons');
  // 2. Les groupes de lignes consécutives du même bon ; un numéro qui revient plus loin n'est pas rangé (l'affichage par groupes poserait la ligne sous le mauvais bon).
  const groupes = [];
  for (let k = premiere; k <= derniere; k += 1) {
    const g = groupes.at(-1);
    if (g && g.numero === parLigne[k].bl) { g.derniere = k; g.refs.push(parLigne[k].ref); } else groupes.push({ numero: parLigne[k].bl, premiere: k, derniere: k, refs: [parLigne[k].ref] });
  }
  if (new Set(groupes.map((g) => g.numero)).size !== groupes.length) return abandon('bl_repete_plus_loin');
  // 3. Chaque bon du XML a UNE rangée dans le PDF, et elles sont dans le même ordre.
  let precedent = -1;
  const bons = [];
  const avertissements = [];
  const chantiers = { lus: 0, differents: 0 };
  for (const g of groupes) {
    const trouvees = ouvertures.filter((o) => o.numero === g.numero);
    if (!trouvees.length) return abandon('bl_absent_du_pdf');
    if (trouvees.length > 1) return abandon('bl_plusieurs_fois_dans_le_pdf');
    const o = trouvees[0];
    if (o.i < precedent) return abandon('ordre_different_du_pdf');
    precedent = o.i;
    // « Chantier : … » imprimé sous le bon : c'est lui. Sinon la référence de commande : la même sur toutes les lignes du bon dans le XML, et la même sur la rangée du PDF ; sinon rien (le bon est gardé).
    const refs = new Set(g.refs.map((r) => (r === null ? '' : norm(r))));
    let chantier = null;
    if (o.imprime) { chantier = o.imprime.texte; chantiers.lus += 1; } else if (refs.size === 1 && [...refs][0] !== '' && o.ref && norm(o.ref) === [...refs][0]) { chantier = o.ref; chantiers.lus += 1; } else if (refs.size > 1 || [...refs][0] !== '' || o.ref) chantiers.differents += 1;
    bons.push({ type: 'BL', numero: g.numero, date: o.date, commande: null, chantier, premiere_ligne: g.premiere + 1, derniere_ligne: g.derniere + 1 });
  }
  const numeros = new Set(groupes.map((g) => g.numero));
  if (ouvertures.some((o) => !numeros.has(o.numero))) avertissements.push('bl_pdf_sans_ligne');
  return { bons, avertissements, diagnostic: { bons: 'ranges', nb_bons: bons.length, chantiers_lus: chantiers.lus, chantiers_a_verifier: chantiers.differents } };
}

// Un nombre imprimé : « 0,6000 », « -14,0000 », « 1 103,88 ». Sinon null.
const RE_NOMBRE = /^-?\d{1,3}(?:[ .\u00A0\u202F]?\d{3})*(?:,\d+)?$/;
const nombreImprime = (t) => (RE_NOMBRE.test(t) ? Number(t.replace(/[ .\u00A0\u202F]/g, '').replace(',', '.')) : null);
const egal = (a, b) => typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) < 0.00005;
// L'unité imprimée : 1 à 3 lettres ou chiffres, dont une lettre au moins (« CT », « M2 »).
const RE_UNITE = /^(?=.*[a-z])[a-z0-9]{1,3}$/i;

/** Une rangée d'article du PDF : code | nombre | désignation | quantité | UV | prix unitaire | montant | code TVA (parfois absent). Rend { reference, designation, quantite, unite, prix, montant }, ou null. */
function rangeeDArticle(texte) {
  const c = String(texte ?? '').split('|').map((x) => x.trim());
  if (/^[A-Z]$/.test(c.at(-1))) c.pop();
  if (c.length < 7) return null;
  const [quantite, unite, prix, montant] = c.slice(-4);
  const r = { reference: c[0], designation: norm(c.slice(2, -4).join(' ')), quantite: nombreImprime(quantite), unite, prix: nombreImprime(prix), montant: nombreImprime(montant) };
  return r.reference && RE_UNITE.test(unite) && nombreImprime(c[1]) !== null && r.quantite !== null && r.prix !== null && r.montant !== null ? r : null;
}

/**
 * L'unité IMPRIMÉE de chaque ligne (« CT », « SA »...), telle quelle : une liste de la longueur de `lignes`, null quand la preuve n'est pas sûre (l'unité du XML reste alors).
 * Preuve : une rangée du PDF porte la référence, la désignation, la quantité, le prix unitaire et le montant de la ligne. Plusieurs rangées identiques (le même article livré deux fois) : acceptées
 * seulement si elles portent toutes la même unité. Sur un avoir (`avoir`), le PDF imprime quantité et montant avec le signe inverse du XML. Une ligne de frais n'est jamais touchée.
 * Ne change jamais une quantité, un prix ni un montant ; aucune conversion.
 */
function lireUnitesFacturX({ lignes = [], rangs = [], avoir = false } = {}) {
  if (!Array.isArray(lignes)) return [];
  const rangees = (Array.isArray(rangs) ? rangs : []).flat().map(rangeeDArticle).filter(Boolean);
  const signe = avoir ? -1 : 1;
  return lignes.map((l) => {
    if (!l?.reference || estFrais(l)) return null;
    const trouvees = rangees.filter((r) => r.reference === String(l.reference).trim() && r.designation === norm(l.designation)
      && egal(r.quantite, signe * l.quantite) && egal(r.prix, l.prix_unitaire_ht) && egal(r.montant, signe * l.total_ht));
    const unites = new Set(trouvees.map((r) => r.unite.toUpperCase()));
    return unites.size === 1 ? trouvees[0].unite : null;
  });
}

/** La règle, fabriquée à partir de la façon de reconnaître le fournisseur (les essais en fabriquent une avec un SIREN inventé). */
export function creerRegleFournisseurFacturX({ sirens = [SIREN] } = {}) {
  return Object.freeze({
    id: 'fournisseur-facturx',
    nom: 'Fournisseur Factur-X',
    sirens: Object.freeze([...sirens]),
    motsNom: Object.freeze([]),   // jamais reconnu par son nom
    lireBonsFacturX,
    lireUnitesFacturX,   // l'unité imprimée sur le PDF, à la place du code du XML (moteur.js)
    rangeeDeBon,   // règles de repères (cadres jaunes du bon et de sa référence de commande), voir reperes.js
    // Aucune consigne pour l'IA : ses factures sont lues par le XML (sans IA), la règle ne touche ni aux quantités, ni aux prix, ni aux montants.
    consigne: 'Consigne propre à ce fournisseur (Fournisseur Factur-X) :\n- Aucune consigne particulière : ses factures sont lues par le XML.',
    // Ce que fait ce fichier, dit simplement, montré en lecture seule dans Réglages › Lecture IA › « Règles de lecture ». AUCUNE logique ne s'en sert.
    // `depuis` : date d'entrée dans le code ; `ref` : la PR. Toute règle ajoutée ci-dessus s'écrit aussi ici (tests/lecture-ia-regles.test.js), puis `node scripts/fabriquer-regles-lecture.js`.
    regles: Object.freeze([
      { code: 'reconnaissance', nom: 'Reconnaissance', quoi: 'Reconnu par le numéro SIREN écrit dans le fichier électronique (Factur-X) de la facture, jamais par son nom ni par le texte du PDF.', depuis: '2026-12-20', ref: null },
      { code: 'bons', nom: 'Bons de livraison', quoi: 'Le numéro de bon écrit dans chaque ligne du fichier électronique range les lignes sous leur bon de livraison ; la date du bon est lue sur sa rangée du PDF.', depuis: '2026-12-20', ref: null },
      { code: 'gestion_hors_bon', nom: 'Ligne de gestion', quoi: 'Les lignes de gestion ou de port de fin de facture n\'appartiennent à aucun bon, même si le fichier électronique leur donne le numéro d\'un bon.', depuis: '2026-12-20', ref: null },
      { code: 'chantier_imprime', nom: 'Chantier imprimé sous le bon', quoi: 'Quand « Chantier : … » est imprimé sous le bon, c\'est lui le chantier du bon, jamais la référence de commande du client.', depuis: '2026-12-22', ref: null },
      { code: 'reference_commande', nom: 'Référence de commande du client', quoi: 'Sans « Chantier : … » imprimé, « Ref. BC Client » sert de chantier si le fichier électronique et le PDF la lisent pareil ; un point seul veut dire « vide ».', depuis: '2026-12-20', ref: null },
      { code: 'prudence_bons', nom: 'Aucun bon en cas de doute', quoi: 'Si un bon n\'a pas sa rangée dans le PDF, ou si une ligne ne se range pas sous un bon, aucun bon n\'est rangé et la facture est signalée « BL à vérifier ».', depuis: '2026-12-20', ref: null },
      { code: 'unite_imprimee', nom: 'Unité imprimée', quoi: 'L\'unité d\'une ligne est celle imprimée sur le PDF (« CT », « SA »…), telle quelle, sans conversion ; en cas de doute, celle du fichier électronique reste.', depuis: '2026-12-22', ref: null },
      { code: 'cadres_bons', nom: 'Cadres jaunes des bons', quoi: 'Le bon est surligné sur sa rangée « BON … du … » du PDF, et son chantier (ou sa référence) sur sa rangée, juste dessous ; sans preuve sûre, aucun cadre.', depuis: '2026-12-20', ref: null },
    ].map(Object.freeze)),
  });
}

export default creerRegleFournisseurFacturX();
