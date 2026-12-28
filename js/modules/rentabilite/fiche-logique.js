// Fiche « Rentabilité » d'un chantier : LOGIQUE PURE (aucun écran, aucun réseau). Met en forme ce que la base rend ; ne recalcule ni la marge, ni son pourcentage, ni le total des achats, ni le
// nombre de factures. Une seule somme est faite ici : « dont sous-traitance » (sousTraitance), que la base ne rend que par facture.
import { dateFr } from '../achatscommun/dates.js';
import { estIdentifiant } from '../../os/formats-communs.js';

/** Les huit catégories, copie de CATEGORIES_AFFECTATION (js/modules/achatsfactures/affectation-mots.js) : un module n'en importe pas un autre. Verrou : test RC2-L5. */
export const CATEGORIES = Object.freeze([
  Object.freeze({ code: 'materiaux', mot: 'Matériaux' }),
  Object.freeze({ code: 'fournitures', mot: 'Fournitures' }),
  Object.freeze({ code: 'outils', mot: 'Outils' }),
  Object.freeze({ code: 'equipements', mot: 'Équipements' }),
  Object.freeze({ code: 'engins', mot: 'Engins' }),
  Object.freeze({ code: 'locations', mot: 'Locations' }),
  Object.freeze({ code: 'sous_traitants', mot: 'Sous-traitants' }),
  Object.freeze({ code: 'autres', mot: 'Autres' }),
]);

export const MOTS_ORIGINE = Object.freeze({ saisie: 'saisi ici', reprise: 'repris du budget', logiciel_chantier: 'logiciel de chantier', tiers: 'reçu du logiciel de chantier' });

/** Sans aucun coût, la base rend « 100 % » : on montre « – ⓘ » à la place. Mettre `false` pour montrer la marge telle que la base la rend. */
export const MARGE_CACHEE_SANS_COUT = true;

/** La main-d'œuvre entre dans la marge (heures saisies, L2). `false` : « – ⓘ » à la place du montant. */
export const MAIN_OEUVRE_COMPTEE = true;

export const BULLES = Object.freeze({
  venduAbsent: 'Vendu non renseigné : saisis-le dans la fiche du chantier.',
  aucunCout: 'Aucun coût arrivé pour l\'instant : la marge ne se calcule pas encore.',
  pasDisponible: 'Pas disponible pour l\'instant : ce chiffre n\'a pas pu être lu.',
  venduAbsentRelie: 'Vendu non renseigné dans le logiciel de chantier : saisis-le là-bas, il arrivera à la prochaine copie.',
  nonRelie: 'Ce chantier n\'est pas relié à un chantier du logiciel de chantier : relie-le dans les Réglages.',
  coutZero: 'Ces heures n\'ont pas de coût dans le logiciel de chantier : la main-d\'œuvre est sans doute plus haute.',
  sansCategorie: 'Une ligne de cette facture n\'a pas de catégorie : choisis-la dans la fiche de la facture.',
  mainOeuvre: 'Les heures ne se saisissent pas encore ici : la main-d\'œuvre n\'est pas comptée.',
  neComptePas: 'Les contrôles de cette facture ne sont pas finis : elle ne compte pas.',
  totalIndisponible: 'Le total de la facture n\'est pas encore disponible dans cet espace.',
  totalNonLu: 'Total de la facture non lu : ouvre-la pour le vérifier.',
  sansDate: 'Date non lue sur la facture : ouvre-la pour la vérifier.',
  sansNumero: 'Numéro non lu sur la facture : ouvre-la pour le vérifier.',
  sansFournisseur: 'Fournisseur non lu sur la facture : ouvre-la pour le vérifier.',
});

