// ======================================================================================================
// CODE SPÉCIFIQUE AU FOURNISSEUR WÜRTH (visserie, fixation, outillage) : ne concerne AUCUNE autre facture.
// Même cadre que simc.js, denier.js, sylvestre.js et durance.js (un fichier par fournisseur, clairement repéré). Reconnu par son SIREN seulement, et la lecture par code n'a lieu que si ce SIREN est
// écrit sur la rangée « Siret <SIREN> <5 chiffres> … - N° TVA FR … » des mentions du vendeur (jamais le SIRET du client imprimé en tête). Le SIREN ci-dessous est imprimé sur ses factures (donnée publique).
// Constats sur ses factures (vues le 22/12/2026), valeurs remplacées :
//  - « FACTURE », « N° de facture | 0000000000 », « Date de la facture | jj.mm.aaaa » (ou la date seule sur la rangée juste au-dessus du libellé) ; ensuite des pages « N° de facture | … » ;
//    une page « CONDITIONS GENERALES DE VENTE » peut être n'importe où : ni facture, ni page inconnue ;
//  - « Nr SIRET | … » et « TVA intracommunautaire : … » en tête sont ceux du CLIENT ;
//  - tableau : « N° pos. | Réf. Article | Boîtage | Quantité | Prix net | UP | Montant net », puis « Pos. liv. | Désignation Article | EUR | EUR » ;
//  - « Livraison/Date | … » puis « 0000000000/ jj.mm.aaaa | <point d'expédition> | … » ouvre un bon (les rangées d'adresse qui suivent ne sont pas lues) ;
//  - une ligne : « pos | réf | ccc | boîtage | quantité | prix | UP | montant » (8 cellules pour 7 intitulés : la cellule de 3 chiffres n'est pas identifiée, elle n'est pas rangée) ;
//    « UP » dit pour combien est le prix (1 ou 100) : 500 pièces à « 20,00 » pour 100 = 100,00 ; une ligne offerte n'imprime pas de prix (7 cellules, montant 0,00) ;
//  - sous la ligne : « pos. liv. | désignation | [code TVA] | Poids brut | 0,000 | KG », ses suites (parfois précédées de « Votre pos. »), puis l'origine et le tarif douanier
//    (« XX | / 00000000000 », ou le tarif seul) qui ferment le bloc ; l'éco-contribution est imprimée en trois morceaux : « … | ECO-Contribution », « … | 0,00 | 1 | 0,00 » (le dernier nombre
//    est son montant), « (REP-PMCB)*** » ;
//  - pied : « … | Montant net | <articles> », « … | ECO-Contribution (REP-PMCB) HT | <total éco> », « <code> | <base> | <taux> | % | <TVA> » par code, « … | Montant TTC en EUR | <TTC> »,
//    « Code | EUR | EUR | PPE | <port> » quand il y a un forfait de port, « Sans déduction jusqu'au jj.mm.aaaa » (ou « Sans esc. jusqu'au … »), puis les mentions du vendeur (siège, SIRET et n° de TVA, banque) ;
//  - en tête : « Votre conseiller commercial », son nom sur la rangée suivante, « M | <mobile> » (ou « T | … ») et « E | <e-mail> », avant « Votre contact Service Relation Clients ».
// Dans le doute (rangée d'une forme jamais vue, montant qui ne tombe pas juste au centime, code de TVA inconnu), le code s'abstient : la lecture de tout le monde prend le relais.
// L'entrée de `lire` : les pages, chacune étant la liste de ses rangées de texte, les cellules séparées par « | » (voir pdf.js).
// ======================================================================================================

const SIREN = '668502966';
const NOM = 'Würth France SAS';
const ECO = 'ECO-Contribution (REP-PMCB)';

