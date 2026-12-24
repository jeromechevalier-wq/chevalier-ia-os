// Module Trésorerie (PR 4) : FORMATS, TEXTES et petites fonctions pures des fenêtres « Modifier une facture », « + Facture » et « Retirées ». AUCUNE règle métier : le signe, l'échéance
// remplacée, la délégation, le doublon et les avertissements sont décidés par la base (fonctions de la migration 082), derrière les portes du serveur. Ici seulement : présenter, lire ce que
// la personne tape (euros → centimes), proposer des parts égales et dire si leur total tombe juste (affichage seulement : la base compare aussi, et AVERTIT sans bloquer).
// Logique pure : aucun import de réseau, aucune horloge (« aujourd'hui » vient du serveur dans la réponse de la fenêtre).
import { cleNom, dateCourte, estMouvementSaisi, eurosTotal, jourMois, libelleMoyen as moyenCourt, nombreMilliers } from './logique.js';

export const ACTIONS_ECRITURE = Object.freeze({
  regler: 'tresorerie_regler', remettreAPayer: 'tresorerie_remettre_a_payer', changerDate: 'tresorerie_changer_date', decouper: 'tresorerie_decouper', redecouper: 'tresorerie_redecouper_reste',
  urgent: 'tresorerie_marquer_urgent', corriger: 'tresorerie_corriger_ligne', delegation: 'tresorerie_delegation', delegationPayee: 'tresorerie_delegation_payee',
  retirer: 'tresorerie_retirer_ligne', remettre: 'tresorerie_remettre_ligne', reporter: 'tresorerie_reporter_paiement', ajouterMouvement: 'tresorerie_ajouter_mouvement',   // D2b : « + Ajouter ▾ » (nouveau modèle)
});
export const ACTIONS_LECTURE = Object.freeze({
  fenetre: 'tresorerie_lire_fenetre', historique: 'tresorerie_lire_historique', retirees: 'tresorerie_lire_retirees',
  historiqueGlobal: 'tresorerie_lire_historique_global',   // H1 (17/12/2026) : l'écran « Historique »
});

export const TEXTES_FENETRES = Object.freeze({
  titreModifier: 'Modifier une facture',
  // D2b (19/12/2026) : « + Ajouter ▾ » ouvre une fenêtre simple (Bénéficiaire ou Payeur, Montant, Échéance) ; le sens est celui du menu, jamais déduit d'une société.
  titreDecaissement: 'Ajouter un décaissement',
  titreEncaissement: 'Ajouter un encaissement',
  titreRetirees: 'Lignes retirées',
  fermer: 'Fermer',
  annuler: 'Annuler',
  enregistrer: 'Enregistrer',
  question1: 'Quelle société ?',
  question2: 'Quelle facture ? (seulement celles pas payées)',
  question3: 'Que veux-tu faire ?',
  choisirSociete: 'Choisis une société',
  aucuneSociete: 'Aucune société : crée-la avec « + Ajouter ».',
  rienAPayer: 'Rien à payer pour cette société.',
  nouvelleDate: 'Nouvelle date',
  datePaiement: 'Date du paiement',
  dateReception: 'Date de la réception',
  moyen: 'Payée par',
  sansMoyen: 'Pas précisé',
  enCombien: 'En combien de fois ?',
  motif: 'Pourquoi retires-tu cette ligne ?',
  motifAide: 'Le motif reste dans l’historique. Tu pourras remettre la ligne.',
  corrigerAchats: 'Corriger dans les Achats',
  corrigerAchatsAide: 'Cette facture vient des Achats : le montant, le numéro, la date de facture et la société se corrigent là-bas, pour que les deux écrans restent d’accord.',
  partsDejaFaites: 'Cette facture est payée en plusieurs fois : pour changer les montants ou les dates des parts, utilise « Redécouper le reste ». Ici, tu corriges la facture entière.',
  historique: 'Historique',
  historiqueVide: 'Rien n’a encore changé sur cette ligne.',
  defait: 'défait',
  retirees: 'Retirées',
  retireesVide: 'Aucune ligne retirée.',
  remettreLigne: 'Remettre la ligne',
  retireeAuto: 'retirée par la reprise automatique',
  pasEnregistre: 'Rien n’a été enregistré. Réessaie.',
  chargement: 'Chargement…',
  erreurLecture: 'Impossible de lire les factures. Réessaie dans un instant.',
  avoir: 'C’est un avoir (une somme qu’on nous rend ou qu’on rend)',
  numero: 'N° de facture',
  dateFacture: 'Date de la facture',
  montant: 'Montant TTC',
  aPayerLe: 'À payer le',
  obligatoire: '* obligatoire',
});

