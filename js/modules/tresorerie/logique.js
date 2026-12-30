// Module Trésorerie (PR 3) : FORMATS et TEXTES seulement (libellés, dates JJ/MM/AA, euros, mois en abrégé, bulles des cases manquantes). AUCUNE règle métier : les onglets, états,
// étiquettes de retard, boutons et totaux sont calculés par le serveur (functions/src/base/tresorerie-onglets.js) ; l'écran choisit des classes à partir de ce qu'il reçoit.
// Logique pure : aucun import, aucun réseau, aucune horloge.
import { cleNom } from '../../os/case-fiche/logique.js';
import { correspondSaisie, exact } from '../crm/recherche-texte.js';

export const ROUTE_TABLEAU = 'tresorerie/tableau';
export const ACTION_LIRE_TABLEAU = 'tresorerie_lire_tableau';
/** La recherche « dans les autres mois » (30/12/2026) : tous les onglets en une lecture (recherche-mois.js). */
export const ACTION_LIRE_TOUS_LES_MOIS = 'tresorerie_lire_tous_les_mois';

const MOIS_LONGS = ['JANVIER', 'FÉVRIER', 'MARS', 'AVRIL', 'MAI', 'JUIN', 'JUILLET', 'AOÛT', 'SEPTEMBRE', 'OCTOBRE', 'NOVEMBRE', 'DÉCEMBRE'];
const MOIS_ABREGES = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

/** « 2026-09 » → « SEPTEMBRE 26 » (libellé d'onglet). */
export function libelleOnglet(mois) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(mois ?? ''));
  return m ? `${MOIS_LONGS[Number(m[2]) - 1]} ${m[1].slice(2)}` : '';
}

/** « 2026-12 » → « déc. » (mois du paiement, abrégé, minuscules). */
export function moisAbrege(mois) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(mois ?? ''));
  return m ? MOIS_ABREGES[Number(m[2]) - 1] : '';
}

/** « 2026-09-30 » → « 30/09/26 » ; rien si la date n'est pas une date. */
export function dateCourte(date) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date ?? ''));
  return m ? `${m[3]}/${m[2]}/${m[1].slice(2)}` : '';
}

/** « 2026-09-30 » → « 30/09 » (mention « réglée par le client le 30/09 »). */
export function jourMois(date) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date ?? ''));
  return m ? `${m[3]}/${m[2]}` : '';
}

/**
 * LE format des montants de la Trésorerie à l'écran (liste des vues, phrase sous le titre, cases du tableau, totaux) : espace INSÉCABLE des milliers (U+00A0, toujours dessinée, au contraire de l'espace
 * fine U+202F que `toLocaleString` écrit et que certaines polices rendent vide), virgule décimale, deux décimales. Sans signe (`signe` : garde le « - » d'un négatif). `centimes` : entier.
 */
export function nombreMilliers(centimes, signe = false) {
  const valeur = (Math.abs(centimes) / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/[\u202f\u00a0 ]/g, '\u00a0');
  return `${signe && centimes < 0 ? '-' : ''}${valeur}`;
}

/** Montant d'une case du tableau : signe toujours écrit, sans « € » (« -100,00 », « +100,00 »). `centimes` : entier signé. */
export function montantCase(centimes) {
  if (!Number.isInteger(centimes)) return '';
  return `${centimes < 0 ? '-' : '+'}${nombreMilliers(centimes)}`;
}

/** Total des boutons, du bandeau et du pied : en euros, sans signe (comme les autres écrans de l'application). */
export const eurosTotal = (centimes) => `${nombreMilliers(Number.isInteger(centimes) ? centimes : 0, true)}\u00a0€`;

// « Nom sans casse ni accents » : écrit une fois, avec la case commune (js/os/case-fiche/logique.js).
export { cleNom };

export const MOYENS = Object.freeze([
  { valeur: 'virement', libelle: 'VIR' }, { valeur: 'prelevement', libelle: 'PREL' }, { valeur: 'cb', libelle: 'CB' },
  { valeur: 'cheque', libelle: 'CHQ' }, { valeur: 'traite', libelle: 'TRAITE' }, { valeur: 'non_renseigne', libelle: 'non renseigné' },
]);
export const libelleMoyen = (m) => MOYENS.find((x) => x.valeur === m)?.libelle ?? '';

/** Ce que l'état s'écrit (le mot porte le sens, la couleur seulement l'accompagne). */
export const MOT_ETAT = Object.freeze({
  a_payer: 'à payer', impaye: 'IMPAYÉ', paye: 'PAYÉ', a_recevoir: 'à encaisser', recu: 'ENCAISSÉ', delegation: 'DÉLÉGATION', delegation_reglee: 'DÉLÉGATION',
});

