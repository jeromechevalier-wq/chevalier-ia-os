// Logique pure de « l'application Factures » (27/11/2026, maquette v3 validée) : aucun import de la coque, aucun réseau, aucun écran. Se teste seule (tests/achatsfactures-appli.test.js).
// Ce fichier calcule : les durées des animations, l'alerte « IBAN changé récemment », la liste des fournisseurs du volet, le fournisseur d'une facture (connu ou nouveau),
// les chiffres du tableau de bord des factures et le bilan de fin de pile. Rien n'est inventé : une donnée absente donne « — » ou null, jamais un nombre deviné.
import { normaliserIban, sirenDe } from './controles.js';
import { centimesSignes, dateFr } from './logique.js';
import { CHAMPS_SOUS_CADENAS } from '../achatscommun/cles-metier.js';
// A53 (29/11/2026) : la logique de la fiche fournisseur (et du mode d'emploi de ses champs) vit dans achatscommun, pour que l'écran Fournisseurs ouvre la même fiche.
// Elle est DÉPLACÉE, pas réécrite, et redonnée ici à l'identique : rien ne change pour l'application Factures.
import {
  JOURS_ALERTE_IBAN, initiales, masquerIban, jourParis, changementDansConfirmations, ORDRE_ETATS_IBAN, ibansDuFournisseur, adresseLueDeLAgence, fournisseursDuVolet,
  motifChangementIban, texteHistoriqueIban, MESSAGE_IBAN_RETIRE, LIMITES_FICHES, nomRange, verifierFournisseurFiche, champsFournisseurModifies, verifierAgence,
  champsAgenceModifies, corpsAjoutAgence, preparerModeEmploi, lignesSelonModeEmploi, saisieSelonModeEmploi,
} from '../achatscommun/fiche-fournisseur-logique.js';

export {
  JOURS_ALERTE_IBAN, initiales, masquerIban, jourParis, changementDansConfirmations, ORDRE_ETATS_IBAN, ibansDuFournisseur, adresseLueDeLAgence, fournisseursDuVolet,
  motifChangementIban, texteHistoriqueIban, MESSAGE_IBAN_RETIRE, LIMITES_FICHES, nomRange, verifierFournisseurFiche, champsFournisseurModifies, verifierAgence,
  champsAgenceModifies, corpsAjoutAgence, preparerModeEmploi, lignesSelonModeEmploi, saisieSelonModeEmploi,
};

/** Les champs sous cadenas (A17), figés dans l'écran : la constante commune des Achats, redonnée ici pour le volet. */
export { CHAMPS_SOUS_CADENAS };

/**
 * « Valider à la suite » (la pile, pile.js) : DÉBRANCHÉE le 30/11/2026 (décision : un seul type d'affichage : le menu habituel, les listes et les fiches).
 * Le code reste en place. Interrupteur unique : à false, le bouton de la liste des factures disparaît (ecran.js) et l'adresse achatsfactures/pile ouvre la liste (index.js).
 * Pour rebrancher : remettre `true` ici (le bouton « Valider à la suite » et la route reviennent d'eux-mêmes), puis réécrire les tests « D » de tests/e2e/achatsfactures-pile.spec.js (pile débranchée) et retirer le crochet de test window.__pileFactures des tests.
 */
export const PILE_FACTURES_ACTIVE = false;

/** Vues de l'application (routes achatsfactures/<vue>) : la pile est l'accueil de l'appli (débranchée : voir PILE_FACTURES_ACTIVE). */
export const VUES_APPLI = Object.freeze(['pile', 'tableau', 'reglages']);

/** Durées des animations (ms), les mêmes que la maquette validée ; la feuille css/achatsfactures-appli.css porte les mêmes valeurs (verrou : tests/achatsfactures-appli.test.js). */
export const DUREES = Object.freeze({ tampon: 350, sortie: 700, passer: 550, entree: 450, annuler: 3200, pulse: 500, fin: 500 });
export const COURBE_ENTREE = 'cubic-bezier(.2,.8,.2,1)';

export const MOTIF_ANNULATION = 'Décision annulée tout de suite depuis la pile (bouton « Annuler »).';
export const LIMITES_CHANTIER = Object.freeze({ nom: 200, code: 40, client: 200, adresse: 300 });

const JOUR_MS = 24 * 3600 * 1000;

/** IBAN par groupes de 4 (lecture facile). */
export const ibanLisible = (iban) => (normaliserIban(iban) ?? '').replace(/(.{4})/g, '$1 ').trim();

