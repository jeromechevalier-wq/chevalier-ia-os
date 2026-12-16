// Module Trésorerie (PR 3) : FORMATS et TEXTES seulement (libellés, dates JJ/MM/AA, euros, mois en abrégé, bulles des cases manquantes). AUCUNE règle métier : les onglets, états,
// étiquettes de retard, boutons et totaux sont calculés par le serveur (functions/src/base/tresorerie-onglets.js) ; l'écran choisit des classes à partir de ce qu'il reçoit.
// Logique pure : aucun import, aucun réseau, aucune horloge.

export const ROUTE_TABLEAU = 'tresorerie/tableau';
export const ACTION_LIRE_TABLEAU = 'tresorerie_lire_tableau';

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

/** Montant d'une case du tableau : signe toujours écrit, sans « € » (« -100,00 », « +100,00 »). `centimes` : entier signé. */
export function montantCase(centimes) {
  if (!Number.isInteger(centimes)) return '';
  const valeur = (Math.abs(centimes) / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${centimes < 0 ? '-' : '+'}${valeur}`;
}

/** Total des boutons, du bandeau et du pied : en euros, sans signe (comme les autres écrans de l'application). */
export const eurosTotal = (centimes) => ((Number.isInteger(centimes) ? centimes : 0) / 100).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });

/** Nom sans casse ni accents : deux lignes dont le nom est « le même » se regroupent (l'écran n'écrit le nom que sur la première ligne visible du groupe). */
export const cleNom = (nom) => String(nom ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase().replace(/\s+/g, ' ');

export const MOYENS = Object.freeze([
  { valeur: 'virement', libelle: 'VIR' }, { valeur: 'prelevement', libelle: 'PREL' }, { valeur: 'cb', libelle: 'CB' },
  { valeur: 'cheque', libelle: 'CHQ' }, { valeur: 'traite', libelle: 'TRAITE' }, { valeur: 'non_renseigne', libelle: 'non renseigné' },
]);
export const libelleMoyen = (m) => MOYENS.find((x) => x.valeur === m)?.libelle ?? '';

/** Ce que l'état s'écrit (le mot porte le sens, la couleur seulement l'accompagne). */
export const MOT_ETAT = Object.freeze({
  a_payer: 'à payer', impaye: 'IMPAYÉ', paye: 'PAYÉ', a_recevoir: 'à encaisser', recu: 'ENCAISSÉ', delegation: 'DÉLÉGATION', delegation_reglee: 'DÉLÉGATION',
});

/** Les huit boutons-filtres, dans l'ordre du dessin. `mode` : 'total' (une somme), 'complet' (Tout). `nombre` : le nombre s'écrit entre parenthèses. */
export const BOUTONS = Object.freeze([
  { id: 'en_retard', libelle: 'En retard', nombre: true, mode: 'total' },
  { id: 'sans_date', libelle: 'Sans date', nombre: true, mode: 'total' },
  { id: 'tout', libelle: 'Tout', nombre: false, mode: 'complet' },
  { id: 'urgent', libelle: 'Urgent', nombre: false, mode: 'total' },
  { id: 'a_payer', libelle: 'À payer', nombre: false, mode: 'total' },
  { id: 'a_recevoir', libelle: 'À encaisser', nombre: false, mode: 'total' },
  { id: 'cotisations', libelle: 'Cotisations', nombre: false, mode: 'total' },
  { id: 'tva', libelle: 'TVA', nombre: false, mode: 'total' },
]);

/** Les vues « tous les mois » : leur titre au-dessus du tableau. */
export const TITRES_VUES = Object.freeze({ en_retard: 'En retard : tous les mois', sans_date: 'Sans date : tous les mois' });
export const TITRE_DELEGATION = 'Délégation (payée par les clients)';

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
  colonnes: { nom: 'FOURN. / CLIENT', numero: 'N° FACTURE', date: 'DATE', montant: 'MONTANT TTC', echeance: 'ÉCHÉANCE', etat: 'ÉTAT', regleLe: 'RÉGLÉ LE', par: 'RÉGLÉ PAR' },
});

/** Look « façon Excel » (16/12/2026, version A validée par Jérôme) : la barre des boutons de filtre collée en haut de la feuille. Les 3 vues d'abord, un trait, puis les 5 familles (ids de BOUTONS). */
export const BOUTONS_VUES = Object.freeze(['tout', 'en_retard', 'sans_date']);
export const BOUTONS_FAMILLES = Object.freeze(['urgent', 'a_payer', 'a_recevoir', 'cotisations', 'tva']);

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

/** La barre d'état (en bas de la feuille) : « 8 lignes », ou « 3 lignes sur 8 » quand un filtre en cache. */
export function texteNbLignes(visibles, total) {
  const n = (x) => `${x} ${x > 1 ? 'lignes' : 'ligne'}`;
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
  if (etiquette.type === 'traite') return { texte: n === 0 ? 'traite aujourd’hui' : `traite dans ${n} j`, lu: n === 0 ? 'lettre de change à payer aujourd’hui' : `lettre de change à payer dans ${n} ${n > 1 ? 'jours' : 'jour'}`, genre: 'traite' };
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
});

/** La bulle d'une case manquante : celle de la lecture ratée pour une ligne des Achats (société, numéro, date, montant), sinon celle de la case. */
export const bulleManquante = (ligne, cas) => (ligne.origine === 'achats' && ['nom', 'numero', 'date', 'montant'].includes(cas) ? BULLES.nonLue : BULLES[cas]);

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

/** Le total signé des lignes affichées (ligne de compte au-dessus de la feuille) : « -300,00 € ». Les lignes sans montant ne comptent pas. */
export const totalSigne = (lignes) => lignes.reduce((t, l) => t + (Number.isInteger(l.montant) ? l.montant : 0), 0);

/** La ligne de compte : « 1 facture affichée sur 4 · -100,00 € ». */
export function texteCompte(affichees, total, somme) {
  const mot = (n) => (n > 1 ? 'factures affichées' : 'facture affichée');
  return `${affichees} ${mot(affichees)} sur ${total} · ${eurosTotal(somme)}`;
}

/** Le titre au-dessus des totaux de la barre d'état : ceux de l'onglet, ou ceux des lignes affichées dès qu'un filtre en cache. */
export const TOTAUX_AFFICHES = 'Totaux des lignes affichées';
export const TOUT_EFFACER = 'Tout effacer';
/** « 3 filtres » : le bouton qui regroupe les pastilles quand elles ne tiennent plus au bout de la rangée des boutons. */
export const texteFiltresGroupes = (n) => `${n} ${n > 1 ? 'filtres' : 'filtre'}`;