/**
 * Les 9 vues de l'Échéancier (PR C, 16/12/2026, dessin validé « écran complet » et « ronds »), dans l'ordre de la liste « <vue> ▾ ». Elles remplacent les 8 boutons de filtre.
 * `serveur` : la vue demandée à la porte (`tresorerie_lire_tableau`, champ `vue`) ; `appartenance` : pour une vue du mois, le mot que porte chaque ligne (`boutons`, rendus par le serveur) ;
 * `tousMois` : la vue ne dépend pas du mois (onglets cachés, « tous les mois » sous le titre) ; `cote` : le total de la barre d'état qui fait son montant quand une recherche ou un filtre cache
 * des lignes (même règle que la barre d'état) ; `info` : la bulle ⓘ de la liste. L'écran ne calcule NI le nombre, NI le montant, NI le rond d'une vue : le serveur les rend (`vues`).
 */
export const BULLE_SOUS_7_JOURS = 'En fin de mois, cette vue peut montrer des factures du mois suivant.';
export const BULLE_SANS_DATE = 'Le nombre compte toutes les factures sans date, à payer, à encaisser ou en délégation de paiement. Le montant ne compte que celles à payer.';
export const BULLE_LETTRES = 'Lettres de change qui arrivent à échéance dans 8 à 30 jours, à payer comme à encaisser (celles à 7 jours ou moins sont dans « sous 7 jours »). Le montant ne compte que celles à payer (les deux sens ne s’additionnent pas).';
export const BULLE_MONTANT_VUE = 'Le montant n’a pas pu être calculé.';
export const VUES_TABLEAU = Object.freeze([
  { id: 'tout', libelle: 'Tout', serveur: 'mois', appartenance: null, tousMois: false, cote: null },
  { id: 'a_encaisser_en_retard', libelle: 'À encaisser en retard', serveur: 'a_encaisser_en_retard', appartenance: null, tousMois: true, cote: 'a_recevoir' },
  { id: 'en_retard', libelle: 'À payer en retard', serveur: 'en_retard', appartenance: null, tousMois: true, cote: 'a_payer' },
  { id: 'a_payer_7j', libelle: 'À payer sous 7 jours', serveur: 'a_payer_7j', appartenance: null, tousMois: true, cote: 'a_payer', info: BULLE_SOUS_7_JOURS },
  { id: 'a_encaisser_7j', libelle: 'À encaisser sous 7 jours', serveur: 'a_encaisser_7j', appartenance: null, tousMois: true, cote: 'a_recevoir', info: BULLE_SOUS_7_JOURS },
  { id: 'lettres_30j', libelle: 'Lettres de change à 30 jours', serveur: 'lettres_30j', appartenance: null, tousMois: true, cote: 'a_payer', avantMontant: 'dont à payer ', info: BULLE_LETTRES },
  { id: 'a_payer', libelle: 'À payer en', serveur: 'mois', appartenance: 'a_payer', tousMois: false, cote: 'a_payer', duMois: true },
  { id: 'a_recevoir', libelle: 'À encaisser en', serveur: 'mois', appartenance: 'a_recevoir', tousMois: false, cote: 'a_recevoir', duMois: true },
  { id: 'sans_date', libelle: 'Sans date', serveur: 'sans_date', appartenance: null, tousMois: true, cote: 'a_payer', avantMontant: 'dont à payer ', info: BULLE_SANS_DATE },
]);
/** « Délégation » n'est pas une vue de la liste : un clic sur « Délégation » dans la barre d'état montre ces lignes (seul accès aux délégations), un second clic revient sur « Tout ». */
export const VUE_DELEGATION = Object.freeze({ id: 'delegation', libelle: 'Délégation (payée par les clients)', serveur: 'mois', appartenance: 'delegation', tousMois: false, cote: 'delegation' });
export const VUE_DEPART = 'tout';
/** Anciens identifiants de vue (une vue enregistrée dans « Mes vues » peut les porter) : lus comme les nouveaux. */
export const ALIAS_VUES = Object.freeze({ clients_en_retard: 'a_encaisser_en_retard' });
export const vueTableau = (id) => VUES_TABLEAU.find((v) => v.id === (typeof id === 'string' && Object.hasOwn(ALIAS_VUES, id) ? ALIAS_VUES[id] : id)) ?? (id === VUE_DELEGATION.id ? VUE_DELEGATION : null);

const MOIS_MINUSCULES = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
/** « 2026-12 » → « décembre 26 » (le nom des deux vues du mois : même écriture que les onglets, en minuscules). */
export function moisMinuscule(mois) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(mois ?? ''));
  return m ? `${MOIS_MINUSCULES[Number(m[2]) - 1]} ${m[1].slice(2)}` : '';
}
/** Le nom d'une vue (titre « <nom> ▾ » et liste) : « À payer en décembre 26 » suit le mois affiché ; « À payer ce mois-ci » si le mois n'est pas encore connu. */
export function nomVue(id, mois) {
  const v = vueTableau(id);
  if (!v) return '';
  if (!v.duMois) return v.libelle;
  const m = moisMinuscule(mois);
  return m ? `${v.libelle} ${m}` : `${v.libelle.replace(/ en$/, '')} ce mois-ci`;
}

/**
 * Les entrées de la liste « <vue> ▾ » : { id, nom, montant, rond, info }. `montant` : « complet » (Tout), « 12 300,00 € », ou null quand le serveur ne l'a pas rendu (« – ⓘ », jamais un faux 0) ;
 * `rond` : { couleur, nombre, texte } recopié du serveur (jamais de rond à 0, jamais calculé ici) ; `info` : la bulle ⓘ (sous 7 jours, montant inconnu).
 */