/** SIREN d'une facture : la colonne, sinon ce que la lecture automatique a trouvé. */
export const sirenFacture = (f) => f?.fournisseur_siren ?? sirenDe(f?.extraction) ?? null;

/** Titre de l'alerte orange « IBAN changé récemment » au-dessus d'une facture (correction du 28/11/2026). Si la facture porte l'IBAN vérifié à la main (actif), le titre le dit,
 *  sans le dire « nouveau » (ce peut être l'ancien, resté confirmé) et en gardant le rappel « Vérifie avant de payer » (dernier rappel contre la fraude pendant 60 jours).
 *  `fo` : la fiche du volet (`fournisseursDuVolet`). */
export const TITRE_ALERTE_IBAN = 'IBAN changé récemment : vérifie avant de payer';
export function titreAlerteIban(f, fo) {
  const iban = f?.iban_normalise ?? normaliserIban(f?.extraction?.iban);
  const conf = fo?.confirmation;
  if (iban && conf && !conf.revoque_le && normaliserIban(conf.iban) === iban) return `IBAN changé récemment : cette facture porte l’IBAN vérifié à la main le ${dateFr(conf.confirme_le)}. Vérifie avant de payer.`;
  return TITRE_ALERTE_IBAN;
}

/** Le même calcul pour un SIREN, dans TOUTES les confirmations lues (table `chargerIbansConfirmes`) : celles du SIREN sont d'abord retenues. Sans SIREN : null. */
export function changementIbanRecent(ibans, siren, maintenant = new Date()) {
  if (!Array.isArray(ibans) || !siren) return null;
  return changementDansConfirmations(ibans.filter((c) => c.siren === siren), maintenant);
}

/** Texte comparé sans accents ni majuscules (recherche du volet, nom exact d'un fournisseur). */
export const sansAccents = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
export const correspond = (texte, recherche) => sansAccents(texte).includes(sansAccents(recherche));

/**
 * Le fournisseur enregistré d'une facture, ou null. Dans l'ordre : son SIREN ; sinon l'agence déjà reliée à la facture (`etablissement_id` : agence → fournisseur) ;
 * sinon, SEULEMENT quand le SIREN n'a pas été lu, le nom exact (sans accents ni majuscules) s'il désigne un seul fournisseur. Un SIREN lu mais inconnu ne se rattrape jamais par le nom
 * (même nom, autre SIREN : ce n'est peut-être pas la même entreprise).
 */
export function fournisseurDeFacture(f, liste) {
  if (!f || !Array.isArray(liste)) return null;
  const siren = sirenFacture(f);
  const parSiren = siren ? liste.find((x) => x.siren === siren) : null;
  if (parSiren) return parSiren;
  const parAgence = f.etablissement_id ? liste.find((x) => (x.agences ?? []).some((a) => a.id === f.etablissement_id)) : null;
  if (parAgence) return parAgence;
  if (siren) return null;
  const nom = sansAccents(f.fournisseur ?? f.extraction?.fournisseur?.nom);
  const memes = nom ? liste.filter((x) => sansAccents(x.nom) === nom) : [];
  return memes.length === 1 ? memes[0] : null;
}

/**
 * Ce que l'application sait du fournisseur d'une facture : { etat, fournisseur }.
 * 'connu' (il est enregistré) ; 'nouveau' (son SIREN est lu et n'est pas dans la table : on propose de l'ajouter) ;
 * 'non-reconnu' (SIREN non lu et rien ne le rattache à un fournisseur : on ne dit PAS « nouveau », il est peut-être déjà enregistré).
 */
export function etatFournisseurFacture(f, liste) {
  const fournisseur = fournisseurDeFacture(f, liste);
  if (fournisseur) return { etat: 'connu', fournisseur };
  return { etat: sirenFacture(f) ? 'nouveau' : 'non-reconnu', fournisseur: null };
}

// ------------------------------------------------------------------ chantier (fiche du volet)
/** Contrôle de forme des champs de texte d'un chantier modifiés depuis sa fiche (le serveur refait les mêmes). Phrase française, ou null. */
export function verifierChantierFiche(c) {
  const nom = (c.nom ?? '').trim();
  if (!nom) return 'Le nom du chantier est obligatoire.';
  if (nom.length > LIMITES_CHANTIER.nom) return `Le nom est trop long (${LIMITES_CHANTIER.nom} caractères au maximum).`;
  if ((c.client ?? '').trim().length > LIMITES_CHANTIER.client) return `Le client est trop long (${LIMITES_CHANTIER.client} caractères au maximum).`;
  if ((c.adresse ?? '').trim().length > LIMITES_CHANTIER.adresse) return `L’adresse est trop longue (${LIMITES_CHANTIER.adresse} caractères au maximum).`;
  return null;
}

