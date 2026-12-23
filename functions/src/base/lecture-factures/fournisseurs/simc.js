// ======================================================================================================
// CODE SPÉCIFIQUE AU FOURNISSEUR SIMC (matériaux de construction) : ne concerne AUCUNE autre facture.
// Décision du propriétaire (07/12/2026) : du code propre à un fournisseur est accepté s'il est clairement repéré, un fichier par fournisseur, dans ce dossier.
// Le texte de ses factures est très régulier : `lire` les lit PAR CODE, sans IA. Si les lignes ne retombent pas sur le total HT au centime, le moteur demande une relecture à l'IA et le signale.
// Constats sur ses factures : un PDF peut porter plusieurs factures ou avoirs, et un relevé (jamais une facture) ; pages blanches entre les pages ; une ligne par éco-contribution ;
// sous certaines lignes, une conversion « (10 ML a 10,00 E) » ; retours (montant négatif) ; un « FRAIS FIXE » en pied, hors du tableau, compris dans le total HT ; un ou deux taux de TVA ;
// deux mises en page (avec ou sans la colonne « Prix un. »). Le SIREN ci-dessous est celui du fournisseur, imprimé sur ses factures (donnée publique).
// L'entrée de `lire` : les pages, chacune étant la liste de ses rangées de texte, les cellules séparées par « | » (voir pdf.js).
// ======================================================================================================

const SIREN = '339445868';
const MOIS = ['JANVIER', 'FEVRIER', 'MARS', 'AVRIL', 'MAI', 'JUIN', 'JUILLET', 'AOUT', 'SEPTEMBRE', 'OCTOBRE', 'NOVEMBRE', 'DECEMBRE'];
const MONTANT = '-?(?:\\d[\\d ]*)?,\\d+';
const RE_MONTANT = new RegExp(`^${MONTANT}$`);
const RE_QUANTITE = /^(-?(?:\d[\d ]*)?,?\d+) ([A-Z][A-Z0-9]{0,3})$/;
const RE_ENTETE = /^\d{3,8} \| (\d{9}) \| (.*)$/;
const RE_BON = /^(\d{2})\/(\d{2}) (BL|AV) No[ |]+(\d+(?:-\d+)?)(.*)$/;
const RE_FIN_DU_TABLEAU = /^(ESCOMPTE PAIEMENT|NOTRE RIB|SIMPLE, PRATIQUE|FRAIS FIXE)|TOTAL HT =/;

// Les places des champs d'en-tête (`champsDEntete`) : la date « 30 AVRIL | 2026 » qui suit le numéro ; en pied, « TOTAL HT = … », « TVA=… » et le net à payer « … EUR » (fin de rangée).
const RE_DATE_ENTETE = /^\d{1,2} [A-ZÉÈÛ]+(?: \| | )?\d{4}(?!\d)/;
const RE_PLACE_HT = /TOTAL HT = (-?\d[\d ]*,\d\d)(?!\d)/g;
const RE_PLACE_TVA = /TVA=(-?\d[\d ]*,\d\d)(?!\d)/g;
const RE_PLACE_TTC = /(?:^|\| )(-?\d[\d ]*,\d\d)(?= EUR$)/g;

const nombre = (s) => Number(String(s).replace(/\s/g, '').replace(',', '.'));
const cellules = (rang) => rang.split('|').map((c) => c.trim());
const sansBarres = (s) => String(s ?? '').replace(/\s*\|\s*/g, ' ').replace(/\s+/g, ' ').trim();
const sansAccents = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');
const iso = (a, m, j) => `${a}-${String(m).padStart(2, '0')}-${String(j).padStart(2, '0')}`;

/** La date et l'échéance écrites sur la rangée d'en-tête : « 30 AVRIL | 2026 ... | 31/05/26 | 1 ». */
function dates(reste) {
  const m = /(\d{1,2})[ |]+([A-ZÉÈÛ]+)[ |]*(\d{4})/.exec(reste);
  const mois = m ? MOIS.indexOf(sansAccents(m[2])) + 1 : 0;
  const e = [...reste.matchAll(/(\d{2})\/(\d{2})\/(\d{2})/g)].pop();
  return { date: mois ? iso(m[3], mois, m[1]) : null, echeance: e ? iso(`20${e[3]}`, e[2], e[1]) : null };
}