export function entreesVues(vues, mois) {
  const lues = vues && typeof vues === 'object' ? vues : null;
  return VUES_TABLEAU.map((v) => {
    const d = lues?.[v.id];
    const connu = d && (v.id === 'tout' || Number.isInteger(d.total));
    const montant = v.id === 'tout' ? TEXTES.complet : connu ? eurosTotal(d.total) : null;
    const rond = connu && ['rouge', 'orange', 'gris'].includes(d.rond) && Number.isInteger(d.nb) && d.nb > 0 ? { couleur: d.rond, nombre: d.nb, texte: `${d.nb} à traiter` } : null;
    const infos = [v.info, montant === null ? BULLE_MONTANT_VUE : null].filter(Boolean);
    return { id: v.id, nom: nomVue(v.id, mois), montant, rond, info: infos.length ? infos.join(' ') : null };
  });
}

const nFactures = (n) => `${n} ${n > 1 ? 'factures' : 'facture'}`;
/** Nombre de FACTURES d'une liste de lignes (une facture coupée en parts compte une fois) : même règle que le serveur (`nbFactures`, functions/src/base/tresorerie-onglets.js). */
export const nbFacturesAffichees = (lignes) => new Set(lignes.map((x) => x.ligne_id ?? x.echeance_id)).size;
/**
 * La phrase sous le titre : { debut, montant, avant, apres }. `debut` : « tous les mois · 5 factures », « 3 factures sur 5 » (décision du 16/12 : le MÊME nombre que le rond de la liste, `nb`, des
 * factures comme dans les Achats) ; `montant` : « 12 300,00 € », null (inconnu : « – ⓘ ») ou undefined (Tout : pas de montant, la somme mélangerait payé, à payer et à encaisser) ; `avant` :
 * « dont à payer » pour Sans date (son total ne compte que la part à payer : le montant ne ment pas). Sans recherche ni filtre de colonne, le nombre et le montant sont ceux du serveur (`vues`, les
 * mêmes que la liste) ; avec, ceux des lignes affichées, par la règle de la barre d'état (`totauxAffiches`).
 */
export function sousTitre({ vue, vues = null, base = [], affichees = [], filtre = false }) {
  const v = vueTableau(vue) ?? VUES_TABLEAU[0];
  const d = vues && typeof vues === 'object' ? vues[v.id] : null;
  const n = !filtre && Number.isInteger(d?.nb) ? d.nb : nbFacturesAffichees(base);
  const vus = nbFacturesAffichees(affichees);
  const compte = filtre && vus < n ? `${vus} ${vus > 1 ? 'factures' : 'facture'} sur ${n}` : nFactures(filtre ? vus : n);
  const debut = `${v.tousMois ? 'tous les mois · ' : ''}${compte}`;
  if (!v.cote) return { debut, montant: undefined, avant: '', apres: '' };
  let total;
  if (filtre || v.cote === 'delegation') total = totauxAffiches(filtre ? affichees : base)[v.cote];
  else total = Number.isInteger(d?.total) ? d.total : null;
  return { debut, montant: total === null ? null : eurosTotal(total), avant: v.avantMontant ?? '', apres: '' };
}

/**
 * La recherche « Rechercher une ligne » (dans la vue affichée seulement) : la société, le n° de facture, la note, le montant (« 100 », « 100,00 », « 1 000,5 » : même valeur, sans signe) et les dates
 * (« 30/09 », « 30/09/26 » : date de la facture ou de l'échéance). Saisie vide : toutes les lignes. Logique pure.
 */
export function ligneCorrespond(ligne, saisie) {
  if (!cleNom(saisie)) return true;
  if ([ligne.nom, exact(ligne.numero), ligne.note].some((t) => correspondSaisie(saisie, [t], { phrase: true }))) return true;
  const chiffre = String(saisie).replace(/[\s\u00a0\u202f]/g, '').replace(/€$/, '');
  const m = /^[+-]?(\d+)(?:[,.](\d{1,2}))?$/.exec(chiffre);
  if (m && Number.isInteger(ligne.montant)) {
    const centimes = Number(m[1]) * 100 + Number((m[2] ?? '0').padEnd(2, '0'));
    if (Math.abs(ligne.montant) === centimes) return true;
  }
  if (/^\d{1,2}\/\d{1,2}(\/\d{2})?$/.test(chiffre)) return [ligne.date_piece, ligne.echeance].some((d) => d && dateCourte(d).startsWith(chiffre));
  return false;
}
export const filtrerRecherche = (lignes, saisie) => (cleNom(saisie) ? lignes.filter((l) => ligneCorrespond(l, saisie)) : lignes);