/** `champs` de l'action `modifier_chantier` : SEULEMENT ce qui a changé ; un texte vidé = null (le nom ne se vide pas) ; jamais le code (A40 : il ne change jamais). Objet vide = rien à envoyer. */
export function champsChantierModifies(origine, c) {
  const r = {};
  const avant = (k) => String(origine[k] ?? '').trim();
  if (c.nom.trim() !== avant('nom')) r.nom = c.nom.trim();
  if (c.client.trim() !== avant('client')) r.client = c.client.trim() || null;
  if (c.adresse.trim() !== avant('adresse')) r.adresse = c.adresse.trim() || null;
  return r;
}

// ------------------------------------------------------------------ fiches fournisseur et agence, articles de référence (PR A18, migration 021)
/** Nom comparé d'un article de référence (comme la base : sans accents, sans majuscules, espaces et ponctuation rangés). */
export const nomCompare = (s) => sansAccents(s).replace(/[^a-z0-9]+/g, ' ').trim();
/** Contrôle d'un nouvel article de référence (mêmes textes que l'écran Articles). `references` : la liste déjà lue (nom en double). Phrase, ou null. */
export function verifierNouvelleReference({ nom, unite }, references = [], sauf = null) {
  const n = nomRange(nom);
  if (!n) return 'Écris un nom pour l’article de référence.';
  if (!nomCompare(n)) return 'Le nom doit contenir au moins une lettre ou un chiffre.';
  if (n.length > LIMITES_FICHES.reference) return `Le nom est trop long (${LIMITES_FICHES.reference} caractères au maximum).`;
  if (unite !== undefined) {
    const u = String(unite ?? '').trim();
    if (!u) return 'Indique l’unité de référence (par exemple sac, kg, m2 ou u).';
    if (u.length > LIMITES_FICHES.unite) return `L’unité est trop longue (${LIMITES_FICHES.unite} caractères au maximum).`;
  }
  if (references.some((r) => r.id !== sauf && nomCompare(r.nom) === nomCompare(n))) return MESSAGE_NOM_REFERENCE_PRIS;
  return null;
}
export const MESSAGE_NOM_REFERENCE_PRIS = 'Ce nom est déjà pris par un autre article de référence.';
/** La liste des articles de référence n'a pas pu être lue : « + Article » ne crée rien sans elle (le doublon ne se verrait pas). */
export const MESSAGE_REFERENCES_ILLISIBLES = 'La liste des articles de référence n’a pas pu être lue : rien n’a été créé. Réessaie dans un instant.';
/**
 * Relecture Fable PR 809 (O2) : `creer_article_reference` (005) rend l'article EXISTANT quand le nom est déjà pris, sans erreur. Il existait déjà si son identifiant
 * était dans la liste lue juste avant l'envoi, ou si l'article relu juste après n'a pas l'unité tapée (créé entre-temps ailleurs ; comme ecran-association.js).
 */
export function referenceExistaitDeja(id, unite, avant = [], relues = null) {
  if (!id) return false;
  if (avant.some((r) => r.id === id)) return true;
  const x = Array.isArray(relues) ? relues.find((r) => r.id === id) : null;
  return !!x && nomCompare(x.unite_reference) !== nomCompare(unite);
}

// ------------------------------------------------------------------ nouveau chantier (bouton « + Chantier » du volet, 28/11/2026)
// Copie de achatschantiers/logique.js (`verifierChantier(c, true)` et `corpsCreationChantier`), à garder identique : un module Achats n'importe pas un autre module.
// Le formulaire du volet n'a que nom, code (facultatif : vide = attribué par la base ; ensuite il ne change jamais, A40), client et adresse : le statut est toujours « en préparation » (comme le module Chantiers) ; le budget et les dates se règlent dans l'écran Chantiers.
// Verrou : tests/achatsfactures-appli.test.js compare ces deux fonctions à celles du module Chantiers sur les mêmes saisies.
export const STATUT_NOUVEAU_CHANTIER = 'en_preparation';

