// C3 (22/12/2026) : RELIRE PAR LE CODE les factures d'UN fournisseur qui a sa règle de lecture, PUIS refaire leurs cadres jaunes (niveau « ajouter »), UN LOT de 10 factures au plus
// à la fois, lancé par UNE commande de la personne responsable (outils/base/lot-fournisseur.sh → outils/base/lot-fournisseur.mjs). Gratuit : aucun appel à une IA.
// Cause en une phrase : le jugement « recul » du script privé comparait des valeurs au lieu du contenu (il refusait des relectures meilleures) et le script ne refaisait pas les cadres
// des factures déjà bien lues.
// Ce fichier est la LOGIQUE, testée (tests/lecture-factures-lot-fournisseur.test.js) : découpe en lots, jugement « recul » par contenu, enchaînement relire → cadres, arrêts, totaux,
// rapport. Le travail d'UNE facture est injecté (`relire` = relireParCode de relecture-facture.js, `refaire` = refaireCadresFacture de factures-reperes-refaire.js) : ce fichier
// n'importe ni la lecture du PDF, ni le client d'une IA, ni un secret, ni la base.
// Ce qui sort (terminal, rapport) : identifiants, mots d'état, nombres. Jamais un numéro de facture, un nom, un libellé ni un montant.
// Réservé à la maison qui a une base (RESERVEES_JEROME, .github/A-FAIRE.md) : absent de functions-plateforme/ (aucun service, aucune route : un lanceur sans écran).
import { ErreurPorte } from './porte-requetes.js';
import { MOTIF_ECO } from './lecture-factures/eco-contribution.js';
import { faitLeHT } from './relecture-facture.js';

/** Un lot = 10 factures au plus d'UN fournisseur (décision du propriétaire du 22/12 : « un clic par lot de 10 factures »). */
export const TAILLE_LOT = 10;
/** Le seul niveau d'écriture des cadres dans un lot : on POSE les cadres manquants, aucun cadre existant ne bouge (« déplacer » et « tout » restent hors du lot). */
export const NIVEAU_CADRES_LOT = 'ajouter';
/** Les étapes d'un lot, dans l'ordre (le numéro est celui de la dernière ligne « LOT_ARRET étape x »). */
export const ETAPES_LOT = Object.freeze({ arguments: 1, releve_avant: 2, relire: 3, cadres: 4, releve_apres: 5 });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const RE_ECO = new RegExp(MOTIF_ECO, 'i');
const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const centimes = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 100));
const vide = (v) => v === null || v === undefined || (typeof v === 'string' && !v.trim());
const texte = (v) => String(v ?? '').trim().toUpperCase().replace(/\s+/g, ' ');

/** Découpe une liste d'identifiants (déjà dans l'ordre du lot) en lots de `taille` au plus. Rend [[ids du lot 1], [ids du lot 2], …]. */
export function decouperEnLots(ids, taille = TAILLE_LOT) {
  const t = Math.min(Math.max(1, Math.trunc(Number(taille)) || TAILLE_LOT), TAILLE_LOT);
  const liste = [...new Set((Array.isArray(ids) ? ids : []).map((x) => String(x).toLowerCase()))];
  const lots = [];
  for (let i = 0; i < liste.length; i += t) lots.push(liste.slice(i, i + t));
  return lots;
}

/** Le lot numéro `numero` (1, 2, …) d'une liste : { ids, numero, total } ou { erreur } (mot court : `numero_invalide`, `vide`, `lot_absent`). */
export function lotNumero(ids, numero, taille = TAILLE_LOT) {
  if (!Number.isInteger(numero) || numero < 1) return { erreur: 'numero_invalide' };
  const lots = decouperEnLots(ids, taille);
  if (!lots.length) return { erreur: 'vide' };
  if (numero > lots.length) return { erreur: 'lot_absent', total: lots.length };
  return { ids: lots[numero - 1], numero, total: lots.length };
}