/** « Mes vues » : un état enregistré est lisible si sa vue existe encore et si ses filtres et son tri portent sur des colonnes qui existent (sinon la vue est grisée avec ⓘ, règle commune). */
export function etatVueValide(etat) {
  if (!etat || typeof etat !== 'object' || !vueTableau(etat.vue)) return false;
  const ids = COLONNES_FILTRE.map((c) => c.id);
  if (etat.colonnes !== undefined && (etat.colonnes === null || typeof etat.colonnes !== 'object' || Object.keys(etat.colonnes).some((k) => !ids.includes(k)))) return false;
  if (etat.tri && (typeof etat.tri !== 'object' || !ids.includes(etat.tri.colonne))) return false;
  return true;
}
export const BULLE_VUE_ILLISIBLE = 'Cette vue ne peut pas s’afficher pour le moment.';

export const TEXTES = Object.freeze({
  titre: 'Trésorerie',
  copie: 'Copie de secours : jamais faite',
  copieInfo: 'Aucune copie de secours n’a encore été faite : elle part chaque nuit dès que le dossier de l’entreprise est branché.',
  aucuneFacture: 'Aucune facture ce mois-ci.',
  rienIci: 'Rien ici.',
  chargement: 'Chargement de la trésorerie…',
  reessayer: 'Réessayer',
  totauxOnglet: 'Totaux de l’onglet',
  totalPayer: 'À payer',
  totalRecevoir: 'À encaisser',
  filtreMoyen: 'Réglé par',
  retirerFiltre: 'Retirer le filtre',
  urgent: 'urgent',
  complet: 'complet',
  colonnes: { nom: 'FOURN. / CLIENT', numero: 'N° FACTURE', note: 'NOTE', date: 'DATE', montant: 'MONTANT TTC', echeance: 'ÉCHÉANCE', etat: 'ÉTAT', regleLe: 'RÉGLÉ LE', par: 'RÉGLÉ PAR' },
});

/** La légende des couleurs des lignes (au-dessus de la feuille) : le MOT dit le sens, la pastille de couleur l'accompagne. `etat` : la classe d'état dont la pastille prend le fond. */
export const LEGENDE = Object.freeze([
  { etat: 'impaye', texte: 'IMPAYÉ (date passée)' }, { etat: 'a_payer', texte: 'à payer' }, { etat: 'paye', texte: 'PAYÉ / ENCAISSÉ' },
  { etat: 'a_recevoir', texte: 'à encaisser' }, { etat: 'delegation', texte: 'DÉLÉGATION' },
]);

/**
 * « ÉTAT » et « RÉGLÉ LE » réunis à l'écran (décision de Jérôme du 16/12/2026) : { mot, date } : « PAYÉ » et « le 12/11/26 » ; « IMPAYÉ » sans date. Une délégation réglée dit déjà sa date dans sa
 * mention (« réglée par le client le 30/09 ») : pas de date répétée. L'export Excel et l'impression gardent les deux colonnes séparées.
 */
export function etatEtReglement(ligne) {
  const mot = MOT_ETAT[ligne.etat] ?? '';
  const date = ligne.regle_le && ligne.etat !== 'delegation_reglee' ? `le ${dateCourte(ligne.regle_le)}` : '';
  return { mot, date };
}

/** La barre d'état (en bas de la feuille) : « 8 factures », ou « 3 sur 8 factures » quand un filtre en cache. Des FACTURES (une facture coupée en parts compte une fois), comme la phrase sous
 * le titre (relecture Fable de la PR C : un seul mot, un seul compte sur l'écran) ; l'appelant passe `nbFacturesAffichees(...)`. */
export function texteNbLignes(visibles, total) {
  const n = (x) => `${x} ${x > 1 ? 'factures' : 'facture'}`;
  return visibles < total ? `${visibles} sur ${n(total)}` : n(visibles);
}

/** Ce que disait le bandeau rouge, imprimé au-dessus de la feuille (à l'écran, l'information est sur le bouton « ⚠ En retard ») : « 1 facture en retard, 100,00 €. » ; rien s'il n'y en a pas. */
export const texteRetardImpression = (nb, total) => (nb ? `${nb} ${nb > 1 ? 'factures' : 'facture'} en retard, ${eurosTotal(total)}.` : '');

/** « 1 facture en retard, 100,00 €. » (ancien bandeau rouge, gardé pour les autres usages) : singulier et pluriel. */
export function texteBandeau(nb, total) {
  return `${nb} ${nb > 1 ? 'factures' : 'facture'} en retard, ${eurosTotal(total)}. Clique sur « En retard » pour ${nb > 1 ? 'les' : 'la'} voir.`;
}

/** Texte de l'étiquette d'échéance (ce qui est lu) et son genre pour la couleur : { texte, lu, genre }. `etiquette` : { type, jours } rendu par le serveur. */
export function etiquetteEcheance(etiquette) {
  if (!etiquette) return null;
  const n = etiquette.jours;
  if (etiquette.type === 'retard') return { texte: `${n} j`, lu: `${n} ${n > 1 ? 'jours' : 'jour'} de retard`, genre: 'retard' };
  if (etiquette.type === 'traite') return { texte: n === 0 ? 'traite aujourd’hui' : `traite dans ${n} j`, lu: n === 0 ? `lettre de change ${etiquette.recevoir ? 'à encaisser' : 'à payer'} aujourd’hui` : `lettre de change ${etiquette.recevoir ? 'à encaisser' : 'à payer'} dans ${n} ${n > 1 ? 'jours' : 'jour'}`, genre: 'traite' };
  if (n === 0) return { texte: 'aujourd’hui', lu: 'à payer aujourd’hui', genre: 'proche' };
  return { texte: `dans ${n} j`, lu: `à payer dans ${n} ${n > 1 ? 'jours' : 'jour'}`, genre: n <= 7 ? 'proche' : 'loin' };
}

