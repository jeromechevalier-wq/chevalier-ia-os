// M16 (11/12/2026) : corriger à la main ce qui a été lu sur une facture. LOGIQUE PURE : ni écran ni réseau (tests/achatsfactures-corrections.test.js).
// La base décide (migrations 074 et 075) : ce fichier range, met en mots et refuse d'avance seulement les erreurs de FORMAT, pour ne rien écrire à moitié.
// Les contrôles AVERTISSENT, ils ne bloquent jamais : la personne a le dernier mot.
import { euros, dateFr, dateHeureFr } from './logique.js';
import { luhnValide } from './controles.js';
import { construireCsv } from './export-csv.js';

export const PHRASE_BASE_PAS_A_JOUR = 'Pas encore possible avec cette base.';
export const PHRASE_SOUCI = 'La base a un souci, réessaie dans un instant.';
export const PHRASE_CHANGEE = 'Cette facture a changé : recharge la page.';
const nomsDeChamps = (libelles) => { const noms = libelles.map((l) => `« ${l} »`); return noms.length > 1 ? `${noms.slice(0, -1).join(', ')} et ${noms.at(-1)}` : noms[0]; };
/** « Pour changer « Numéro », rouvre d’abord la facture. » (`libelles` : le ou les champs). */
export function phraseRouvrir(...libelles) {
  return `Pour changer ${nomsDeChamps(libelles)}, rouvre d’abord la facture.`;
}
/** Facture REJETÉE (18/12/2026, relecture Fable de la PR 1215) : on ne la « rouvre » pas (l'ancienne réouverture vide agence et chantier) : on annule d'abord le rejet. */
export function phraseAnnulerRejet(...libelles) {
  return `Pour changer ${nomsDeChamps(libelles)}, annule d’abord le rejet.`;
}
export const PHRASE_ANNULER_REJET_AJOUT = 'Pour ajouter une ligne, annule d’abord le rejet.';
export const PHRASE_ROUVRIR_AJOUT = 'Pour ajouter une ligne, rouvre d’abord la facture.';
// La base ne sait pas encore AJOUTER une ligne (la migration qui le fera n'existe pas) : le bouton est caché. À passer à `true` avec cette migration.
const AJOUT_DE_LIGNE_INSTALLE = false;
/** `window.__ajoutDeLigne` : crochet des tests, pour garder le parcours d'ajout vérifié d'ici là. */
export const ajoutDeLignePossible = () => AJOUT_DE_LIGNE_INSTALLE || globalThis.__ajoutDeLigne === true;
// A4 « fiche sans Rouvrir » (22/12/2026, dessin page 05 validé) : l'avertissement d'une facture qui compte, écrit UNE fois, dans la case ouverte ; la fenêtre de confirmation est gardée
// (Décision prise seul, écart au dessin) avec un texte court qui ne la répète pas (`TITRE_CONFIRMATION_COMPTE`, `TEXTE_CONFIRMATION_COMPTE`).
export const PHRASE_ACCEPTEE = 'Cette facture compte déjà : les hausses et le suivi du chantier seront recalculés.';
export const TITRE_CONFIRMATION_COMPTE = 'Corriger une facture qui compte';
export const TEXTE_CONFIRMATION_COMPTE = 'Tu confirmes la correction ?';
export const PHRASE_AJOUT_PAS_INSTALLE = 'Ajouter une ligne à la main n’est pas encore installé dans la base de cette maison.';
export const PHRASE_PAS_INSTALLEE = 'La correction à la main n’est pas encore installée dans la base de cette maison.';
export const PHRASE_HISTORIQUE_ABSENT = 'L’historique des corrections n’est pas encore installé dans la base de cette maison.';
export const PHRASE_HISTORIQUE_PANNE = 'L’historique des corrections n’a pas pu être lu : recharge la page.';
export const BULLE_SIREN = 'Non lu sur la facture : clique ✎ pour le saisir.';
export const BULLE_NON_CONSERVE = 'Non conservé avant cette fonction.';
export const BULLE_AJOUTEE = 'Ligne ajoutée à la main : rien n’a été lu sur la facture.';
export const BULLE_NON_LU = 'Non lu sur la facture.';
export const BULLE_LIGNE_VIDE = 'Cette ligne est vide : elle sera ignorée à l’acceptation et dans les hausses.';
export const BULLE_NEGOCIATION = 'Cette ligne est en négociation : son prix ne se corrige pas.';