// ------------------------------------------------------------------ les requêtes du lanceur (lecture seule)
/** Les factures d'UN fournisseur ($1, uuid) ou des fournisseurs qui portent les SIREN d'une règle ($1 null, $2 text[]) ; `rattachee` faux = sans fiche fournisseur (jamais prise). Voie routine. */
export const SQL_FACTURES_DU_LOT = 'select i.id, (i.fournisseur_id is not null) as rattachee from public.factures_identite i '
  + 'where ($1::uuid is not null and i.fournisseur_id = $1::uuid) or ($1::uuid is null and i.fournisseur_siren = any($2::text[])) order by i.cree_le, i.id';
/** Le relevé HORS LOT ($1 = les identifiants du lot), voie de la lecture des factures (rôle qui lit ces tables) : comptes et empreintes ; il doit être le même avant et après. */
export const SQL_HORS_LOT = 'select '
  + '(select count(*) from public.factures_identite i where not (i.id = any($1::uuid[])))::int as factures, '
  + '(select count(*) from public.factures_scans s where s.facture_id is null or not (s.facture_id = any($1::uuid[])))::int as scans, '
  + '(select count(*) from public.factures_decisions d)::int as decisions, '
  + '(select count(*) from public.lignes_facture_lues l where not (l.facture_id = any($1::uuid[])))::int as lignes, '
  + '(select md5(coalesce(string_agg(l.id::text || \':\' || coalesce(l.archive_le::text, \'\'), \',\' order by l.id), \'\')) from public.lignes_facture_lues l where not (l.facture_id = any($1::uuid[]))) as empreinte_lignes, '
  + '(select count(*) from public.factures_reperes r where r.archive_le is null and not (r.facture_id = any($1::uuid[])))::int as cadres';
/** Les écarts des carnets des hausses (doivent rester à zéro, ou au moins identiques avant et après). Voie routine (porte). */
export const SQL_ECARTS_CARNETS = 'select count(*)::int as ecarts_carnets from public.v_carnets_hausses_ecarts';

/** Une ligne de facture est-elle une éco-contribution ? (même motif que le repérage : une éco-contribution n'a JAMAIS de cadre de ligne, décision du 20/12). */
export const estEcoContribution = (ligne) => typeof ligne?.designation === 'string' && RE_ECO.test(ligne.designation);

/** Les lignes qui DOIVENT avoir un cadre (hors éco-contributions, hors lignes ajoutées à la main) et celles, parmi elles, qui n'en ont pas. `cadres` : les positions encadrées. */
export function manquesDeCadres({ lignes = [], positionsEncadrees = [] } = {}) {
  const encadrees = new Set(positionsEncadrees.map(Number));
  const aEncadrer = lignes.filter((l) => !l?.ajoutee_a_la_main && !estEcoContribution(l));
  return { a_encadrer: aEncadrer.length, sans_cadre: aEncadrer.filter((l) => !encadrees.has(Number(l.position))).length };
}