/** Mention sous le mot de l'état (« payée en déc. », « réglée par le client le 30/09 ») ; chaîne vide s'il n'y en a pas. */
export function mentionEtat(ligne) {
  if (ligne.etat === 'delegation_reglee') return ligne.regle_le ? `réglée par le client le ${jourMois(ligne.regle_le)}` : '';
  if (!ligne.paye_en) return '';
  return `${ligne.etat === 'recu' ? 'encaissée' : 'payée'} en ${moisAbrege(ligne.paye_en)}`;
}

// Bulles des cases manquantes (textes de la spec).
export const BULLES = Object.freeze({
  echeance: 'Pas de date de paiement. Ajoute-la avec « Changer la date ».',
  numero: 'Numéro de facture non renseigné.',
  date: 'Date de la facture non renseignée.',
  nonLue: 'La facture n’a pas pu être lue. À compléter dans les Achats.',
  montantAConfirmer: 'Repris de la fois d’avant. Corrige-le si besoin.',
  moyen: 'Moyen de paiement non renseigné.',
  dateAVerifier: 'Date lue à vérifier : elle semble éloignée de la date de la facture.',
  nom: 'Société non renseignée.',
  montant: 'Montant non renseigné.',
  // D2b (19/12/2026) : un mouvement saisi avec « + Ajouter » n'a jamais de facture : la bulle le dit au lieu de parler d'une facture « non renseignée » (dessin 16).
  saisieMain: 'Ce mouvement a été saisi à la main, sans facture : il n’a ni numéro ni date de facture.',
});

// 199 : LE MONTANT PAYÉ NE CHANGE PAS. Quand la facture des Achats dit autre chose que ce qui a été payé, l'écran le dit (jaune, jamais rouge : le signe ⚠ et les mots portent le sens).
// `ecart` : l'objet `ecart_paye` du serveur { paye, total, facture, ecart, parts, sens_change } (centimes ; `facture` nul = plus de montant). `montantSigne` : le montant de la ligne payée
// (son sens est celui du paiement : négatif, on a payé une facture ; positif, un avoir). La phrase du tableau est aussi celle du fichier Excel (un test compare les deux écritures).
const jourLong = (date) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date ?? '')); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; };
const nouveauSens = (montantSigne) => (montantSigne > 0 ? 'une facture' : 'un avoir');
export function phraseEcartPaye(ecart, montantSigne) {
  if (ecart.facture === null) return '⚠ la facture n’a plus de montant dans les Achats';
  if (ecart.sens_change) return `⚠ la facture est devenue ${nouveauSens(montantSigne)} dans les Achats`;
  const difference = eurosTotal(Math.abs(ecart.ecart));
  if (ecart.parts > 1) return `⚠ parts : ${eurosTotal(ecart.total)} · facture à ${eurosTotal(ecart.facture)} : écart de ${difference}`;
  return `⚠ facture à ${eurosTotal(ecart.facture)} : écart de ${difference}`;
}
/** La bulle ⓘ à côté de la phrase. En plusieurs parts, le total payé n'a pas une seule date : elle n'est pas écrite. */
export function bulleEcartPaye(ecart, montantSigne, regleLe) {
  const debut = `Tu as payé ${eurosTotal(ecart.paye)}${ecart.parts > 1 || !jourLong(regleLe) ? '' : ` le ${jourLong(regleLe)}`}.`;
  const suite = ecart.facture === null ? 'la facture n’a plus de montant dans les Achats'
    : ecart.sens_change ? `la facture est devenue ${nouveauSens(montantSigne)} dans les Achats`
      : `la facture a été corrigée dans les Achats : elle est à ${eurosTotal(ecart.facture)}`;
  return `${debut} Depuis, ${suite}. Le montant payé ne change pas.`;
}
/** Le bandeau en haut de la fenêtre : la première phrase (en gras) et la suite. */
export function bandeauEcartPaye(ecart, montantSigne) {
  const paye = `Payé ${eurosTotal(ecart.paye)}`;
  const titre = ecart.facture === null ? `⚠ ${paye} : la facture n’a plus de montant dans les Achats.`
    : ecart.sens_change ? `⚠ ${paye} : la facture est devenue ${nouveauSens(montantSigne)} dans les Achats.`
      : `⚠ ${paye}, ${ecart.parts > 1 ? `parts : ${eurosTotal(ecart.total)}, ` : ''}facture à ${eurosTotal(ecart.facture)} : écart de ${eurosTotal(Math.abs(ecart.ecart))}.`;
  return { titre, suite: 'La facture a été corrigée dans les Achats après le paiement. Le montant payé ne change pas.' };
}
export const TEXTES_ECART = Object.freeze({ bulle: 'Montant payé différent de la facture', montantPaye: 'Montant payé', factureAujourdhui: 'Facture aujourd’hui', voir: 'voir dans les Achats', sansMontant: 'plus de montant' });
export { jourLong as jourLongEcart };