/** Les champs d'en-tête, dans l'ordre de la fiche. `sorte` : la forme de la saisie. */
export const CHAMPS_ENTETE = Object.freeze({
  fournisseur: { libelle: 'Fournisseur', sorte: 'texte', max: 200 },
  numero: { libelle: 'Numéro', sorte: 'texte', max: 120 },
  type_document: { libelle: 'Type', sorte: 'type' },
  date_facture: { libelle: 'Date', sorte: 'date' },
  montant_ht: { libelle: 'Total HT', sorte: 'total' },
  montant_tva: { libelle: 'TVA', sorte: 'total' },
  montant_ttc: { libelle: 'Total TTC', sorte: 'total' },
  siren: { libelle: 'SIREN / SIRET', sorte: 'siren' },
});
/** Les huit champs d'une ligne, dans l'ordre de la saisie. `colonne` : le nom dans lignes_facture_detail. */
export const CHAMPS_LIGNE = Object.freeze({
  ligne_reference: { libelle: 'Code fournisseur', colonne: 'reference_fournisseur', sorte: 'texte', max: 120 },
  ligne_designation: { libelle: 'Désignation', colonne: 'designation', sorte: 'texte', max: 300 },
  ligne_quantite: { libelle: 'Quantité', colonne: 'quantite', sorte: 'nombre' },
  ligne_unite: { libelle: 'Unité', colonne: 'unite', sorte: 'texte', max: 20 },
  ligne_prix_unitaire_ht: { libelle: 'Prix unitaire HT', colonne: 'prix_unitaire_ht', sorte: 'nombre', argent: true },
  ligne_remise_pct: { libelle: 'Remise (%)', colonne: 'remise_pct', sorte: 'pourcent' },
  ligne_montant_ht: { libelle: 'Total HT', colonne: 'montant_ht', sorte: 'nombre', argent: true },
  ligne_taux_tva: { libelle: 'TVA (%)', colonne: 'taux_tva', sorte: 'pourcent' },
});
const meta = (champ) => CHAMPS_LIGNE[champ] ?? CHAMPS_ENTETE[champ === 'siret' ? 'siren' : champ] ?? { libelle: champ, sorte: 'texte' };

const vide = (v) => v === null || v === undefined || String(v).trim() === '';
const nombreFr = (n) => Number(n).toLocaleString('fr-FR', { maximumFractionDigits: 4 });

/** La valeur d'un champ telle qu'on la LIT à l'écran, ou null si elle manque. */
export function afficherValeur(champ, valeur) {
  if (vide(valeur)) return null;
  const m = meta(champ);
  if (m.sorte === 'date') return dateFr(String(valeur));
  if (m.sorte === 'type') return valeur === 'avoir' ? 'Avoir' : 'Facture';
  if (m.sorte === 'total' || m.argent) return Number.isFinite(Number(valeur)) ? euros(Number(valeur)) : String(valeur);
  if (m.sorte === 'pourcent') return Number.isFinite(Number(valeur)) ? `${nombreFr(valeur)} %` : String(valeur);
  if (m.sorte === 'nombre') return Number.isFinite(Number(valeur)) ? nombreFr(valeur) : String(valeur);
  return String(valeur);
}

/** La valeur telle qu'on la TAPE (virgule décimale, date JJ/MM/AAAA) ; texte vide si elle manque. */
export function versSaisie(champ, valeur) {
  if (vide(valeur)) return meta(champ).sorte === 'type' ? 'facture' : '';
  const m = meta(champ);
  if (m.sorte === 'date') { const r = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(valeur)); return r ? `${r[3]}/${r[2]}/${r[1]}` : String(valeur); }
  if (['total', 'nombre', 'pourcent'].includes(m.sorte)) return String(Number(valeur)).replace('.', ',');
  return String(valeur);
}