// ------------------------------------------------------------------ le jugement « recul », PAR CONTENU (critère C3-6)
const CHAMPS_LIGNE = Object.freeze(['reference_fournisseur', 'designation', 'quantite', 'unite', 'prix_unitaire_ht', 'montant_ht', 'taux_tva']);
/** Une ligne est-elle juste en elle-même : quantité × prix (remise déduite) = montant, au centime près ? (Une ligne sans ces trois nombres ne se juge pas.) */
export function ligneJuste(l) {
  const q = Number(l?.quantite); const p = Number(l?.prix_unitaire_ht); const m = centimes(l?.montant_ht);
  if (vide(l?.quantite) || vide(l?.prix_unitaire_ht) || m === null || !Number.isFinite(q) || !Number.isFinite(p)) return null;
  const r = vide(l?.remise_pct) ? 0 : Number(l.remise_pct);
  return Math.abs(Math.round(q * p * (1 - r / 100) * 100) - m) <= 1;
}
/** Les champs NOMBRES : vidés, c'est toujours un recul (un nombre « retrouvé » dans un texte ne se range plus nulle part ; relecture Fable du 22/12 : « 2 » vidé et « 25 KG »). */
const CHAMPS_NOMBRES = Object.freeze(['quantite', 'prix_unitaire_ht', 'montant_ht', 'taux_tva']);
const echapper = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Un champ TEXTE vidé se retrouve-t-il, en mot entier (3 caractères au moins), dans une AUTRE colonne texte de la nouvelle ligne (ex. : la référence passée dans la désignation) ? */
function valeurAilleurs(valeur, ligne, champ) {
  const v = texte(valeur);
  if (v.length < 3) return false;
  const mot = new RegExp(`(^|[^0-9A-ZÀ-Ÿ])${echapper(v)}($|[^0-9A-ZÀ-Ÿ])`);
  return ['reference_fournisseur', 'designation', 'unite'].filter((c) => c !== champ).some((c) => mot.test(texte(ligne?.[c])));
}
/**
 * La RÉFÉRENCE vidée était-elle le numéro du bon de livraison de cette ligne (C3e) ? Vrai si le bon de la NOUVELLE lecture qui couvre la ligne (premiere_ligne ≤ position ≤ derniere_ligne)
 * porte un numéro de 4 caractères au moins, ÉGAL à la référence (égalité stricte : une référence qui contient autre chose que le numéro perdrait ce reste).
 * Même chose pour le numéro de contrat du bloc (`contrat` : intérim, décision du propriétaire du 22/12/2026 : le contrat va dans le bloc, plus dans la référence d'une ligne), imprimé et parfois
 * rangé avec son étiquette « Ctr: ».
 * Dans le doute, faux : aucun bon ou plusieurs bons sur la ligne, bon sans numéro ou sans bornes.
 */
function referenceDevenueBon(valeur, ligneApres, bons) {
  const entier = (v) => (vide(v) || !Number.isInteger(Number(v)) ? null : Number(v));
  const position = entier(ligneApres?.position);
  if (position === null || !Array.isArray(bons)) return false;
  const couvrants = bons.filter((b) => {
    const de = entier(b?.premiere_ligne); const a = entier(b?.derniere_ligne);
    return de !== null && a !== null && de <= position && position <= a;
  });
  if (couvrants.length !== 1) return false;
  const numero = texte(couvrants[0].numero); const contrat = texte(couvrants[0].contrat); const reference = texte(valeur);
  return (numero.length >= 4 && numero === reference) || (contrat.length >= 4 && contrat === reference.replace(/^CTR ?: ?/, ''));
}
/** Associe chaque ligne d'avant à une ligne d'après par CONTENU : d'abord le même montant (au centime) à la même position, puis le même montant ailleurs ; sinon, pas de paire. */
function paires(avant, apres) {
  const libres = apres.map((l, i) => ({ l, i }));
  const prendre = (pred) => { const k = libres.findIndex(pred); return k < 0 ? null : libres.splice(k, 1)[0].l; };
  return avant.map((a) => {
    const m = centimes(a.montant_ht);
    const b = prendre(({ l }) => centimes(l.montant_ht) === m && Number(l.position) === Number(a.position)) ?? prendre(({ l }) => centimes(l.montant_ht) === m);
    return { a, b };
  });
}

/**
 * LE JUGEMENT « recul » d'une relecture, par contenu (C3-6). `avant` / `apres` : { entete: { montant_ht, type_document }, lignes: [...], bons: [...] } (la fiche d'enquête PRÉVUE de relireParCode).
 * Recul (raisons, mots courts) :
 *  - `somme_differente_du_total` : la somme SIGNÉE des lignes d'après ne fait pas le total HT (même contrôle que la relecture : faitLeHT, une ligne négative compte, tolérance d'un centime
 *    par ligne plus un) ; `total_absent` : des lignes sans total HT pour les juger ; `lignes_perdues` : des lignes avant, aucune après ;
 *  - `avoir_devenu_facture` : un avoir relu deviendrait une facture (C3-12 ; l'inverse, une facture lue en avoir, est un changement de type que la relecture sait faire) ;
 *  - `ligne_juste_devenue_fausse` : une ligne juste (quantité × prix = montant) a pour paire une ligne fausse dont la quantité, le prix ou le montant a changé ;
 *  - `champ_rempli_devenu_vide` : un NOMBRE rempli devient vide (toujours), ou un texte rempli devient vide sans se retrouver, en mot entier, dans une autre colonne texte ;
 *  - `ligne_touchee_changee` : une ligne corrigée ou ajoutée par une personne ne se retrouve pas à l'identique (garde-fou en plus de la base : l'humain a le dernier mot).
 * Ne sont PAS des reculs : une référence corrigée, un nombre de lignes différent dont la somme fait le total, une valeur passée d'une colonne à l'autre,
 * une référence vidée qui était exactement le numéro du bon de livraison de sa ligne (`apres.bons`, la nouvelle lecture ; C3e, voir referenceDevenueBon).
 * Rend { recul: bool, raisons: [mots, sans doublon] }.
 */
