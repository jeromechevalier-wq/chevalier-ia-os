// Trésorerie : LES RÈGLES du tableau par mois, écrites UNE SEULE FOIS (fonctions pures : aucune base, aucun réseau, aucune horloge).
// L'écran les lit par l'action `tresorerie_lire_tableau` ; l'Excel, la copie de nuit et l'e-mail du lundi (PR suivantes) réutiliseront ce même fichier.
// Entrée : les lignes de la vue `tresorerie_v_echeances` (une par échéance), dates en TEXTE `AAAA-MM-JJ`, montants en CENTIMES entiers (jamais de virgule flottante).
// Le signe est déjà calculé par la base (`montant_signe`) : il n'est jamais recalculé ici (seul le signe d'une ligne SANS montant se déduit de `sens` et `avoir`, pour choisir le mot).
// `aujourdhui` vient de la base (date de Paris) : ce fichier ne lit jamais l'horloge de la machine.

/** Premier onglet. Réglage à venir avec le jour de départ (PR 10) ; le client est choisi par ses données, jamais par son nom. */
export const PREMIER_MOIS = '2026-01';
/** Les onglets s'arrêtent au plus tard ce nombre de mois après le mois courant (une année mal lue ne crée pas des centaines d'onglets). */
export const MOIS_A_VENIR_MAX = 24;
/** Une date lue plus de ce nombre de mois après la date de la facture est signalée « à vérifier ». */
export const MOIS_DATE_INVRAISEMBLABLE = 18;
/** Horizon des lettres de change (décision de Jérôme du 18/12/2026) : la vue `lettres_30j` de la barre, la rubrique de l'e-mail du lundi et l'étiquette « traite » d'une ligne le lisent ; écrit ICI une seule fois. */
export const JOURS_LETTRE_A_VENIR = 30;
/** Une échéance à venir est orange jusqu'à ce nombre de jours (l'écran lit `jours`). */
export const JOURS_PROCHE = 7;

/**
 * Les vues que sert la porte (`vue`). « Tout », « À payer (mois) » et « À encaisser (mois) » sont la vue `mois`, filtrée par l'écran (appartenance `boutons` de chaque ligne).
 * Les autres sont « tous les mois » (chaque échéance une fois) : `en_retard` = « À payer en retard » (id gardé : l'e-mail du lundi s'en sert), `a_encaisser_en_retard`, `a_payer_7j`,
 * `a_encaisser_7j` (« sous 7 jours » : de aujourd'hui à aujourd'hui + JOURS_PROCHE, peut déborder sur le mois suivant ; les retards n'y sont PAS, ils ont leur vue) et `sans_date`.
 */
export const VUES = Object.freeze(['mois', 'en_retard', 'sans_date', 'a_encaisser_en_retard', 'a_payer_7j', 'a_encaisser_7j', 'lettres_30j']);
/** Les 9 vues de la barre (16/12/2026, 9e « Lettres de change à 30 jours » le 18/12), dans l'ordre du dessin validé, avec la couleur de leur rond (null = jamais de rond). Le rond n'apparaît que si le nombre dépasse 0. */
export const ROND_DES_VUES = Object.freeze({
  tout: null, a_encaisser_en_retard: 'rouge', en_retard: 'rouge', a_payer_7j: 'orange', a_encaisser_7j: null, lettres_30j: null, a_payer: null, a_recevoir: null, sans_date: 'gris',
});
/** Anciens identifiants de vue, acceptés par la porte (une demande ou une vue enregistrée peut encore les porter). */
export const ALIAS_VUES = Object.freeze({ clients_en_retard: 'a_encaisser_en_retard' });
export const vueCanonique = (v) => (typeof v === 'string' && Object.hasOwn(ALIAS_VUES, v) ? ALIAS_VUES[v] : v);
export class MoisHorsPlage extends Error {
  constructor() { super('mois hors des onglets'); this.name = 'MoisHorsPlage'; }
}

const MOIS = /^\d{4}-(0[1-9]|1[0-2])$/;
export const moisValide = (m) => typeof m === 'string' && MOIS.test(m);