/** Ce qui a été tapé → { valeur } à envoyer (null = champ effacé) ou { erreur } (erreur de FORMAT : rien n'est envoyé). */
export function lireSaisie(champ, saisie) {
  const t = String(saisie ?? '').trim();
  const m = meta(champ);
  if (m.sorte === 'type') return { valeur: t === 'avoir' ? 'avoir' : 'facture' };
  if (t === '') return { valeur: null };
  if (m.sorte === 'texte') return t.length <= m.max ? { valeur: t } : { erreur: `Texte trop long (${m.max} caractères au plus).` };
  if (m.sorte === 'date') {
    const r = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t);
    if (r) {
      const [j, mois, a] = [Number(r[1]), Number(r[2]), Number(r[3])];
      const d = new Date(Date.UTC(a, mois - 1, j));
      if (d.getUTCFullYear() === a && d.getUTCMonth() === mois - 1 && d.getUTCDate() === j) return { valeur: `${r[3]}-${String(mois).padStart(2, '0')}-${String(j).padStart(2, '0')}` };
    }
    return { erreur: 'Date non valable : écris JJ/MM/AAAA.' };
  }
  if (m.sorte === 'siren') {
    const chiffres = t.replace(/[\s.-]/g, '');
    return /^(\d{9}|\d{14})$/.test(chiffres) ? { valeur: chiffres } : { erreur: 'Un SIREN a 9 chiffres, un SIRET en a 14.' };
  }
  // Seule la virgule sépare les décimales : « 1.234 » voudrait dire mille deux cent trente-quatre ou un virgule deux, on ne devine pas.
  if (t.includes('.')) return { erreur: 'Écris les décimales avec une virgule, sans point : 1234,50.' };
  const compact = t.replace(/[\s  €%]/g, '').replace(',', '.');
  const n = /^-?(\d+(\.\d+)?|\.\d+)$/.test(compact) ? Number(compact) : NaN;
  if (!Number.isFinite(n) || Math.abs(n) >= 1e10) return { erreur: 'Écris un nombre, par exemple 100,50.' };
  if (m.sorte === 'total' && n < 0) return { erreur: 'Un total de facture n’est pas négatif.' };
  if (m.sorte === 'pourcent' && (n < 0 || n > 100)) return { erreur: 'La remise et la TVA sont entre 0 et 100.' };
  return { valeur: compact };
}

/** La saisie est-elle la même chose que la valeur affichée ? (« 100 » et « 100,00 » : oui) */
export function inchange(champ, valeurSaisie, valeurActuelle) {
  if (vide(valeurSaisie) || vide(valeurActuelle)) return vide(valeurSaisie) && vide(valeurActuelle);
  if (['total', 'nombre', 'pourcent'].includes(meta(champ).sorte)) return Number(valeurSaisie) === Number(valeurActuelle);
  if (meta(champ).sorte === 'date') return String(valeurSaisie) === String(valeurActuelle).slice(0, 10);
  if (meta(champ).sorte === 'siren') return String(valeurSaisie).replace(/\D/g, '') === String(valeurActuelle).replace(/\D/g, '');
  return String(valeurSaisie) === String(valeurActuelle).trim();
}

// ------------------------------------------------------------------ ce qui se corrige selon l'état
/** Sur une facture REJETÉE : ces champs demandent d'annuler d'abord le rejet (la base le refuse). */
const A_ROUVRIR = new Set(['fournisseur', 'numero', 'siren', 'siret', 'type_document', 'ligne_reference', 'ligne_unite']);
/**
 * A4 « fiche sans Rouvrir » (22/12/2026) : sur une facture qui COMPTE, seuls la référence et l'unité d'une ligne (et l'ajout d'une ligne) demandent encore de la rouvrir :
 * la base les refuse tant que la migration 144 n'est pas installée partout (B1b les ouvrira). Fournisseur, numéro, SIREN, SIRET et type se corrigent directement (143).
 */
const A_ROUVRIR_COMPTEE = new Set(['ligne_reference', 'ligne_unite']);
export const demandeReouverture = (f, champ) => (f?.statut === 'refusee' ? A_ROUVRIR.has(champ) : f?.statut !== 'a_valider' && A_ROUVRIR_COMPTEE.has(champ));