export function jugerRecul({ avant, apres } = {}) {
  const raisons = new Set();
  const la = Array.isArray(avant?.lignes) ? avant.lignes : [];
  const lb = Array.isArray(apres?.lignes) ? apres.lignes : [];
  const typeAvant = avant?.entete?.type_document ?? null; const typeApres = apres?.entete?.type_document ?? typeAvant;
  if (typeAvant === 'avoir' && typeApres !== 'avoir') raisons.add('avoir_devenu_facture');
  const ht = centimes(apres?.entete?.montant_ht ?? avant?.entete?.montant_ht);
  if (la.length && !lb.length) raisons.add('lignes_perdues');
  if (lb.length && ht === null) raisons.add('total_absent');
  // Les montants d'un avoir sont rangés sans signe : son total est comparé sans signe.
  if (ht !== null && lb.length && faitLeHT(lb, typeApres === 'avoir' ? Math.abs(ht) / 100 : ht / 100, typeApres) === false) raisons.add('somme_differente_du_total');
  for (const { a, b } of paires(la, lb)) {
    const touchee = a.ajoutee_a_la_main === true || (Array.isArray(a.champs_corriges) && a.champs_corriges.length > 0);
    if (touchee) {
      const pareille = b && CHAMPS_LIGNE.every((c) => texte(a[c]) === texte(b[c]) || (centimes(a[c]) !== null && centimes(a[c]) === centimes(b[c])));
      if (!pareille) raisons.add('ligne_touchee_changee');
      continue;
    }
    if (!b) continue;   // pas de paire par le montant : la somme, plus haut, dit si le contenu est perdu
    // Quantité, prix et montant INCHANGÉS : pas de recul par le calcul (une remise relevée en plus, sur un prix déjà net, ne change aucune valeur rangée : elle reste « à regarder »
    // dans la règle du fournisseur, jamais tranchée ici).
    const memesNombres = ['quantite', 'prix_unitaire_ht', 'montant_ht'].every((c) => centimes(a[c]) === centimes(b[c]));
    if (!memesNombres && ligneJuste(a) === true && ligneJuste(b) === false) raisons.add('ligne_juste_devenue_fausse');
    for (const c of CHAMPS_LIGNE) {
      if (c === 'reference_fournisseur' && !vide(b[c])) continue;   // une référence corrigée n'est pas un recul
      if (c === 'reference_fournisseur' && !vide(a[c]) && referenceDevenueBon(a[c], b, apres?.bons)) continue;   // elle est passée à sa vraie place : le bon (C3e)
      if (!vide(a[c]) && vide(b[c]) && (CHAMPS_NOMBRES.includes(c) || !valeurAilleurs(a[c], b, c))) raisons.add('champ_rempli_devenu_vide');
    }
  }
  return { recul: raisons.size > 0, raisons: [...raisons] };
}

