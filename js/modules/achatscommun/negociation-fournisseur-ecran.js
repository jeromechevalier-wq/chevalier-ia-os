// Code partagé des modules Achats (NG3, 18/12/2026, dessins validés le 17/12 : pages 3 à 5) : la PARTIE PURE du cadre « Négociations chez ce fournisseur » devenu un écran de négociation :
// les deux chiffres, la barre des 4 étapes, « À faire maintenant », le fil daté d'un article, le tri des hausses à décider (euros perdus sur un an), les petites hausses (« Accepter les N »),
// le score « Avant / Il voulait / Tu obtiens » et le libellé du bouton. Aucun DOM, aucun réseau, AUCUN calcul nouveau en base : les montants viennent de `hausse-an.js` (le même calcul que partout),
// les dates de la base ; ce fichier choisit, trie, partage et met en mots (calculs simples seulement : somme, tri, seuil, pourcentage, date + 7 jours). Testé par node
// (tests/achatscommun-negociation-ecran.test.js). Règles de Jérôme : jamais « refusé » ni « perdu » pour une négociation (« Perdu / an » désigne des euros) ; un prix plus cher est accepté
// sans blocage ; une donnée manquante est DITE (« – » + ⓘ, raison entière) ; aucun prénom.
import { formater, nombre } from './formats-prix.js';
import { jourParis, prixEnvoye } from './qui-quand.js';
import { sansContactsAnnules, JOURS_SANS_NOUVELLES, BULLE_SANS_NOUVELLES_ILLISIBLE } from './negociations.js';
import { ecartFort } from './ecarts.js';
import { sommeHausse } from './hausse-an.js';
import { dernierContact, avertissementsPrix, trierParPerdu, TEXTES_SIMPLE } from './negociation-fournisseur-simple.js';

/** Les hausses de MOINS de ce montant par an sont « petites » : repliées sur une ligne, « Accepter les N ». Une seule constante, aussi lue par « À faire maintenant ». */
export const SEUIL_PETITE_HAUSSE = 50;
/** Le plafond d'un lot « Accepter les N » (la porte accepter_hausses refuse au-delà, `functions/src/coeur/hausses-lot.js` : un test node vérifie que les deux disent le même nombre). */
export const LOT_ACCEPTER_MAX = 25;
/** « En cours de lecture » : le nombre de lignes du fil avant le repli « voir les N plus anciennes ». */
export const LIGNES_FIL_VISIBLES = 6;

export const TEXTES_ECRAN = Object.freeze({
  titreEnCours: 'En négociation',
  titreADecider: 'À décider',
  triADecider: 'triées par euros perdus sur un an',
  chiffreCours: 'En jeu dans les négociations en cours',
  chiffreAutres: 'En jeu si tu ouvres les autres',
  parAn: ' / an',
  aucunArticle: 'aucun article en négociation',
  aucuneHausse: 'aucune hausse à décider',
  bulleChiffre: 'Ce que les hausses des articles {quoi} te coûtent en plus sur un an : (prix d’aujourd’hui − prix du début de la période) × ce que tu achètes en un an.',
  quoiCours: 'en négociation',
  quoiAutres: 'à décider',
  statutsNonLus: 'Pas disponible pour l’instant : les hausses à décider n’ont pas pu être comptées.',
  discussionsNonLues: 'Pas disponible pour l’instant : les négociations en cours n’ont pas pu être lues.',
  aucunArticleCadre: 'Aucun article en négociation.',
  aucuneHausseCadre: 'Aucune hausse à décider.',
  faireMaintenant: 'À faire maintenant : ',
  rienAFaire: 'Rien à faire maintenant chez ce fournisseur.',
  commencer: 'Commencer ↓',
  noterReponse: 'Noter sa réponse ↓',
  etapes: Object.freeze(['Décider', 'Contacter', 'Sa réponse', 'Gagné']),
  rienADecider: 'rien à décider',
  rienAContacter: 'rien à contacter',
  rienAttendre: 'rien à attendre',
  attendue: 'attendue',
  motFait: 'fait',
  motAFaire: 'à faire',
  gagneNonCalculable: 'Économies pas calculables : pas assez de données pour le calculer.',
  gagneNonLu: 'Pas disponible pour l’instant : les négociations terminées n’ont pas pu être lues.',
  filHausse: 'Hausse vue',
  filMise: 'Mise « À négocier »',
  filHausseMise: 'Hausse vue, mise « À négocier »',
  filContacte: 'Fournisseur contacté',
  filCopie: ' (message copié)',
  filRelance: `⚠ à relancer (${JOURS_SANS_NOUVELLES} jours sans nouvelles)`,
  filAttente: 'En attente de sa réponse',
  filAContacter: 'À contacter',
  filReponse: 'Sa réponse',
  ouvrirFacture: 'Ouvrir la facture',
  voirAnciennes: (n) => `voir les ${n} plus anciennes`,
  colArticle: 'Article',
  colPrix: 'Prix avant → après',
  colPct: '%',
  colPerdu: 'Perdu / an',
  hausseForte: 'hausse forte : 5 % ou plus',
  avant: 'Avant',
  voulait: 'Il voulait',
  obtient: 'Tu obtiens',
  bulleScore: '(Il voulait − tu obtiens) × ce que tu achètes en un an. Le chiffre définitif est calculé à l’enregistrement.',
  bullePasPlusBas: 'Le prix noté n’est pas plus bas que ce qu’il voulait : il est accepté, sans économie.',
  quantiteInconnue: 'Quantité annuelle inconnue : pas d’achat sur la période.',
  fermer: (prix) => `Fermer la négociation à ${prix}`,
  fermerPlusieurs: (n) => `Enregistrer et fermer ${n} négociations`,
  accepterUne: 'Accepter la hausse',
  acceptees: (n) => (n > 1 ? `${n} nouveaux prix acceptés.` : '1 nouveau prix accepté.'),
  porteAbsente: 'Pas disponible pour l’instant.',
  historiqueNonLu: 'Pas disponible pour l’instant : l’historique n’a pas pu être lu.',
  historiqueVide: 'Aucun événement pour l’instant.',
});