/** Une rangée du tableau : article (« réf désignation | quantité unité | [prix un.] | prix net | montant | TVA ») ou éco-contribution (« ECO CONTRIBUTION | unitaire | montant | TVA »). Sinon null. */
function ligneDuTableau(c) {
  if (c.length < 3 || !/^\d$/.test(c.at(-1)) || !RE_MONTANT.test(c.at(-2))) return null;
  const commun = { total_ht: nombre(c.at(-2)), code_tva: c.at(-1) };
  if (/^ECO[ -]?CONTRIBUTION/i.test(c[0])) return { ...commun, designation: c[0], frais: true, eco_unitaire: c.length === 4 && RE_MONTANT.test(c[1]) ? nombre(c[1]) : null };
  let i = c.length - 4;
  while (i > 0 && !RE_QUANTITE.test(c[i])) i -= 1;
  if (i < 1 || !RE_MONTANT.test(c.at(-3))) return null;
  const [, quantite, unite] = RE_QUANTITE.exec(c[i]);
  const tete = c.slice(0, i).join(' ');
  const ref = /^(\d+) (.*)$/.exec(tete);
  const q = nombre(quantite);   // les quantités imprimées sont positives : un retour (montant négatif) la porte négative
  return { ...commun, reference: ref?.[1] ?? null, designation: ref?.[2] ?? tete, quantite: commun.total_ht < 0 ? -Math.abs(q) : q, unite, prix_unitaire_ht: nombre(c.at(-3)),
    prix_catalogue: i === c.length - 5 && RE_MONTANT.test(c.at(-4)) ? nombre(c.at(-4)) : null };
}

/** Le bon (de livraison ou de retour) qui ouvre un groupe de lignes. La date « jj/mm » prend l'année de la facture (l'année d'avant si le mois est après celui de la facture). */
function bon(m, dateFacture) {
  const [, jour, mois, type, numero, reste] = m;
  const annee = dateFacture ? Number(dateFacture.slice(0, 4)) - (Number(mois) > Number(dateFacture.slice(5, 7)) ? 1 : 0) : null;
  const commande = /V\/commande (.*?)(?:Chantier :|$)/.exec(reste);
  const chantier = /Chantier : (.*)$/.exec(reste);
  return {
    type, numero, date: annee ? iso(annee, mois, jour) : null,
    commande: commande ? sansBarres(commande[1]).slice(0, 100) || null : null,
    chantier: chantier ? sansBarres(chantier[1]).slice(0, 100) || null : null,
  };
}

/**
 * Une rangée de texte du PDF (cellules « a | b | c ») qui ouvre un bon : « jj/mm BL No <numéro> (…) V/commande … | Chantier : … ». Rend { type, numero, jour, mois, commande, chantier }, ou null.
 * Point d'entrée « règles de repères du fournisseur » : reperes.js s'en sert pour poser le cadre du bon et de son chantier sur le PDF. Même regex que `lire` : repérage et lecture partagent le même format.
 */
function rangeeDeBon(texte) {
  const m = RE_BON.exec(String(texte ?? '').trim());
  if (!m) return null;
  const b = bon(m, null);
  return { type: b.type, numero: b.numero, jour: m[1], mois: m[2], commande: b.commande, chantier: b.chantier };
}

/**
 * Point d'entrée « place des champs d'en-tête » (reperes.js, CAD-F, 23/12/2026) : { date, total_ht, total_tva, total_ttc }, chacun { rangee, debut, fin } (caractères du texte de la rangée), absent si le
 * champ n'est pas écrit UNE seule fois. Ses intitulés « DATE » et « NET À PAYER » sont dessinés sur le papier à en-tête, pas écrits dans le texte du PDF, et la rangée du total HT porte aussi le frais fixe.
 * Seules comptent les pages dont la rangée d'en-tête porte le numéro de CETTE facture avec une date complète (la page de relevé n'écrit que le mois). La date : cette rangée, sur la première de ces pages.
 * Deux taux de TVA : le total de TVA n'est pas imprimé, donc aucune place. Le code commun vérifie que le texte à cette place est bien la valeur lue.
 */