// ------------------------------------------------------------------ l'enchaînement d'UN lot (critères C3-3, C3-4, C3-5, C3-7, C3-8, C3-9, C3-14)
/** Des totaux vides (mêmes clés pour l'essai, l'écriture et le rapport). */
export function totauxLotVides() {
  return { factures: 0, relues: 0, ecrites: 0, rien_a_relire: 0, de_cote: 0, refus: 0, reculs: 0, identiques: 0, gardees: 0, lignes_gardees: 0, regroupements_suivis: 0,
    cadres_ecrits: 0, cadres_rien_a_faire: 0, cadres_sans_pdf: 0, cadres_refuses: 0, gagnes: 0, identiques_cadres: 0, deplaces: 0, perdus: 0, appels_ia: 0 };
}

/** La ligne « relecture » d'une facture : mots et nombres seulement (jamais un contenu de facture). */
const relectureCourte = (r) => ({ resultat: r.resultat, raisons: [...(r.raisons ?? [])], signalements: [...(r.signalements ?? [])], ecrit: Boolean(r.ecrit),
  lignes: { avant: n(r.lignes?.avant), apres: n(r.lignes?.apres) }, lignes_gardees: Array.isArray(r.lignes_gardees) ? r.lignes_gardees.length : 0,
  ...(r.liens_a_refaire ? { liens_a_refaire: true, liens_erreur: /^[0-9A-Z]{5}$/.test(String(r.liens_erreur ?? '')) ? r.liens_erreur : 'echec' } : {}) });
/** La ligne « cadres » d'une facture : le mot de refaireCadresFacture et ses nombres. */
const cadresCourts = (c) => ({ lecture: String(c?.lecture ?? '-'), ...(c?.raison ? { raison: String(c.raison) } : {}), gagnes: n(c?.gagnes), identiques: n(c?.identiques),
  deplaces: n(c?.deplaces_meme_rangee) + n(c?.deplaces_autre_rangee), perdus: n(c?.perdus), notes: n(c?.notes) });

/** Une raison d'arrêt, en mots simples pour la dernière ligne (aucune donnée de facture). */
const arretLot = (sortie, etape, raison) => Object.assign(sortie, { arret: 'arret', etape: ETAPES_LOT[etape], raison });

/**
 * UN LOT. Dans cet ordre, rien ne saute :
 *  1. relevé « avant » hors lot (`releverHorsLot`, s'il est donné) ;
 *  2. RELIRE par le code chaque facture, une après l'autre (`relire(factureId, { essai })` → bilan de relireParCode ; en essai, avec la fiche PRÉVUE) ;
 *     - un refus attendu (ErreurPorte) est une LIGNE du résultat (« de côté »), jamais une erreur ;
 *     - toute autre erreur ARRÊTE le lot (étape 3) ; les liens ou les carnets des hausses pas refaits (`liens_a_refaire`) aussi, avec la marque « carnets à refaire » (C3-9) ;
 *     - un appel à une IA constaté (`appelsIa()` > 0) ARRÊTE le lot (C3-3) ;
 *     - en ÉCRITURE, une facture n'est relue pour de bon que si l'essai l'avait dite PRÊTE (`pretes`) et que l'essai d'aujourd'hui dit toujours la même chose sans recul
 *       (sinon « essai_perime » ou « recul », de côté) ;
 *  3. REFAIRE LES CADRES de chaque facture du lot, niveau « ajouter » (`refaire(factureId, { niveau })`) : seuls les cadres manquants sont posés (C3-5) ; une ligne « sans PDF lisible »
 *     ou un refus est une ligne du résultat ; une exception ARRÊTE le lot (étape 4) ;
 *  4. relevé « après » hors lot : différent du relevé « avant » = ARRÊT (étape 5, C3-14).
 * `essai` (défaut) : `relire` et `refaire` sont appelés en essai, rien n'est écrit. Rend { essai, arret: 'fin' | 'vide' | 'arret', etape?, raison?, factures, totaux }.
 */