/** Contrôle de forme d'un nouveau chantier (le serveur refait les mêmes) : le code peut rester vide (la base l'attribue). Phrase française, ou null. */
export function verifierChantierCreation(c) {
  const nom = (c.nom ?? '').trim();
  if (!nom) return 'Le nom du chantier est obligatoire.';
  if (nom.length > LIMITES_CHANTIER.nom) return `Le nom est trop long (${LIMITES_CHANTIER.nom} caractères au maximum).`;
  if ((c.code ?? '').trim().length > LIMITES_CHANTIER.code) return `Le code est trop long (${LIMITES_CHANTIER.code} caractères au maximum).`;
  if ((c.client ?? '').trim().length > LIMITES_CHANTIER.client) return `Le client est trop long (${LIMITES_CHANTIER.client} caractères au maximum).`;
  if ((c.adresse ?? '').trim().length > LIMITES_CHANTIER.adresse) return `L’adresse est trop longue (${LIMITES_CHANTIER.adresse} caractères au maximum).`;
  return null;
}

/** Corps de `creer_chantier` : clés à plat (liste blanche du serveur), seulement les champs remplis, statut « en préparation ». Jamais d'identité. Code facultatif (vide = la base l'attribue ; ensuite il ne change jamais, A40). */
export function corpsCreationChantier(c) {
  const corps = { nom: (c.nom ?? '').trim(), statut: STATUT_NOUVEAU_CHANTIER };
  if ((c.code ?? '').trim()) corps.code = c.code.trim();
  if ((c.client ?? '').trim()) corps.client = c.client.trim();
  if ((c.adresse ?? '').trim()) corps.adresse = c.adresse.trim();
  return corps;
}

export const LIBELLE_STATUT_CHANTIER = Object.freeze({ en_preparation: 'En préparation', en_cours: 'En cours', suspendu: 'Suspendu', termine: 'Terminé' });

// ------------------------------------------------------------------ tableau de bord des factures
/** Numéro de semaine ISO d'une date (AAAA-MM-JJ) : { annee, semaine }. */
export function semaineIso(jour) {
  const [a, m, j] = jour.split('-').map(Number);
  const d = new Date(Date.UTC(a, m - 1, j));
  const jourSemaine = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - jourSemaine);
  const debut = Date.UTC(d.getUTCFullYear(), 0, 1);
  return { annee: d.getUTCFullYear(), semaine: Math.ceil(((d.getTime() - debut) / JOUR_MS + 1) / 7) };
}

/**
 * Chiffres du tableau de bord, calculés sur la liste des factures déjà lue (aucune autre source) : à valider (non archivées), acceptées et refusées ce mois (date de la décision, heure de Paris),
 * montant TTC accepté ce mois (avoirs en négatif, en centimes), délai moyen entre l'arrivée et l'acceptation (jours ; null si aucune), les 3 fournisseurs du mois et le montant accepté des 4 dernières semaines.
 */
export function chiffresTableau(factures, maintenant = new Date()) {
  const aujourdhui = jourParis(maintenant.toISOString());
  const mois = aujourdhui.slice(0, 7);
  const decidees = factures.filter((f) => f.date_decision && jourParis(f.date_decision)?.slice(0, 7) === mois);
  const acceptees = decidees.filter((f) => f.statut === 'acceptee');
  const delais = acceptees.map((f) => (Date.parse(f.date_decision) - Date.parse(f.created_at)) / JOUR_MS).filter((n) => Number.isFinite(n) && n >= 0);
  const parFournisseur = new Map();
  for (const f of acceptees) { const nom = f.fournisseur?.trim() || 'Fournisseur inconnu'; parFournisseur.set(nom, (parFournisseur.get(nom) ?? 0) + centimesSignes(f)); }
  const semaines = [];
  for (let i = 3; i >= 0; i -= 1) {
    const [a, m, j] = aujourdhui.split('-').map(Number);
    const jour = new Date(Date.UTC(a, m - 1, j - 7 * i)).toISOString().slice(0, 10);
    const s = semaineIso(jour);
    semaines.push({ ...s, libelle: `S${s.semaine}`, centimes: 0 });
  }
  for (const f of factures) {
    if (f.statut !== 'acceptee' || !f.date_decision) continue;
    const s = semaineIso(jourParis(f.date_decision));
    const cible = semaines.find((x) => x.annee === s.annee && x.semaine === s.semaine);
    if (cible) cible.centimes += centimesSignes(f);
  }
  return {
    mois,
    aValider: factures.filter((f) => f.statut === 'a_valider' && !f.archivee_le).length,
    accepteesMois: acceptees.length,
    refuseesMois: decidees.filter((f) => f.statut === 'refusee').length,
    centimesMois: acceptees.reduce((s, f) => s + centimesSignes(f), 0),
    delaiMoyenJours: delais.length ? delais.reduce((s, n) => s + n, 0) / delais.length : null,
    top3: [...parFournisseur.entries()].map(([nom, centimes]) => ({ nom, centimes })).sort((a, b) => b.centimes - a.centimes || a.nom.localeCompare(b.nom, 'fr')).slice(0, 3),
    semaines,
  };
}

