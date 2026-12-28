// Logique pure des champs « Chantier » et « Agence du fournisseur » de l'écran Examiner (PR 8b, portée de l'appli BTP : lib/agences.ts) : aucun appel réseau.
import { correspondSaisie, formesDeSaisie, motifSigle, sansPoints } from '../crm/recherche-texte.js';
import { luhnValide, nomsCoherents, normaliser, sirenDe, siretValide } from './controles.js';
import { libelleAgence } from './logique.js';

export { libelleAgence }; // B1a : écrit dans logique.js (lu aussi par controles.js)

// ------------------------------------------------------------------ liste déroulante filtrable
/** Nombre de lettres à partir duquel la saisie filtre la liste. */
export const LETTRES_FILTRE = 3;
/** Longueur maximale de la liste affichée (au-delà, on invite à taper plus de lettres). */
export const OPTIONS_MAX = 50;

/** Normalisation de la recherche : sans casse ni accents, « œ » = « oe », « æ » = « ae ». */
const norm = (s) => normaliser(s.replace(/œ/gi, 'oe').replace(/æ/gi, 'ae'));

/** Moins de 3 lettres : toute la liste (bornée). 3 lettres ou plus : seules les options dont CHAQUE mot saisi se trouve dans le libellé, le détail ou les mots de recherche. */
export function filtrerOptions(options, saisie) {
  const q = norm(saisie);
  const gardees = q.replace(/ /g, '').length < LETTRES_FILTRE
    ? options
    : options.filter((o) => correspondSaisie(saisie, [o.libelle, o.detail, o.recherche], { separateurs: true }));
  return { options: gardees.slice(0, OPTIONS_MAX), tronque: gardees.length > OPTIONS_MAX };
}

// ------------------------------------------------------------------ chantiers
/** Un chantier accepte de nouvelles factures s'il est en préparation ou en cours et non archivé (même règle que la base). */
export const chantierAcceptable = (c) => (c.statut === 'en_preparation' || c.statut === 'en_cours') && c.archive !== true;

/** Pourquoi un chantier est fermé, en un mot (null s'il est acceptable). */
export function raisonChantierFerme(c) {
  if (c.archive === true) return 'archivé';
  if (c.statut === 'termine') return 'terminé';
  if (c.statut === 'suspendu') return 'suspendu';
  return null;
}

/** Phrase affichée quand le chantier choisi n'accepte plus de factures : même ton que les réponses du serveur. */
export const phraseChantierFerme = (c) => {
  const r = raisonChantierFerme(c);
  return r ? `Ce chantier est ${r} : choisis un autre chantier.` : null;
};

/** Morceaux d'adresse qui ne sont pas une ville (bâtiment, lot, zone d'activité, pays). */
const PAS_UNE_VILLE = /^(bat|batiment|lot|zone|za|zi|france)\b/;

/** AD3 : un nombre de 5 chiffres précédé de « CS », « BP », « TSA », « Cedex » ou « boîte postale » est un numéro de boîte postale, jamais un code postal
 *  (même règle que `codesPostauxDe` de la lecture, functions/src/base/lecture-factures/moteur.js ; un test compare les deux). */
const AVANT_BOITE_POSTALE = /(?:\b(?:cs|b\.?\s?p\.?|tsa|cedex)|bo[iî]te postale)\s*[:.°n]*\s*$/i;

/** Le code postal et la ville d'une adresse en une ligne : le premier code postal à 5 chiffres suivi d'un texte (jamais un numéro de boîte postale), sinon null. */
export function lieuDeAdresse(adresse) {
  const t = String(adresse ?? '');
  for (const m of t.matchAll(/\b(\d{5})\s+([^,;\n\d]+)/g)) {
    if (AVANT_BOITE_POSTALE.test(t.slice(Math.max(0, m.index - 20), m.index))) continue;
    const v = m[2].trim();
    if (v) return { code_postal: m[1], ville: v };
  }
  return null;
}

/** Ville de l'adresse lue sur la facture : le texte qui suit un code postal à 5 chiffres (jamais un numéro de boîte postale : AD3), sinon null. */
export function villeDeAdresse(adresse) {
  return lieuDeAdresse(adresse)?.ville ?? null;
}