/**
 * D2b (19/12/2026) : les mots des fenêtres « Ajouter un décaissement / un encaissement » et de la case « avec qui ». Tous ici (aucun prénom, aucun nom de client), euros partout.
 * Le décaissement parle d'un Bénéficiaire, l'encaissement d'un Payeur (décision 61) ; seule la case change de libellé.
 */
export const TEXTES_AJOUT = Object.freeze({
  beneficiaire: 'Bénéficiaire',
  payeur: 'Payeur',
  tapeUnNom: 'Tape un nom…',
  montant: 'Montant',   // décision 34 : « Montant », pas « Montant TTC »
  echeance: 'Échéance',
  jeCherche: 'Je cherche un :',
  tous: 'Tous',
  chargement: 'Chargement…',
  erreurListe: 'Impossible de lire la liste. Réessaie dans un instant.',
  listeVide: 'Aucun fournisseur ni fiche pour l’instant : tape un nom pour en créer une.',
  tapePourAffiner: 'Tape pour affiner : d’autres fiches correspondent',
  aideFiltre: 'Taper un nom affine ensuite dans cette liste. Un clic sur « Tous » remet tout.',
  aucunResultat: (type) => `Aucun résultat pour « ${type} ». Tape un nom pour créer une fiche de ce type.`,
  creer: (texte) => `+ Créer « ${texte} »`,
  survolFournisseur: 'Fournisseur des Achats',
  survolRattachee: (organisation) => `Rattachée à ${organisation}`,
  creerUneFiche: 'Créer une fiche',
  nom: 'Nom',
  type: 'Type',
  typeUnSeulChoix: '(un seul choix)',
  sansType: 'Type à choisir : cette fiche n’a pas encore de type.',
  sansTypeAncienModele: 'Mouvement saisi avec une société (ancien modèle) : pas de type de fiche.',
  typeDeLaFiche: 'Type de la fiche',
  aideType: 'Le type range la fiche : il sert à filtrer la liste.',
  nomDejaPris: 'Une fiche porte déjà ce nom.',
  utiliserCelleCi: 'Utiliser celle-ci',
  creerQuandMeme: 'Créer quand même',
  fichePerdue: 'Cette fiche n’a pas pu être relue. Cherche-la dans la liste.',
  inconnuEnregistre: 'On ne sait pas si c’est enregistré : regarde le tableau avant de recommencer.',
  changerPersonne: 'Pour changer la personne : retire ce mouvement, puis crée-en un autre.',
  corrigerSaisi: 'Corriger le montant, l’échéance ou le moyen',
  nonPropose: 'Pas encore possible sur ce mouvement',
  changerBeneficiaire: 'Changer de bénéficiaire',
  changerPayeur: 'Changer de payeur',
  avoir: 'Avoir',
  numeroDateFacture: 'N° / date de facture',
  depenseQuiRevient: 'Dépense qui revient',
  relier: 'Relier',
  mouvementSaisi: 'mouvement saisi à la main',
});

/** Les moyens de paiement du choix « Payée par ». */
export const MOYENS_CHOIX = Object.freeze([
  { valeur: 'virement', libelle: 'Virement' }, { valeur: 'prelevement', libelle: 'Prélèvement' }, { valeur: 'cb', libelle: 'Carte bancaire' },
  { valeur: 'cheque', libelle: 'Chèque' }, { valeur: 'traite', libelle: 'Lettre de change (traite)' },
]);
/** Le moyen en toutes lettres (« Virement »), pour les phrases ; le tableau garde l'abréviation. */
export const libelleMoyen = (m) => MOYENS_CHOIX.find((x) => x.valeur === m)?.libelle ?? moyenCourt(m);
export const FAMILLES_CHOIX = Object.freeze([{ valeur: 'normal', libelle: 'Normal' }, { valeur: 'cotisations', libelle: 'Cotisations' }, { valeur: 'tva', libelle: 'TVA' }]);