// 200 : LA MÊME FACTURE SUR DEUX LIGNES, dont celle en trop est payée (jaune, jamais rouge). `meme` : l'objet `meme_payee` du serveur { role: 'gardee' | 'payee', payee_le, echeance_gardee,
// deux_payees, report_possible, montant (centimes), moyen }. La phrase du tableau est aussi celle du fichier Excel (un test compare les deux écritures).
export const TEXTES_MEME = Object.freeze({ bouton: 'Reporter le paiement ici', enCours: 'Report en cours…', fait: 'Paiement reporté.', bulle: 'La même facture est sur deux lignes' });
const MOYEN_EN_MOTS = Object.freeze({ virement: 'virement', prelevement: 'prélèvement', cb: 'carte', cheque: 'chèque', traite: 'traite' });
const autreLigne = (meme) => {
  const quand = jourLong(meme.role === 'gardee' ? meme.payee_le : meme.echeance_gardee);
  return `la ligne ${meme.role === 'gardee' ? 'payée' : 'à payer'}${quand ? ` le ${quand}` : ''}`;
};
export function phraseMemePayee(meme) {
  return meme.deux_payees ? '⚠ payée deux fois ?' : `⚠ même facture que ${autreLigne(meme)} : ne pas payer deux fois`;
}
const BULLE_DEUX = 'Ces deux lignes sont la même facture, et les deux sont notées payées. Regarde ton relevé de banque. Si un seul paiement est parti : ouvre la ligne en trop, puis « Remettre à payer » ou « Retirer la ligne ».';
const REPORT_IMPOSSIBLE = 'Le report en un clic n’est pas possible : la ligne à payer est découpée ou payée par le client. Ne la paie pas deux fois.';
export function bulleMemePayee(meme) {
  if (meme.deux_payees) return BULLE_DEUX;
  if (meme.role === 'payee') {
    const suite = meme.report_possible ? 'Pour ranger : va sur la ligne à payer et clique sur « Reporter le paiement ici ».' : REPORT_IMPOSSIBLE;
    return `Dans les Achats, cette facture a été reconnue comme la même que celle de ${autreLigne(meme)}, et c’est l’autre qui est gardée. ${suite}`;
  }
  const suite = meme.report_possible ? 'Clique sur « Reporter le paiement ici » : le paiement passe sur cette ligne, et l’autre ligne est retirée (jamais supprimée).' : REPORT_IMPOSSIBLE;
  return `Dans les Achats, cette facture et celle de ${autreLigne(meme)} ont été reconnues comme la même. Elle est donc déjà payée. ${suite}`;
}
/** Le bandeau en haut de la fenêtre : la première phrase (en gras) et la suite. */
export function bandeauMemePayee(meme) {
  if (meme.deux_payees) return { titre: '⚠ Payée deux fois ?', suite: BULLE_DEUX };
  const titre = `⚠ Même facture que ${autreLigne(meme)} : ne pas payer deux fois.`;
  if (meme.role === 'payee') {
    return { titre, suite: `Cette facture est aussi sur l’autre ligne, qui est gardée. ${meme.report_possible ? 'Le paiement se reporte depuis la ligne à payer : cette ligne-ci sera alors retirée, jamais supprimée.' : REPORT_IMPOSSIBLE}` };
  }
  const details = [Number.isInteger(meme.montant) ? eurosTotal(meme.montant) : null, MOYEN_EN_MOTS[meme.moyen] ?? null].filter(Boolean).join(', ');
  const paye = `Cette facture est déjà payée sur l’autre ligne${details ? ` (${details})` : ''}.`;
  return { titre, suite: `${paye} ${meme.report_possible ? 'Reporte le paiement ici : l’autre ligne sera retirée, jamais supprimée.' : REPORT_IMPOSSIBLE}` };
}
/** Le message d'un report refusé : la phrase du serveur (elle dit déjà que rien n'a changé) ; toute autre panne, la phrase habituelle. */
export const phraseReportRefuse = (erreur, sinon) => (String(erreur?.codeServeur ?? '').startsWith('reporter_') && erreur.message ? erreur.message : sinon);

/**
 * D2b : un mouvement du nouveau modèle (migration 122) = saisi à la main (origine « saisie ») et rattaché à une fiche en face, jamais à une société (`societe_id` nul). Une ligne saisie avec
 * l'ancienne fenêtre (société) garde ses bulles d'avant. Règle écrite ICI une seule fois (tableau, fenêtre « Modifier une facture »).
 */
export const estMouvementSaisi = (ligne) => ligne?.origine === 'saisie' && ligne.societe_id === null;   // la clé doit être présente et nulle (une ligne sans la clé n'est pas jugée)