function champsDEntete({ rangees, numero }) {
  const voulu = String(numero ?? '').trim();
  const pages = new Map();   // page -> la rangée d'en-tête et la place de sa date
  rangees.forEach((r, rangee) => {
    const e = RE_ENTETE.exec(r.texte);
    const d = e && e[1] === voulu ? RE_DATE_ENTETE.exec(e[2]) : null;
    if (d && !pages.has(r.page)) pages.set(r.page, { rangee, debut: r.texte.length - e[2].length, fin: r.texte.length - e[2].length + d[0].length });
  });
  if (!pages.size) return null;
  const place = (re) => {
    const trouves = rangees.flatMap((r, rangee) => (pages.has(r.page) ? [...r.texte.matchAll(re)].map((m) => ({ rangee, debut: m.index + m[0].length - m[1].length, fin: m.index + m[0].length })) : []));
    return trouves.length === 1 ? trouves[0] : null;
  };
  return { date: pages.get(Math.min(...pages.keys())), total_ht: place(RE_PLACE_HT), total_tva: place(RE_PLACE_TVA), total_ttc: place(RE_PLACE_TTC) };
}

/** Le SIRET imprimé en tête, côté client (« No Siret (FR) : ... ») : 14 chiffres, ou un SIREN précédé de cinq zéros sur les anciennes mises en page. */
function destinataire(rangs) {
  const siret = rangs.map((r) => /^No Siret \(FR\) : ([\d |]+)$/.exec(r)?.[1].replace(/\D/g, '')).find(Boolean) ?? null;
  const i = rangs.findIndex((r) => /\/ Fax :[ |\d]*\| [^|\d]/.test(r));
  const nom = i < 0 ? null : /\/ Fax :[ |\d]*\| ([^|\d][^|]*)/.exec(rangs[i])[1].trim();
  // Son adresse : la rangée sous son nom, puis la rangée « code postal ville » (celle du fournisseur est coupée en cellules, pas la sienne).
  const ville = i < 0 ? null : rangs.slice(i + 1, i + 6).find((r) => /^\d{5} [^|]+$/.test(r)) ?? null;
  const adresse = ville ? [...new Set([rangs[i + 1], ville])].join(' ') : null;
  const ancien = siret?.length === 14 && siret.startsWith('00000');
  return { nom, adresse, siret: ancien ? null : siret, siren: ancien ? siret.slice(5) : null };
}

/** L'adresse de l'agence qui facture : les rangées entre « MATERIAUX | SIMC <agence> » et « Tel : ». */
function adresseAgence(rangs) {
  const i = rangs.findIndex((r) => /^MATERIAUX[ |]+SIMC/.test(r));
  const j = rangs.findIndex((r, k) => k > i && r.startsWith('Tel :'));
  return i < 0 || j < 0 || j - i > 6 ? null : sansBarres(rangs.slice(i + 1, j).join(' ')) || null;
}

/**
 * AD1 (22/12/2026) : le DÉPÔT de cette facture = l'agence qui facture (bloc entre « MATERIAUX | SIMC <agence> » et « Tel : »), sa rangée « code postal | ville ».
 * Rend { adresse, code_postal, ville, source: 'code' }, ou null (bloc introuvable, aucune rangée « 5 chiffres ville », ou plusieurs : rien de supposé).
 */
function depotAgence(rangs) {
  const i = rangs.findIndex((r) => /^MATERIAUX[ |]+SIMC/.test(r));
  const j = rangs.findIndex((r, k) => k > i && r.startsWith('Tel :'));
  if (i < 0 || j < 0 || j - i > 6) return null;
  const bloc = rangs.slice(i + 1, j).map(sansBarres);
  const villes = bloc.map((r) => /^(\d{5}) ([^\d].*)$/.exec(r)).filter((m) => m && !/\d{5}/.test(m[2]));
  if (villes.length !== 1) return null;
  return { adresse: bloc.join(' '), code_postal: villes[0][1], ville: villes[0][2].trim(), source: 'code' };
}