// ------------------------------------------------------------------ valeurs lues
/** La correction en vigueur d'un champ (en-tête : ligneId null), ou null. Le SIRET est rangé sous « siren ». */
export function correctionEnVigueur(historique, champ, ligneId = null) {
  const c = champ === 'siret' ? 'siren' : champ;
  return (historique ?? []).find((x) => x.genre === 'correction' && x.en_vigueur && x.champ === c && (x.ligne_id ?? null) === ligneId) ?? null;
}
/** Ligne : { corrigee, lue } d'un champ (lignes_facture_detail porte les valeurs lues). Ligne ajoutée à la main : rien n'a été lu. */
export function lectureDeLigne(ligne, champ) {
  const colonne = CHAMPS_LIGNE[champ].colonne;
  const corrigee = Array.isArray(ligne.champs_corriges) && ligne.champs_corriges.includes(champ);
  if (ligne.ajoutee_a_la_main) return { corrigee, lue: null, ajoutee: true };
  return { corrigee, lue: corrigee ? ligne[`valeur_lue_${colonne}`] ?? null : ligne[colonne] ?? null, ajoutee: false };
}

// ------------------------------------------------------------------ avertissements (jamais bloquants)
const centimes = (v) => (vide(v) ? null : Math.round(Number(v) * 100));
const TEXTES_REPONSE = Object.freeze({
  facture_refusee_corrigee: 'Cette facture est refusée : la correction est enregistrée, la facture reste refusée.',
  hausses_et_suivi_recalcules: 'Le prix de cette ligne a déjà été suivi (négociation) : les hausses et le suivi seront recalculés.',
  fiche_sans_cle: 'La facture n’a plus de clé fournisseur (SIREN) : les doublons ne sont plus cherchés par ce numéro.',
  fournisseur_non_recale: 'Le fournisseur rattaché à la facture n’est pas celui de ce SIREN.',
  ligne_sans_designation: 'Une ligne n’a plus de nom alors qu’elle porte un montant ou un prix : elle empêchera d’accepter la facture.',
  lignes_ignorees: 'Des lignes en négociation n’ont pas été modifiées.',
});
export const PHRASE_SIREN_INVALIDE = 'Ce numéro ne passe pas le contrôle : la facture n’aura pas de clé fournisseur. Enregistré quand même.';
export const PHRASE_DOUBLON = 'Une facture de ce fournisseur porte déjà ce numéro.';

/**
 * Une ligne dont quantité × prix unitaire ne fait pas son total HT, ou null. Tolérance : 2 centimes, ou un demi-centime par unité si c'est plus
 * (prix imprimé arrondi : 1 250 × 0,37 € pour 460,25 € n'est pas une erreur). Rien si une des trois valeurs manque, ni pour une ligne ignorée.
 * Le prix rangé est d'ordinaire le prix NET (après remise : lecture, Factur-X) ; une correction à la main peut y mettre le prix brut avec la remise à côté.
 * Les deux lectures sont donc acceptées (q × p, et q × p moins la remise) : on ne prévient que si AUCUNE ne fait le total. Signes ignorés (retours, avoirs).
 */
export function ecartDeLigne(l) {
  if (!l || l.ligne_vide || vide(l.quantite) || vide(l.prix_unitaire_ht) || vide(l.montant_ht)) return null;
  const [q, p, total] = [Number(l.quantite), Number(l.prix_unitaire_ht), Number(l.montant_ht)];
  if (![q, p, total].every(Number.isFinite)) return null;
  const remise = !vide(l.remise_pct) && Number(l.remise_pct) > 0 && Number(l.remise_pct) <= 100 ? Number(l.remise_pct) : 0;
  const brut = q * p;
  const net = brut * (1 - remise / 100);
  const tolerance = Math.max(2, Math.abs(q) * 0.5); // en centimes : max(0,02 €, |quantité| × 0,005 €)
  const proche = (v) => Math.abs(Math.round(Math.abs(v) * 100) - Math.round(Math.abs(total) * 100)) <= tolerance;
  if (proche(brut) || (remise && proche(net))) return null;
  const quoi = `${nombreFr(q)} × ${euros(p)}${remise ? ` moins ${nombreFr(remise)} % de remise` : ''}`;
  return { position: l.position ?? null, texte: `Ligne ${l.position ?? '?'} : ${quoi} font ${euros(Math.round(net * 100) / 100)}, mais le total de la ligne est ${euros(total)}.` };
}