// ------------------------------------------------------------------ Les petits outils
const pluriel = (n, un, plusieurs) => `${n} ${n > 1 ? plusieurs : un}`;
/** « 1 320 € » (arrondi à l'euro) : le même format partout. */
export const eur0 = (n) => formater(Math.round(n), 'euros0');
/** Le jour de Paris AAAA-MM-JJ d'un horodatage, d'un jour ou d'une Date ; null si illisible. */
const jourDe = (v) => { const j = jourParis(v instanceof Date ? v.toISOString() : v); return /^\d{4}-\d{2}-\d{2}$/.test(j) ? j : null; };
const plusJours = (jour, n) => { const d = new Date(`${jour}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const ecartJours = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
/** « 18/12 » d'un jour AAAA-MM-JJ. */
export const jjmm = (jour) => (typeof jour === 'string' && /^\d{4}-\d{2}-\d{2}/.test(jour) ? `${jour.slice(8, 10)}/${jour.slice(5, 7)}` : '');
const parNom = (a, b) => String(a.nom ?? '').localeCompare(String(b.nom ?? ''), 'fr');

// ------------------------------------------------------------------ Les deux chiffres (§5.1)
/**
 * Partage de l'ancien total « Leurs hausses te coûtent… » en DEUX sommes du MÊME calcul (`sommeHausse`) : les articles « à négocier » et « en négociation » d'un côté, les articles « à décider »
 * de l'autre. Leur total est celui de `hausseFournisseur` (mêmes statuts en cours, un test le verrouille). `statuts` : `ligne.statuts` de la Map des statuts (ou null : non lus) ;
 * `details` : de lireDetailsHausse (ou null). Rend { lu, enCours, aDecider }, chacun { nb, total (null : aucun article calculable), sansCalcul, raisons }.
 */
export function deuxChiffres({ statuts, details } = {}) {
  if (!statuts) return { lu: false, enCours: null, aDecider: null };
  const somme = (noms) => {
    const articles = noms.flatMap((s) => (statuts[s] ?? []).map((a) => ({ statut: s, id: String(a.id) })));
    return { nb: articles.length, ...(articles.length ? sommeHausse(articles, details) : { total: 0, sansCalcul: 0, raisons: [] }) };
  };
  return { lu: true, enCours: somme(['a_negocier', 'en_negociation']), aDecider: somme(['a_decider']) };
}
/** « 1 320 € / an », ou null quand aucun article n'est calculable (la vue écrit « – ⓘ »). */
export const texteChiffre = (x) => (x && x.total !== null ? `${eur0(x.total)}${TEXTES_ECRAN.parAn}` : null);
/** La bulle d'un des deux chiffres : la phrase du calcul, puis « N articles sans calcul : <raisons> » s'il y en a. */
export function bulleChiffre(x, quoi) {
  const phrase = TEXTES_ECRAN.bulleChiffre.replace('{quoi}', quoi);
  return x?.sansCalcul ? `${phrase} ${pluriel(x.sansCalcul, 'article', 'articles')} sans calcul : ${x.raisons.join(' ; ')}.` : phrase;
}
/** La raison d'un chiffre sans valeur (aucun article calculable) : la raison de la carte, en phrase. */
export const raisonChiffre = (x) => `${(x?.raisons ?? []).join(' ; ')}.`;

/**
 * La ligne grise sous le chiffre de gauche. Un article : « 1 article · contacté il y a 5 jours » (ou « · pas encore contacté ») ; plusieurs : « 3 articles · 2 contactés · 1 à relancer »
 * (les parties à zéro sont omises) ; aucun : « aucun article en négociation ». `articles` : les états des articles en cours (`etatArticle`).
 */
export function ligneChiffreCours(articles) {
  const n = articles.length;
  if (!n) return TEXTES_ECRAN.aucunArticle;
  if (n === 1) {
    const a = articles[0];
    const contact = a.contacte === true ? (a.jours === null ? 'contacté' : `contacté ${a.jours === 0 ? 'aujourd’hui' : `il y a ${pluriel(a.jours, 'jour', 'jours')}`}`) : a.contacte === false ? 'pas encore contacté' : null;
    return ['1 article', contact].filter(Boolean).join(' · ');
  }
  const contactes = articles.filter((a) => a.contacte === true).length;
  const relancer = articles.filter((a) => a.aRelancer === true && a.contacte === true).length;
  return [`${n} articles`, contactes ? pluriel(contactes, 'contacté', 'contactés') : null, relancer ? `${relancer} à relancer` : null].filter(Boolean).join(' · ');
}
/** La ligne grise sous le chiffre de droite : « 11 hausses à décider », « 1 hausse à décider », « aucune hausse à décider ». */
export const ligneChiffreAutres = (nb) => (nb ? `${pluriel(nb, 'hausse', 'hausses')} à décider` : TEXTES_ECRAN.aucuneHausse);

// ------------------------------------------------------------------ La carte « Négociations » de la fiche fournisseur (décision de Jérôme du 20/12/2026)
/** Les mots de la carte : la fiche du fournisseur ne fait plus que RÉSUMER les négociations ; tout le reste (contacter, décider, noter) se fait dans l'écran Négociations de ce fournisseur. */
export const TEXTES_CARTE_FICHE = Object.freeze({
  titre: 'Négociations',
  aucune: 'Aucune négociation en cours',
  lien: 'Ouvrir les négociations de ce fournisseur →',
  enJeu: ' en jeu',
  lecture: 'Lecture des négociations…',
  libelleADecider: 'Hausses à décider',
  libelleEnJeu: 'Montant en jeu',
});
/**
 * Le résumé de la carte : « 3 en cours · 3 hausses à décider · 3 494 € / an en jeu ». Logique pure.
 *  nbEnCours : le nombre de négociations en cours (lignes « en négociation » du cadre) ; chiffres : `deuxChiffres` (mêmes sommes que l'écran Négociations : un seul calcul).
 * Rend { rien, parties: [texte], aDeciderManque (raison ou null), enJeu: { texte, manque, bulle } ou null }. « Rien » = ni négociation ni hausse à décider, ET on le sait (statuts lus).
 * Une partie à zéro n'est pas écrite ; un compte ou un montant illisible reste écrit, « – ⓘ » avec sa raison.
 */
export function resumeCarteFiche({ nbEnCours: nbRecu = 0, chiffres = null } = {}) {
  const lu = chiffres?.lu === true;
  // UNE seule source pour le compte et le montant « en cours » : `chiffres.enCours.nb` (le nombre reçu à part ne sert que si les chiffres n'en donnent pas). « Aucune » seulement quand ce nombre vaut 0.
  const nbEnCours = Number.isFinite(chiffres?.enCours?.nb) ? chiffres.enCours.nb : nbRecu;
  const nbADecider = lu ? (chiffres.aDecider?.nb ?? 0) : null;
  if (lu && !nbEnCours && !nbADecider) return { rien: true, parties: [], aDeciderManque: null, enJeu: null };
  const parties = [nbEnCours ? `${nbEnCours} en cours` : null, nbADecider ? `${pluriel(nbADecider, 'hausse', 'hausses')} à décider` : null].filter(Boolean);
  // Statuts illisibles : on dit ce qu'on sait des négociations (« N en cours » ou « Aucune négociation en cours ») et « Hausses à décider : – ⓘ » (on ne dit jamais « aucune hausse » sans le savoir).
  if (!lu) return { rien: false, parties: [nbEnCours ? parties[0] : TEXTES_CARTE_FICHE.aucune], aDeciderManque: TEXTES_ECRAN.statutsNonLus, enJeu: null };
  const sommes = [chiffres.enCours, chiffres.aDecider].filter((x) => x && x.nb > 0);
  const calculees = sommes.filter((x) => x.total !== null);
  const raisons = [...new Set(sommes.flatMap((x) => x.raisons ?? []))];
  const sansCalcul = sommes.reduce((n, x) => n + (x.total === null ? x.nb : (x.sansCalcul ?? 0)), 0);
  if (!calculees.length) return { rien: false, parties, aDeciderManque: null, enJeu: { texte: null, manque: `${raisons.join(' ; ') || 'pas assez de données pour le calculer'}.`, bulle: null } };
  const total = calculees.reduce((n, x) => n + x.total, 0);
  return { rien: false, parties, aDeciderManque: null, enJeu: { texte: `${eur0(total)}${TEXTES_ECRAN.parAn}${TEXTES_CARTE_FICHE.enJeu}`, manque: null,
    bulle: sansCalcul ? `${pluriel(sansCalcul, 'article', 'articles')} sans calcul : ${raisons.join(' ; ')}.` : null } };
}

// ------------------------------------------------------------------ L'état d'un article en cours
/**
 * Un article « en négociation » (une ligne de `lignesEnCours`) vu par l'écran. `evenements` : le journal de SA décision (ou []) ; `contactesParStatut` : l'ensemble des articles « en négociation »
 * des statuts, repli quand les discussions ne se lisent pas. Rend { id, articleId, nom, contacte (vrai | faux | null : non lu), aRelancer (vrai | faux | null), contactJour (dernier contact),
 * jours (depuis ce contact), nouvelleJour (dernière nouvelle : contact, note ou décision), nouvelleJours, relanceLe (dernière nouvelle + 7 jours) }.
 */
export function etatArticle(x, { evenements = [], contactesParStatut = null, maintenant = new Date() } = {}) {
  const aujourdhui = jourDe(maintenant);
  const contacte = x.d ? x.d.etat === 'en_discussion' : (contactesParStatut ? contactesParStatut.has(String(x.articleId)) : null);
  const contactJour = dernierContact(x.d, evenements);
  const jours = contactJour && aujourdhui ? Math.max(0, ecartJours(contactJour, aujourdhui)) : null;
  const connue = x.inactivite && x.aRelancer !== null;
  const nouvelleJour = connue ? x.inactivite.le : null;
  return {
    id: x.id, articleId: x.articleId, nom: x.nom, contacte, aRelancer: x.aRelancer, contactJour, jours,
    nouvelleJour, nouvelleJours: connue ? x.inactivite.jours : null, relanceLe: nouvelleJour ? plusJours(nouvelleJour, JOURS_SANS_NOUVELLES) : null,
  };
}

// ------------------------------------------------------------------ Les hausses à décider : tri, seuil, pourcentage (§5.5)
/** Le pourcentage de hausse (nouveau − avant) ÷ avant, en nombre (pas arrondi) ; null sans prix d'avant ou sans prix actuel. */
export function pourcentHausse(avant, nouveau) {
  const a = nombre(avant), n = nombre(nouveau);
  return a === null || n === null || !(a > 0) ? null : ((n - a) / a) * 100;
}
/** « +12 % » (arrondi à l'unité) et vrai si rouge (dès 5 %, la même règle que Prix et hausses : `ecartFort`). */
export function textePourcent(pct) {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return null;
  const r = Math.round(pct);
  return { texte: `${r > 0 ? '+' : r < 0 ? '−' : ''}${formater(Math.abs(r), 'pourcent0')}`, fort: ecartFort(pct) };
}
/** Le montant arrondi au centime : « 49,99 » reste petit, « 50 » est gros (jamais 49,9999999 pour 50). */
const centimes = (m) => Math.round(m * 100) / 100;
/** Vrai pour une hausse calculée à moins de SEUIL_PETITE_HAUSSE € par an. Une hausse sans calcul n'est ni petite ni grosse. */
export const estPetite = (l) => l?.perdu?.montant !== undefined && l.perdu.montant !== null && centimes(l.perdu.montant) < SEUIL_PETITE_HAUSSE;
/** Tri des hausses à décider par « Perdu / an » (voir `trierParPerdu`, négociation-fournisseur-simple.js). */
export const trierADecider = trierParPerdu;
/**
 * Le partage des hausses à décider : `principal` (les grosses, puis celles sans calcul, en bas), `petites` (moins de 50 € par an), et les totaux. Rend
 * { nb, grosses (nombre), petites (nombre), sans (nombre), principal, listePetites, total, totalGrosses, totalPetites }.
 */
export function partagerADecider(lignes) {
  const triees = trierADecider(lignes);
  const petites = triees.filter(estPetite);
  const sans = triees.filter((l) => l?.perdu?.montant === undefined || l.perdu.montant === null);
  const grosses = triees.filter((l) => !estPetite(l) && !sans.includes(l));
  const somme = (liste) => liste.reduce((t, l) => t + l.perdu.montant, 0);
  return {
    nb: triees.length, grosses: grosses.length, petites: petites.length, sans: sans.length,
    principal: [...grosses, ...sans], listePetites: petites,
    total: somme([...grosses, ...petites]), totalGrosses: somme(grosses), totalPetites: somme(petites),
  };
}

// ------------------------------------------------------------------ « À faire maintenant » (§5.3)
/**
 * UNE action, dans l'ordre : relancer, décider, contacter, noter sa réponse, rien. `articles` : les états des articles en cours (`etatArticle`) ; `decider` : le partage des hausses à décider
 * (`partagerADecider`) ou null quand les statuts ne sont pas lus. Un journal illisible (`aRelancer` null) ne dit jamais « relance ».
 * Rend { cle, etape (1 à 4 : l'étape jaune, ou null), phrase, ligne, ligneManque (bulle d'une donnée manquante), bouton: { libelle, geste } | null }.
 */
export function actionDuMoment({ articles = [], decider = null } = {}) {
  const contactes = articles.filter((a) => a.contacte === true);
  const relancer = contactes.filter((a) => a.aRelancer === true)
    .sort((a, b) => (b.nouvelleJours ?? -1) - (a.nouvelleJours ?? -1) || parNom(a, b));
  const f = TEXTES_ECRAN.faireMaintenant;
  if (relancer.length) {
    const [premier, ...autres] = relancer;
    return {
      cle: 'relancer', etape: 2, phrase: `${f}relance le fournisseur`,
      ligne: `${premier.nom} : ${pluriel(premier.nouvelleJours, 'jour', 'jours')} sans nouvelles${autres.length ? `, et ${pluriel(autres.length, 'autre', 'autres')}` : ''}.`,
      bouton: { libelle: TEXTES_SIMPLE.contacter, geste: 'contacter' },
    };
  }
  if (decider && decider.nb > 0) {
    const un = (n) => n === 1;
    let phrase, ligne;
    if (decider.grosses > 0) {
      phrase = un(decider.grosses) ? 'décide la grosse hausse' : `décide les ${decider.grosses} grosses hausses`;
      ligne = `${un(decider.grosses) ? 'Elle fait' : 'Elles font'} ${eur0(decider.totalGrosses)} sur les ${eur0(decider.total)}. Ensuite, un seul appel pour tout.`;
    } else if (decider.petites > 0 && decider.sans === 0) {
      phrase = un(decider.petites) ? 'décide la petite hausse' : `décide les ${decider.petites} petites hausses`;
      ligne = `${un(decider.petites) ? 'Elle fait' : 'Elles font'} ${eur0(decider.totalPetites)} par an en tout. Ensuite, un seul appel pour tout.`;
    } else {
      phrase = un(decider.nb) ? 'décide la hausse' : `décide les ${decider.nb} hausses`;
      ligne = decider.petites > 0 ? `${pluriel(decider.petites, 'petite hausse', 'petites hausses')} : ${eur0(decider.totalPetites)} par an en tout. ${pluriel(decider.sans, 'hausse', 'hausses')} sans montant calculé.`
        : 'Aucun montant n’a pu être calculé pour ces hausses.';
    }
    return { cle: 'decider', etape: 1, phrase: `${f}${phrase}`, ligne, bouton: { libelle: TEXTES_ECRAN.commencer, geste: 'commencer' } };
  }
  const aContacter = articles.filter((a) => a.contacte === false);
  if (aContacter.length) {
    return {
      cle: 'contacter', etape: 2, phrase: `${f}contacte le fournisseur`,
      ligne: aContacter.length === 1 ? '1 article à négocier.' : `${aContacter.length} articles à négocier : un seul appel pour tout.`,
      bouton: { libelle: TEXTES_SIMPLE.contacter, geste: 'contacter' },
    };
  }
  if (contactes.length) {
    const attente = [...contactes].sort((a, b) => (b.jours ?? -1) - (a.jours ?? -1) || parNom(a, b))[0];
    const relances = contactes.map((a) => a.relanceLe).filter(Boolean).sort();
    const inconnu = !relances.length && contactes.some((a) => a.aRelancer === null);
    const attend = attente.jours !== null ? `En attente depuis ${pluriel(attente.jours, 'jour', 'jours')}` : 'En attente de sa réponse';
    return {
      cle: 'noter', etape: 3, phrase: `${f}note sa réponse quand il rappelle`,
      ligne: `${attend}${relances.length ? ` · à relancer le ${jjmm(relances[0])}` : ''}.`,
      ligneManque: inconnu ? BULLE_SANS_NOUVELLES_ILLISIBLE : null,
      bouton: { libelle: TEXTES_ECRAN.noterReponse, geste: 'noter' },
    };
  }
  // Les statuts ne sont pas lus : on ne dit pas « rien à faire » (ce serait faux), on dit que c'est inconnu.
  if (decider === null && articles.length === 0) return { cle: 'inconnu', etape: null, phrase: `${f}–`, ligne: '', ligneManque: TEXTES_ECRAN.statutsNonLus, bouton: null };
  return { cle: 'rien', etape: null, phrase: TEXTES_ECRAN.rienAFaire, ligne: '', bouton: null };
}

// ------------------------------------------------------------------ La barre des 4 étapes (§5.2)
/**
 * Les 4 étapes { numero, titre, ligne, manque (bulle quand la donnée manque), etat ('jaune' | 'vert' | 'gris'), mot ('à faire' | 'fait' | '') }.
 * `decider` : le partage des hausses à décider (ou null : non lu) ; `gagne` : { lu, valeur (nombre ou null), vide (aucune négociation terminée) } ; `action` : `actionDuMoment`.
 * Une seule étape jaune à la fois ; vert = quelque chose est fait (Contacter : au moins un contacté ; Gagné : un montant > 0).
 */
export function etapesNegociation({ articles = [], decider = null, gagne = { lu: true, valeur: 0, vide: true }, action } = {}) {
  const contactes = articles.filter((a) => a.contacte === true).length;
  const aContacter = articles.filter((a) => a.contacte === false).length;
  const jaune = (n) => action?.etape === n;
  const ligne1 = decider ? (decider.nb ? pluriel(decider.nb, 'hausse', 'hausses') : TEXTES_ECRAN.rienADecider) : null;
  const ligne2 = contactes && aContacter ? `${pluriel(contactes, 'contacté', 'contactés')} · ${aContacter} à contacter` : contactes ? pluriel(contactes, 'contacté', 'contactés') : aContacter ? `${aContacter} à contacter` : TEXTES_ECRAN.rienAContacter;
  const gagneVert = gagne?.lu && gagne.valeur !== null && gagne.valeur > 0;
  const mot = (etat) => (etat === 'jaune' ? TEXTES_ECRAN.motAFaire : etat === 'vert' ? TEXTES_ECRAN.motFait : '');
  const etat = [jaune(1) ? 'jaune' : 'gris', jaune(2) ? 'jaune' : contactes > 0 ? 'vert' : 'gris', jaune(3) ? 'jaune' : 'gris', gagneVert ? 'vert' : 'gris'];
  const t = TEXTES_ECRAN.etapes;
  return [
    { numero: 1, titre: t[0], ligne: ligne1, manque: decider ? null : TEXTES_ECRAN.statutsNonLus },
    { numero: 2, titre: t[1], ligne: ligne2, manque: null },
    { numero: 3, titre: t[2], ligne: contactes ? TEXTES_ECRAN.attendue : TEXTES_ECRAN.rienAttendre, manque: null },
    { numero: 4, titre: t[3], ligne: gagne?.lu && gagne.valeur !== null ? `${eur0(gagne.valeur)}${TEXTES_ECRAN.parAn}` : null, manque: gagne?.lu ? TEXTES_ECRAN.gagneNonCalculable : TEXTES_ECRAN.gagneNonLu },
  ].map((e, i) => ({ ...e, etat: etat[i], mot: mot(etat[i]) }));
}

// ------------------------------------------------------------------ Le fil daté d'un article (§5.4)
/**
 * Le fil d'un article en négociation : une ligne par événement, la plus ancienne en haut. `a` : `etatArticle` ; `decideLe` : le jour de la décision ; `facture` : { id, numero } de la facture
 * d'origine ou null ; `evenements` : le journal de SA décision (tableau) ou null quand le journal n'est pas lu ; `prixTape` : un prix est tapé dans sa case (la ligne du jour dit « Sa réponse »).
 * Deux événements du même jour et du même type ne font qu'une ligne. Une période de 7 jours sans nouvelles (entre deux événements ou jusqu'à aujourd'hui) ajoute « ⚠ à relancer ».
 * Rend { lignes: [{ quand ('auj.' | 'JJ/MM'), jour, type, parts: [{ t, gras?, alerte?, lien?, manque?, nom? }], texte }], visibles, anciennes } : au plus 6 lignes visibles.
 */
export function filArticle({ a, decideLe, facture = null, evenements = null, prixTape = false, maintenant = new Date() } = {}) {
  const aujourdhui = jourDe(maintenant);
  const decide = jourDe(decideLe);
  const brutes = [];
  const ajout = (jour, rang, type, parts) => brutes.push({ jour, rang, type, parts });
  if (decide) {
    if (facture?.id) {
      ajout(decide, 0, 'hausse', [{ t: `${TEXTES_ECRAN.filHausse} sur la facture n° ${facture.numero}` }, { t: ' · ' }, { t: TEXTES_ECRAN.ouvrirFacture, lien: facture.id }]);
      ajout(decide, 1, 'mise', [{ t: TEXTES_ECRAN.filMise }]);
    } else ajout(decide, 1, 'hausse-mise', [{ t: TEXTES_ECRAN.filHausseMise }]);
  }
  const lus = Array.isArray(evenements)
    ? sansContactsAnnules(evenements).filter((e) => e && (e.type === 'contact' || e.type === 'suivi') && e.annule !== true) : null;
  const groupes = new Map();
  for (const e of lus ?? []) {
    const jour = jourDe(e.ecrit_le);
    if (!jour) continue;
    const type = e.type === 'contact' ? 'contact' : 'note';
    const texte = type === 'note' ? String(e.texte ?? '').trim() : '';
    if (type === 'note' && !texte) continue;
    const cle = `${jour}|${type}`;
    const g = groupes.get(cle) ?? { jour, type, copie: false, textes: [] };
    if (type === 'contact') g.copie = g.copie || Boolean(e.appel_id);
    else if (!g.textes.includes(texte)) g.textes.push(texte);
    groupes.set(cle, g);
  }
  for (const g of groupes.values()) {
    if (g.type === 'contact') ajout(g.jour, 3, 'contact', [{ t: `${TEXTES_ECRAN.filContacte}${g.copie ? TEXTES_ECRAN.filCopie : ''}` }]);
    else ajout(g.jour, 4, 'note', [{ t: `Note : « ${g.textes.join(' · ')} »` }]);
  }
  // Les périodes de 7 jours sans nouvelles : la décision, les contacts et les notes sont des « nouvelles » ; la ligne est datée du dernier jour de nouvelles + 7 jours.
  if (decide && lus) {
    const jours = [...new Set([decide, ...[...groupes.values()].map((g) => g.jour)])].sort();
    jours.forEach((debut, i) => {
      const fin = jours[i + 1] ?? aujourdhui;
      if (fin && ecartJours(debut, fin) >= JOURS_SANS_NOUVELLES) ajout(plusJours(debut, JOURS_SANS_NOUVELLES), 2, 'relance', [{ t: TEXTES_ECRAN.filRelance, alerte: true }]);
    });
  }
  // La ligne du jour.
  let auj;
  if (prixTape) auj = [{ t: TEXTES_ECRAN.filReponse, gras: true }];
  else if (a?.contacte === false) auj = [{ t: TEXTES_ECRAN.filAContacter, gras: true }];
  else if (a?.contacte === null || a?.contacte === undefined) auj = [{ manque: TEXTES_ECRAN.discussionsNonLues, nom: 'Date du contact' }];
  else {
    auj = [{ t: TEXTES_ECRAN.filAttente, gras: true }, { t: ' · ' }];
    auj.push(a.jours !== null ? { t: a.jours === 0 ? 'contacté aujourd’hui' : pluriel(a.jours, 'jour', 'jours') } : { manque: BULLE_SANS_NOUVELLES_ILLISIBLE, nom: 'Jours sans nouvelles' });
    if (a.aRelancer === null) auj.push({ t: ' · ' }, { manque: BULLE_SANS_NOUVELLES_ILLISIBLE, nom: 'À relancer le' });
    else if (a.aRelancer !== true && a.relanceLe) auj.push({ t: ` · à relancer le ${jjmm(a.relanceLe)}`, alerte: true, gras: true });
  }
  brutes.push({ jour: aujourdhui ?? '9999-12-31', rang: 9, type: 'aujourdhui', parts: auj });
  brutes.sort((x, y) => String(x.jour).localeCompare(String(y.jour)) || x.rang - y.rang);
  const lignes = brutes.map((l) => ({
    quand: l.jour === aujourdhui ? 'auj.' : jjmm(l.jour), jour: l.jour, type: l.type, parts: l.parts,
    texte: l.parts.map((p) => (p.manque ? '–' : p.t)).join(''),
  }));
  const cache = Math.max(0, lignes.length - LIGNES_FIL_VISIBLES);
  return { lignes, visibles: lignes.slice(cache), anciennes: lignes.slice(0, cache) };
}

// ------------------------------------------------------------------ Le score d'une négociation (§5.4)
/**
 * « Avant / Il voulait / Tu obtiens » d'un article dont un prix est tapé : un APERÇU (le chiffre définitif est calculé par la base à l'enregistrement). `avant`, `voulait`, `tape` : des prix
 * (ou null) ; `quantite` : { q } ou { raison } (`quantiteAn` de hausse-an.js, la même que « Hausse sur un an »). Gagné par an = (il voulait − tu obtiens) × quantité d'un an, arrondi à l'euro,
 * JAMAIS négatif (un prix pas plus bas est accepté sans économie : 0 €) et jamais un blocage.
 * Rend { avant, voulait, obtient, gagne (entier ou null), raisonGagne (ou null), bulleGagne, pasPlusBas }.
 */
export function scoreNegociation({ avant = null, voulait = null, tape = null, quantite = null } = {}) {
  const a = nombre(avant), v = nombre(voulait), t = nombre(tape);
  const pasPlusBas = v !== null && t !== null && t >= v;
  let gagne = null, raisonGagne = null;
  if (pasPlusBas) gagne = 0;
  else if (v === null) raisonGagne = 'Prix actuel inconnu : aucun achat de cet article n’a été retrouvé.';
  else if (quantite?.q !== undefined && t !== null) gagne = Math.round((v - t) * quantite.q);
  else raisonGagne = quantite?.raison ? `${quantite.raison}.` : TEXTES_ECRAN.quantiteInconnue;
  if (gagne !== null && gagne < 0) gagne = 0;
  return { avant: a, voulait: v, obtient: t, gagne, raisonGagne, bulleGagne: pasPlusBas ? TEXTES_ECRAN.bullePasPlusBas : TEXTES_ECRAN.bulleScore, pasPlusBas };
}
/** « ≈ 880 € gagnés par an » ; « 0 € gagné par an » ; null quand le montant manque (la vue écrit « – ⓘ »). */
export function texteGagne(score) {
  if (score.gagne === null) return null;
  return score.gagne > 0 ? `≈ ${eur0(score.gagne)} ${score.gagne > 1 ? 'gagnés' : 'gagné'} par an` : '0 € gagné par an';
}

/** Le libellé du bouton de la note d'appel : « Enregistrer », « Fermer la négociation à 104,00 € » (un prix) ou « Enregistrer et fermer 2 négociations » (plusieurs). */
export function libelleBouton(rangees, saisies, { envoi = false } = {}) {
  if (envoi) return TEXTES_SIMPLE.enregistrement;
  const prix = avertissementsPrix(rangees ?? [], saisies);
  if (!prix.length) return TEXTES_SIMPLE.enregistrer;
  return prix.length === 1 ? TEXTES_ECRAN.fermer(prix[0].prixTexte) : TEXTES_ECRAN.fermerPlusieurs(prix.length);
}

// ------------------------------------------------------------------ « Accepter les N » (§5.5)
/**
 * Le lot d'« Accepter les N » : les petites hausses lisibles (avec leur ligne de v_hausses_etat), au plus LOT_ACCEPTER_MAX (la porte refuse au-delà : « Accepter les 25 premières », les autres
 * restent à décider). Rend { lot, reste, total }.
 */
export function lotPetites(petites) {
  const lisibles = (petites ?? []).filter((l) => l?.etat);
  const lot = lisibles.slice(0, LOT_ACCEPTER_MAX);
  return { lot, reste: (petites ?? []).length - lot.length, total: lot.reduce((t, l) => t + (l.perdu?.montant ?? 0), 0) };
}
/** Le corps de la porte `accepter_hausses` : les MÊMES valeurs que `decider()` de la vue pour une hausse seule (article, date et prix vus). */
export function corpsAccepterHausses(lot) {
  return { hausses: (lot ?? []).map((l) => ({ article_fournisseur_id: l.etat.article_fournisseur_id, date_prix_dernier: l.etat.date_dernier, prix_dernier: prixEnvoye(l.etat.prix_dernier) })) };
}
/** « 6 petites hausses, moins de 50 € par an chacune (220 € en tout) » ; une seule : « 1 petite hausse, moins de 50 € par an (31 € en tout) ». */
export function titrePetites(nb, total) {
  return nb === 1 ? `1 petite hausse, moins de ${SEUIL_PETITE_HAUSSE} € par an (${eur0(total)} en tout)` : `${nb} petites hausses, moins de ${SEUIL_PETITE_HAUSSE} € par an chacune (${eur0(total)} en tout)`;
}
/** Le bouton à droite : « Accepter les 6 », « Accepter la hausse » (une seule), « Accepter les 25 premières » (plus que le plafond). */
export function libelleAccepter(n, reste = 0) {
  if (n === 1 && reste === 0) return TEXTES_ECRAN.accepterUne;
  return reste > 0 ? `Accepter les ${n} premières` : `Accepter les ${n}`;
}
/** La confirmation : titre, texte (jamais un mot sur « Annuler »), bouton. */
export function confirmationAccepter(n, total, reste = 0) {
  if (n === 1 && reste === 0) return { titre: 'Accepter la petite hausse ?', texte: `Le nouveau prix de cet article sera accepté (${eur0(total)} par an). Il ne sera plus à décider.`, ok: TEXTES_ECRAN.accepterUne };
  return {
    titre: `Accepter ${reste > 0 ? `les ${n} premières petites hausses` : `les ${n} petites hausses`} ?`,
    texte: `Les nouveaux prix de ces ${n} articles seront acceptés (${eur0(total)} par an en tout). Ils ne seront plus à décider.${reste > 0 ? ` Il en restera ${reste} à décider.` : ''}`,
    ok: `Accepter les ${n}`,
  };
}
/**
 * La phrase d'un refus de la porte : avec le NOM de l'article en cause (la porte rend seulement `details.article_fournisseur_id`, jamais le nom). `erreur` : { code, message, detail } ;
 * `noms` : Map article → nom. Identifiant inconnu ou code sans nom écrit : la phrase de la porte telle quelle.
 */
export function phraseRefusAccepter(erreur, noms) {
  const nom = erreur?.detail?.article_fournisseur_id ? noms?.get?.(String(erreur.detail.article_fournisseur_id).toLowerCase()) ?? noms?.get?.(String(erreur.detail.article_fournisseur_id)) : null;
  if (nom) {
    if (erreur.code === 'prix_change') return `Le prix de « ${nom} » a changé depuis l’affichage : relis-le.`;
    if (erreur.code === 'pas_en_hausse') return `Le prix de « ${nom} » n’est plus en hausse sur la période : recharge la page.`;
    if (erreur.code === 'aucun_achat') return `« ${nom} » n’a aucun achat sur la période : il n’y a pas de prix à accepter. Recharge la page.`;
  }
  return erreur?.message || 'Les hausses n’ont pas pu être acceptées.';
}