const moisDe = (date) => (typeof date === 'string' ? date.slice(0, 7) : null);
const indiceMois = (m) => Number(m.slice(0, 4)) * 12 + (Number(m.slice(5, 7)) - 1);
const moisDeIndice = (i) => `${String(Math.floor(i / 12)).padStart(4, '0')}-${String((i % 12) + 1).padStart(2, '0')}`;
export const ajouterMois = (m, n) => moisDeIndice(indiceMois(m) + n);
const maxMois = (a, b) => (a >= b ? a : b);
const minMois = (a, b) => (a <= b ? a : b);

const jourUtc = (date) => Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10))) / 86_400_000;
/** Différence de dates en jours entiers (b - a), sur des dates `AAAA-MM-JJ` (aucun fuseau : ce sont des dates de Paris déjà calculées par la base). */
export const joursEntre = (a, b) => Math.round(jourUtc(b) - jourUtc(a));

/** Date + n mois, jour ramené à la fin du mois si besoin (31 janvier + 1 mois = 28 ou 29 février). */
function dateApresMois(date, n) {
  const m = ajouterMois(moisDe(date), n);
  const dernier = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate();
  return `${m}-${String(Math.min(Number(date.slice(8, 10)), dernier)).padStart(2, '0')}`;
}

/** Signe d'une ligne : celui de la base ; sans montant, déduit de `sens` et `avoir` (pour choisir le mot, jamais pour un total). */
function signeDe(l) {
  if (Number.isInteger(l.montant_signe) && l.montant_signe !== 0) return l.montant_signe < 0 ? -1 : 1;
  return (l.sens === 'client' ? 1 : -1) * (l.avoir ? -1 : 1);
}