/**
 * Les avertissements à montrer : ceux qui se voient dans les données (ils restent après un rechargement), plus ceux de la réponse de la dernière écriture.
 * Somme des lignes, HT + TVA et quantité × prix de chaque ligne corrigée ou ajoutée à la main : seulement si la facture a été corrigée (sinon « Nos contrôles » le disent déjà).
 * Rend [{ code, texte, autre? }].
 */
export function avertissements({ f, fiche = null, doublons = [], codes = [], autreFacture = null, lignes = [] }) {
  const liste = [];
  const corrigee = Number(fiche?.nb_corrections_en_vigueur ?? 0) > 0 || codes.length > 0;
  const ht = centimes(f?.montant_ht);
  // La somme des lignes : c'est la base qui juge (lignes_etat et lignes_somme_ht, avoirs compris), jamais un calcul de la page.
  if (corrigee && f?.lignes_etat === 'somme_ecart') {
    const connus = !vide(f.lignes_somme_ht) && !vide(f.montant_ht);
    liste.push({ code: 'somme_lignes_ne_fait_pas_ht', texte: connus ? `Les lignes font ${euros(Number(f.lignes_somme_ht))} et le total HT est ${euros(Number(f.montant_ht))}.` : 'La somme des lignes ne fait pas le total HT de la facture.' });
  }
  const [tva, ttc] = [centimes(f?.montant_tva), centimes(f?.montant_ttc)];
  if (corrigee && ht !== null && tva !== null && ttc !== null) {
    if (Math.abs(ht + tva - ttc) > 2) liste.push({ code: 'ht_tva_ttc_ecart', texte: `Le total HT plus la TVA font ${euros((ht + tva) / 100)} et le total TTC est ${euros(ttc / 100)}.` });
  } else if (codes.includes('ht_tva_ttc_ecart')) liste.push({ code: 'ht_tva_ttc_ecart', texte: 'Le total HT plus la TVA ne fait pas le total TTC.' });
  if (corrigee) {
    // Seulement les lignes touchées à la main (corrigées ou ajoutées) : une ligne lue telle quelle n'est jamais signalée ici.
    const touchees = (lignes ?? []).filter((l) => l.ajoutee_a_la_main || (Array.isArray(l.champs_corriges) && l.champs_corriges.length > 0));
    for (const l of [...touchees].sort((a, b) => Number(a.position ?? 0) - Number(b.position ?? 0))) {
      const e = ecartDeLigne(l);
      if (e) liste.push({ code: `ligne_qte_prix_ecart-${l.position ?? l.id}`, texte: e.texte });
    }
  }
  const numero = String(fiche?.fournisseur_siret_affiche ?? fiche?.fournisseur_siren_affiche ?? '');
  const sirenFaux = fiche?.siren_saisi_a_la_main && numero && !luhnValide(numero.slice(0, 9));
  if (sirenFaux || codes.includes('siren_invalide')) liste.push({ code: 'siren_invalide', texte: PHRASE_SIREN_INVALIDE });
  const autre = doublons?.[0]?.autre_facture_id ?? (codes.includes('doublon_possible') ? autreFacture : null);
  if (autre || codes.includes('doublon_possible')) liste.push({ code: 'doublon_possible', texte: PHRASE_DOUBLON, autre: autre ?? null });
  for (const c of codes) if (TEXTES_REPONSE[c] && !liste.some((x) => x.code === c)) liste.push({ code: c, texte: TEXTES_REPONSE[c] });
  return liste;
}

// ------------------------------------------------------------------ erreurs
/** La phrase d'un refus, sous le champ (la saisie reste ouverte). */
export function phraseErreur(e, { ajout = false } = {}) {
  const c = e?.code;
  if (c === 'pas_installe') return ajout ? PHRASE_AJOUT_PAS_INSTALLE : PHRASE_PAS_INSTALLEE;
  if (c === 'non_disponible') return PHRASE_BASE_PAS_A_JOUR;
  if (c === 'ligne_introuvable' || c === 'deja_traitee') return PHRASE_CHANGEE;
  if (['reseau', 'refus', 'reponse', 'reponse_inattendue', 'config', 'connexion', 'mode_test'].includes(c) || !c) return PHRASE_SOUCI;
  return e?.message || PHRASE_SOUCI;
}