// ————— Euros tapés ↔ centimes —————
/** « 1 234,56 », « 100 », « 100,5 », « 100.50 » → centimes entiers ; null si ce n'est pas un montant (ou négatif : le signe vient de la société et de l'avoir, jamais de la saisie). */
export function parseEuros(texte) {
  const t = String(texte ?? '').replace(/[\s  €]/g, '').replace(',', '.');
  const m = /^(\d{1,10})(?:\.(\d{1,2}))?$/.exec(t);
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0') || 0);
}
/** Centimes → « 1 234,56 » (valeur d'un champ à écrire, sans « € »). */
export const eurosChamp = (centimes) => (Number.isInteger(centimes) ? nombreMilliers(centimes) : '');
/** Centimes → « 100,00 € » (texte). */
export const eurosTexte = (centimes) => (Number.isInteger(centimes) ? `${eurosChamp(centimes)} €` : '–');

// ————— Dates (texte AAAA-MM-JJ ; aucun fuseau, aucune horloge) —————
const joursDuMois = (annee, mois) => [31, (annee % 4 === 0 && annee % 100 !== 0) || annee % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mois - 1];
/** Date + n mois, jour ramené à la fin du mois si besoin (31 janvier + 1 mois = 28 ou 29 février). */
export function plusMois(date, n) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date ?? ''));
  if (!m) return null;
  const indice = Number(m[1]) * 12 + (Number(m[2]) - 1) + n;
  const annee = Math.floor(indice / 12);
  const mois = (indice % 12) + 1;
  return `${String(annee).padStart(4, '0')}-${String(mois).padStart(2, '0')}-${String(Math.min(Number(m[3]), joursDuMois(annee, mois))).padStart(2, '0')}`;
}

// ————— Payer en plusieurs fois —————
/** `total` partagé en `n` parts égales au centime ; le reste va à la dernière (100,00 € en 3 : 33,33 / 33,33 / 33,34). Total inconnu : des parts vides. */
export function partsEgales(total, n) {
  if (!Number.isInteger(n) || n < 1) return [];
  if (!Number.isInteger(total)) return [...Array(n).keys()].map(() => null);
  const base = Math.floor(total / n);
  return [...Array(n).keys()].map((i) => (i === n - 1 ? total - base * (n - 1) : base));
}
/** Les dates proposées : la première, puis une par mois. */
export function datesDesParts(premiere, n) {
  return [...Array(n).keys()].map((i) => (premiere ? plusMois(premiere, i) : null));
}
/** Total des parts tapées (affichage seulement) et écart avec la facture : { total, ecart, juste }. `juste` est null tant qu'on ne sait pas comparer (montant de la facture ou d'une part inconnu). */
export function comparerParts(partsCentimes, reference) {
  if (partsCentimes.some((p) => !Number.isInteger(p))) return { total: null, ecart: null, juste: null };
  let total = 0;
  for (const p of partsCentimes) total += p;
  if (!Number.isInteger(reference)) return { total, ecart: null, juste: null };
  return { total, ecart: total - reference, juste: total === reference };
}

// ————— Choix de la société et de la facture —————
/** Les sociétés du premier choix : celles de la fiche, plus les noms des factures venues des Achats (sans fiche) ; triées sans casse ni accents. `cle` = le nom simplifié. */
export function societesDuChoix(societes, echeances) {
  const parCle = new Map();
  for (const s of societes ?? []) parCle.set(cleNom(s.nom), { cle: cleNom(s.nom), nom: s.nom, societe_id: s.id, sens: s.sens, famille: s.famille, salaires: s.salaires === true });
  for (const e of echeances ?? []) {
    const cle = cleNom(e.nom);
    if (cle !== '' && !parCle.has(cle)) parCle.set(cle, { cle, nom: e.nom, societe_id: e.societe_id ?? null, sens: e.sens ?? 'fournisseur', famille: e.famille ?? 'normal', salaires: e.salaires === true });
  }
  const collateur = new Intl.Collator('fr', { sensitivity: 'base' });
  return [...parCle.values()].sort((a, b) => collateur.compare(a.nom, b.nom));
}
/** Les factures d'une société : celles pas payées, plus celle qu'on a cliquée (même payée). Ordre du serveur (nom puis échéance). */
export const facturesDeSociete = (echeances, cle, cliquee = null) => (echeances ?? []).filter((e) => cleNom(e.nom) === cle && (!e.solde || e.echeance_id === cliquee));

