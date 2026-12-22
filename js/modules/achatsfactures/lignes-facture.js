// Le tableau « Les lignes » d'une facture (07/12/2026) : quelles colonnes ont du sens, et les bons de livraison qui groupent les lignes. Logique pure.
// Décision du propriétaire (exception à la règle « – ⓘ », pour une colonne ENTIÈRE sans objet) : « Remise » seulement si une ligne en a une ; « TVA » seulement avec au moins deux taux.

/** Les fournisseurs dont on sait lire les bons (copie de functions/src/base/lecture-factures/fournisseurs/ : un test vérifie qu'elles disent la même chose). */
// La facture est reconnue par la règle notée à la lecture, ou (lecture plus ancienne) par le nom du fournisseur : aucun numéro d'entreprise écrit dans l'écran.
export const FOURNISSEURS_AVEC_BONS = Object.freeze({ regles: Object.freeze(['simc', 'denier', 'sylvestre', 'durance', 'lafarge', 'dmbp', 'abram', 'wurth', 'glc', 'dako', 'mycoop', 'fournisseur-facturx']), mots: Object.freeze(['simc']) });
export const BULLE_BL_NON_RELEVE = 'Numéro de BL pas relevé lors de la lecture de cette facture';

const tauxConnu = (l) => (l.taux_tva === null || l.taux_tva === undefined || l.taux_tva === '' ? null : Number(l.taux_tva));

/** { remise, tva, tauxUnique } : `tauxUnique` n'est donné que si TOUTES les lignes portent le même taux connu. */
export function colonnesUtiles(lignes) {
  const taux = (lignes ?? []).map(tauxConnu);
  const differents = new Set(taux.filter((t) => t !== null));
  return {
    remise: (lignes ?? []).some((l) => Number(l.remise_pct) > 0),
    tva: differents.size >= 2,
    tauxUnique: differents.size === 1 && taux.every((t) => t !== null) ? [...differents][0] : null,
  };
}

/** L'analyse, seulement si les lignes enregistrées sont encore celles qu'elle a lues (même nombre, même montant HT à chaque position) ; sinon null : ni bons ni prix imprimés. */
export function lectureQuiColle(extraction, toutes) {
  const lues = extraction?.lignes_lues;
  // M16 : on compare le montant LU (valeur_lue_montant_ht) et on ignore les lignes ajoutées à la main, comme l'assistant : une correction ne fait pas
  // disparaître les bons de livraison ni les prix imprimés.
  const lignes = Array.isArray(toutes) ? toutes.filter((l) => !l.ajoutee_a_la_main) : null;
  const cts = (v) => (v === null || v === undefined || v === '' ? null : Math.round(Number(v) * 100));
  const montantLu = (l) => (l.valeur_lue_montant_ht !== undefined ? l.valeur_lue_montant_ht : l.montant_ht);
  return Array.isArray(lues) && lignes && lues.length === lignes.length && lignes.every((l, i) => Number(l.position) === i + 1 && cts(montantLu(l)) === cts(lues[i])) ? extraction : null;
}

/** Les bons enregistrés, s'ils collent aux lignes (position 1 à n) ; sinon liste vide : jamais un numéro de BL posé au mauvais endroit. */
export function bonsDe(extraction, nbLignes) {
  const bons = Array.isArray(extraction?.bons) ? extraction.bons : [];
  const juste = (b) => b && typeof b.numero === 'string' && b.numero && Number.isInteger(b.premiere_ligne) && Number.isInteger(b.derniere_ligne)
    && b.premiere_ligne >= 1 && b.derniere_ligne >= b.premiere_ligne - 1 && b.derniere_ligne <= nbLignes;
  return bons.every(juste) ? bons.filter((b) => b.derniere_ligne >= b.premiere_ligne) : []; // un bon sans ligne n'est pas montré
}