const RE_PAGE_FACTURE = /^N° de facture \| (\d{8,12})(?: \||$)/;
const RE_PAGE_CGV = /^CONDITIONS GENERALES DE VENTE$/;
const RE_ENTETE_TABLEAU = /^Pos\. liv\. \| Désignation Article \| EUR \| EUR$/;
const RE_VOTRE_POS = /^Votre pos\. \| Origine \/ N° tarif douanier$/;
// Fin du tableau d'une page : « Poids total | … », ou les codes techniques imprimés en bas d'une page qui continue (« /XXX/XX_X_XXX_X0 », « / | 0000 | / | … »).
const RE_FIN_TABLEAU = /^(?:Poids total \||\/ \| \d+ \| \/ \||\/[A-Z]{2,5}\/[A-Z0-9_]{4,30}$)/;
const RE_LIVRAISON = /^Livraison\/Date \| /;
const RE_BON = /^(\d{10})\/ (\d{2})\.(\d{2})\.(\d{4})(?: \||$)/;
const RE_ORIGINE = /^(?:[A-Z]{1,2}(?:-[A-Z]{2})? \| \/ ?\d{11,12}|\d{11,12})$/;
const RE_INFO_APRES = /^(?:REMPLACE ART N° [\d ]{6,20}|Offert)$/;
const RE_ECO_MOT = /^ECO-Contribution$/;
const RE_ECO_FIN = /^\(REP-PMCB\)\*\*\*$/;
const RE_PORT = /\bFRAIS DE PORT\b/i;
const RE_ENTIER = /^\d{1,3}(?: \d{3})*$/;
const RE_QUANTITE = /^\d{1,3}(?: \d{3})*(?:,\d{1,3})?$/;
const RE_PRIX = /^\d{1,3}(?: \d{3})*,\d{2,4}$/;
const RE_MONTANT = /^\d{1,3}(?: \d{3})*,\d{2}$/;
const RE_REFERENCE = /^[0-9A-Z]{4,12}(?: [0-9A-Z]{1,6})?$/;
const RE_CODE_TVA = /^[A-Z]\d$/;
const RE_UN_NOMBRE = /^\d[\d ]*,\d+$/;
const MAX_DESIGNATION = 4;

const cellules = (rang) => String(rang ?? '').split('|').map((c) => c.trim()).filter((c) => c !== '');
const sansBarres = (s) => String(s ?? '').replace(/\s*\|\s*/g, ' ').replace(/\s+/g, ' ').trim();
const nombre = (s) => Number(String(s).replace(/\s/g, '').replace(',', '.'));
const cts = (v) => Math.round(Number(v) * 100);
const iso = (a, m, j) => `${a}-${m}-${j}`;
const unique = (valeurs) => { const s = [...new Set(valeurs)]; return s.length === 1 ? s[0] : null; };
/** « 1 000,50 » → { entier: 100050, decimales: 2 } : un nombre imprimé en entier exact, pour calculer sans arrondi de virgule flottante. */
const exact = (s) => { const [e, d = ''] = String(s).replace(/\s/g, '').split(','); return { entier: Number(`${e}${d}`), decimales: d.length }; };

/**
 * La rangée des chiffres d'une ligne → { position, reference, quantite, prix (à la pièce), prixImprime, up, total, offerte }, ou null (forme inconnue).
 * 8 cellules : « pos | réf | ccc | boîtage | quantité | prix | UP | montant », lues depuis la FIN (montant, UP, prix, quantité, boîtage) et depuis le début (position, référence).
 * 7 cellules : une ligne offerte, sans prix imprimé (« pos | réf | ccc | boîtage | quantité | UP | 0,00 ») : seulement si le montant est 0,00. UP vaut 1 ou 100 ; un montant 0,00 sur 8 cellules : null.
 * Contrôle : arrondi(quantité × prix ÷ UP) = montant, au centime ; sinon null.
 */
function ligneDesChiffres(c) {
  if (c.length !== 8 && c.length !== 7) return null;
  const [position, reference, ccc] = c;
  if (!/^\d{1,4}$/.test(position) || !RE_REFERENCE.test(reference) || !/^\d{3}$/.test(ccc)) return null;
  const offerte = c.length === 7;
  const [boitage, quantite, prix, up, montant] = offerte ? [c[3], c[4], null, c[5], c[6]] : c.slice(-5);
  if (!RE_ENTIER.test(boitage) || !RE_QUANTITE.test(quantite) || !/^[1-9]\d{0,3}$/.test(up) || !RE_MONTANT.test(montant)) return null;
  // « UP » : seulement 1 ou 100, les deux seules valeurs vues sur ses factures ; toute autre : pas de supposition.
  if (up !== '1' && up !== '100') return null;
  if (offerte) return montant === '0,00' ? { position, reference, quantite: nombre(quantite), prix: null, prixImprime: null, up: Number(up), total: 0, offerte } : null;
  // Une ligne à 0,00 AVEC un prix imprimé (8 cellules) n'a jamais été vue : ni article à 0 €, ni ligne offerte supposée.
  if (!RE_PRIX.test(prix) || montant === '0,00') return null;
  const q = exact(quantite); const p = exact(prix); const m = exact(montant);
  // montant en centimes = arrondi( q × p ÷ (UP × 10^(décimales de q + décimales de p − 2)) ), au demi-centime supérieur ; tout en entiers.
  const num = q.entier * p.entier;
  const den = Number(up) * 10 ** (q.decimales + p.decimales - 2);
  if (!Number.isSafeInteger(num) || !Number.isInteger(den) || den <= 0 || Math.floor((2 * num + den) / (2 * den)) !== m.entier) return null;
  return { position, reference, quantite: nombre(quantite), prix: Number((nombre(prix) / Number(up)).toFixed(6)), prixImprime: prix, up: Number(up), total: nombre(montant), offerte };
}