/** « F-0005, du 31/08/26, à payer le 30/09/26 » ; les cases manquantes le disent en mots (la fenêtre garde son « – ⓘ » là où c'est une case). */
export function libelleFacture(e) {
  const morceaux = [`${e.avoir ? 'avoir ' : ''}${e.numero ?? 'sans numéro'}`];
  if (e.date_piece) morceaux.push(`du ${dateCourte(e.date_piece)}`);
  if (e.nb_parts > 1) morceaux.push(`${e.rang} sur ${e.nb_parts}`);
  morceaux.push(e.solde ? `payée${e.regle_le ? ` le ${dateCourte(e.regle_le)}` : ''}` : e.date_echeance ? `à payer le ${dateCourte(e.date_echeance)}` : 'sans date de paiement');
  return morceaux.join(', ');
}

/**
 * Les actions proposées pour une facture : liste de { id, libelle }. Une ligne payée se remet à payer ; une délégation en cours se clôt ou se retire.
 * D2b : sur un mouvement saisi à la main (nouveau modèle), « Corriger une erreur » s'appelle « Corriger le montant, l'échéance ou le moyen » (dessin 15) : le N°, la date de facture, l'avoir
 * et le bénéficiaire ne s'y corrigent pas (le service refuse ces gestes : « Cette action n'est pas encore possible sur ce mouvement »).
 */
/** Vrai pour de l'argent qui rentre (le montant signé est positif ; à défaut, société « client »). */
export const estEncaissement = (e) => (Number.isInteger(e.montant_signe) ? e.montant_signe > 0 : e.sens === 'client');
export function actionsPossibles(e) {
  const recu = estEncaissement(e);
  const corriger = { id: 'corriger', libelle: estMouvementSaisi(e) ? TEXTES_AJOUT.corrigerSaisi : 'Corriger une erreur' };
  if (e.solde && !e.delegation) return [{ id: 'remettre_a_payer', libelle: 'Remettre à payer' }, { id: 'payer', libelle: 'Corriger la date ou le moyen du paiement' }, corriger, { id: 'retirer', libelle: 'Retirer la ligne' }];
  if (e.solde) return [{ id: 'delegation_fin', libelle: 'Retirer la délégation' }, corriger, { id: 'retirer', libelle: 'Retirer la ligne' }];
  if (e.delegation) {
    return [{ id: 'delegation_payee', libelle: 'Payée par le client' }, { id: 'delegation_fin', libelle: 'Retirer la délégation' }, { id: 'date', libelle: 'Changer la date' },
      { id: 'urgent', libelle: e.urgent ? 'Enlever « urgent »' : 'Marquer urgent' }, corriger, { id: 'retirer', libelle: 'Retirer la ligne' }];
  }
  return [
    { id: 'payer', libelle: recu ? 'Elle est encaissée' : 'Elle est payée' }, { id: 'date', libelle: 'Changer la date' },
    { id: 'plusieurs', libelle: e.nb_parts > 1 ? 'Redécouper le reste' : 'Payer en plusieurs fois' }, { id: 'urgent', libelle: e.urgent ? 'Enlever « urgent »' : 'Marquer urgent' },
    corriger, { id: 'delegation', libelle: 'Délégation (le client paie)' }, { id: 'retirer', libelle: 'Retirer la ligne' },
  ];
}
/** Les gestes barrés (non proposés) d'un mouvement saisi à la main, dans l'ordre du dessin 15 ; « Changer de payeur » pour un encaissement. Aucun si la ligne n'est pas un mouvement saisi. */
export function gestesBarres(e) {
  if (!estMouvementSaisi(e)) return [];
  const T = TEXTES_AJOUT;
  return [estEncaissement(e) ? T.changerPayeur : T.changerBeneficiaire, T.avoir, T.numeroDateFacture, T.depenseQuiRevient, T.relier];
}