// ------------------------------------------------------------------ historique
export function libelleParOu(v) {
  if (v === 'ecran') return 'écran';
  if (v === 'assistant:claude') return 'assistant Claude';
  if (v === 'assistant:chatgpt') return 'assistant ChatGPT';
  return v === 'assistant' ? 'assistant' : null;
}
const minuscule = (t) => t.charAt(0).toLowerCase() + t.slice(1);
/** « Ligne 3 · désignation », « Total HT ». */
export function libelleDuChamp(x, lignes) {
  if (!x.ligne_id) return x.champ === 'siren' ? 'SIREN / SIRET' : meta(x.champ).libelle;
  const l = (lignes ?? []).find((y) => y.id === x.ligne_id);
  const quelle = l ? `Ligne ${l.position}` : 'Ligne';
  return x.genre === 'ajout_ligne' ? `${quelle} · ajoutée à la main` : `${quelle} · ${minuscule(meta(x.champ).libelle)}`;
}
const quandDe = (x) => String(x.quand ?? '');
/**
 * L'historique, du plus récent au plus ancien. Chaque rangée : { id, quand, qui, champ, lue, lueManque, nouvelle, parOu, remise, retour, annulable }.
 * `lue` / `nouvelle` : textes ou null ; `lueManque` : la bulle quand la valeur lue manque ; `remise` : cette correction a été annulée ensuite.
 */
export function lignesHistorique(historique, lignes = []) {
  const tries = [...(historique ?? [])].sort((a, b) => quandDe(b).localeCompare(quandDe(a)) || Number(b.rang ?? 0) - Number(a.rang ?? 0));
  return tries.map((x, i) => {
    const suivante = tries.slice(0, i).reverse().find((y) => y.champ === x.champ && (y.ligne_id ?? null) === (x.ligne_id ?? null));
    const ajout = x.genre === 'ajout_ligne';
    const ligne = x.ligne_id ? (lignes ?? []).find((l) => l.id === x.ligne_id) : null;
    const lue = ajout ? null : afficherValeur(x.champ, x.valeur_lue);
    return {
      id: x.correction_id, ligneId: x.ligne_id ?? null, nomChamp: x.champ, lotId: x.lot_id ?? null,
      quand: x.quand ? dateHeureFr(x.quand) : null, qui: x.qui ?? null, champ: libelleDuChamp(x, lignes),
      lue, lueManque: lue !== null ? null : ajout || ligne?.ajoutee_a_la_main ? BULLE_AJOUTEE : !x.par_ou ? BULLE_NON_CONSERVE : BULLE_NON_LU,
      nouvelle: ajout ? 'ligne ajoutée' : x.genre === 'retour_lue' ? 'remis à la valeur lue' : afficherValeur(x.champ, x.valeur) ?? 'effacé',
      parOu: libelleParOu(x.par_ou), retour: x.genre === 'retour_lue',
      remise: x.genre === 'correction' && !x.en_vigueur && suivante?.genre === 'retour_lue',
      annulable: x.genre === 'correction' && x.en_vigueur === true,
    };
  });
}

export const ENTETES_CORRECTIONS = Object.freeze(['Quand', 'Qui', 'Fournisseur', 'Facture', 'Champ', 'Lu sur la facture', 'Corrigé en', 'En vigueur', 'Par où', 'Remarque']);
/** L'export « Corrections » (v_corrections_facture, tout l'historique). `numeros` : Map facture_id → numéro de la facture. */
export function correctionsCsv(rangs, numeros = new Map()) {
  return construireCsv(ENTETES_CORRECTIONS, (rangs ?? []).map((x) => [
    x.quand ? dateHeureFr(x.quand) : '', x.qui ?? '', x.fournisseur ?? '', numeros.get(x.facture_id) ?? '', libelleDuChamp(x, []),
    x.valeur_lue ?? '', x.genre === 'retour_lue' ? 'remis à la valeur lue' : x.genre === 'ajout_ligne' ? 'ligne ajoutée' : x.valeur ?? '',
    x.en_vigueur ? 'Oui' : 'Non', libelleParOu(x.par_ou) ?? '',
    !x.par_ou ? BULLE_NON_CONSERVE : x.valeur_lue === null && x.genre === 'correction' ? 'Aucune valeur lue.' : '',
  ]));
}