/** La bulle d'une case manquante : celle de la lecture ratée pour une ligne des Achats (société, numéro, date, montant) ; pour un mouvement saisi à la main, « saisi à la main, sans facture » (numéro, date) ; sinon celle de la case. */
export const bulleManquante = (ligne, cas) => {
  if (ligne.origine === 'achats' && ['nom', 'numero', 'date', 'montant'].includes(cas)) return BULLES.nonLue;
  if (estMouvementSaisi(ligne) && ['numero', 'date'].includes(cas)) return BULLES.saisieMain;
  return BULLES[cas];
};

/** Messages d'erreur d'après le code du serveur (`erreur.codeServeur`), lu AVANT tout traitement « reconnexion » : un compte non autorisé ne lit jamais « Reconnecte-toi ». */
export const MESSAGES_ERREUR = Object.freeze({
  tresorerie_droit_refuse: 'Cet écran est réservé aux personnes autorisées.',
  non_installe: 'La trésorerie n’est pas encore installée dans la base de cette maison.',
  trop_de_lignes: 'Le tableau est trop gros pour s’afficher en entier.',
  porte_non_branchee: 'La base n’est pas encore branchée.',
  base_injoignable: 'La base a un souci, réessaie dans un instant.',
});
export const MESSAGE_ERREUR_DEFAUT = 'Impossible de lire la trésorerie. Réessaie dans un instant.';
/** Codes qui ne se règlent pas en réessayant : pas de bouton « Réessayer ». */
export const CODES_SANS_REESSAI = Object.freeze(['tresorerie_droit_refuse', 'non_installe']);

/**
 * `acces` : vrai pour un 401/403 que le serveur n'a pas expliqué par un de nos codes (jeton périmé, `acces_refuse`…) : l'écran montre alors l'écran d'accès « Revérifier » (comme le Courrier),
 * jamais « Réessaie dans un instant » en boucle. `supabase.js` rend `code: 'reconnexion'` pour tout 401/403.
 */
export function messageErreur(erreur) {
  const code = typeof erreur?.codeServeur === 'string' ? erreur.codeServeur : '';
  const connu = Object.hasOwn(MESSAGES_ERREUR, code);
  return { texte: connu ? MESSAGES_ERREUR[code] : MESSAGE_ERREUR_DEFAUT, reessayer: !CODES_SANS_REESSAI.includes(code), code, acces: !connu && erreur?.code === 'reconnexion' };
}

/** Le texte du cas vide : « Rien ici. » quand un filtre est actif (bouton autre que « Tout », ou filtre PAR), sinon « Aucune facture ce mois-ci. ». */
export const texteVide = (filtreActif) => (filtreActif ? TEXTES.rienIci : TEXTES.aucuneFacture);

// ————— Filtre et tri sur toutes les colonnes (chantier A14, 16/12/2026, dessins « filtres et tri » validés) —————
// Les colonnes de la feuille vues par le filtre commun (js/os/feuille-excel.js) : ce qu'on lit sur une ligne, son genre (texte, montant, date), le mot de sa pastille et le texte de sa case vide.
// « ÉTAT » et « RÉGLÉ LE » sont réunis à l'écran (16/12) : leur fenêtre filtre le MOT de l'état, et son second critère (la date de règlement) se trie et se garde « entre … et … ».

/** Les colonnes filtrables, dans l'ordre des colonnes de l'écran. */
export const COLONNES_FILTRE = Object.freeze([
  { id: 'nom', libelle: TEXTES.colonnes.nom, court: 'Fourn. / client', genre: 'texte', valeur: (l) => l.nom || null, cle: cleNom, vide: '(sans nom)' },   // « Société A » et « société a » : une seule case
  { id: 'numero', libelle: TEXTES.colonnes.numero, court: 'N° facture', genre: 'texte', valeur: (l) => l.numero || null, vide: '(sans numéro)' },
  { id: 'note', libelle: TEXTES.colonnes.note, court: 'Note', genre: 'texte', valeur: (l) => l.note || null, vide: '(sans note)' },
  { id: 'date', libelle: TEXTES.colonnes.date, court: 'Date', genre: 'date', valeur: (l) => l.date_piece || null, affiche: dateCourte, vide: '(sans date)' },
  { id: 'montant', libelle: TEXTES.colonnes.montant, court: 'Montant TTC', genre: 'montant', valeur: (l) => (Number.isInteger(l.montant) ? l.montant : null), affiche: (c) => (c === 0 ? '0,00' : montantCase(c)), vide: '(sans montant)' },   // « entre -150,00 et 0,00 », jamais « +0,00 »
  { id: 'echeance', libelle: TEXTES.colonnes.echeance, court: 'Échéance', genre: 'date', valeur: (l) => l.echeance || null, affiche: dateCourte, vide: '(sans date)' },
  {
    id: 'etatRegle', libelle: TEXTES.colonnes.etat, court: 'État', genre: 'texte', valeur: (l) => MOT_ETAT[l.etat] || null, vide: '(sans état)',
    enPlus: { genre: 'date', valeur: (l) => l.regle_le || null, affiche: dateCourte, titre: 'Réglé le', court: 'réglé' },
  },
  {
    id: 'par', libelle: TEXTES.colonnes.par, court: TEXTES.filtreMoyen, genre: 'texte', valeur: (l) => l.moyen || null, affiche: libelleMoyen, vide: '(non renseigné)',
    valeursFixes: MOYENS.filter((m) => m.valeur !== 'non_renseigne').map((m) => m.valeur),
  },
]);