/** Ce que le PDF imprime et que la base n'a pas en colonne, rangé par position de ligne (1 à n) : « Prix un. » et le montant unitaire d'une éco-contribution. Aucun calcul ne s'en sert. */
function imprimesDe(lignes) {
  const parPosition = (cle) => Object.fromEntries(lignes.flatMap((l, i) => (typeof l[cle] === 'number' ? [[i + 1, l[cle]]] : [])));
  return Object.fromEntries([['prix_catalogue', parPosition('prix_catalogue')], ['eco_unitaires', parPosition('eco_unitaire')]].filter(([, v]) => Object.keys(v).length));
}

/** UN document (toutes ses pages) → ce que `mettreEnForme` attend, plus les bons et le nombre de rangées chiffrées non comprises. */
function lireDocument(numero, pages) {
  const rangs = pages.flatMap((p) => p.rangs);
  const entete = pages[0].entete;
  const { date, echeance } = dates(entete);
  const lignes = [];
  const bons = [];
  let nonComprises = 0;
  for (const p of pages) {
    let dedans = false;
    for (const rang of p.rangs) {
      if (rang.startsWith('Ref.art.')) { dedans = true; continue; }
      if (RE_FIN_DU_TABLEAU.test(rang)) { dedans = false; continue; }
      if (!dedans || /^\(.* a .*E\)$/.test(rang)) continue;   // la conversion « (10 ML a 10,00 E) » n'est pas une ligne
      const b = RE_BON.exec(rang);
      if (b) { bons.push({ ...bon(b, date), premiere_ligne: lignes.length + 1, derniere_ligne: lignes.length }); continue; }
      const ligne = ligneDuTableau(cellules(rang));
      if (!ligne) { if (/,\d\d \| \d$/.test(rang)) nonComprises += 1; continue; }
      lignes.push(ligne);
      if (bons.length) bons.at(-1).derniere_ligne = lignes.length;
    }
  }
  const tout = rangs.join('\n');
  const taux = {}; let tva = null;
  for (const m of tout.matchAll(/\((\d)\) TVA[ |]+([\d.]+)%x[ |]+-?[\d ]*,\d\d=[ |]+(-?[\d ]*,\d\d)/g)) { taux[m[1]] = Number(m[2]); tva = Math.round(((tva ?? 0) + nombre(m[3])) * 100) / 100; }
  const ht = new RegExp(`TOTAL HT = (${MONTANT})`).exec(tout)?.[1];
  const ttc = [...tout.matchAll(/(-?\d[\d ]*,\d\d) EUR\b/g)].pop()?.[1];
  const fixe = new RegExp(`FRAIS FIXE[ |]+(${MONTANT}) E[ |]*\\((\\d)\\)`).exec(tout);
  if (fixe) lignes.push({ designation: 'FRAIS FIXE', total_ht: nombre(fixe[1]), code_tva: fixe[2], frais: true });
  const siret = new RegExp(`${SIREN.slice(0, 3)} ?${SIREN.slice(3, 6)} ?${SIREN.slice(6)} ?(\\d{5})(?!\\d)`).exec(tout);
  const iban = /IBAN[ |:-]*(FR\d{2}(?: ?[0-9A-Z]{4}){5} ?[0-9A-Z]{3})/.exec(tout)?.[1] ?? null;
  const avoir = /\bAVOIR\b/.test(entete) || (ht !== undefined && nombre(ht) < 0);
  return {
    numero, avoir, bons, nonComprises, imprimes: imprimesDe(lignes),
    lu: {
      fournisseur: 'MATERIAUX SIMC', adresse_fournisseur: adresseAgence(pages[0].rangs), depot: depotAgence(pages[0].rangs), siret: siret ? `${SIREN}${siret[1]}` : null, numero, date, echeance, iban,
      total_ht: ht === undefined ? null : nombre(ht), total_tva: tva, total_ttc: ttc === undefined ? null : nombre(ttc), destinataire: destinataire(rangs),
      lignes: lignes.map(({ code_tva, prix_catalogue, eco_unitaire, ...l }) => ({ ...l, taux_tva: taux[code_tva] ?? null })),
    },
  };
}