const MOIS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
/** « Novembre 2026 » pour « 2026-11 ». */
export const libelleMois = (mois) => `${MOIS[Number(mois.slice(5, 7)) - 1] ?? ''} ${mois.slice(0, 4)}`.trim();
export const eurosCentimes = (c) => (c / 100).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
export const delaiLisible = (jours) => (jours === null ? '—' : `${jours.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} jour${jours >= 2 ? 's' : ''}`);

// ------------------------------------------------------------------ bilan de fin de pile
/** Décisions du jour (heure de Paris), lues dans la liste des factures : { acceptees, refusees, centimes }. */
export function bilanDuJour(factures, maintenant = new Date()) {
  const aujourdhui = jourParis(maintenant.toISOString());
  const duJour = factures.filter((f) => f.date_decision && jourParis(f.date_decision) === aujourdhui);
  const acceptees = duJour.filter((f) => f.statut === 'acceptee');
  return { acceptees: acceptees.length, refusees: duJour.filter((f) => f.statut === 'refusee').length, centimes: acceptees.reduce((s, f) => s + centimesSignes(f), 0) };
}

/** Phrase du bilan : « 3 factures traitées aujourd’hui · 2 validées (1 541,40 €) · 1 refusée ». `quand` : « aujourd’hui » ou « pendant cette séance ». */
export function texteBilan({ acceptees, refusees, centimes }, quand = 'aujourd’hui') {
  const n = acceptees + refusees;
  if (n === 0) return `Aucune facture traitée ${quand}.`;
  const morceaux = [`${n} facture${n > 1 ? 's' : ''} traitée${n > 1 ? 's' : ''} ${quand}`];
  if (acceptees) morceaux.push(`${acceptees} validée${acceptees > 1 ? 's' : ''} (${eurosCentimes(centimes)})`);
  if (refusees) morceaux.push(`${refusees} refusée${refusees > 1 ? 's' : ''}`);
  return morceaux.join(' · ');
}

// ------------------------------------------------------------------ Mode d'emploi de la base (PR 2b, 27/11/2026 ; migration 013, outils/base/REGLES.md règles 23 et 24)
// La base dit, pour chaque table, si la personne peut créer (« + ») et, pour chaque champ, s'il se modifie et la phrase du cadenas. LA BASE FAIT FOI : l'écran ne décide plus.
// Sans mode d'emploi (null : ancienne base, migrations pas appliquées, porte pas republiée), l'écran reste EXACTEMENT comme avant.
// Limite assumée : l'écran n'ouvre jamais un champ qu'il ne sait pas écrire (aucune action métier pour lui) ; le mode d'emploi peut fermer un champ, poser son cadenas, retirer un « + ».

/** Table de la base derrière chaque liste du volet. */
export const OBJET_DU_VOLET = Object.freeze({ fournisseurs: 'fournisseurs', chantiers: 'chantiers', articles: 'articles_fournisseur' });
// A53 : `preparerModeEmploi`, `lignesSelonModeEmploi` et `saisieSelonModeEmploi` (la fiche fournisseur s'en sert) sont dans achatscommun/fiche-fournisseur-logique.js, redonnés plus haut.

/**
 * Le « + » d'une liste : `defaut` (ce que fait l'écran aujourd'hui) sans mode d'emploi ou sans ligne pour cette table ; sinon la base : « + » seulement si elle l'autorise ET si l'écran le
 * sait faire (`defaut` vrai). Renvoie { montrer, phrase }.
 */
export function plusSelonModeEmploi(mode, objet, defaut) {
  const o = mode?.get(objet);
  if (!o) return { montrer: defaut, phrase: null };
  return { montrer: defaut && o.creer, phrase: o.creer ? null : o.phrase };
}

