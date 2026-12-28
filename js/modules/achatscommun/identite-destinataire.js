// L'identité de l'entreprise qui REÇOIT les factures d'achat (contrôle « Destinataire »), 07/12/2026 (chantier J5). Fichier PUR, sans import : le même pour l'écran
// et pour l'assistant (copié dans functions/partage/achats-identite.js). Aucune donnée d'un client n'est écrite ici (dépôt public).
// Source : la fiche Réglages > Mon espace > Identité légale (document privé reglages_maison/identite : raison sociale, SIREN, adresse). L'ancien champ
// `identite_destinataire` de reglages_maison/ecran reste en secours, et pour ses noms acceptés, ses ALIAS et ses mots d'adresse.
// Les alias (13/12/2026, décision de Jérôme) : noms sous lesquels le client est écrit sur ses factures sans être ses noms légaux (`identite_destinataire.alias`, liste de textes).
// Jamais déduits par le code, jamais écrits dans le dépôt : seule la valeur déclarée dans les réglages de l'espace compte.

const LONGUEUR_MAX = 120;
const MOTS_MAX = 10;
const RUE_MIN = 8; // une ligne d'adresse plus courte (« ZA », « Bât. A ») est trop vague pour reconnaître quelqu'un

/** Clé de Luhn (SIREN et SIRET). */
function luhn(chiffres) {
  let somme = 0;
  for (let i = 0; i < chiffres.length; i++) {
    let n = Number(chiffres[chiffres.length - 1 - i]);
    if (i % 2 === 1) { n *= 2; if (n > 9) n -= 9; }
    somme += n;
  }
  return somme % 10 === 0;
}
/** Un texte rangé : espaces réduits, bords retirés, 120 caractères au plus (exporté pour la saisie des alias, alias-saisie.js). */
export const texte = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, LONGUEUR_MAX) : '');
const textes = (v) => (Array.isArray(v) ? v.map(texte).filter(Boolean).slice(0, MOTS_MAX) : []);
/** Un alias sûr : lettres latines, chiffres, espaces et ponctuation courante seulement (« Ωmega » ou « A+B » se confondraient avec d'autres noms une fois normalisés), au moins 3 lettres ou chiffres dont 2 lettres (« A », « 04 », « M. » reconnaîtraient n'importe qui). */
export function aliasSur(a) {
  if (typeof a !== 'string' || !/^[\p{Script=Latin}\p{N}\s.,'’()/-]+$/u.test(a)) return false;
  // Relecture Fable de la PR 1309 (C2) : lettres « pleine largeur », ligatures, exposants… sont « latines » mais disparaissent à la normalisation : un tel nom ne serait plus
  // comparable (il contournait le contrôle du vendeur). Refusé : seul un texte déjà dans sa forme simple (NFKC) est un alias sûr.
  if (a.normalize('NFKC') !== a) return false;
  const base = a.normalize('NFD').replace(/[̀-ͯ]/g, '');
  return (base.match(/[A-Za-z0-9]/g) ?? []).length >= 3 && (base.match(/[A-Za-z]/g) ?? []).length >= 2;
}
/**
 * Borne TECHNIQUE des alias lus (même valeur que ALIAS_BORNE_TECHNIQUE d'alias-saisie.js, vérifié par un test : ce fichier n'importe rien). Les anciens champs `noms` et
 * `adresse_mots` gardent leur borne de 10.
 */
export const ALIAS_BORNE_LECTURE = 500;
/** La liste d'alias rangée : textes, seulement les alias sûrs, PUIS bornés (A1 « Accepter ce nom », 22/12/2026 : avant, la liste était coupée à 10 AVANT le filtre, et le contrôle
 *  ne voyait ni le 11e nom accepté, ni un vrai nom placé derrière une entrée mal formée). */
export const aliasRanges = (v) => (Array.isArray(v) ? v.map(texte).filter(Boolean).filter(aliasSur).slice(0, ALIAS_BORNE_LECTURE) : []);
const sansAccents = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const sirenJuste = (v) => { const s = typeof v === 'string' ? v.replace(/\s/g, '') : ''; return /^\d{9}$/.test(s) && luhn(s) ? s : null; };

/**
 * L'ANCIEN champ rangé : { nom, noms, siren, siret, adresseMots }, ou null.
 * SIRET : 14 chiffres à la clé juste (exception publique de La Poste : 356000000…). SIREN : celui donné (9 chiffres, clé juste), sinon le début du SIRET.
 * Un SIREN donné qui n'est pas le début du SIRET donné : null (jamais une identité incohérente).
 */
export function rangerIdentite(brut) {
  if (!brut || typeof brut !== 'object' || Array.isArray(brut)) return null;
  const nom = texte(brut.nom);
  const siretBrut = typeof brut.siret === 'string' ? brut.siret.replace(/\s/g, '') : '';
  const siret = /^\d{14}$/.test(siretBrut) && (siretBrut.startsWith('356000000') || luhn(siretBrut)) ? siretBrut : null;
  const siren = sirenJuste(brut.siren) ?? (siret ? siret.slice(0, 9) : null);
  if (!nom || !siren || (siret && siret.slice(0, 9) !== siren)) return null;
  return Object.freeze({ nom, noms: Object.freeze([nom, ...textes(brut.noms)]), alias: Object.freeze(aliasRanges(brut.alias)), siren, siret, adresseMots: Object.freeze(textes(brut.adresse_mots).map(sansAccents).filter(Boolean)) });
}

/**
 * L'identité attendue. `fiche` : le document reglages_maison/identite (ou null) ; `ancien` : la valeur brute de `identite_destinataire`.
 * La fiche gagne dès que son SIREN est juste ; sinon l'ancien champ seul ; sinon null (« à renseigner »).
 * L'ancien champ (SIRET, noms, mots d'adresse) n'est repris que pour la même entreprise. Les lignes d'adresse de la fiche comptent avec le code postal (`adresses`).
 */
export function identiteDestinataire(fiche, ancien) {
  const avant = rangerIdentite(ancien);
  const siren = sirenJuste(fiche?.siren);
  if (!siren) return avant;
  const raison = texte(fiche.raison_sociale);
  const cp = sansAccents(texte(fiche.code_postal));
  const ville = sansAccents(texte(fiche.ville)); // règle 2 (28/12/2026) : « Nom - Ville » ; champ absent quand la fiche n'a pas de ville
  const adresses = [fiche.adresse_ligne1, fiche.adresse_ligne2].map((l) => sansAccents(texte(l))).filter((l) => l.length >= RUE_MIN).map((rue) => Object.freeze({ rue, cp }));
  // Les noms et mots d'adresse de l'ancien champ ne servent que s'il parle de la même entreprise (même SIREN, ou aucun).
  const chiffres = (v) => (typeof v === 'string' ? v.replace(/\D/g, '') : '');
  const sirenAncien = chiffres(ancien?.siren) || chiffres(ancien?.siret).slice(0, 9);
  const meme = !sirenAncien || sirenAncien === siren;
  const repris = meme ? avant : null;
  const noms = [raison, ...(meme ? repris?.noms ?? textes(ancien?.noms) : [])].filter(Boolean);
  return Object.freeze({
    nom: raison || repris?.nom || '',
    noms: Object.freeze([...new Set(noms)]),
    alias: Object.freeze(meme ? repris?.alias ?? aliasRanges(ancien?.alias) : []),
    siren,
    siret: repris?.siret ?? null,
    adresseMots: Object.freeze(meme ? repris?.adresseMots ?? textes(ancien?.adresse_mots).map(sansAccents).filter(Boolean) : []),
    adresses: Object.freeze(adresses),
    ...(ville ? { ville, cp } : {}),
  });
}

/** Rendue quand la fiche n'a pas pu être lue et qu'il n'y a pas d'ancien champ : le contrôle reste gris et le dit (jamais « à renseigner » à tort). */
export const IDENTITE_ILLISIBLE = Object.freeze({ illisible: true });