// ————— « Colonnes » et « Trier par » de la barre (PR D2, 16/12/2026, dessin validé « écran complet ») —————
// « Trier par » écrit LE MÊME `tri` que le ▾ de chaque colonne (un seul état : etat.js `tri` = { colonne, sens, critere } ou null) ; « Ordre du classeur » = pas de tri (ordre du serveur).

/** L'option « Ordre du classeur » : pas de tri, pas de sens (la flèche est grisée). */
export const CRITERE_CLASSEUR = 'classeur';
const SEPARATEUR_CRITERE = ':';
/**
 * Les options du menu « Trier par » : « Ordre du classeur », puis une par colonne filtrable (le mot de sa pastille), et le second critère de la colonne réunie (« Réglé le ») juste après elle.
 * Le sens donné au choix d'un critère : croissant (Échéance : de la plus proche à la plus lointaine), comme le premier bouton de la fenêtre ▾.
 */
export const OPTIONS_TRI = Object.freeze([
  { id: CRITERE_CLASSEUR, libelle: 'Ordre du classeur', sansSens: true },
  ...COLONNES_FILTRE.flatMap((d) => [{ id: d.id, libelle: d.court, sens: 'asc' }, ...(d.enPlus ? [{ id: `${d.id}${SEPARATEUR_CRITERE}enPlus`, libelle: d.enPlus.titre, sens: 'asc' }] : [])]),
]);
/** Le critère du menu pour un tri de l'état (null : « Ordre du classeur » ; un tri sur une colonne inconnue aussi). */
export function critereDuTri(tri) {
  if (!tri || !COLONNES_FILTRE.some((d) => d.id === tri.colonne)) return CRITERE_CLASSEUR;
  const id = tri.critere === 'enPlus' ? `${tri.colonne}${SEPARATEUR_CRITERE}enPlus` : tri.colonne;
  return OPTIONS_TRI.some((o) => o.id === id) ? id : tri.colonne;
}
/** Le tri de l'état pour un choix du menu ({ critere, sens }) : null pour « Ordre du classeur » ou un critère inconnu. */
export function triDuCritere({ critere, sens } = {}) {
  if (!critere || critere === CRITERE_CLASSEUR || !OPTIONS_TRI.some((o) => o.id === critere)) return null;
  const [colonne, second] = String(critere).split(SEPARATEUR_CRITERE);
  return { colonne, sens: sens === 'desc' ? 'desc' : 'asc', critere: second === 'enPlus' ? 'enPlus' : 'principal' };
}
/** « trié par Échéance ↑ » (la flèche est celle de l'en-tête : ↑ croissant, ↓ décroissant) ; '' sans tri (ordre du classeur). */
export function texteTrie(tri) {
  const id = critereDuTri(tri);
  if (id === CRITERE_CLASSEUR) return '';
  const o = OPTIONS_TRI.find((x) => x.id === id);
  return `trié par ${o.libelle} ${tri.sens === 'desc' ? '↓' : '↑'}`;
}

/**
 * Les trois totaux de la barre d'état pour les lignes AFFICHÉES (A14 : ils suivent les filtres). Même règle que le serveur (functions/src/base/tresorerie-onglets.js, `totauxDe`), lue sur ce que
 * le serveur a rendu pour chaque ligne (`boutons`, `etat`) : à payer et à recevoir en valeur absolue, délégation NETTE des seules lignes fournisseur (un avoir se retire, une ligne client n'y compte pas). Une ligne sans montant n'entre dans aucun total.
 * Sans filtre, le résultat est exactement celui du serveur (un test le vérifie).
 */
export function totauxAffiches(lignes) {
  const avecMontant = lignes.filter((l) => Number.isInteger(l.montant));
  const abs = (liste) => liste.reduce((t, l) => t + Math.abs(l.montant), 0);
  return {
    a_payer: abs(avecMontant.filter((l) => l.boutons?.includes('a_payer'))),
    a_recevoir: abs(avecMontant.filter((l) => l.boutons?.includes('a_recevoir'))),
    delegation: 0 - avecMontant.filter((l) => l.etat === 'delegation' && l.sens === 'fournisseur').reduce((t, l) => t + l.montant, 0),
  };
}

/** Le titre au-dessus des totaux de la barre d'état : ceux de l'onglet, ou ceux des lignes affichées dès qu'un filtre en cache. */
export const TOTAUX_AFFICHES = 'Totaux des lignes affichées';
export const TOUT_EFFACER = 'Tout effacer';
/** « 3 filtres » : le bouton qui regroupe les pastilles quand elles ne tiennent plus au bout de la rangée des boutons. */
export const texteFiltresGroupes = (n) => `${n} ${n > 1 ? 'filtres' : 'filtre'}`;