/**
 * Les pages d'un PDF → { documents, releve, pagesInconnues }. Un document par numéro (dans l'ordre du PDF) ; `releve` : vrai si le PDF porte des pages de relevé (elles ne sont jamais des factures) ;
 * `pagesInconnues` : numéros des pages qui portent des montants sans en-tête reconnu (à signaler : rien ne doit se perdre en silence). Une page blanche est passée.
 */
function lire(pages) {
  const parNumero = new Map();
  let releve = false;
  const pagesInconnues = [];
  pages.forEach((rangs, i) => {
    if (rangs.some((r) => r.replace(/[ |]/g, '').includes('RELEVEDEFACTURES'))) { releve = true; return; }
    const m = rangs.map((r) => RE_ENTETE.exec(r)).find(Boolean);
    if (!m) { if (rangs.some((r) => /\d,\d\d( \| \d)?$|TOTAL HT/.test(r))) pagesInconnues.push(i + 1); return; }
    if (!parNumero.has(m[1])) parNumero.set(m[1], []);
    parNumero.get(m[1]).push({ rangs, entete: m[2] });
  });
  return { documents: [...parNumero].map(([numero, p]) => lireDocument(numero, p)), releve, pagesInconnues };
}

export default Object.freeze({
  id: 'simc',
  nom: 'SIMC',
  sirens: Object.freeze([SIREN]),
  motsNom: Object.freeze(['simc']),   // seulement sur le NOM du fournisseur (XML Factur-X), jamais sur le texte
  // En-têtes propres à ses factures et relevés, quand le SIREN n'est pas écrit sur la page (un relevé ne le porte pas).
  entetes: Object.freeze([/SAS MATERIAUX[ |]+SIMC/, /^EDFP\w*\.\w*SIMC\w*\.pdf;/m]),
  lire,
  champsDEntete,   // place de la date et des totaux (cadres jaunes), voir reperes.js
  rangeeDeBon,   // règles de repères (cadres jaunes des bons et de leur chantier), voir reperes.js
  consigne: [
    'Consigne propre à ce fournisseur (SIMC) :',
    '- La facture compte plusieurs pages : lis TOUTES les pages, jusqu\'à la dernière, avant de répondre.',
    '- Les pages « RELEVE DE FACTURES » ne sont pas une facture : ignore-les.',
    '- Chaque « ECO CONTRIBUTION » du tableau est une ligne de "lignes", même répétée à l\'identique.',
    '- Un « frais fixe » est écrit à part, en pied de la dernière page, hors du tableau des lignes : mets-le dans "frais_pied" (montant HT et taux de TVA), sans le répéter dans "lignes" s\'il n\'y figure pas.',
  ].join('\n'),
  // Ce que fait ce fichier, dit simplement, montré en lecture seule dans Réglages › Lecture IA › « Règles de lecture » (PR R-D, 16/12/2026). AUCUNE logique ne s'en sert.
  // `depuis` : date d'entrée dans le code lue dans l'historique Git (jamais inventée : null si elle n'est pas retrouvée) ; `ref` : la PR. Toute règle ajoutée ci-dessus s'écrit aussi ici
  // (tests/lecture-ia-regles.test.js), puis `node scripts/fabriquer-regles-lecture.js` refait js/os/regles-lecture-donnees.js.
  regles: Object.freeze([
    { code: 'reconnaissance', nom: 'Reconnaissance', quoi: 'Reconnu par son SIREN, par un en-tête propre à ses factures et relevés, ou par son nom dans une facture électronique (Factur-X).', depuis: '2026-12-07', ref: 'PR 1036' },
    { code: 'lecture_par_code', nom: 'Lecture par le code', quoi: 'Ses factures sont lues par le code, sans IA ; un document qui ne retombe pas sur son total HT au centime est relu par l\'IA et signalé.', depuis: '2026-12-07', ref: 'PR 1036' },
    { code: 'plusieurs_documents', nom: 'Plusieurs documents par PDF', quoi: 'Un même PDF peut porter plusieurs factures ou avoirs : chacun est lu à part, d\'après son numéro.', depuis: '2026-12-07', ref: 'PR 1036' },
    { code: 'releve_ignore', nom: 'Relevé ignoré', quoi: 'Les pages « RELEVE DE FACTURES » ne sont jamais une facture : elles sont ignorées.', depuis: '2026-12-07', ref: 'PR 1036' },
    { code: 'rien_perdu', nom: 'Rien de perdu en silence', quoi: 'Une page qui porte des montants sans en-tête reconnu est signalée ; les pages blanches sont passées.', depuis: '2026-12-07', ref: 'PR 1036' },
    { code: 'eco_contribution', nom: 'Éco-contribution', quoi: 'Chaque ligne « ECO CONTRIBUTION » est gardée, même répétée à l\'identique, et n\'est pas un article.', depuis: '2026-12-07', ref: 'PR 1036' },
    { code: 'conversion', nom: 'Conversion sous une ligne', quoi: 'La conversion écrite sous certaines lignes, comme « (10 ML a 10,00 E) », n\'est pas une ligne de la facture.', depuis: '2026-12-07', ref: 'PR 1036' },
    { code: 'retours', nom: 'Retours', quoi: 'Une ligne de retour (montant négatif) garde une quantité négative.', depuis: '2026-12-07', ref: 'PR 1036' },
    { code: 'avoir', nom: 'Avoir', quoi: 'Un document marqué « AVOIR », ou dont le total HT est négatif, est lu comme un avoir.', depuis: '2026-12-07', ref: 'PR 1036' },
    { code: 'montant_fixe_pied', nom: 'Montant fixe en pied', quoi: 'Le montant fixe écrit en pied de la dernière page, hors du tableau des lignes, est compris dans le total HT et n\'est pas un article.', depuis: '2026-12-07', ref: 'PR 1031' },
    { code: 'bons', nom: 'Bons de livraison', quoi: 'Chaque bon de livraison ou de retour ouvre un groupe de lignes, avec sa commande et son chantier.', depuis: '2026-12-07', ref: 'PR 1036' },
    { code: 'cadres_bons', nom: 'Cadres jaunes des bons', quoi: 'Le bon et son chantier (ou « dépôt ») sont surlignés sur la rangée « date, BL, numéro » du PDF ; sans preuve sûre, aucun cadre.', depuis: '2026-12-20', ref: 'PR 1279' },
    { code: 'cadres_entete', nom: 'Cadres jaunes : date et totaux', quoi: 'La date et les totaux sont surlignés sur le PDF, même si leur titre est dessiné sur le papier à en-tête ; avec deux taux, pas de cadre pour la TVA.', depuis: '2026-12-23', ref: 'CAD-F' },
    { code: 'depot', nom: 'Dépôt de la facture', quoi: 'Le dépôt est l\'agence qui facture, imprimée en tête : son code postal et sa ville sont rangés à part ; sans rangée sûre, aucun dépôt.', depuis: '2026-12-22', ref: 'AD1' },
    { code: 'client', nom: 'Client destinataire', quoi: 'Le nom, l\'adresse et le SIRET du client sont lus dans le haut de la facture, jamais pris pour ceux du vendeur.', depuis: '2026-12-07', ref: 'PR 1036' },
    { code: 'deux_prix', nom: 'Deux prix imprimés', quoi: 'Le « Prix un. » imprimé, quand la colonne existe, est gardé tel que sur le PDF à côté du prix net ; aucun calcul ne s\'en sert.', depuis: '2026-12-07', ref: 'PR 1043' },
    { code: 'taux_tva', nom: 'Un ou deux taux de TVA', quoi: 'Une facture peut porter un ou deux taux de TVA : chaque ligne prend le taux de son code imprimé en pied.', depuis: '2026-12-07', ref: 'PR 1036' },
    { code: 'eco_unitaire', nom: 'Éco-contribution unitaire', quoi: 'Le montant unitaire imprimé d\'une éco-contribution est gardé tel que sur le PDF ; aucun calcul ne s\'en sert.', depuis: '2026-12-07', ref: 'PR 1043' },
    { code: 'consigne_ia', nom: 'Consigne à l\'IA', quoi: 'Quand l\'IA lit ses factures, elle reçoit une consigne propre : lire toutes les pages, ignorer les relevés, garder chaque éco-contribution.', depuis: '2026-12-07', ref: 'PR 1031' },
  ].map(Object.freeze)),
});