const collateur = new Intl.Collator('fr', { sensitivity: 'base' });
export const cleNom = (nom) => String(nom ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase().replace(/\s+/g, ' ');

/** Qualités d'une ligne, calculées une fois (jamais deux règles pour la même chose). */
function qualites(l, aujourdhui) {
  const signe = signeDe(l);
  const payee = Boolean(l.regle_le);
  const delegationReglee = !payee && Boolean(l.delegation_payee_le);
  const solde = payee || delegationReglee;
  const dateEch = l.date_echeance ?? null;
  const delegationEnCours = Boolean(l.delegation) && !solde;
  const passee = dateEch !== null && dateEch < aujourdhui && !solde && !delegationEnCours;
  return { signe, payee, delegationReglee, solde, dateEch, delegationEnCours, passee, sansDate: dateEch === null };
}

/** Le mot de l'état (le mot est toujours écrit : la couleur ne porte jamais seule le sens). */
function etatDe(q) {
  if (q.payee) return q.signe < 0 ? 'paye' : 'recu';
  if (q.delegationReglee) return 'delegation_reglee';
  if (q.delegationEnCours) return 'delegation';
  if (q.signe > 0) return 'a_recevoir';
  return q.passee ? 'impaye' : 'a_payer';
}

function etiquetteDe(l, q, aujourdhui) {
  if (q.solde || q.delegationEnCours || q.sansDate) return null;
  if (q.passee) return { type: 'retard', jours: joursEntre(q.dateEch, aujourdhui) };
  const jours = joursEntre(aujourdhui, q.dateEch);
  if (l.moyen === 'traite' && jours <= JOURS_LETTRE_A_VENIR) return q.signe > 0 ? { type: 'traite', jours, recevoir: true } : { type: 'traite', jours };
  return { type: 'a_venir', jours };
}

/** Date lue à vérifier : non soldée, date de la lecture seule (jamais une date saisie), avant la date de la facture ou plus de 18 mois après (à défaut, après aujourd'hui). */
function dateAVerifier(l, q, aujourdhui, apresPlafond) {
  if (apresPlafond) return true;
  if (q.solde || q.sansDate || (l.date_saisie ?? null) !== null || (l.date_lue ?? null) === null) return false;
  const reference = l.date_piece ?? null;
  if (reference !== null) return l.date_lue < reference || l.date_lue > dateApresMois(reference, MOIS_DATE_INVRAISEMBLABLE);
  return l.date_lue > dateApresMois(aujourdhui, MOIS_DATE_INVRAISEMBLABLE);
}

/**
 * « Sous 7 jours » (vues `a_payer_7j` et `a_encaisser_7j`) : non soldée, hors délégation en cours, avec une date, de aujourd'hui (0 j) à aujourd'hui + JOURS_PROCHE (même seuil que l'orange
 * de l'écran). Les retards n'y sont pas (une facture n'est que dans UNE vue d'alerte) ; les lettres de change y sont comme les autres sommes à payer. L'e-mail du lundi lit ces mêmes appartenances
 * (`construireProchaines`) : mêmes seuil, périmètre et nombres que la barre (décision du 18/12/2026).
 */
function sousSeptJours(q, aujourdhui) {
  if (q.solde || q.delegationEnCours || q.sansDate) return false;
  const jours = joursEntre(aujourdhui, q.dateEch);
  return jours >= 0 && jours <= JOURS_PROCHE;
}

/**
 * « Lettres de change à 30 jours » (vue `lettres_30j`) : une lettre de change (moyen « traite »), non soldée, hors délégation en cours, avec une date, dont l'échéance est de JOURS_PROCHE + 1 à
 * JOURS_LETTRE_A_VENIR jours après aujourd'hui, à payer ET à encaisser. Frontière (18/12/2026) : à JOURS_PROCHE jours ou moins, la lettre est déjà dans « sous 7 jours » (avec son mot « lettre de change »),
 * jamais comptée deux fois ; en retard, elle est dans « en retard ».
 */
function lettreAVenir(l, q, aujourdhui) {
  if (l.moyen !== 'traite' || q.solde || q.delegationEnCours || q.sansDate) return false;
  const jours = joursEntre(aujourdhui, q.dateEch);
  return jours > JOURS_PROCHE && jours <= JOURS_LETTRE_A_VENIR;
}

/** Les boutons (vues) dont une ligne fait partie (calculé ici : l'écran filtre par appartenance, jamais par une règle à lui). */
function boutonsDe(l, q, etat, aujourdhui) {
  const b = ['tout'];
  if (q.passee && q.signe < 0) b.push('en_retard');
  if (q.passee && q.signe > 0) b.push('a_encaisser_en_retard');   // c'est le SIGNE qui décide : un avoir de fournisseur en retard (argent qu'on nous doit) est ici
  if (q.sansDate && !q.solde) b.push('sans_date');
  if (l.urgent === true && !q.solde) b.push('urgent');
  if (!q.solde && !q.delegationEnCours && q.signe < 0) {
    b.push('a_payer');
    if (l.famille === 'cotisations') b.push('cotisations');
    if (l.famille === 'tva') b.push('tva');
    if (sousSeptJours(q, aujourdhui)) b.push('a_payer_7j');
  }
  if (!q.solde && !q.delegationEnCours && q.signe > 0) {
    b.push('a_recevoir');
    if (sousSeptJours(q, aujourdhui)) b.push('a_encaisser_7j');
  }
  if (lettreAVenir(l, q, aujourdhui)) b.push('lettres_30j');
  if (etat === 'delegation') b.push('delegation');
  return b;
}

/** Les onglets (mois) et le mois courant effectif. */
function planDesOnglets(lignes, aujourdhui) {
  const courant = moisDe(aujourdhui);
  let derniere = courant;
  for (const l of lignes) {
    const m = moisDe(l.date_echeance ?? null);
    if (m !== null) derniere = maxMois(derniere, m);
  }
  const dernier = maxMois(PREMIER_MOIS, minMois(derniere, ajouterMois(courant, MOIS_A_VENIR_MAX)));
  const courantEffectif = minMois(maxMois(courant, PREMIER_MOIS), dernier);
  const mois = [];
  for (let m = PREMIER_MOIS; m <= dernier; m = ajouterMois(m, 1)) mois.push(m);
  return { mois, dernier, courantEffectif };
}

/** Où une ligne est montrée : liste de { mois, report, payeEn } (voir le tableau des règles de la spec §4). */
function placements(l, q, plan) {
  const { dernier, courantEffectif: m0 } = plan;
  const dans = (m) => m >= PREMIER_MOIS && m <= dernier;
  const dm = q.sansDate ? null : moisDe(q.dateEch);
  const dmPlace = dm === null ? null : minMois(dm, dernier);
  const sortie = [];
  if (q.solde) {
    const mp = moisDe(q.payee ? l.regle_le : l.delegation_payee_le);
    const mpPlace = minMois(mp, dernier);
    if (dmPlace !== null && dans(dmPlace)) sortie.push({ mois: dmPlace, report: false, payeEn: dmPlace !== mpPlace ? mp : null });
    if (dans(mpPlace) && mpPlace !== dmPlace) sortie.push({ mois: mpPlace, report: false, payeEn: null });
    return sortie;
  }
  if (dm === null) return [{ mois: m0, report: false, payeEn: null }];
  if (dm > m0) return [{ mois: dmPlace, report: false, payeEn: null }];
  for (let m = maxMois(dm, PREMIER_MOIS); m <= m0; m = ajouterMois(m, 1)) sortie.push({ mois: m, report: m !== dm, payeEn: null });
  return sortie;
}

function ligneDeSortie(l, q, plan, aujourdhui, extra) {
  const etat = etatDe(q);
  const dm = q.sansDate ? null : moisDe(q.dateEch);
  const apresPlafond = dm !== null && dm > plan.dernier;
  return {
    echeance_id: l.echeance_id, ligne_id: l.ligne_id, societe_id: l.societe_id ?? null, origine: l.origine ?? null,
    sens: l.sens ?? null,   // « fournisseur » ou « client » : pas affiché à l'écran, sert au total des délégations (seules les lignes fournisseur y comptent)
    nom: typeof l.nom === 'string' && l.nom.trim() !== '' ? l.nom : null,
    premiere_de_societe: false,
    numero: l.numero ?? null, note: l.note ?? null, date_piece: l.date_piece ?? null, montant: Number.isInteger(l.montant_signe) ? l.montant_signe : null,
    echeance: q.dateEch,
    etiquette: etiquetteDe(l, q, aujourdhui),
    etat,
    report: extra.report,
    regle_le: l.regle_le ?? l.delegation_payee_le ?? null,
    paye_en: extra.payeEn,
    moyen: l.moyen ?? null,
    rang: l.rang ?? 1, nb_parts: l.nb_parts ?? 1,
    urgent: l.urgent === true, famille: l.famille ?? 'normal', a_confirmer: l.a_confirmer === true,
    ecart_paye: l.regle_le ? l.ecart_paye ?? null : null,
    meme_payee: l.meme_payee ?? null,   // 200 : la même facture sur deux lignes (alerte des deux côtés, bouton sur la gardée)   // 199 : la facture dit autre chose que ce qui a été payé (échéance payée seulement)
    sans_date: q.sansDate, sans_montant: !Number.isInteger(l.montant_signe),
    date_a_verifier: dateAVerifier(l, q, aujourdhui, apresPlafond),
    boutons: boutonsDe(l, q, etat, aujourdhui),
    _signe: q.signe, _delegationEnCours: q.delegationEnCours, _solde: q.solde, _cle: cleNom(l.nom),
  };
}

const sansTotal = (x) => !Number.isInteger(x.montant);
/** Nombre de FACTURES d'une liste d'échéances (une facture coupée en parts compte une fois). Une seule règle : l'écran (vues, bandeau) et l'e-mail du lundi. */
export const nbFactures = (lignes) => new Set(lignes.map((x) => x.ligne_id ?? x.echeance_id)).size;
const somme = (lignes) => lignes.reduce((t, x) => t + Math.abs(x.montant), 0);
/**
 * Total NET des délégations (16/12/2026) : seules les lignes FOURNISSEUR comptent. Une facture du fournisseur (montant négatif : on la doit) s'ajoute, un avoir du fournisseur
 * (montant positif : on nous le rend) se RETIRE. Une ligne client marquée « délégation » n'entre pas dans ce total. Un total négatif (que des avoirs) est rendu tel quel.
 * Les lignes sans montant ne comptent pas. Même règle à l'écran, dans le fichier Excel et dans le courriel du lundi (d'où l'export).
 */
export const sommeDelegation = (lignes) => 0 - lignes.reduce((t, x) => t + (x.sens === 'fournisseur' && Number.isInteger(x.montant) ? x.montant : 0), 0);

/** Ordre du tableau : nom (français, sans accents ni casse), puis échéance (sans date en dernier). Les lignes sans nom vont à la fin. */
export function trier(lignes) {
  lignes.sort((a, b) => {
    if ((a._cle === '') !== (b._cle === '')) return a._cle === '' ? 1 : -1;
    const c = collateur.compare(a._cle, b._cle);
    if (c !== 0) return c;
    if ((a.echeance === null) !== (b.echeance === null)) return a.echeance === null ? 1 : -1;
    if (a.echeance !== b.echeance) return a.echeance < b.echeance ? -1 : 1;
    const n = collateur.compare(String(a.numero ?? ''), String(b.numero ?? ''));
    if (n !== 0) return n;
    if (a.rang !== b.rang) return a.rang - b.rang;
    return String(a.echeance_id).localeCompare(String(b.echeance_id));
  });
  let precedente = null;
  for (const x of lignes) {
    x.premiere_de_societe = x._cle !== '' && x._cle !== precedente;
    precedente = x._cle;
  }
  return lignes;
}

/** Les trois totaux séparés (à payer, à recevoir, délégation) d'une liste de lignes déjà construites. Une ligne sans montant n'entre dans aucun total. Une seule règle pour l'écran et pour l'Excel. */
const totauxDe = (affichees) => ({
  a_payer: somme(affichees.filter((x) => x.boutons.includes('a_payer') && !sansTotal(x))),
  a_recevoir: somme(affichees.filter((x) => x.boutons.includes('a_recevoir') && !sansTotal(x))),
  delegation: sommeDelegation(affichees.filter((x) => x.etat === 'delegation' && !sansTotal(x))),
});

const nettoyer = (x) => { const { _signe, _delegationEnCours, _solde, _cle, ...propre } = x; return propre; };

/**
 * `construireTableau(lignesBrutes, { aujourdhui, mois, vue })` → la réponse de la porte (sans `ok`).
 * `mois` : 'AAAA-MM' (défaut : le mois courant) ; `vue` : 'mois' (défaut) ou une vue « tous les mois » de VUES (toutes les lignes concernées, tous mois confondus, une fois chacune).
 * `boutons` (ancienne barre) reste tel quel tant que l'écran le lit ; `vues` (nouvelle barre) donne pour les 9 vues { nb, nb_lignes, total, rond }.
 * Lève MoisHorsPlage si le mois demandé n'est pas un onglet.
 */
export function construireTableau(lignesBrutes, { aujourdhui, mois = null, vue = 'mois' }) {
  vue = vueCanonique(vue);
  if (!VUES.includes(vue)) throw new Error('vue inconnue');
  const plan = planDesOnglets(lignesBrutes, aujourdhui);
  const moisAffiche = mois ?? plan.courantEffectif;
  if (!plan.mois.includes(moisAffiche)) throw new MoisHorsPlage();

  const parMois = new Map(plan.mois.map((m) => [m, []]));
  const ensemble = [];   // chaque échéance UNE fois (vues « tous les mois »)
  for (const l of lignesBrutes) {
    const q = qualites(l, aujourdhui);
    for (const p of placements(l, q, plan)) parMois.get(p.mois).push(ligneDeSortie(l, q, plan, aujourdhui, p));
    ensemble.push(ligneDeSortie(l, q, plan, aujourdhui, { report: false, payeEn: null }));
  }

  const dansLeMois = parMois.get(moisAffiche);
  const total = (liste) => ({ nb: liste.length, total: somme(liste.filter((x) => !sansTotal(x))) });
  const duMois = (nom) => dansLeMois.filter((x) => x.boutons.includes(nom));
  const deTousLesMois = (nom) => ensemble.filter((x) => x.boutons.includes(nom));
  const retards = deTousLesMois('en_retard');
  const sansDate = deTousLesMois('sans_date');
  const partAPayer = (liste) => liste.filter((x) => x._signe < 0 && !x._delegationEnCours);
  const enRetard = { nb: nbFactures(retards), total: somme(retards.filter((x) => !sansTotal(x))) };
  const boutons = {
    en_retard: enRetard,
    sans_date: { nb: sansDate.length, total: somme(partAPayer(sansDate).filter((x) => !sansTotal(x))) },
    tout: { nb: dansLeMois.length },
    urgent: { nb: duMois('urgent').length, total: somme(partAPayer(duMois('urgent')).filter((x) => !sansTotal(x))) },
    a_payer: total(duMois('a_payer')),
    a_recevoir: total(duMois('a_recevoir')),
    cotisations: total(duMois('cotisations')),
    tva: total(duMois('tva')),
  };

  // Les 9 vues de la barre : nb = factures, nb_lignes = échéances, total en centimes sans signe (une ligne sans montant n'entre dans aucun total), rond seulement si nb > 0.
  // Mêmes chiffres que les anciens boutons : en_retard = bandeau ; a_payer, a_recevoir, sans_date : total et nb_lignes = ceux de `boutons`.
  const vueDe = (id, liste, totalVue = somme(liste.filter((x) => !sansTotal(x)))) => {
    const nb = nbFactures(liste);
    return { nb, nb_lignes: liste.length, total: totalVue, rond: nb > 0 ? ROND_DES_VUES[id] : null };
  };
  const vues = {
    tout: vueDe('tout', dansLeMois, null),   // « complet » : pas de montant (dessin validé)
    a_encaisser_en_retard: vueDe('a_encaisser_en_retard', deTousLesMois('a_encaisser_en_retard')),
    en_retard: vueDe('en_retard', retards, enRetard.total),
    a_payer_7j: vueDe('a_payer_7j', deTousLesMois('a_payer_7j')),
    a_encaisser_7j: vueDe('a_encaisser_7j', deTousLesMois('a_encaisser_7j')),
    lettres_30j: vueDe('lettres_30j', deTousLesMois('lettres_30j'), somme(partAPayer(deTousLesMois('lettres_30j')).filter((x) => !sansTotal(x)))),   // « dont à payer », comme Sans date : les deux sens ne s'additionnent pas
    a_payer: vueDe('a_payer', duMois('a_payer'), boutons.a_payer.total),
    a_recevoir: vueDe('a_recevoir', duMois('a_recevoir'), boutons.a_recevoir.total),
    sans_date: vueDe('sans_date', sansDate, boutons.sans_date.total),   // la part à payer, comme le bouton d'aujourd'hui
  };

  const affichees = vue === 'mois' ? dansLeMois : deTousLesMois(vue);
  const totaux = totauxDe(affichees);
  const lignes = trier([...affichees]).map(nettoyer);

  return {
    aujourdhui, mois_courant: plan.courantEffectif, mois: moisAffiche, vue,
    onglets: plan.mois.map((m) => ({ mois: m, nb: parMois.get(m).length })),
    boutons, vues, bandeau: { nb: enRetard.nb, total: enRetard.total },
    lignes, totaux,
  };
}

/**
 * Tous les onglets d'un coup (l'Excel, la copie de nuit, l'e-mail du lundi) : pour chaque mois, EXACTEMENT ce que `construireTableau` rend pour ce mois en vue « mois » (mêmes lignes dans le même ordre,
 * mêmes totaux) : un test le compare. Rend { aujourdhui, mois_courant, mois: [{ mois, lignes, totaux }] }, les mois du plus ancien au plus récent.
 */
export function construireTousLesMois(lignesBrutes, { aujourdhui }) {
  const plan = planDesOnglets(lignesBrutes, aujourdhui);
  const parMois = new Map(plan.mois.map((m) => [m, []]));
  for (const l of lignesBrutes) {
    const q = qualites(l, aujourdhui);
    for (const p of placements(l, q, plan)) parMois.get(p.mois).push(ligneDeSortie(l, q, plan, aujourdhui, p));
  }
  return {
    aujourdhui, mois_courant: plan.courantEffectif,
    mois: plan.mois.map((m) => { const liste = parMois.get(m); return { mois: m, totaux: totauxDe(liste), lignes: trier([...liste]).map(nettoyer) }; }),
  };
}

/**
 * La recherche « dans les autres mois » : chaque échéance UNE fois, avec les mois (`mois`) des onglets qui la montrent (les mêmes placements que `construireTableau`) et les seuls champs que
 * l'écran lit pour chercher et filtrer. Le navigateur compte avec SA recherche et SES filtres : aucune seconde règle de correspondance ici. Rend { aujourdhui, mois_courant, lignes }.
 */
export function construireRecherche(lignesBrutes, { aujourdhui }) {
  const plan = planDesOnglets(lignesBrutes, aujourdhui);
  const lignes = [];
  for (const l of lignesBrutes) {
    const q = qualites(l, aujourdhui);
    const mois = placements(l, q, plan).map((p) => p.mois);
    if (!mois.length) continue;
    const x = ligneDeSortie(l, q, plan, aujourdhui, { report: false, payeEn: null });
    const { echeance_id, ligne_id, nom, numero, note, date_piece, montant, echeance, etat, regle_le, moyen, boutons } = x;
    lignes.push({ echeance_id, ligne_id, nom, numero, note, date_piece, montant, echeance, etat, regle_le, moyen, boutons, mois });
  }
  return { aujourdhui, mois_courant: plan.courantEffectif, lignes };
}

/**
 * L'e-mail du lundi : les lignes qui s'approchent, chacune dans UNE seule rubrique. Il lit EXACTEMENT les mêmes appartenances que la barre (`boutons` de chaque ligne, calculées par `boutonsDe` :
 * même seuil JOURS_PROCHE, même périmètre, une seule règle écrite une fois). Rend { a_payer, a_recevoir, a_encaisser_en_retard, lettres, delegation } : a_payer = vue `a_payer_7j` (lettres de change
 * comprises), a_recevoir = vue `a_encaisser_7j` (sans les retards), a_encaisser_en_retard = vue `a_encaisser_en_retard`, delegation = payées par les clients (aucune rubrique à payer, mais visibles).
 * Les retards à payer et les lignes sans date ne sont PAS ici : ils viennent des vues `en_retard` et `sans_date` de `construireTableau`. Payées : nulle part.
 */
export function construireProchaines(lignesBrutes, { aujourdhui }) {
  const plan = planDesOnglets(lignesBrutes, aujourdhui);
  const sortie = { a_payer: [], a_recevoir: [], a_encaisser_en_retard: [], lettres: [], delegation: [] };
  for (const l of lignesBrutes) {
    const q = qualites(l, aujourdhui);
    if (q.solde) continue;
    const x = ligneDeSortie(l, q, plan, aujourdhui, { report: false, payeEn: null });
    if (q.delegationEnCours) { sortie.delegation.push(x); continue; }
    if (x.boutons.includes('a_payer_7j')) sortie.a_payer.push(x);
    if (x.boutons.includes('a_encaisser_7j')) sortie.a_recevoir.push(x);
    if (x.boutons.includes('a_encaisser_en_retard')) sortie.a_encaisser_en_retard.push(x);
    if (x.boutons.includes('lettres_30j')) sortie.lettres.push(x);
  }
  for (const k of Object.keys(sortie)) sortie[k] = trier(sortie[k]).map(nettoyer);
  return sortie;
}