/** Un prix imprimé sur la facture pour cette position (`prix_catalogue` : « Prix un. » ; `eco_unitaires`), ou null. */
export const prixImprime = (extraction, cle, position) => (typeof extraction?.[cle]?.[position] === 'number' ? extraction[cle][position] : null);
/** La quantité et le prix imprimés d'une ligne « hors articles » (taxes, gasoil) pour cette position (`frais_imprimes`) : { quantite, prix_unitaire_ht } (nombres ou null), ou null. */
export const fraisImprime = (extraction, position) => {
  const x = extraction?.frais_imprimes?.[position];
  if (!x || typeof x !== 'object') return null;
  const n = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  return n(x.quantite) === null && n(x.prix_unitaire_ht) === null ? null : { quantite: n(x.quantite), prix_unitaire_ht: n(x.prix_unitaire_ht) };
};
/** La facture imprime-t-elle les DEUX prix (« Prix un. » et « Prix net ») ? */
export const aDeuxPrix = (extraction, lignes) => (lignes ?? []).some((l) => prixImprime(extraction, 'prix_catalogue', l.position) !== null);

const jourMois = (iso) => { const m = /^\d{4}-(\d{2})-(\d{2})/.exec(String(iso ?? '')); return m ? `${m[2]}/${m[1]}` : null; };
// Le libellé du texte lu sur le bon : « Chantier » par défaut ; un fournisseur dont ce texte n'est pas toujours un chantier le dit dans le bon (`libelle_chantier`, ex. « Réf »), lu tel quel.
const libelleChantier = (b) => (typeof b.libelle_chantier === 'string' && /^[\p{L} ]{1,20}$/u.test(b.libelle_chantier.trim()) ? b.libelle_chantier.trim() : 'Chantier');
// Une livraison SANS numéro imprimé (type « LIV », fournisseur dont chaque rangée datée ouvre une livraison) : « Livraison du jj/mm · Lieu : … », jamais le numéro fabriqué (dessin validé du 22/12/2026).
// Un bloc de facture d'intérim (type « INT » : une personne pour une semaine) : « NOM PRÉNOM · semaine AAAA.SS · Chantier : … », jamais « BL n° … » ; sans nom lu, son numéro seul.
const texteLu = (v) => (typeof v === 'string' ? v.trim() : '');
export const nomDuBloc = (b) => (texteLu(b.interimaire) ? [texteLu(b.interimaire), texteLu(b.semaine) ? `semaine ${texteLu(b.semaine)}` : null].filter(Boolean).join(' · ') : String(b.numero));
export const titreBon = (b) => (b.type === 'INT' ? [nomDuBloc(b), texteLu(b.interimaire) && b.chantier ? `${libelleChantier(b)} : ${b.chantier}` : null] : b.type === 'LIV'
  ? [jourMois(b.date) ? `Livraison du ${jourMois(b.date)}` : 'Livraison', b.chantier ? `${libelleChantier(b)} : ${b.chantier}` : null]
  : [`${b.type === 'AV' ? 'Retour' : 'BL'} n° ${b.numero}`, jourMois(b.date), b.chantier ? `${libelleChantier(b)} : ${b.chantier}` : null]).filter(Boolean).join(' · ');

/** Les intertitres à poser AVANT chaque position : Map(position → [textes]). Après le dernier bon, les lignes qui restent (frais fixe) sont dites « Autres lignes ». */
export function intertitres(bons, nbLignes) {
  const titres = new Map();
  const poser = (position, texte) => titres.set(position, [...(titres.get(position) ?? []), texte]);
  for (const b of bons) poser(b.premiere_ligne, titreBon(b));
  const fin = Math.max(0, ...bons.map((b) => b.derniere_ligne));
  if (bons.length && fin < nbLignes) poser(fin + 1, 'Autres lignes');
  return titres;
}

export const aDesBonsLisibles = (f) => FOURNISSEURS_AVEC_BONS.regles.includes(f?.extraction?.regle_fournisseur)
  || String(f?.fournisseur ?? '').toLowerCase().split(/[^a-z0-9]+/).some((m) => FOURNISSEURS_AVEC_BONS.mots.includes(m));