/** Le bon ouvert par cette rangée : { numero, jour, mois, annee }, ou null. */
function bonDeLaRangee(rang) {
  const m = RE_BON.exec(String(rang ?? ''));
  return m ? { numero: m[1], jour: m[2], mois: m[3], annee: m[4] } : null;
}

/** Une rangée de désignation (`rang` : 0 pour la 1re), sans la position (« Pos. liv. » ou « Votre pos. ») en tête, sans le poids, sans le code TVA en fin (il doit être dans le pied) ; null si elle n'a pas cette forme. */
function texteDeDesignation(c, codes, premiere, rang) {
  let x = [...c];
  // La position en tête : « Pos. liv. » sur la 1re rangée, « Votre pos. » sur la 2e (vu sur ses factures) ; une cellule de chiffres en tête d'une rangée plus bas : forme jamais vue.
  if (x.length > 1 && /^\d{1,4}$/.test(x[0])) { if (rang > 1) return null; x = x.slice(1); }
  const k = x.indexOf('Poids brut');
  let code = null;
  if (k >= 0) {
    if (!/^\d[\d ]*,\d{3}$/.test(x[k + 1] ?? '') || x[k + 2] !== 'KG') return null;
    x.splice(k, 3);
  }
  if (premiere && x.length > 1 && RE_CODE_TVA.test(x.at(-1))) {
    // Un code de TVA absent du pied : pas de taux supposé, on ne lit pas.
    if (!codes.has(x.at(-1))) return null;
    code = x.pop();
  }
  // Un nombre décimal resté dans le texte : une colonne de plus ou de moins, on ne choisit pas.
  if (x.some((v) => RE_UN_NOMBRE.test(v)) || x.some((v) => /ECO-?Contribution|REP-PMCB/i.test(v))) return null;
  return { texte: sansBarres(x.join(' | ')), code };
}

/**
 * Le contact du vendeur imprimé en tête : « Votre conseiller commercial », son nom seul sur la rangée suivante, puis « M | <mobile> » ou « T | <téléphone> » et « E | <e-mail> »
 * (une cellule « Siège social » peut s'intercaler), avant « Votre contact Service Relation Clients ». Rend { nom, fonction, telephone, email } tels qu'imprimés, null (bloc trouvé, rien de sûr),
 * ou undefined (bloc introuvable : la clé n'est pas posée). Deux valeurs différentes pour un même champ : ce champ reste vide.
 */