/**
 * La phrase grise avant d'enregistrer : société, facture, montant, puis le changement. Rend des lignes ; chaque ligne est une liste de morceaux (texte, ou { barre } pour une ancienne valeur).
 * `saisie` : ce que la personne a tapé (dates AAAA-MM-JJ, montants en centimes, texte).
 */
export function phraseConfirmation(e, action, saisie = {}) {
  const montant = Number.isInteger(e.montant) ? eurosTexte(e.montant) : 'montant inconnu';
  const ligne1 = [`${e.nom ?? 'Société inconnue'}, ${estMouvementSaisi(e) ? TEXTES_AJOUT.mouvementSaisi : `${e.avoir ? 'avoir' : 'facture'} ${e.numero ?? 'sans numéro'}`}, `, { fort: montant }];
  const avant = e.date_echeance ? dateCourte(e.date_echeance) : 'sans date';
  let ligne2 = [];
  if (action === 'payer') ligne2 = [`${e.solde ? `payée le ${e.regle_le ? dateCourte(e.regle_le) : '…'}` : `à payer le ${avant}`} → ${Number.isInteger(e.montant_signe) && e.montant_signe > 0 ? 'encaissée' : 'payée'} le ${dateCourte(saisie.date) || '…'}${saisie.moyen ? ` (${libelleMoyen(saisie.moyen)})` : ''}`];
  else if (action === 'date') ligne2 = ['à payer le ', { barre: avant }, ` → ${dateCourte(saisie.date) || '…'}`];
  else if (action === 'plusieurs') ligne2 = [`${Number.isInteger(saisie.reste) ? `reste à payer : ${eurosTexte(saisie.reste)}, ` : ''}payée en ${saisie.nombre ?? '…'} fois : ${(saisie.parts ?? []).map((p) => `${dateCourte(p.date) || 'sans date'} (${eurosTexte(p.montant)})`).join(', ')}`];
  else if (action === 'urgent') ligne2 = [e.urgent ? 'la marque « urgent » est enlevée' : 'marquée urgent'];
  else if (action === 'corriger') ligne2 = [`correction : ${(saisie.changements ?? []).join(' ; ') || 'rien n’a changé'}`];
  else if (action === 'delegation') ligne2 = ['payée par le client (délégation) : elle reste visible, hors du total à payer'];
  else if (action === 'delegation_payee') ligne2 = [`payée par le client le ${dateCourte(saisie.date) || '…'}`];
  else if (action === 'delegation_fin') ligne2 = ['la délégation est retirée : la facture redevient à payer'];
  else if (action === 'remettre_a_payer') ligne2 = ['payée → remise à payer'];
  else if (action === 'retirer') ligne2 = [`ligne retirée${saisie.raison ? ` (${saisie.raison})` : ''} : elle sort des totaux et reste dans « Retirées »`];
  return [ligne1, ligne2];
}