export async function enchainerLot({ ids, relire, refaire, essai = true, pretes = null, deCote = new Map(), exigerRegle = false, appelsIa = () => 0, releverHorsLot = null, journal = () => {} }) {
  if (!Array.isArray(ids) || !ids.every((x) => typeof x === 'string' && UUID.test(x)) || new Set(ids).size !== ids.length) throw new TypeError('enchainerLot : ids invalides');
  if (ids.length > TAILLE_LOT) throw new TypeError(`enchainerLot : ${TAILLE_LOT} factures au plus par lot`);
  if (!essai && !(pretes instanceof Map)) throw new TypeError('enchainerLot : l\'écriture exige le résultat de l\'essai (pretes)');
  const sortie = { essai, arret: 'fin', factures: [], totaux: totauxLotVides() };
  if (!ids.length) { sortie.arret = 'vide'; return sortie; }
  const t = sortie.totaux;
  const ia = () => { const k = n(appelsIa()); t.appels_ia = k; return k > 0; };

  // 1. Relevé avant, hors lot.
  let horsLotAvant = null;
  if (typeof releverHorsLot === 'function') {
    try { horsLotAvant = JSON.stringify(await releverHorsLot()); } catch { return arretLot(sortie, 'releve_avant', 'relevé hors lot impossible'); }
  }

  // 2. Relire par le code, une facture après l'autre.
  for (const factureId of ids) {
    const ligne = { factureId };
    sortie.factures.push(ligne);
    t.factures += 1;
    // Mise de côté par l'essai (recul, règle non reconnue) : ni relecture ni cadre, comptée « de côté ».
    if (!essai && deCote.has(factureId)) { ligne.de_cote = deCote.get(factureId); t.de_cote += 1; if (ligne.de_cote === 'recul') t.reculs += 1; journal(`${factureId} · de côté (essai) · ${ligne.de_cote}`); continue; }
    // Pas prête à l'essai (rien à relire : identique, gardée, refusée) : pas de relecture, mais ses cadres manquants se posent quand même (étape 3).
    if (!essai && !pretes.has(factureId)) { ligne.relecture_sautee = 'rien_a_relire'; t.rien_a_relire += 1; journal(`${factureId} · relecture · rien à relire (essai)`); continue; }
    let r;
    try {
      // En écriture : l'essai du jour d'abord (même calcul, rien d'écrit), jugé ; puis l'écriture seulement s'il redit la même chose.
      if (!essai) {
        const e = await relire(factureId, { essai: true });
        const j = jugement(e);
        const attendu = pretes.get(factureId);
        if (j.recul) { ligne.de_cote = 'recul'; ligne.reculs = j.raisons; t.de_cote += 1; t.reculs += 1; journal(`${factureId} · de côté · recul (${j.raisons.join(', ')})`); continue; }
        if (e.resultat !== attendu) { ligne.de_cote = 'essai_perime'; t.de_cote += 1; journal(`${factureId} · de côté · l'essai a changé depuis l'essai annoncé`); continue; }
        if (ia()) return arretLot(sortie, 'relire', 'un appel à une IA a été constaté (le lot doit être gratuit)');
      }
      r = await relire(factureId, { essai });
    } catch (e) {
      if (e instanceof ErreurPorte) { ligne.refus = String(e.code); t.refus += 1; t.de_cote += 1; journal(`${factureId} · refus · ${e.code}`); continue; }
      return arretLot(sortie, 'relire', 'erreur inattendue pendant la relecture');
    }
    if (ia()) return arretLot(sortie, 'relire', 'un appel à une IA a été constaté (le lot doit être gratuit)');
    ligne.relecture = relectureCourte(r);
    t.relues += 1;
    t.lignes_gardees += ligne.relecture.lignes_gardees;
    t.regroupements_suivis += n(r.liens?.regroupements_suivis);   // A18 (migration 150), s'il est installé
    if (r.resultat === 'identique') t.identiques += 1;
    if (r.resultat === 'gardee') t.gardees += 1;
    if (essai) {
      const j = jugement(r);
      ligne.prete = !j.recul && ['lignes_remplacees', 'type_change', 'completee'].some((m) => (r.mots ?? [r.resultat]).includes(m));
      if (j.recul) { ligne.reculs = j.raisons; ligne.de_cote = 'recul'; t.reculs += 1; t.de_cote += 1; }
      // Portée « un fournisseur » donné par son identifiant : sans règle de lecture reconnue aujourd'hui, ni relecture ni cadre (le code ne suppose rien).
      if (exigerRegle && !r.fiche_prevue?.apres?.regle_fournisseur) { ligne.prete = false; ligne.de_cote = ligne.de_cote ?? 'sans_regle'; if (ligne.de_cote === 'sans_regle') t.de_cote += 1; }
    } else if (r.ecrit) t.ecrites += 1;
    journal(`${factureId} · relecture · ${r.resultat}${r.raisons?.length ? ` (${r.raisons.join(', ')})` : ''}${ligne.reculs ? ` · recul (${ligne.reculs.join(', ')})` : ''}`);
    if (r.liens_a_refaire) return arretLot(sortie, 'relire', 'carnets à refaire : les liens ou les carnets des hausses n\'ont pas pu être refaits');
  }

  // 3. Refaire les cadres (niveau « ajouter » ; en essai : l'essai des cadres). Les factures refusées à la relecture passent aussi : leurs cadres manquants se posent quand même.
  for (const ligne of sortie.factures) {
    if (['recul', 'essai_perime', 'sans_regle'].includes(ligne.de_cote)) continue;   // la relecture n'a pas été faite : on n'encadre pas des lignes qu'elle remplacera
    let c;
    try { c = await refaire(ligne.factureId, { niveau: essai ? 'essai' : NIVEAU_CADRES_LOT }); } catch { return arretLot(sortie, 'cadres', 'erreur inattendue pendant les cadres'); }
    if (ia()) return arretLot(sortie, 'cadres', 'un appel à une IA a été constaté (le lot doit être gratuit)');
    ligne.cadres = cadresCourts(c);
    const mot = ligne.cadres.lecture;
    if (mot === 'rangee') t.cadres_ecrits += 1;
    else if (mot === 'rien_a_faire' || (mot === 'essai' && !c?.a_ecrire)) t.cadres_rien_a_faire += 1;
    else if (mot === 'pdf_sans_positions' || mot === 'sans_scan') t.cadres_sans_pdf += 1;
    else if (mot !== 'essai') t.cadres_refuses += 1;
    t.gagnes += ligne.cadres.gagnes; t.identiques_cadres += ligne.cadres.identiques; t.deplaces += ligne.cadres.deplaces; t.perdus += ligne.cadres.perdus;
    journal(`${ligne.factureId} · cadres · ${mot} · gagnés ${ligne.cadres.gagnes} · déplacés ${ligne.cadres.deplaces} (non touchés) · perdus ${ligne.cadres.perdus} (non touchés)`);
  }

  // 4. Relevé après, hors lot : rien d'autre ne doit avoir changé.
  if (horsLotAvant !== null) {
    let apres;
    try { apres = JSON.stringify(await releverHorsLot()); } catch { return arretLot(sortie, 'releve_apres', 'relevé hors lot impossible'); }
    if (apres !== horsLotAvant) return arretLot(sortie, 'releve_apres', 'des données hors du lot ont changé');
  }
  return sortie;
}