/** Ville d'un chantier, tirée de son adresse : le texte après le code postal, sinon le dernier segment après une virgule, sinon null. « Cedex 03 » est retiré ; bât, lot, zone, ZA, ZI, France ne sont pas des villes. */
export function villeChantier(adresse) {
  const nette = (v) => {
    const t = (v ?? '').replace(/\s+cedex\b.*$/i, '').trim();
    return t && !PAS_UNE_VILLE.test(norm(t)) ? t : null;
  };
  const apresCodePostal = nette(villeDeAdresse(adresse));
  if (apresCodePostal) return apresCodePostal;
  const segments = (adresse ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (segments.length < 2) return null;
  const dernier = segments[segments.length - 1];
  return /\d/.test(dernier) ? null : nette(dernier);
}

/** Première ligne d'un chantier : « Nom · Ville » (la ville seulement si l'adresse en donne une et si le nom ne la contient pas déjà). */
export function libelleChantier(c) {
  const ville = villeChantier(c.adresse);
  return ville && !norm(c.nom).includes(norm(ville)) ? `${c.nom} · ${ville}` : c.nom;
}

/** Découpe un texte pour mettre en évidence ce qui correspond à la saisie (chaque mot de 2 lettres ou plus, sans casse ni accents). Sous 3 lettres : aucun surlignage. Renvoie [{ texte, trouve }]. */
export function decouperSurligne(texteBrut, saisie) {
  const texte = texteBrut.normalize('NFC');
  const mots = norm(saisie).split(' ').filter((m) => m.length >= 2);
  if (norm(saisie).replace(/ /g, '').length < LETTRES_FILTRE || mots.length === 0) return [{ texte, trouve: false }];
  let plat = '';
  const origine = [];
  const lettres = Array.from(texte);
  lettres.forEach((c, i) => {
    const e = c.replace(/œ/gi, 'oe').replace(/æ/gi, 'ae').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    for (const x of Array.from(e)) { plat += x; origine.push(i); }
  });
  const marque = new Array(lettres.length).fill(false);
  for (const m of mots) for (let i = plat.indexOf(m); i >= 0; i = plat.indexOf(m, i + 1)) for (let k = i; k < i + m.length; k++) marque[origine[k]] = true;
  // Un sigle (« xyz » dans « X.Y.Z. ») : surligné avec ses points et ses espaces.
  const sansSigle = sansPoints(texte);
  for (const m of new Set(formesDeSaisie(saisie).flatMap((f) => f.split(' ')))) {
    const s = m.length >= 2 && !plat.includes(m) && sansSigle.includes(m) ? motifSigle(m).exec(plat) : null;
    if (s) for (let k = s.index; k < s.index + s[0].length; k++) marque[origine[k]] = true;
  }
  const segments = [];
  lettres.forEach((c, i) => {
    const dernier = segments[segments.length - 1];
    if (dernier && dernier.trouve === marque[i]) dernier.texte += c;
    else segments.push({ texte: c, trouve: marque[i] });
  });
  return segments;
}

export function optionsChantiers(chantiers) {
  return [...chantiers]
    .sort((a, b) => normaliser(a.nom).localeCompare(normaliser(b.nom), 'fr'))
    .map((c) => ({ id: c.id, libelle: libelleChantier(c), detail: [c.code, c.client, c.adresse?.trim()].filter(Boolean).join(' · ') || undefined, recherche: `${c.code ?? ''} ${c.client ?? ''} ${c.adresse ?? ''}`, grise: raisonChantierFerme(c) ?? undefined, cleFavori: c.id }));
}

// ------------------------------------------------------------------ agences
export const sirenDeAgence = (a) => a.fournisseur?.siren ?? (a.siret ? a.siret.slice(0, 9) : null);

/** Une agence fusionnée est remplacée par sa cible (jamais de chaîne : la base l'interdit). Renvoie l'agence elle-même si elle n'est pas fusionnée ou si la cible est inconnue. */
export function agenceEffective(a, toutes) {
  if (!a.fusionne_dans) return a;
  return toutes.find((x) => x.id === a.fusionne_dans) ?? a;
}

/** Agences proposées au choix : actives et non fusionnées. */
export const agencesProposables = (toutes) => toutes.filter((a) => a.actif && !a.fusionne_dans);

// F1 (26/12/2026) : choisir l'agence d'un AUTRE fournisseur rangeait la facture chez lui sans le dire.
const sirenDeFacture = (f) => (/^\d{9}$/.test(String(f?.fournisseur_siren ?? '').trim()) ? String(f.fournisseur_siren).trim() : sirenDe(f?.extraction));
const sirensDeAgence = (a) => [a?.fournisseur?.siren, a?.siret?.slice(0, 9)].filter(Boolean);
const nomsDe = (f, a) => [String(f?.fournisseur ?? '').trim(), String(a?.fournisseur?.nom ?? '').trim()];

/** L'agence est-elle du fournisseur de la facture ? Même SIREN, ou même nom, ou agence déjà enregistrée ; rien de lu (ni SIREN ni nom) : la personne seule sait. */
export function agenceDuFournisseur(f, a) {
  if (!a.fournisseur || (f.etablissement_id && a.id === f.etablissement_id)) return true; // sans fiche : rien ne dit qu'elle est à un autre
  const siren = sirenDeFacture(f);
  if (siren && sirensDeAgence(a).includes(siren)) return true;
  const [lu, nom] = nomsDe(f, a);
  if (!siren && !lu) return true;
  return Boolean(lu && nom) && nomsCoherents(lu, nom);
}

/** Refus du serveur : seulement quand c'est PROUVÉ (deux SIREN différents et deux noms différents) ; un nom différent seul reste un avertissement. */
export function agenceDUnAutreFournisseur(f, a) {
  const siren = sirenDeFacture(f);
  return Boolean(siren) && sirensDeAgence(a).length > 0 && !agenceDuFournisseur(f, a);
}

/** `facture` (à traiter seulement) : ses agences seulement. */
export function optionsAgences(toutes, facture = null) {
  return agencesProposables(toutes)
    .filter((a) => !facture || agenceDuFournisseur(facture, a))
    .map((a) => ({
      id: a.id,
      libelle: libelleAgence(a),
      detail: a.siret ? `SIRET ${a.siret}` : 'Sans SIRET',
      recherche: `${a.nom_agence ?? ''} ${a.ville ?? ''} ${a.siret ?? ''} ${sirenDeAgence(a) ?? ''} ${a.fournisseur?.nom ?? ''}`,
      cleFavori: sirenDeAgence(a) ?? undefined, // l'étoile d'une agence est celle de son ENTREPRISE (SIREN) : toutes les agences de l'entreprise s'allument ensemble
    }))
    .sort((x, y) => normaliser(x.libelle).localeCompare(normaliser(y.libelle), 'fr'));
}

/**
 * Agence suggérée pour une facture (suggestion seulement : l'utilisateur a toujours le dernier mot).
 *  1. l'agence dont le SIRET est celui lu sur la facture ;
 *  2. sinon, parmi les agences du même SIREN, celle dont la ville se retrouve dans l'adresse lue (une seule, sinon on ne devine pas) ;
 *  3. sinon, s'il n'y a qu'une seule agence connue pour ce SIREN, celle-ci ;
 *  4. sinon la dernière agence utilisée : celle de la facture ACCEPTÉE la plus récente du même SIREN ;
 *  5. sinon rien (null).
 * AG-C : si le dépôt imprimé est dans une AUTRE ville que l'agence ainsi trouvée, rien n'est proposé (voir `preselectionAgenceAvecRegle`).
 * Seules les agences actives sont proposées : une agence fusionnée est remplacée par sa cible. `memeFournisseur` null (lecture en échec ou limite atteinte) : la règle 4 est sautée, on ne devine jamais.
 */
export function preselectionAgence(extraction, agences, memeFournisseur = null) {
  return preselectionAgenceAvecRegle(extraction, agences, memeFournisseur)?.id ?? null;
}

/**
 * B1a (22/12/2026) : l'agence RETENUE d'une facture, LA règle du contrôle « Agence du fournisseur » (fiche avant tout choix, liste, statut rangé, assistant) : celle rangée en base,
 * sinon celle que `preselectionAgence` propose ; null sinon. L'agence n'est écrite en base qu'à « Accepter » : sans la proposition, presque toute la liste serait orange.
 * `agences` null (illisibles) : seulement celle de la base (le contrôle est alors gris).
 */
export function agenceRetenue(f, agences, memeFournisseur = null) {
  if (f?.etablissement_id) return f.etablissement_id;
  return Array.isArray(agences) ? preselectionAgence(f?.extraction, agences, memeFournisseur) : null;
}

/**
 * AG1a (22/12/2026) : le SIRET lu qui compte pour CHOISIR l'agence : 14 chiffres dont la clé de contrôle est juste, ou que porte une agence connue (la base ne contrôle pas la clé
 * d'une agence) ; '' sinon. Un numéro impossible est une erreur de lecture : il ne dit rien de l'établissement, il est traité comme s'il n'avait pas été lu. La ligne
 * « SIRET du fournisseur » des contrôles, elle, le dit toujours invalide. La Poste : ses SIRET sont acceptés par `siretValide`, donc jamais ignorés.
 */
export function siretPourAgence(extraction, agences) {
  const lu = String(extraction?.fournisseur?.siret ?? '').replace(/\D/g, '');
  if (lu.length !== 14) return '';
  return siretValide(lu) || (agences ?? []).some((a) => a.siret === lu) ? lu : '';
}

/** La même règle que `preselectionAgence`, qui dit en plus PAR QUELLE règle (1 à 4) l'agence est trouvée : { id, regle } ou null. AD3 : le secours par le SIRET range la règle.
 *  AG-C (22/12/2026) : un fournisseur peut imprimer le même SIRET pour tous ses dépôts. Quand le dépôt lu est dans une autre ville que l'agence trouvée (quelle que soit la règle),
 *  on ne propose RIEN, et surtout pas la règle suivante : elle redonnerait souvent la même agence. Pas de dépôt lu, ou agence sans ville : comme avant. */
export function preselectionAgenceAvecRegle(extraction, agences, memeFournisseur = null) {
  const trouvee = agenceParLesRegles(extraction, agences, memeFournisseur);
  const depot = trouvee ? depotLu(extraction) : null;
  if (!depot) return trouvee;
  const agence = agences.find((a) => a.id === trouvee.id);
  return villeComparable(agence?.ville) !== '' && !agenceAuDepot(agence, depot) ? null : trouvee;
}

/** Les règles 1 à 4 seules, sans regarder le dépôt : à n'appeler que par `preselectionAgenceAvecRegle`. */
function agenceParLesRegles(extraction, agences, memeFournisseur) {
  const actives = agencesProposables(agences);
  const effective = (a) => { const e = agenceEffective(a, agences); return actives.some((x) => x.id === e.id) ? e : null; };
  const siretLu = siretPourAgence(extraction, agences); // 14 chiffres, ou '' (rien de lu, ou numéro impossible)
  const sirenLu = sirenDe(extraction);

  // 1. SIRET
  if (siretLu) {
    const a = agences.find((x) => x.siret === siretLu);
    const e = a ? effective(a) : null;
    if (e) return { id: e.id, regle: 1 };
  }
  if (!sirenLu) return null;
  // Vrai SIRET lu mais inconnu : le prix dépend de l'agence, on ne propose jamais une agence au SIRET différent (seules les agences sans SIRET restent possibles).
  const duSiren = actives.filter((a) => sirenDeAgence(a) === sirenLu && !(siretLu && a.siret));

  // 2. même SIREN + ville de l'adresse lue
  const adresseBrute = extraction?.fournisseur?.adresse ?? '';
  const villeLue = villeDeAdresse(adresseBrute);
  const adresse = normaliser(villeLue ?? adresseBrute);
  if (adresse) {
    const memeVille = duSiren.filter((a) => { const v = normaliser(a.ville ?? ''); return v !== '' && ` ${adresse} `.includes(` ${v} `); });
    if (memeVille.length === 1) return { id: memeVille[0].id, regle: 2 };
  }
  // 3. une seule agence pour ce SIREN
  if (duSiren.length === 1) return { id: duSiren[0].id, regle: 3 };
  // 4. dernière agence utilisée par une facture acceptée du même SIREN
  if (memeFournisseur) {
    const dernieres = memeFournisseur
      .filter((f) => f.statut === 'acceptee' && f.etablissement_id)
      .sort((a, b) => (b.date_decision ?? '').localeCompare(a.date_decision ?? ''));
    for (const f of dernieres) {
      const a = agences.find((x) => x.id === f.etablissement_id);
      const e = a ? effective(a) : null;
      if (e && sirenDeAgence(e) === sirenLu && !(siretLu && e.siret)) return { id: e.id, regle: 4 };
    }
  }
  // 5. vide
  return null;
}

// ------------------------------------------------------------------ AD3 : l'agence trouvée par le logiciel d'après le DÉPÔT imprimé (22/12/2026)
/** Une ville comparable : sans casse, accents, tirets ni apostrophes, sans « Cedex … » ni « France » ; « St » = « Saint », « Ste » = « Sainte ».
 *  MÊME règle que `villeComparable` de la lecture (functions/src/base/lecture-factures/moteur.js) : un test compare les deux sur les mêmes cas. */
export const villeComparable = (v) => normaliser(String(v ?? '').replace(/['’`]/g, ''))
  .replace(/\bcedex\b(?: \d+)?/g, ' ').replace(/\bfrance\b/g, ' ').replace(/\bste\b/g, 'sainte').replace(/\bst\b/g, 'saint').replace(/\s+/g, ' ').trim();

/** Deux villes sont-elles la même (comparées par `villeComparable`) ? Une ville vide n'est jamais la même qu'une autre. */
export function memeVille(a, b) {
  const x = villeComparable(a);
  return x !== '' && x === villeComparable(b);
}

/** Une agence est-elle au lieu du dépôt ? Même ville ET, si l'agence a un code postal, le même code postal (deux communes du même nom ne se confondent pas). */
export const agenceAuDepot = (agence, depot) => memeVille(agence?.ville, depot?.ville) && (!agence?.code_postal || agence.code_postal === depot?.code_postal);

/** Les raisons rangées par le logiciel (liste fermée de la migration 149). */
export const RAISONS_AGENCE_TROUVEE = Object.freeze(['depot_une_agence', 'siret_secours']);
export const RAISONS_AGENCE_ABSTENTION = Object.freeze(['depot_plusieurs_agences', 'depot_sans_agence', 'agences_sans_ville', 'pas_de_depot_ni_siret', 'siret_plusieurs_villes', 'fournisseur_sans_agence']);
export const RAISONS_AGENCE = Object.freeze([...RAISONS_AGENCE_TROUVEE, ...RAISONS_AGENCE_ABSTENTION]);
/** Longueur maximale d'un texte imprimé rangé dans la preuve. */
export const PREUVE_TEXTE_MAX = 300;

/** Un texte imprimé, mis au propre pour la preuve : retours à la ligne et caractères de contrôle retirés, espaces resserrés, 300 caractères au plus ; vide : null. */
export function textePreuve(v) {
  if (v === null || v === undefined) return null;
  const t = String(v).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim();
  return t ? Array.from(t).slice(0, PREUVE_TEXTE_MAX).join('').trim() : null;
}

/** Le dépôt lu sur la facture, s'il est sûr : { code_postal (5 chiffres), ville (avec une lettre), adresse } ; sinon null (clé absente, null, ou mal formé). */
export function depotLu(extraction) {
  const d = extraction?.depot;
  if (!d || typeof d !== 'object' || Array.isArray(d)) return null;
  const cp = String(d.code_postal ?? '').replace(/\s/g, '');
  const ville = textePreuve(d.ville);
  if (!/^\d{5}$/.test(cp) || !ville || !/\p{L}/u.test(ville)) return null;
  return { code_postal: cp, ville, adresse: textePreuve(d.adresse) };
}

/**
 * Les villes de dépôt vues pour chaque SIRET imprimé, chez UN fournisseur (D5 du brief AD3) : `lignes` = [{ siret, code_postal, ville }] (une par facture de ce fournisseur qui porte un
 * SIRET de 14 chiffres ET un dépôt lu). Rend Map<siret, Set<ville comparable>>. Les factures sans dépôt lu ne comptent pas. Calcul fait une fois par fournisseur et par passage.
 */
export function villesParSiretDe(lignes) {
  const m = new Map();
  for (const l of lignes ?? []) {
    const siret = String(l?.siret ?? '').replace(/\D/g, '');
    const depot = depotLu({ depot: { code_postal: l?.code_postal, ville: l?.ville } });
    if (siret.length !== 14 || !depot) continue;
    (m.get(siret) ?? m.set(siret, new Set()).get(siret)).add(villeComparable(depot.ville));
  }
  return m;
}

/**
 * L'AGENCE D'UNE FACTURE D'APRÈS LE DÉPÔT IMPRIMÉ (brief « agence remplie toute seule, par le dépôt », § 2.2 ; PR AD3). Suggestion du logiciel : la personne a toujours le dernier mot.
 *  `extraction` : l'analyse du scan affiché ({ depot, fournisseur: { siret, siren, adresse } }) ; `agences` : celles du FOURNISSEUR de la facture (avec `code_postal` et
 *  `fournisseur.siren`) ; `villesParSiret` : Map<siret, Set<ville>> de ce fournisseur (villesParSiretDe), null si inconnue.
 * Rend { agence_id | null, raison, preuve } :
 *  1. aucune agence active : `fournisseur_sans_agence` (preuve : le dépôt lu, pour pré-remplir « Créer l'agence », ou null) ;
 *  2. pas de dépôt lu : secours = règles 1 à 3 de `preselectionAgence` (jamais la 4, « dernière agence utilisée ») ; interdit si ce SIRET a été vu avec des dépôts de deux villes
 *     ou plus (`siret_plusieurs_villes`) ; trouvée : `siret_secours` (preuve { regle, siret }) ; sinon `pas_de_depot_ni_siret` (preuve null) ;
 *  3. un dépôt lu (jamais de secours par le SIRET) : les agences au lieu du dépôt (agenceAuDepot) : une → `depot_une_agence` ; plusieurs → `depot_plusieurs_agences` ;
 *     aucune et aucune agence n'a de ville → `agences_sans_ville` ; aucune → `depot_sans_agence`. Preuve { code_postal, ville, adresse }.
 */
export function agenceParLeDepot(extraction, agences, { villesParSiret = null } = {}) {
  const toutes = Array.isArray(agences) ? agences : [];
  const actives = agencesProposables(toutes);
  const depot = depotLu(extraction);
  const preuveDepot = depot ? { code_postal: depot.code_postal, ville: depot.ville, adresse: depot.adresse } : null;
  const rendu = (agence_id, raison, preuve) => ({ agence_id, raison, preuve });
  if (!actives.length) return rendu(null, 'fournisseur_sans_agence', preuveDepot);
  if (!depot) {
    const siret = siretPourAgence(extraction, toutes) || null;
    if (siret && (villesParSiret?.get?.(siret)?.size ?? 0) >= 2) return rendu(null, 'siret_plusieurs_villes', { siret });
    const t = preselectionAgenceAvecRegle(extraction, toutes, null);
    if (t && t.regle >= 1 && t.regle <= 3) return rendu(t.id, 'siret_secours', siret ? { regle: t.regle, siret } : { regle: t.regle });
    return rendu(null, 'pas_de_depot_ni_siret', null);
  }
  const auDepot = actives.filter((a) => agenceAuDepot(a, depot));
  if (auDepot.length === 1) return rendu(auDepot[0].id, 'depot_une_agence', preuveDepot);
  if (auDepot.length > 1) return rendu(null, 'depot_plusieurs_agences', preuveDepot);
  if (actives.every((a) => villeComparable(a.ville) === '')) return rendu(null, 'agences_sans_ville', preuveDepot);
  return rendu(null, 'depot_sans_agence', preuveDepot);
}

/**
 * Les phrases d'une agence trouvée (ou non) par le logiciel : UN seul endroit, lu par l'assistant (AD3) et par l'écran (AD4). Jamais de prénom.
 * Rend { phrase (courte, sous la case), bulle (l'explication) } ; une raison inconnue : null.
 */
/** Longueur maximale de la ville imprimée dans une phrase ou une bulle. */
export const VILLE_PHRASE_MAX = 60;
export function phrasesAgenceTrouvee(raison, preuve) {
  const p = preuve && typeof preuve === 'object' ? preuve : {};
  // La ville imprimée, bornée à 60 caractères dans les phrases (relecture du 22/12) : une phrase sous une case reste courte.
  const villeCourte = (v) => { const x = textePreuve(v); return x ? Array.from(x).slice(0, VILLE_PHRASE_MAX).join('').trim() : null; };
  const ville = villeCourte(p.ville) ?? 'cette ville';
  const lieu = [textePreuve(p.code_postal), villeCourte(p.ville)].filter(Boolean).join(' ') || 'une adresse illisible';
  const changer = 'Tu peux la changer : ton choix passe toujours avant.';
  switch (raison) {
    case 'depot_une_agence': return { phrase: 'Trouvée par le logiciel d’après l’adresse du dépôt',
      bulle: `Le dépôt imprimé sur la facture est à ${lieu}. C’est la seule agence de ce fournisseur dans cette ville. ${changer}` };
    case 'siret_secours': {
      const bulles = {
        1: 'Aucun dépôt n’est imprimé sur la facture. Le SIRET imprimé est celui de cette agence.',
        2: 'Aucun dépôt n’est imprimé sur la facture. Le SIREN imprimé est celui de ce fournisseur, et c’est sa seule agence dans la ville de l’adresse imprimée.',
        3: 'Aucun dépôt n’est imprimé sur la facture. Le SIREN imprimé est celui de ce fournisseur, qui n’a qu’une agence.',
      };
      return { phrase: 'Trouvée par le logiciel d’après le SIRET', bulle: `${bulles[p.regle] ?? bulles[1]} ${changer}` };
    }
    case 'depot_sans_agence': return { phrase: `Aucune agence à ${ville}`,
      bulle: `Dépôt lu sur la facture : ${lieu}. Ce fournisseur n’a pas encore d’agence dans cette ville. Le logiciel ne crée jamais une agence tout seul : crée-la d’un clic, ou choisis-en une autre.` };
    case 'depot_plusieurs_agences': return { phrase: `Plusieurs agences à ${ville} : choisis-en une`,
      bulle: `Dépôt lu sur la facture : ${lieu}. Ce fournisseur a plusieurs agences dans cette ville : le logiciel ne choisit pas entre elles. Choisis la bonne.` };
    case 'agences_sans_ville': return { phrase: 'Les agences de ce fournisseur n’ont pas de ville enregistrée',
      bulle: `Dépôt lu sur la facture : ${lieu}. Les agences de ce fournisseur n’ont pas de ville enregistrée : le logiciel ne peut pas les comparer. Choisis l’agence, ou complète sa ville dans la fiche du fournisseur.` };
    case 'pas_de_depot_ni_siret': return { phrase: 'Pas d’adresse de dépôt lue et SIRET inconnu',
      bulle: 'Le logiciel n’a pas rempli l’agence : la facture n’imprime ni l’adresse d’un dépôt, ni un SIRET qui désigne une agence connue. Choisis l’agence dans la liste.' };
    case 'siret_plusieurs_villes': return { phrase: 'Le SIRET imprimé sert à des dépôts de plusieurs villes',
      bulle: 'Le logiciel n’a pas rempli l’agence : aucun dépôt n’est lu sur cette facture, et ce fournisseur imprime le même SIRET pour des dépôts de plusieurs villes : le SIRET ne dit pas d’où vient la marchandise. Choisis l’agence.' };
    case 'fournisseur_sans_agence': return { phrase: 'Ce fournisseur n’a pas encore d’agence',
      bulle: 'Ce fournisseur n’a pas encore d’agence : crée-la (les champs lus sur la facture sont pré-remplis).' };
    default: return null;
  }
}

// ------------------------------------------------------------------ reprise après une réouverture (068)
/** Ce qui peut encore être proposé parmi l'agence et le chantier d'avant la réouverture : une agence active (fusionnée : sa cible), un chantier qui accepte des factures.
 *  Un SIRET de 14 chiffres lu sur la facture qui désigne une AUTRE agence connue l'emporte : l'ancienne agence n'est pas reprise.
 *  Le reste vaut null (champ laissé comme d'habitude), jamais une erreur. */
export function repriseProposable(reprise, agences, chantiers, extraction = null) {
  const a = reprise?.etablissement_id ? agences?.find((x) => x.id === reprise.etablissement_id) : null;
  const e = a ? agenceEffective(a, agences) : null;
  const siretLu = String(extraction?.fournisseur?.siret ?? '').replace(/\D/g, '');
  const lue = siretLu.length === 14 ? agences?.find((x) => x.siret === siretLu) : null;
  const contredite = !!lue && !!e && agenceEffective(lue, agences).id !== e.id;
  const agence = e && !contredite && agencesProposables(agences).some((x) => x.id === e.id) ? e : null;
  const c = reprise?.chantier_id ? chantiers?.find((x) => x.id === reprise.chantier_id) : null;
  return { agence, chantier: c && chantierAcceptable(c) ? c : null };
}

// ------------------------------------------------------------------ création d'une agence
/** Ce que l'IA a lu sur la facture, pour pré-remplir la fenêtre « Créer l'agence » (le nom de l'agence est laissé vide : à choisir).
 *  AG1a : un SIRET de 14 chiffres à la clé fausse n'est pas pré-rempli (on ne crée pas d'un clic une agence au numéro impossible) ; le SIREN et la ville restent. */
export function champsAgenceDepuis(extraction) {
  const f = extraction?.fournisseur;
  const siret = String(f?.siret ?? '').replace(/\D/g, '');
  const siren = String(f?.siren ?? '').replace(/\D/g, '') || (siret.length === 14 ? siret.slice(0, 9) : '');
  return { nom_fournisseur: String(f?.nom ?? '').trim(), siret: siret.length === 14 ? siretPourAgence(extraction, []) : siret, siren, nom_agence: '', ville: villeDeAdresse(f?.adresse) ?? '' };
}

const chiffres = (v) => v.replace(/\D/g, '');

/** Contrôle de forme avant l'envoi (le serveur refait les mêmes contrôles). Renvoie une phrase française, ou null si tout va bien. */
export function verifierChampsAgence(c) {
  const siret = chiffres(c.siret), siren = chiffres(c.siren);
  if (c.siret.trim() && siret.length !== 14) return 'Le SIRET doit avoir 14 chiffres.';
  if (c.siren.trim() && siren.length !== 9) return 'Le SIREN doit avoir 9 chiffres.';
  if (siret && siren && !siret.startsWith(siren)) return 'Le SIRET doit commencer par le SIREN.';
  const sirenFinal = siren || (siret ? siret.slice(0, 9) : '');
  if (sirenFinal && !luhnValide(sirenFinal)) return 'Ce SIREN n’est pas valide (numéro impossible) : vérifie les chiffres.';
  if (!c.nom_fournisseur.trim()) return 'Indique le nom de l’entreprise.';
  if (!siret && !siren && !(c.nom_agence.trim() && c.ville.trim())) return 'Indique le SIRET de l’agence ou, à défaut, son nom avec le SIREN de l’entreprise ou la ville.';
  if (!siret && !c.nom_agence.trim()) return 'Sans SIRET, indique le nom de l’agence (par exemple « Agence Nord »).';
  // 149 (AD2) : le code postal est facultatif ; rempli, il a exactement 5 chiffres (les espaces sont acceptés : « 04 000 »).
  const cp = String(c.code_postal ?? '');
  if (cp.trim() && !/^\d{5}$/.test(cp.replace(/\s/g, ''))) return 'Le code postal doit avoir 5 chiffres.';
  return null;
}

/** Corps de l'action `creer_agence` : seulement les champs remplis ; jamais d'e-mail ni d'identifiant de personne (l'identité vient du ticket). */
export function corpsCreationAgence(c) {
  const corps = { nom_fournisseur: c.nom_fournisseur.trim() };
  if (chiffres(c.siret)) corps.siret = chiffres(c.siret);
  if (chiffres(c.siren)) corps.siren = chiffres(c.siren);
  if (c.nom_agence.trim()) corps.nom_agence = c.nom_agence.trim();
  if (c.ville.trim()) corps.ville = c.ville.trim();
  // 149 (AD2) : le code postal, seulement s'il est rempli (5 chiffres, espaces retirés). Le serveur le pose sur l'agence SEULEMENT si elle vient d'être créée.
  const cp = String(c.code_postal ?? '').replace(/\s/g, '');
  if (/^\d{5}$/.test(cp)) corps.code_postal = cp;
  return corps;
}