function contactDuVendeur(rangs) {
  const i = rangs.findIndex((r) => r === 'Votre conseiller commercial');
  const j = rangs.findIndex((r, k) => k > i && /^Votre contact Service Relation Clients\b/.test(r));
  if (i < 0 || j < 0 || j - i > 8 || rangs.filter((r) => r === 'Votre conseiller commercial').length !== 1) return undefined;
  const nomLu = rangs[i + 1] ?? '';
  const nom = /^[A-Za-zÀ-ÿ]+(?:[ '-][A-Za-zÀ-ÿ]+){1,3}$/.test(nomLu) ? nomLu : null;
  const bloc = rangs.slice(i + 2, j).map(cellules);
  const telephone = unique(bloc.filter((c) => (c[0] === 'M' || c[0] === 'T') && /^\+?[0-9 .]{9,17}$/.test(c[1] ?? '')).map((c) => c[1]));
  const email = unique(bloc.filter((c) => c[0] === 'E' && /^[^\s@|]+@[^\s@|]+\.[a-z]{2,}$/i.test(c[1] ?? '')).map((c) => c[1]));
  return nom || telephone || email ? { nom, fonction: nom ? 'Conseiller commercial' : null, telephone, email } : null;
}

/** La clé `contact_fournisseur` seulement si le bloc a été trouvé (undefined : pas cherché, clé absente). */
const contactPose = (c) => (c === undefined ? {} : { contact_fournisseur: c });

/** Le montant écrit après un libellé de pied, le même partout où il est imprimé, ou null. */
function montantApres(rangs, re) {
  const v = unique(rangs.map((r) => re.exec(r)).filter(Boolean).map((m) => m[1].replace(/\s/g, '')));
  return v && /^\d+,\d{2}$/.test(v) ? nombre(v) : null;
}

/** Le document (ses pages de facture) → ce que `mettreEnForme` attend, ou null (mise en page, SIREN du vendeur, titre non reconnus, ou lecture qui ne tombe pas juste). */
function lireDocument(pages) {
  // Une page : de facture (« N° de facture | … » dans ses premières rangées), de conditions générales (passée), vide (passée) ; toute autre page : on ne lit pas.
  const facture = [];
  for (const page of pages) {
    const p = page.map((r) => String(r ?? '').trim()).filter(Boolean);
    if (!p.length) continue;
    if (RE_PAGE_CGV.test(p[0])) continue;
    if (!p.slice(0, 4).some((r) => RE_PAGE_FACTURE.test(r))) return null;
    facture.push(p);
  }
  if (!facture.length) return null;
  const rangs = facture.flat();
  // Le vendeur : la rangée « Siret <SIREN> <5 chiffres> … - N° TVA FR <clé> <SIREN> » (ses mentions, sur la dernière page de la facture).
  const sp = SIREN.replace(/(\d{3})(\d{3})(\d{3})/, '$1 ?$2 ?$3');
  const reSiret = new RegExp(`^Siret (${sp}) ?(\\d{5})\\b.* - N° TVA (FR ?\\d{2}) ?(${sp})$`);
  const iSiret = rangs.findIndex((r) => reSiret.test(sansBarres(r)));
  if (iSiret < 0 || rangs.filter((r) => reSiret.test(sansBarres(r))).length !== 1) return null;
  const ms = reSiret.exec(sansBarres(rangs[iSiret]));
  const siret = `${SIREN}${ms[2]}`;
  const tvaVendeur = `${ms[3].replace(/\s/g, '')}${SIREN}`;
  // Le titre : « FACTURE » ; un avoir n'a jamais été vu : pas de supposition.
  if (rangs[0] !== 'FACTURE' || rangs.some((r) => /^AVOIR\b/i.test(r))) return null;
  const numero = unique(rangs.map((r) => RE_PAGE_FACTURE.exec(r)?.[1]).filter(Boolean));
  if (!numero) return null;
  // La date : « Date de la facture | jj.mm.aaaa », ou le libellé seul avec la date en tête de la rangée juste au-dessus.
  const dates = [];
  rangs.forEach((r, i) => {
    const m = /^Date de la facture \| (\d{2})\.(\d{2})\.(\d{4})$/.exec(r);
    if (m) dates.push(iso(m[3], m[2], m[1]));
    else if (r === 'Date de la facture') { const a = /^(\d{2})\.(\d{2})\.(\d{4})(?: \||$)/.exec(rangs[i - 1] ?? ''); dates.push(a ? iso(a[3], a[2], a[1]) : null); }
  });
  const date = dates.length && !dates.includes(null) ? unique(dates) : null;
  if (!date) return null;
  // Le client : son SIRET et son n° de TVA, imprimés en tête (jamais ceux du vendeur).
  const tvaClient = unique(rangs.map((r) => /^TVA intracommunautaire : (FR[0-9A-Z]{2}\d{9})$/.exec(r)?.[1]).filter(Boolean));
  const siretClient = unique(rangs.map((r) => /^Nr SIRET \| (\d{14})(?: \||$)/.exec(r)?.[1]).filter(Boolean));
  if (siretClient && siretClient.startsWith(SIREN)) return null;
  // Le pied : un taux par code (« A8 | 100,00 | 20,00 | % | 20,00 »), le montant net des articles, le total des éco-contributions, le TTC.
  const codes = new Map();
  for (const r of rangs) {
    const m = /^([A-Z]\d) \| (\d{1,3}(?: \d{3})*,\d{2}) \| (\d{1,2},\d{2}) \| % \| (\d{1,3}(?: \d{3})*,\d{2})$/.exec(r);
    if (!m) continue;
    if (codes.has(m[1])) return null;
    codes.set(m[1], { base: nombre(m[2]), taux: nombre(m[3]), tva: nombre(m[4]) });
  }
  if (!codes.size) return null;
  const net = montantApres(rangs, /\| Montant net \| (\d{1,3}(?: \d{3})*,\d{2})$/);
  const ecoPied = montantApres(rangs, /^(?:.* \| )?ECO-Contribution \(REP-PMCB\) HT \| (\d{1,3}(?: \d{3})*,\d{2})$/) ?? 0;
  const ttc = montantApres(rangs, /\| Montant TTC en EUR \| (\d{1,3}(?: \d{3})*,\d{2})$/);
  // Le forfait de port imprimé au pied (« PPE »), 0 s'il n'est pas imprimé.
  const ppe = montantApres(rangs, /^(?:.* \| )?PPE \| (\d{1,3}(?: \d{3})*,\d{2})$/) ?? 0;
  if (net === null || ttc === null) return null;

  const lignes = [];
  const bons = [];
  const imprimes = {};
  let bloc = null;   // la ligne en cours : { l, textes, code, eco, etat: 'designation' | 'apres', ecoAttendu: 0 | 1 | 2 }
  let enteteBon = false;   // la rangée d'avant est « Livraison/Date | … »
  let adresse = false;     // les rangées d'adresse sous un bon
  const fermer = () => {
    if (!bloc) return true;
    if (bloc.etat !== 'apres' || bloc.ecoAttendu) return false;
    const designation = bloc.textes.filter(Boolean).join(' ').slice(0, 500);
    if (!designation) return false;
    const multi = codes.size > 1;
    const code = bloc.code ?? (multi ? null : [...codes.keys()][0]);
    if (!code || !codes.has(code)) return false;
    const taux = codes.get(code).taux;
    const { l } = bloc;
    const port = RE_PORT.test(designation);
    const frais = l.offerte || port;
    lignes.push({ reference: l.reference, designation, quantite: l.quantite, unite: null, prix_unitaire_ht: l.prix, total_ht: l.total, taux_tva: taux, ...(frais ? { frais: true } : {}), _code: code, _sorte: port ? 'port' : 'article' });
    // Livraison (port) et ligne offerte : « hors articles » (le moteur leur retire quantité et prix) ; la quantité et le prix imprimés sont gardés à part, par position, pour l'écran.
    if (frais) (imprimes.frais_imprimes ??= {})[lignes.length] = { quantite: l.quantite, prix_unitaire_ht: l.prix };
    // Prix imprimé pour plus d'une pièce (« UP ») : le prix rangé est celui d'UNE pièce, la mention imprimée reste à côté.
    if (!frais && l.up !== 1) (imprimes.mentions_imprimees ??= {})[lignes.length] = `${l.prixImprime} € les ${l.up}`;
    if (bloc.eco !== null) lignes.push({ reference: null, designation: ECO, total_ht: bloc.eco, taux_tva: taux, frais: true, _code: code, _sorte: 'eco' });
    if (bons.length) bons.at(-1).derniere_ligne = lignes.length;
    bloc = null;
    return true;
  };

  for (const p of facture) {
    const debut = p.findIndex((r) => RE_ENTETE_TABLEAU.test(r));
    if (debut < 0) {
      // Une page sans tableau ne porte aucune rangée de ligne.
      if (p.some((r) => ligneDesChiffres(cellules(r)))) return null;
      continue;
    }
    const fin = p.findIndex((r, i) => i > debut && RE_FIN_TABLEAU.test(r));
    if (fin < 0) return null;
    const zone = p.slice(debut + 1, fin);
    if (RE_VOTRE_POS.test(zone[0] ?? '')) zone.shift();
    adresse = false;   // les rangées d'adresse d'un bon ne passent jamais d'une page à l'autre
    for (const rang of zone) {
      const c = cellules(rang);
      if (enteteBon) {
        enteteBon = false;
        const b = bonDeLaRangee(rang);
        if (!b) return null;
        bons.push({ type: 'BL', numero: b.numero, date: iso(b.annee, b.mois, b.jour), commande: null, chantier: null, premiere_ligne: lignes.length + 1, derniere_ligne: lignes.length });
        adresse = true;
        continue;
      }
      if (RE_LIVRAISON.test(rang)) { if (!fermer()) return null; enteteBon = true; adresse = false; continue; }
      if (bonDeLaRangee(rang)) return null;   // un bon sans « Livraison/Date » au-dessus : forme jamais vue
      const l = ligneDesChiffres(c);
      if (l) {
        if (!fermer() || !bons.length) return null;
        adresse = false;
        bloc = { l, textes: [], code: null, eco: null, etat: 'designation', ecoAttendu: 0, premiere: true };
        continue;
      }
      // Une rangée avec un nombre décimal qui n'est pas une ligne : seulement les morceaux de l'éco-contribution, sinon on ne lit pas.
      if (adresse) { if (c.some((v) => RE_UN_NOMBRE.test(v))) return null; continue; }
      if (!bloc) return null;
      // L'éco-contribution, en trois morceaux qui se suivent : « … | ECO-Contribution », « … | 0,00 | 1 | 0,00 », « (REP-PMCB)*** ».
      let reste = c;
      if (bloc.ecoAttendu === 2) {
        if (!(c.length === 1 && RE_ECO_FIN.test(c[0]))) return null;
        bloc.ecoAttendu = 0;
        continue;
      }
      if (bloc.ecoAttendu === 1) {
        const n = reste.slice(-3);
        if (n.length !== 3 || !RE_MONTANT.test(n[0]) || !/^\d{1,4}$/.test(n[1]) || !RE_MONTANT.test(n[2])) return null;
        bloc.eco = nombre(n[2]);
        bloc.ecoAttendu = 2;
        reste = reste.slice(0, -3);
        if (!reste.length) continue;
      } else if (reste.length && RE_ECO_MOT.test(reste.at(-1))) {
        if (bloc.eco !== null || bloc.etat !== 'designation') return null;
        bloc.ecoAttendu = 1;
        reste = reste.slice(0, -1);
        if (!reste.length) continue;
      }
      const texte = reste.join(' | ');
      if (bloc.etat === 'apres') {
        // Après l'origine, seulement les mentions d'information vues sur ses factures ; toute autre rangée : on ne lit pas (jamais recollée).
        if (RE_INFO_APRES.test(texte)) continue;
        return null;
      }
      if (RE_ORIGINE.test(texte)) { bloc.etat = 'apres'; continue; }
      // Au plus 4 rangées de désignation (3 au plus vues sur ses factures) : au-delà, une rangée inconnue serait recollée.
      if (bloc.textes.length >= MAX_DESIGNATION) return null;
      const d = texteDeDesignation(reste, codes, bloc.premiere, bloc.textes.length);
      if (!d) return null;
      if (d.code) bloc.code = d.code;
      bloc.premiere = false;
      bloc.textes.push(d.texte);
    }
    if (enteteBon || !fermer()) return null;
  }
  if (!lignes.length) return null;
  // Juste au centime, sinon abstention : articles = montant net ; éco-contributions = total d'éco du pied ; port = « PPE » du pied ; chaque code : ses lignes = sa base ; HT + TVA = TTC.
  const somme = (f) => lignes.filter(f).reduce((t, l) => t + cts(l.total_ht), 0);
  if (somme((l) => l._sorte === 'article') !== cts(net) || somme((l) => l._sorte === 'eco') !== cts(ecoPied) || somme((l) => l._sorte === 'port') !== cts(ppe)) return null;
  for (const [code, v] of codes) if (somme((l) => l._code === code) !== cts(v.base)) return null;
  const ht = [...codes.values()].reduce((t, v) => t + cts(v.base), 0) / 100;
  const tva = [...codes.values()].reduce((t, v) => t + cts(v.tva), 0) / 100;
  if (cts(ht) + cts(tva) !== cts(ttc)) return null;
  const echeance = unique(rangs.map((r) => /^Sans (?:déduction|esc\.) jusqu'au (\d{2})\.(\d{2})\.(\d{4})$/.exec(r)).filter(Boolean).map((m) => iso(m[3], m[2], m[1])));
  // Les mentions du vendeur : son siège (la rangée juste au-dessus de son SIRET, avec un code postal) et son IBAN (rangée « FR.. …. » sous « Relations bancaires »), jamais deviné ailleurs.
  const siege = /\b\d{5} [A-Z][A-Z' -]+$/.test(rangs[iSiret - 1] ?? '') && !rangs[iSiret - 1].includes('|') ? rangs[iSiret - 1] : null;
  const iRelations = rangs.findIndex((r, i) => i > iSiret && /^Relations bancaires\b/.test(r));
  const iban = iRelations < 0 ? null : unique(rangs.slice(iRelations + 1, iRelations + 4).filter((r) => /^FR\d{2}(?: [0-9A-Z]{4}){5} [0-9A-Z]{3}$/.test(r)));
  return {
    numero, avoir: false, bons, nonComprises: 0, avertissements: [], imprimes,
    lu: {
      fournisseur: NOM, adresse_fournisseur: siege, siret, siren: SIREN, fournisseur_tva: tvaVendeur, numero,
      date, echeance, iban,
      total_ht: ht, total_tva: tva, total_ttc: ttc,
      // Le client : seulement son SIRET et son n° de TVA, imprimés en tête (son nom et son adresse sont mêlés aux contacts : rien n'est deviné).
      destinataire: { nom: null, adresse: null, siret: siretClient, siren: null, tva: tvaClient },
      ...contactPose(contactDuVendeur(rangs)),
      lignes: lignes.map(({ _code, _sorte, ...l }) => l),
    },
  };
}

/** Les pages d'un PDF → { documents, releve, pagesInconnues }. Un seul document par PDF ; aucun si la mise en page n'est pas reconnue (la lecture de tout le monde prend alors le relais). */
function lire(pages) {
  const doc = Array.isArray(pages) && pages.length ? lireDocument(pages) : null;
  return { documents: doc ? [doc] : [], releve: false, pagesInconnues: [] };
}

/**
 * Point d'entrée « règles de repères du fournisseur » (reperes.js, cadres jaunes des bons) : la rangée « 0000000000/ jj.mm.aaaa | … » ouvre un bon.
 * Rend { type, numero, jour, mois, commande, chantier }, ou null pour toute autre rangée (une ligne commence aussi par des chiffres, mais jamais par « chiffres/ date »).
 */
function rangeeDeBon(texteRangee) {
  const b = bonDeLaRangee(texteRangee);
  return b ? { type: 'BL', numero: b.numero, jour: b.jour, mois: b.mois, commande: null, chantier: null } : null;
}

const REF = 'PR F4';
const DEPUIS = '2026-12-22';
export default Object.freeze({
  id: 'wurth',
  nom: NOM,
  sirens: Object.freeze([SIREN]),
  motsNom: Object.freeze([]),   // jamais par le nom
  entetes: Object.freeze([]),   // jamais par une mention de texte : le SIREN seul (champ lu, ou écrit comme numéro isolé)
  lire,
  rangeeDeBon,   // cadres jaunes des bons (reperes.js)
  // A18 (décision du propriétaire du 22/12/2026, migration 150) : propre à ce fournisseur. Quand la relecture par le code corrige une référence mal lue (position, boîtage ou
  // quantité collés à la référence), le regroupement en article interne de l'ancien article suit vers le nouveau, SEULEMENT si l'ancien n'a plus aucune ligne et si sa référence
  // fausse contenait la référence imprimée ; sinon rien ne bouge. Lu par relecture-facture.js ; la base juge chaque cas (regroupement_suit_reference).
  regroupementSuitReferenceCorrigee: true,
  consigne: [
    'Consigne propre à ce fournisseur (Würth) :',
    '- Le SIRET et le n° de TVA imprimés en tête (« Nr SIRET », « TVA intracommunautaire ») sont ceux du CLIENT ; ceux du vendeur sont dans ses mentions, en pied de la dernière page.',
    '- La référence d\'une ligne est la 2e cellule de sa rangée de chiffres, seule : jamais collée à la position ni à la cellule suivante.',
    '- La quantité est la colonne « Quantité » ; le prix est donné pour « UP » pièces (1 ou 100) : le prix unitaire est le prix imprimé divisé par UP.',
    '- La désignation est imprimée sous la rangée des chiffres ; l\'origine et le n° de tarif douanier n\'en font pas partie.',
    '- Chaque « ECO-Contribution (REP-PMCB) » est une ligne à part, avec son montant ; la base de TVA comprend les éco-contributions.',
    '- Chaque rangée « <numéro>/ jj.mm.aaaa » sous « Livraison/Date » ouvre un bon de livraison.',
  ].join('\n'),
  // Ce que fait ce fichier, dit simplement (lecture seule, Réglages › Lecture IA › « Règles de lecture ») : même cadre que simc.js. AUCUNE logique ne s'en sert.
  regles: Object.freeze([
    { code: 'reconnaissance', nom: 'Reconnaissance', quoi: 'Reconnu seulement par son SIREN (lu, ou écrit comme un numéro isolé), jamais par son nom ; le SIRET du client imprimé en tête ne déclenche rien.', depuis: DEPUIS, ref: REF },
    { code: 'lecture_par_code', nom: 'Lecture par le code', quoi: 'Lues par le code, sans IA ; une rangée d\'une forme jamais vue ou des montants qui ne tombent pas juste : lecture commune.', depuis: DEPUIS, ref: REF },
    { code: 'nom_fixe', nom: 'Nom du fournisseur', quoi: 'Le fournisseur est toujours écrit de la même façon, avec son SIREN et son n° de TVA lus dans ses mentions ; ceux de l\'en-tête sont ceux du client.', depuis: DEPUIS, ref: REF },
    { code: 'colonnes', nom: 'Colonnes d\'une ligne', quoi: 'Rangée des chiffres : 8 cellules lues depuis la fin (montant, UP, prix, quantité, boîtage) ; la référence est la 2e ; le code de 3 chiffres n\'est pas rangé.', depuis: DEPUIS, ref: REF },
    { code: 'prix_pour_100', nom: 'Prix imprimé pour 100', quoi: 'Un prix imprimé pour 100 pièces (UP) est rangé à la pièce, la quantité ne change pas, la mention « … € les 100 » est gardée ; une autre UP : lecture commune.', depuis: DEPUIS, ref: REF },
    { code: 'designation_dessous', nom: 'Désignation sous les chiffres', quoi: 'Le texte des rangées du dessous (4 au plus), sans positions, poids, origine ni tarif douanier ; une rangée de texte en plus y serait recollée.', depuis: DEPUIS, ref: REF },
    { code: 'eco_contribution', nom: 'Éco-contribution', quoi: 'L\'éco-contribution imprimée en morceaux sous un article est une ligne à part, avec son montant ; leur somme doit faire le total d\'éco du pied.', depuis: DEPUIS, ref: REF },
    { code: 'port_offert', nom: 'Port et lignes offertes', quoi: 'Le port (égal au « PPE » du pied) et une ligne offerte à 0,00 ne sont pas des articles ; leur quantité et leur prix imprimés restent visibles.', depuis: DEPUIS, ref: REF },
    { code: 'taux_par_code', nom: 'Taux de TVA', quoi: 'Le taux vient du code TVA du pied ; avec plusieurs codes, chaque ligne doit imprimer le sien ; un code inconnu : pas de lecture par le code.', depuis: DEPUIS, ref: REF },
    { code: 'bons', nom: 'Bons de livraison', quoi: 'Chaque rangée « <numéro>/ jj.mm.aaaa » sous « Livraison/Date » ouvre un bon ; les lignes du dessous lui appartiennent.', depuis: DEPUIS, ref: REF },
    { code: 'cadres_bons', nom: 'Cadres jaunes des bons', quoi: 'Le bon est surligné sur sa rangée « <numéro>/ jj.mm.aaaa » ; les lignes gardent le cadre de leur rangée de chiffres.', depuis: DEPUIS, ref: REF },
    { code: 'contact_vendeur', nom: 'Contact du vendeur', quoi: 'Le conseiller commercial imprimé en tête (nom, « M » ou « T », « E ») est lu comme le contact du fournisseur ; le nom et l\'adresse du client ne sont pas lus.', depuis: DEPUIS, ref: REF },
    { code: 'echeance', nom: 'Échéance', quoi: 'L\'échéance est la date de « Sans déduction jusqu\'au » ou de « Sans esc. jusqu\'au ».', depuis: DEPUIS, ref: REF },
    { code: 'conditions', nom: 'Conditions générales', quoi: 'Une page de conditions générales de vente n\'est ni une facture ni une page inconnue.', depuis: DEPUIS, ref: REF },
    { code: 'regroupement_suit', nom: 'Référence corrigée par une relecture', quoi: 'Référence corrigée par une relecture : le regroupement de l\'ancien article suit, seulement s\'il n\'a plus aucune ligne et contenait la référence imprimée.', depuis: '2026-12-22', ref: 'A18' },
    { code: 'consigne_ia', nom: 'Consigne à l\'IA', quoi: 'Quand l\'IA lit ses factures, elle reçoit une consigne propre : SIRET du client en tête, référence seule, prix pour UP pièces, éco-contributions, bons.', depuis: DEPUIS, ref: REF },
  ].map(Object.freeze)),
});