export const TEXTES = Object.freeze({
  achatsTiers: 'Achats du logiciel de chantier',
  aucunAchat: 'Aucun achat reçu du logiciel de chantier pour ce chantier.',
  ordreAchats: 'Le plus récemment validé en premier. Ces achats se changent dans le logiciel de chantier.',
  achatsIncomplets: 'Liste incomplète. ',
  nosFactures: 'Nos factures (non comptées dans la marge)',
  nosFacturesDepuis: (jour) => `Nos factures (celles datées du ${jour} ou après comptent dans la marge)`,
  achatsFiges: 'Le plus récemment validé en premier. Ces achats sont figés.',
  compte: 'Compte',
  avantRetour: 'Avant le retour',
  listeAchatsGardes: 'Les achats déjà reçus du logiciel de chantier restent comptés ; nos factures comptent à partir du ',
  sourceInconnue: 'La source des achats n\'a pas pu être lue : aucun total n\'est donné ici.',
  listeAchatsTiers: 'Les achats des chantiers reliés viennent du logiciel de chantier : nos factures n\'y sont pas comptées.',
  sourceListeInconnue: 'La source des achats n\'a pas pu être lue.',
  chargement: 'Chargement du chantier…',
  chargementBloc: 'Chargement…',
  erreur: 'Les chiffres n\'ont pas pu être lus.',
  introuvable: 'Ce chantier est introuvable : il a peut-être été retiré.',
  pasInstalle: 'La rentabilité n\'est pas encore installée dans cet espace.',
  recu: 'reçu du logiciel de chantier',
  detailPersonnes: 'Le détail par personne n\'est pas encore affiché ici.',
  venduRelie: 'Le vendu vient du logiciel de chantier : il se change là-bas.',
  venduAvant: 'Montants saisis ici avant (ils ne comptent plus) :',
  blocEnPanne: 'Pas disponible pour l\'instant',
  reessayer: 'Réessayer',
  archive: 'Chantier archivé : lecture seule.',
  factures: 'Parts de factures de ce chantier',
  aValider: 'À valider',
  comptee: 'Comptée',
  ordreFactures: '« À valider » en premier. Un clic ouvre la facture dans un sous-onglet.',
  aucuneFacture: 'Aucune facture sur ce chantier pour l\'instant.',
  mainOeuvre: 'Main-d\'œuvre',
  saisiIci: 'saisies ici',
  figees: 'reçues du logiciel de chantier (figées)',
  avantLeRetour: 'Heures reçues avant le retour',
  clicPersonne: 'Un clic sur une personne montre ses heures jour par jour.',
  heuresPasInstallees: 'Les heures ne sont pas encore installées dans cet espace.',
  aucuneHeure: 'Aucune heure saisie pour ce chantier.',
  vendu: 'Vendu',
  aucunVendu: 'Aucun vendu saisi pour l\'instant.',
  modifierVendu: 'Modifier le vendu',
  saisirVendu: 'Saisir le vendu',
  champVendu: 'Vendu HT (€)',
  aideVendu: 'L\'ancien montant reste dans l\'historique.',
  montantInvalide: 'Écris un montant, par exemple 12 500,00.',
  erreurGeste: 'Une erreur est survenue, réessaie dans un instant.',
  venduEnregistre: 'Vendu enregistré',
  venduInchange: 'Aucune modification',
});