/** Le jugement d'un bilan d'essai : par la fiche PRÉVUE (relireParCode, essai détaillé). Sans fiche prévue (rien ne change), pas de recul. */
function jugement(r) {
  const f = r?.fiche_prevue;
  if (!f?.avant || !f?.apres) return { recul: false, raisons: [] };
  if (!['lignes_remplacees', 'type_change', 'completee'].some((m) => (r.mots ?? [r.resultat]).includes(m))) return { recul: false, raisons: [] };
  return jugerRecul({ avant: f.avant, apres: f.apres });
}

/** Les factures PRÊTES d'un rapport d'essai (JSON de texteRapportLot) : Map id → résultat de la relecture ; `deCote` : Map id → raison (recul, sans_regle). Rend { pretes, deCote, ids } ou { erreur }. */
export function lirePretes(texteRapport) {
  let o;
  try { o = JSON.parse(String(texteRapport ?? '')); } catch { return { erreur: 'Le rapport d\'essai est illisible : rien n\'a été écrit.' }; }
  if (!o || o.quoi !== 'lot fournisseur' || o.essai !== true || o.arret !== 'fin' || !Array.isArray(o.factures)) return { erreur: 'Ce fichier n\'est pas le rapport d\'un ESSAI de lot arrivé au bout : rien n\'a été écrit.' };
  const pretes = new Map();
  const deCote = new Map();
  for (const f of o.factures) {
    if (typeof f?.factureId !== 'string' || !UUID.test(f.factureId)) continue;
    if (f.prete === true) pretes.set(f.factureId, f.relecture?.resultat);
    else if (['recul', 'sans_regle'].includes(f.de_cote)) deCote.set(f.factureId, f.de_cote);
  }
  return { pretes, deCote, ids: o.factures.map((f) => f.factureId).filter((x) => typeof x === 'string' && UUID.test(x)) };
}