// ————— Historique —————
const PAR_OU = Object.freeze({ ecran: 'à l’écran', assistant: 'par l’assistant', migration: 'à l’installation', base: 'par la base' });
/** « ecran » → « à l’écran », « robot:routine » et « n8n… » → « automatique » (même mot que la sauvegarde complète). */
export function libellePar(parOu) {
  if (!parOu) return '';
  if (Object.hasOwn(PAR_OU, parOu)) return PAR_OU[parOu];
  if (String(parOu).startsWith('robot:')) return 'automatique';
  if (String(parOu).startsWith('n8n')) return 'automatique';
  return '';
}
/** « 2026-12-15 10:30 » (heure de Paris, rendue par le serveur) → « 15/12/26 10:30 ». */
export function dateHeure(texte) {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}:\d{2})/.exec(String(texte ?? ''));
  return m ? `${m[3]}/${m[2]}/${m[1].slice(2)} ${m[4]}` : '';
}
const champ = (o, k) => (o && typeof o === 'object' ? o[k] : undefined);
const dateOuTiret = (d) => (typeof d === 'string' && d ? dateCourte(d) : 'sans date');
const NOMS_CHAMPS = Object.freeze({ montant_ttc: 'montant', numero: 'numéro', date_piece: 'date de la facture', societe_id: 'société', avoir: 'avoir', date_echeance: 'échéance', moyen: 'moyen', urgent: 'urgent', a_confirmer: 'montant à confirmer' });
const CHAMPS_ECHEANCE = Object.freeze({ date_echeance: 'date_saisie', moyen: 'moyen' });
/** L'ancienne valeur d'un champ corrigé : `avant` = { ligne: {…}, echeances: [{ date_saisie, moyen }] } (migration 082) ; sinon undefined. */
function avantCorrige(avant, k) {
  if (!avant || typeof avant !== 'object') return undefined;
  if (CHAMPS_ECHEANCE[k]) return Array.isArray(avant.echeances) ? avant.echeances[0]?.[CHAMPS_ECHEANCE[k]] : undefined;
  return champ(avant.ligne, k);
}
/** Une valeur corrigée en mots ; « – » si elle manque. Montant en euros (la base garde des euros, pas des centimes). */
function valeurCorrigee(k, v) {
  if (v === null || v === undefined || v === '') return '–';
  if (k === 'montant_ttc') { const n = Number(v); return Number.isFinite(n) ? `${eurosChamp(Math.round(n * 100))} €` : '–'; }
  if (k === 'date_piece' || k === 'date_echeance') return typeof v === 'string' ? dateCourte(v) || '–' : '–';
  if (k === 'moyen') return libelleMoyen(v) || '–';
  if (typeof v === 'boolean') return v ? 'oui' : 'non';
  return String(v);
}
/** « montant 100,00 € → 120,00 € » ; la société (un identifiant, pas un nom) : seulement « société ». */
function changementCorrige(k, avant, apres) {
  const nom = NOMS_CHAMPS[k] ?? k;
  if (k === 'societe_id') return nom;
  return `${nom} ${valeurCorrigee(k, avant)} → ${valeurCorrigee(k, apres)}`;
}
/** 199 : le montant payé d'un « avant / après » de l'historique (en euros dans la base) → « 1 200,00 € », ou '' s'il n'y est pas. */
const montantNote = (o) => (typeof champ(o, 'montant_regle') === 'number' ? eurosTotal(Math.round(champ(o, 'montant_regle') * 100)) : '');
/** Une ligne de l'historique, en mots : ce qui a changé (pour une correction : l'avant et l'après de chaque champ). */
export function resumeHistorique(entree) {
  const { action, avant, apres } = entree;
  switch (action) {
    case 'creer_ligne': return 'Ligne créée';
    case 'regler': return `Marquée payée le ${dateOuTiret(champ(apres, 'regle_le'))}${champ(apres, 'moyen') ? ` (${libelleMoyen(champ(apres, 'moyen'))})` : ''}${montantNote(apres) ? ` : ${montantNote(apres)}` : ''}`;
    // 199 : le montant payé noté par le logiciel (échéance payée avant, ou sans montant connu au paiement) ; « corrigée après » : la facture a changé entre le paiement et cette note.
    case 'figer_montant': return `Montant payé noté : ${montantNote(apres) || '–'}${champ(apres, 'corrigee_apres') === true ? ' ⚠ facture corrigée après le paiement' : ''}`;
    case 'remettre_a_payer': return 'Remise à payer';
    case 'changer_date': return `Échéance : ${dateOuTiret(champ(avant, 'date_saisie') ?? champ(avant, 'date_lue'))} → ${dateOuTiret(champ(apres, 'date_saisie'))}`;
    case 'decouper': return `Payée en ${Array.isArray(apres) ? apres.length : '?'} fois`;
    case 'redecouper': return `Reste redécoupé en ${Array.isArray(apres) ? apres.length : '?'} parts`;
    case 'urgent': return champ(apres, 'urgent') ? 'Marquée urgent' : 'Marque « urgent » enlevée';
    case 'delegation': return champ(apres, 'delegation') ? 'Mise en délégation : le client paie' : 'Délégation retirée';
    case 'delegation_payee': return `Payée par le client le ${dateOuTiret(champ(apres, 'delegation_payee_le'))}`;
    case 'corriger': {
      // 22/12/2026 (plus de « Défaire » dans l'historique) : l'avant et l'après de chaque champ, pour pouvoir retaper l'ancienne valeur ; même forme que l'historique des Achats.
      const morceaux = Object.keys(apres && typeof apres === 'object' ? apres : {}).map((k) => changementCorrige(k, avantCorrige(avant, k), apres[k]));
      return `Corrigée${morceaux.length ? ` : ${morceaux.join(', ')}` : ''}`;
    }
    case 'retirer': return `Retirée : ${champ(apres, 'commentaire_retrait') ?? 'sans motif'}`;
    case 'remettre': return 'Remise dans le tableau';
    case 'defaire': return 'Un changement a été défait';
    case 'retrait_auto': return 'Retirée automatiquement (facture rejetée dans les Achats)';
    case 'remise_auto': return 'Remise automatiquement';
    case 'creer_societe': return 'Société créée';
    case 'modifier_societe': return 'Société modifiée';
    case 'fusionner_societes': return 'Réunie avec une autre société (l’ancien nom est gardé dans l’historique)';
    case 'repetition': return 'Dépense qui revient créée à partir de cette ligne';
    case 'arreter_repetition': return 'La dépense ne revient plus';
    case 'modifier_repetition': return 'Dépense qui revient modifiée';
    case 'generer_ligne': return `Ligne créée à l’avance par la dépense qui revient${champ(apres, 'date_echeance') ? ` (échéance du ${dateOuTiret(champ(apres, 'date_echeance'))})` : ''}`;
    case 'date_lue': return 'Échéance lue sur la facture';
    case 'reprise': return 'Reprise du classeur';
    // T2 (migration 101) : la ligne retirée porte « reliee_a_id » ; la ligne gardée (celle des Achats) reprend le paiement de la ligne saisie.
    case 'reporter': return champ(apres, 'reportee_sur_id') ? 'Retirée : paiement reporté sur la facture gardée' : 'Paiement reporté depuis la facture en double reçue par les Achats';
    case 'relier': return champ(apres, 'reliee_a_id') ? 'Reliée à la facture reçue par les Achats (cette ligne est retirée)' : 'Reliée à la ligne saisie : son paiement est repris ici';
    case 'pas_doublon': return 'Marquées : ce sont deux factures';
    // H1 (17/12/2026) : deux changements sans ligne, montrés seulement par l'écran « Historique » (jamais dans la fenêtre d'une ligne).
    case 'solde': return `Solde de la banque saisi au ${jourMois(champ(apres, 'date_solde')) || 'sans date'}`;
    case 'regler_depart': return `Date de départ du tableau : ${jourMois(champ(apres, 'depart_le')) || 'sans date'}`;
    default: return 'Modifiée';
  }
}

// ————— Retirées —————
/** Montant signé d'une ligne retirée (le signe vient du serveur) : « -100,00 » / « +100,00 » ; sans montant : « – » (la bulle dit pourquoi à l'écran). */
export const montantRetiree = (l) => (Number.isInteger(l.montant) ? `${l.signe < 0 ? '-' : '+'}${eurosChamp(l.montant)}` : null);
export { jourMois };

// ————— Messages d'erreur d'une écriture —————
/** « Rien n'a été enregistré » + la raison que la porte donne (une phrase en français simple, jamais le texte de la base) ; sans raison : « Réessaie. ». */
export function messageEcriture(erreur) {
  const code = typeof erreur?.codeServeur === 'string' ? erreur.codeServeur : '';
  if (code === 'tresorerie_droit_refuse') return 'Cet écran est réservé aux personnes autorisées.';
  const raison = erreur?.code === 'refus' && typeof erreur?.message === 'string' && erreur.message ? erreur.message : 'Réessaie dans un instant.';
  return `Rien n’a été enregistré. ${raison}`;
}
/** Avertissements de la base (ne bloquent jamais) : les phrases, sans doublon. */
export const phrasesAvertissements = (resultat) => [...new Set((resultat?.avertissements ?? []).map((a) => a.message))];