/** Un nombre rendu par la base (nombre, ou texte « 100.00 ») ; null si la valeur manque. */
export function nombre(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Deux décimales, espace insécable avant « € ». */
export const euros = (n) => n.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
export const pourcent = (n) => `${n.toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}\u00a0%`;
export const heures = (n) => `${n.toLocaleString('fr-FR', { maximumFractionDigits: 2 })}\u00a0h`;
export const sansCout = (n) => `${n} ligne${n > 1 ? 's' : ''} d'heures sans coût`;
export const nbFactures = (n) => `${n} facture${n > 1 ? 's' : ''}`;

export const nbAchats = (n) => `${n} achat${n > 1 ? 's' : ''} du logiciel de chantier`;

const texte = (v) => (typeof v === 'string' ? v.trim() : '');

/** « CH-0012 · Client 1 » ; l'un ou l'autre absent n'est pas écrit. */
export const sousTitre = (c) => [texte(c.code), texte(c.client)].filter(Boolean).join(' · ');
export const nomChantier = (c) => texte(c.chantier) || 'Chantier';

/** La somme de la sous-traitance des factures QUI COMPTENT (au centime). `factures` null (lecture en panne ou en cours) : null. */
export function sousTraitance(factures) {
  if (!Array.isArray(factures)) return null;
  return factures.filter((f) => f.compte === true).reduce((s, f) => s + Math.round((nombre(f.sous_traitance_ht) ?? 0) * 100), 0) / 100;
}

/** En autonome, les heures reçues avant le retour, quand la base les compte encore (migration 212) : { heures, cout, toutes } ; sinon null (écran inchangé).
 *  Elles ne sont dites que si le total de la base vaut bien les heures saisies plus les reçues : sans la 212, `v_rentabilite_heures` les rend mais la marge ne les compte pas.
 *  `recues` : la rangée de `v_rentabilite_heures` ; `personnes` : les rangées des heures saisies, null tant qu'elles ne sont pas lues. */
export function heuresFigees({ chiffres, recues, personnes }) {
  const h = nombre(recues?.heures) ?? 0;
  if (chiffres.mode === 'relie' || h <= 0 || !Array.isArray(personnes)) return null;
  const centiemes = (v) => Math.round((nombre(v) ?? 0) * 100);
  const saisies = personnes.reduce((s, p) => s + centiemes(p.heures), 0);
  if (centiemes(chiffres.heures) !== saisies + centiemes(h)) return null;
  return { heures: h, cout: nombre(recues.main_oeuvre_ht) ?? 0, toutes: saisies === 0 };
}

/** Le détail de la carte « Main-d'œuvre » en autonome. */
const detailAutonome = (total, figees) => (!figees ? `${heures(total)} · ${TEXTES.saisiIci}`
  : figees.toutes ? `${heures(total)} · ${TEXTES.figees}` : `${heures(total)}, dont ${heures(figees.heures)} ${TEXTES.figees}`);

/** Les quatre cartes, dans l'ordre : { id, mot, valeur, manque, detail, alerte }. `manque` = la bulle du « – ⓘ » (alors ni valeur ni détail).
 *  `achats` : la rangée de `v_achats_chantier_en_vigueur` (achats du logiciel de chantier), null = nos factures, false = source non lue (pas de détail).
 *  Mode relié (`chiffres.mode`) : la main-d'œuvre est reçue ; `recues` = la rangée de `v_rentabilite_heures`, null si le chantier n'est pas relié, undefined si elle n'a pas pu être lue. */
export function cartes({ chiffres, vendu, factures, recues, achats = null, comptee = MAIN_OEUVRE_COMPTEE, figees = null }) {
  const relie = chiffres.mode === 'relie';
  const nonRelie = relie && recues === null;
  const carte = (id, mot, montant, detail = '') => (montant === null
    ? { id, mot, valeur: null, manque: BULLES.pasDisponible, detail: '', alerte: false }
    : { id, mot, valeur: euros(montant), manque: null, detail, alerte: false });
  const manquante = (id, mot, manque) => ({ id, mot, valeur: null, manque, detail: '', alerte: false });

  const sansVendu = chiffres.marge_etat === 'vendu_absent';
  const bulleVendu = nonRelie ? BULLES.nonRelie : relie ? BULLES.venduAbsentRelie : BULLES.venduAbsent;
  const depuis = vendu?.vendu_depuis_le ? `depuis le ${dateFr(vendu.vendu_depuis_le)}` : '';
  const st = achats ? nombre(achats.sous_traitance_ht) : sousTraitance(factures);
  const nos = achats ? nombre(achats.nos_factures_nb) ?? 0 : 0;
  const combien = achats ? [nbAchats(nombre(achats.nb_achats) ?? 0), nos ? nbFactures(nos) : ''].filter(Boolean).join(' · ') : nbFactures(nombre(chiffres.nb_factures_comptees) ?? 0);
  const marge = nombre(chiffres.marge_ht);
  const pct = nombre(chiffres.marge_pct);
  let carteMarge;
  if (sansVendu) carteMarge = manquante('marge', 'Marge', bulleVendu);
  else if (chiffres.marge_etat === 'aucun_cout' && MARGE_CACHEE_SANS_COUT) carteMarge = manquante('marge', 'Marge', BULLES.aucunCout);
  else carteMarge = { ...carte('marge', 'Marge', marge, pct === null ? '' : `${pourcent(pct)} du vendu`), alerte: marge !== null && marge < 0 };
  let carteMain;
  if (nonRelie) carteMain = manquante('main-oeuvre', 'Main-d\'œuvre', BULLES.nonRelie);
  else if (relie) {
    const zero = nombre(recues?.heures_cout_zero) ?? 0;
    carteMain = carte('main-oeuvre', 'Main-d\'œuvre', nombre(chiffres.main_oeuvre_ht), `${heures(nombre(chiffres.heures) ?? 0)} · ${TEXTES.recu}`);
    if (zero > 0 && carteMain.valeur !== null) carteMain = { ...carteMain, note: sansCout(zero), bulle: BULLES.coutZero };
  } else {
    carteMain = comptee ? carte('main-oeuvre', 'Main-d\'œuvre', nombre(chiffres.main_oeuvre_ht), detailAutonome(nombre(chiffres.heures) ?? 0, figees))
      : manquante('main-oeuvre', 'Main-d\'œuvre', BULLES.mainOeuvre);
  }
  return [
    sansVendu ? manquante('vendu', 'Vendu HT', bulleVendu)
      : carte('vendu', 'Vendu HT', nombre(chiffres.vendu_ht), [MOTS_ORIGINE[vendu?.vendu_origine], depuis].filter(Boolean).join(' · ')),
    carte('achats', 'Achats', nombre(chiffres.achats_ht), achats === false ? '' : [combien, st ? `dont sous-traitance ${euros(st)}` : ''].filter(Boolean).join(' · ')),
    carteMain,
    carteMarge,
  ];
}

/** Les mots des catégories d'une facture, séparés par « , » ; '' si elle n'en a aucune. */
export const motsCategories = (codes) => (Array.isArray(codes) ? codes : []).map((code) => CATEGORIES.find((c) => c.code === code)?.mot).filter(Boolean).join(', ');

/** Les factures prêtes à afficher (L6) : « à valider » d'abord, puis la date de référence la plus récente en haut (sans date : à la fin), puis l'identifiant. Le même ordre que la fiche du chantier.
 *  `total` : le total HT de la facture ; `totalManque` : la bulle du « – ⓘ » quand il n'est pas lu (`sansTotal` : la base ne sait pas encore le donner). */
export function lignesFactures(factures, { sansTotal = false } = {}) {
  const cle = (f) => texte(f.date_ref);
  return [...factures]
    .sort((a, b) => Number(a.compte === true) - Number(b.compte === true) || (cle(b) > cle(a) ? 1 : cle(b) < cle(a) ? -1 : 0) || String(a.facture_id).localeCompare(String(b.facture_id)))
    .map((f) => {
      const date = f.date_facture || f.date_ref;
      const montant = nombre(f.montant_ht);
      const total = sansTotal ? null : nombre(f.montant_facture_ht);
      return {
        id: String(f.facture_id), date: date ? dateFr(date) : '', fournisseur: texte(f.fournisseur_affiche), numero: texte(f.numero), categories: motsCategories(f.categories),
        montant: montant === null ? '' : euros(montant), total: total === null ? '' : euros(total), totalManque: total === null ? (sansTotal ? BULLES.totalIndisponible : BULLES.totalNonLu) : null, compte: f.compte === true, dateRef: texte(f.date_ref),
      };
    });
}

/** La dernière rangée du tableau : les chiffres de la base (les mêmes que la carte Achats), jamais une somme des rangées. */
export const totalQuiCompte = (chiffres) => ({ libelle: `Total qui compte · ${nbFactures(nombre(chiffres.nb_factures_comptees) ?? 0)}`, montant: nombre(chiffres.achats_ht) });

/** Les achats reçus prêts à afficher : la date est celle de VALIDATION (celle que leur logiciel filtre) ; quantités et montants tels quels, avoirs négatifs compris. */
export const lignesAchats = (achats) => achats.map((a) => {
  const [quantite, unitaire, total] = [a.quantite, a.prix_unitaire, a.total_ht].map(nombre);
  return {
    ref: String(a.achat_ref), date: a.date_validation ? dateFr(String(a.date_validation).slice(0, 10)) : '', categorie: texte(a.categorie), designation: texte(a.designation),
    quantite: quantite === null ? '' : quantite.toLocaleString('fr-FR', { maximumFractionDigits: 4 }), unitaire: unitaire === null ? '' : euros(unitaire), total: total === null ? '' : euros(total),
  };
});

/** Le bas du tableau des achats reçus : LEUR total, rendu par la base (après un retour, la carte Achats y ajoute nos factures), jamais une somme des rangées. */
export const totalAchats = (chiffres, achats) => ({ libelle: `Total · ${nbAchats(nombre(achats.nb_achats) ?? 0)}`, montant: nombre(achats.achats_ht ?? chiffres.achats_ht) });

/** Le titre de nos factures quand les achats du logiciel existent : « non comptées », ou « comptées à partir du » jour du retour en autonome. */
export const titreNosFactures = (achats) => (achats?.nos_factures_depuis ? TEXTES.nosFacturesDepuis(dateFr(String(achats.nos_factures_depuis).slice(0, 10)).slice(0, 5)) : TEXTES.nosFactures);

/** Après un retour en autonome, ce que vaut chacune de nos factures (`depuis` = le jour du retour ; la date est celle que la base compare, `date_ref`). */
export const etatApresRetour = (compte, dateRef, depuis) => (!compte ? 'a_valider' : String(dateRef).slice(0, 10) >= String(depuis).slice(0, 10) ? 'compte' : 'avant');

/** Son bas de tableau : la part de nos factures, rendue par la base. */
export const totalDepuisRetour = (achats) => ({ libelle: `Total qui compte · ${nbFactures(nombre(achats.nos_factures_nb) ?? 0)}`, montant: nombre(achats.nos_factures_ht) });

export const lignesHistorique = (lignes) => lignes.map((l) => ({ ordre: String(l.ordre), date: dateFr(l.depuis_le), montant: euros(nombre(l.montant_ht) ?? 0), origine: MOTS_ORIGINE[l.origine] ?? '', enCours: l.en_cours === true }));

/** Le montant tapé et le champ d'une fenêtre : communs depuis L6 (achatscommun/vendu-chantier.js). */
export { lireMontant, montantPourChamp } from '../achatscommun/vendu-chantier.js';

/** L'adresse porte un identifiant de chantier possible (sinon la base refuserait la lecture : le chantier est « introuvable »). */
export const identifiantPossible = (id) => estIdentifiant(String(id ?? ''));