/**
 * Le rapport d'un lot (fichier HORS du dépôt) : JSON (identifiants, mots, nombres), les totaux, et `resume` : les lignes du terminal, dont la DERNIÈRE est `LOT_OK …` ou
 * `LOT_ARRET étape x : raison` (C3-10). Le rapport d'un essai sert à l'écriture (lirePretes).
 * `lot` : { regle, numero, total } (la clé de la règle est un mot du code, jamais un nom de fournisseur).
 */
export function texteRapportLot(sortie, { lot = {}, versionRegles = 'inconnue', commit = 'inconnu', le = new Date().toISOString() } = {}) {
  const json = { quoi: 'lot fournisseur', essai: sortie.essai === true, le, regle: motCourt(lot.regle), lot: n(lot.numero), lots: n(lot.total), version_regles: motCourt(versionRegles),
    code: motCourt(commit), arret: sortie.arret, ...(sortie.etape ? { etape: sortie.etape, raison: sortie.raison } : {}), factures: sortie.factures, totaux: sortie.totaux,
    resume: resumeLot(sortie, lot) };
  return `${JSON.stringify(json, null, 1)}\n`;
}
const motCourt = (v) => String(v ?? '').replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 40) || 'inconnu';

/** Le résumé en français simple (terminal) : ce qui a été écrit, ce qui est mis de côté et pourquoi, puis la DERNIÈRE ligne. Aucun numéro, aucun nom, aucun montant. */
export function resumeLot(sortie, lot = {}) {
  const t = sortie.totaux;
  const ou = `${motCourt(lot.regle)} lot ${n(lot.numero)}/${n(lot.total)}`;
  const lignes = sortie.essai
    ? [`ESSAI, rien n'a été écrit. ${t.factures} facture(s) regardée(s) : ${sortie.factures.filter((f) => f.prete).length} prête(s) à relire, ${t.de_cote} mise(s) de côté (${t.reculs} parce que la nouvelle lecture serait moins bonne, ${t.refus} refusée(s)).`,
      `Cadres jaunes : ${t.gagnes} à poser ; ${t.deplaces} différent(s) et ${t.perdus} absent(s) de la nouvelle lecture (ceux-là ne seront PAS touchés).`]
    : [`${t.ecrites} facture(s) relue(s) et écrite(s), ${t.de_cote} mise(s) de côté (${t.reculs} moins bonne(s), ${t.refus} refusée(s)), ${t.lignes_gardees} ligne(s) touchée(s) par une personne gardée(s).`,
      `Cadres jaunes : ${t.gagnes} posé(s) ; aucun cadre existant n'a bougé.`];
  if (t.cadres_sans_pdf) lignes.push(`${t.cadres_sans_pdf} facture(s) sans PDF lisible : pas de cadre possible.`);
  lignes.push(sortie.arret === 'arret'
    ? `LOT_ARRET étape ${sortie.etape} : ${sortie.raison}`
    : `LOT_OK ${ou} : ${sortie.essai ? `ESSAI, ${sortie.factures.filter((f) => f.prete).length} prête(s)` : `${t.ecrites} écrite(s)`}, ${t.de_cote} de côté, ${t.gagnes} cadre(s) ${sortie.essai ? 'à poser' : 'posé(s)'}`);
  return lignes;
}
