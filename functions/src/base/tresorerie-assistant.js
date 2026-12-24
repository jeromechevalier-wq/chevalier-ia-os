// Module Trésorerie : la lecture par l'assistant (M1, 24/12/2026). LECTURE SEULE, quatre lectures, rien d'autre.
// Ce fichier ne connaît que : la liste fermée des voies et des actions, la forme des demandes, le regroupement des salaires et la mise en forme (liste fermée de colonnes).
// Les chiffres sont ceux de la porte de l'écran : la réponse vient de la lecture de l'écran (`lectures`, injectée par tresorerie-base.js) et aucun total n'est recalculé ici.
// Ordre fixe, avant que quoi que ce soit ne sorte : regroupement des salaires, puis recherche, puis pagination, puis liste fermée des colonnes.
// Fonctions PURES (sauf `lire`, qui reçoit la connexion de la transaction ouverte par le service) : ni horloge, ni réseau, ni journal.
import { ROND_DES_VUES, cleNom, moisValide, trier } from './tresorerie-onglets.js';
import { correspondSaisie, exact } from '../../partage/recherche-texte.js';

export const VOIES_ASSISTANT_TRESORERIE = Object.freeze(['assistant_claude', 'assistant_chatgpt']);
export const ACTIONS_ASSISTANT_TRESORERIE = Object.freeze(['tresorerie_lire_tableau', 'tresorerie_lire_prevision', 'tresorerie_lire_societes', 'tresorerie_lire_repetitions']);
/** Les 9 vues de la barre de l'écran. */
export const VUES_ASSISTANT = Object.freeze(Object.keys(ROND_DES_VUES));
/** Les trois vues du mois demandé : la vue `mois` de la porte, filtrée par `boutons` comme le fait l'écran. */
const VUES_DU_MOIS = Object.freeze(['tout', 'a_payer', 'a_recevoir']);
export const LIMITE_ASSISTANT_DEFAUT = 100;
export const LIMITE_ASSISTANT_MAX = 200;
export const PAGE_ASSISTANT_MAX = 10_000;
export const RECHERCHE_MAX = 200;
export const NOM_SALAIRES = 'Salaires';

// La base : d'abord deux questions qui ne peuvent pas lever (tables là ? entrée de l'assistant là ?), puis l'entrée elle-même (elle lève si la personne n'est pas listée).
export const SQL_ASSISTANT_INSTALLE = "select to_regclass('public.tresorerie_acces') is not null as tresorerie, to_regprocedure('public.tresorerie_entrer_assistant()') is not null as assistant";
export const SQL_ENTRER_ASSISTANT = 'select public.tresorerie_entrer_assistant() as qui';
// La marque « salaires », lue à part (les lectures de l'écran ne changent pas d'un caractère).
export const SQL_MARQUES_ECHEANCES = 'select echeance_id::text as echeance_id, salaires from public.tresorerie_v_echeances limit 20001';
export const SQL_MARQUES_SOCIETES = 'select id::text as id, salaires from public.tresorerie_societes limit 20001';

// ————— Petits outils —————

/** Centimes entiers → « -100.00 » : on découpe la chaîne, aucune division à virgule. Absent = null (jamais zéro). */
export function euros(centimes) {
  if (centimes === null || centimes === undefined) return null;
  if (!Number.isSafeInteger(centimes)) throw new Error('montant illisible');
  const chiffres = String(Math.abs(centimes)).padStart(3, '0');
  return `${centimes < 0 ? '-' : ''}${chiffres.slice(0, -2)}.${chiffres.slice(-2)}`;
}

/**
 * FERMÉ PAR DÉFAUT : une ligne rendue dont la marque n'est pas exactement `true` ou `false` (colonne absente, nulle, identifiant introuvable) arrête tout. Jamais « pas de marque = pas un salaire ».
 */
function lecteurDeMarques(paires) {
  const marques = new Map(paires);
  return (id) => {
    const m = marques.get(id);
    if (m !== true && m !== false) throw new Error('marque salaires illisible');
    return m;
  };
}

const commun = (membres, cle) => {
  const premier = JSON.stringify(membres[0][cle] ?? null);
  return membres.every((x) => JSON.stringify(x[cle] ?? null) === premier) ? membres[0][cle] ?? null : null;
};
const unAuMoins = (membres, cle) => membres.some((x) => x[cle] === true);
const somme = (valeurs) => {
  const connues = valeurs.filter((v) => Number.isInteger(v));
  return connues.length ? connues.reduce((a, b) => a + b, 0) : null;
};
const plusProche = (valeurs) => valeurs.filter(Boolean).sort()[0] ?? null;
const plusRecente = (valeurs) => valeurs.filter(Boolean).sort().at(-1) ?? null;
function grouper(liste, cleDe) {
  const groupes = new Map();
  for (const x of liste) {
    const k = JSON.stringify(cleDe(x));
    if (!groupes.has(k)) groupes.set(k, []);
    groupes.get(k).push(x);
  }
  return [...groupes.values()];
}
const collateur = new Intl.Collator('fr', { sensitivity: 'base' });
/** Range la ligne regroupée d'après son nom « Salaires » (jamais à la place d'un de ses membres), sans déplacer les autres lignes. `bloc` : le paquet où elle doit rester (arrêtées ou non). */
function glisser(liste, ligne, nomDe, bloc = () => 0) {
  const i = liste.findIndex((x) => bloc(x) > bloc(ligne) || (bloc(x) === bloc(ligne) && collateur.compare(cleNom(nomDe(x)), cleNom(NOM_SALAIRES)) > 0));
  if (i < 0) liste.push(ligne); else liste.splice(i, 0, ligne);
}

// ————— LE REGROUPEMENT DES SALAIRES (réponse B du 24/12 : une seule ligne, sans nom). Tout est ICI : une autre réponse (« une ligne par mois ») se change dans les `cle…` ci-dessous. —————

/** Échéancier : une ligne « Salaires » par date d'échéance, état et mois de paiement. */
const cleEcheancier = (l) => [l.echeance, l.etat, l.paye_en];
/** Solde à venir : par date et mêmes rubriques (une ligne payée et une ligne à payer ne se mélangent pas) ; le signe, pour ne jamais compenser. */
const clePrevision = (l, rubriquesDe) => [l.date_echeance, rubriquesDe(l.echeance_id), Math.sign(l.montant)];
/** Dépenses qui reviennent : par rythme, jour et arrêt ; le sens et l'avoir, pour ne jamais additionner des contraires. */
const cleRepetition = (r) => [r.periodicite, r.jour, r.arretee, r.sens, r.avoir];

export function regrouperEcheancier(lignes, estSalaire) {
  const autres = [];
  const salaires = [];
  for (const l of lignes) (estSalaire(l.echeance_id) ? salaires : autres).push(l);
  const groupees = grouper(salaires, cleEcheancier).map((membres) => ({
    echeance_id: null, ligne_id: null, nom: NOM_SALAIRES, sens: commun(membres, 'sens'), numero: null, date_piece: null, montant: somme(membres.map((x) => x.montant)),
    echeance: commun(membres, 'echeance'), etat: commun(membres, 'etat'), etiquette: commun(membres, 'etiquette'), regle_le: commun(membres, 'regle_le'), paye_en: commun(membres, 'paye_en'),
    moyen: commun(membres, 'moyen'), rang: 1, nb_parts: membres.length, urgent: unAuMoins(membres, 'urgent'), famille: 'normal', a_confirmer: unAuMoins(membres, 'a_confirmer'),
    sans_date: unAuMoins(membres, 'sans_date'), sans_montant: unAuMoins(membres, 'sans_montant'), date_a_verifier: unAuMoins(membres, 'date_a_verifier'), report: unAuMoins(membres, 'report'),
    origine: null, ecart_paye: null, meme_payee: null,
  }));
  // Le tri du tableau, sur le nom montré.
  return trier([...autres, ...groupees].map((l) => ({ ...l, _cle: cleNom(l.nom) })));
}

/** `lignes` : l'objet de la porte rangé par `echeance_id` ; `rubriques` : des listes d'identifiants. Aucun identifiant d'une ligne de salaires ne sort : une référence fabriquée le remplace. */
export function regrouperPrevision(lignes, rubriques, estSalaire) {
  for (const ids of Object.values(rubriques)) for (const id of ids) if (!Object.hasOwn(lignes, id)) throw new Error('ligne de rubrique introuvable');
  const rubriquesDe = (id) => Object.keys(rubriques).filter((k) => rubriques[k].includes(id));
  const toutes = Object.values(lignes).map((l) => ({ l, salaire: estSalaire(l.echeance_id) }));
  const dates = [...new Set(toutes.map((x) => x.l.date_echeance))];
  const sortie = [];   // { ligne, rubriques } dans l'ordre rendu : la ligne regroupée à la FIN de sa date
  let n = 0;
  for (const date of dates) {
    const duJour = toutes.filter((x) => x.l.date_echeance === date);
    for (const { l } of duJour.filter((x) => !x.salaire)) sortie.push({ ligne: l, rubriques: rubriquesDe(l.echeance_id) });
    for (const membres of grouper(duJour.filter((x) => x.salaire).map((x) => x.l), (l) => clePrevision(l, rubriquesDe))) {
      n += 1;
      sortie.push({
        ligne: {
          echeance_id: `salaires-${n}`, nom: NOM_SALAIRES, numero: null, montant: somme(membres.map((x) => x.montant)), date_echeance: date,
          regle: unAuMoins(membres, 'regle'), urgent: unAuMoins(membres, 'urgent'), a_confirmer: unAuMoins(membres, 'a_confirmer'), en_retard: unAuMoins(membres, 'en_retard'),
        },
        rubriques: rubriquesDe(membres[0].echeance_id),
      });
    }
  }
  return {
    lignes: sortie.map((x) => x.ligne),
    rubriques: Object.fromEntries(Object.keys(rubriques).map((k) => [k, sortie.filter((x) => x.rubriques.includes(k)).map((x) => x.ligne.echeance_id)])),
  };
}

/** Les sociétés marquées « Salaires » : une seule ligne, avec leur nombre. */
export function regrouperSocietes(societes, estSalaire) {
  const autres = [];
  const salaires = [];
  for (const s of societes) (estSalaire(s.id) ? salaires : autres).push(s);
  const sortie = autres.map((s) => ({ ...s, nb_societes: 1 }));
  if (salaires.length) {
    glisser(sortie, {
      id: null, nom: NOM_SALAIRES, sens: commun(salaires, 'sens'), famille: 'normal', fournisseur_nom: null,
      nb_lignes: somme(salaires.map((x) => x.nb_lignes)), nb_repetitions: somme(salaires.map((x) => x.nb_repetitions)),
      derniere_activite: plusRecente(salaires.map((x) => x.derniere_activite)), nb_societes: salaires.length,
    }, (x) => x.nom);
  }
  return sortie;
}

export function regrouperRepetitions(repetitions, estSalaire) {
  const autres = [];
  const salaires = [];
  for (const r of repetitions) (estSalaire(r.id) ? salaires : autres).push(r);
  const sortie = [...autres];
  for (const membres of grouper(salaires, cleRepetition)) {
    glisser(sortie, {
      id: null, societe_nom: NOM_SALAIRES, sens: commun(membres, 'sens'), periodicite: commun(membres, 'periodicite'), jour: commun(membres, 'jour'),
      montant: somme(membres.map((x) => x.montant)),
      // Le prochain montant n'est écrit que s'il change pour au moins un : les autres comptent alors pour leur montant habituel (sinon la somme serait partielle).
      montant_prochain: membres.some((x) => Number.isInteger(x.montant_prochain)) ? somme(membres.map((x) => x.montant_prochain ?? x.montant)) : null,
      moyen: commun(membres, 'moyen'), avoir: unAuMoins(membres, 'avoir'), prochaine_le: plusProche(membres.map((x) => x.prochaine_le)), arretee: commun(membres, 'arretee'),
      nb_lignes: somme(membres.map((x) => x.nb_lignes)), prochaine_ligne: plusProche(membres.map((x) => x.prochaine_ligne)),
    }, (x) => x.societe_nom, (x) => (x.arretee ? 1 : 0));
  }
  return sortie;
}

// ————— La mise en forme : LISTE FERMÉE de colonnes (un champ ajouté à la porte de l'écran ne sort jamais tout seul) —————

const etiquette = (e) => (e ? { type: e.type, jours: e.jours, ...(e.recevoir === true ? { recevoir: true } : {}) } : null);
const ecartPaye = (e) => (e ? { paye: euros(e.paye), total: euros(e.total), facture: euros(e.facture), ecart: euros(e.ecart), parts: e.parts, sens_change: e.sens_change === true } : null);
// 200 : la même facture sur deux lignes, dont celle en trop est payée (liste fermée ; aucun geste d'écriture pour l'assistant).
const memePayee = (m) => (m ? { role: m.role, autre_ligne_id: m.autre_ligne_id, payee_le: m.payee_le, deux_payees: m.deux_payees === true, report_possible: m.report_possible === true,
  echeance_gardee: m.echeance_gardee, montant: euros(m.montant), moyen: m.moyen } : null);
const ligneEcheancier = (l) => ({
  echeance_id: l.echeance_id, ligne_id: l.ligne_id, nom: l.nom, sens: l.sens, numero: l.numero, date_piece: l.date_piece, montant: euros(l.montant), echeance: l.echeance, etat: l.etat,
  etiquette: etiquette(l.etiquette), regle_le: l.regle_le, paye_en: l.paye_en, moyen: l.moyen, rang: l.rang, nb_parts: l.nb_parts, urgent: l.urgent, famille: l.famille, a_confirmer: l.a_confirmer,
  sans_date: l.sans_date, sans_montant: l.sans_montant, date_a_verifier: l.date_a_verifier, report: l.report, origine: l.origine, ecart_paye: ecartPaye(l.ecart_paye), meme_payee: memePayee(l.meme_payee),
});
const chiffres = (x) => ({ nb: x.nb, total: euros(x.total) });

export function formerEcheancier(base, demande, estSalaire) {
  const deLaVue = VUES_DU_MOIS.includes(demande.vue) && demande.vue !== 'tout' ? base.lignes.filter((l) => l.boutons.includes(demande.vue)) : base.lignes;
  let lignes = regrouperEcheancier(deLaVue, estSalaire);
  // La même comparaison que toutes les recherches de l'appli (sans accents ni casse, sigles) ; une saisie vide garde tout.
  if (demande.recherche) lignes = lignes.filter((l) => correspondSaisie(demande.recherche, [l.nom, exact(l.numero)]));
  const { limite, page } = demande;
  const rendues = lignes.slice((page - 1) * limite, page * limite);
  return {
    aujourdhui: base.aujourdhui, mois: base.mois, mois_courant: base.mois_courant, vue: demande.vue,
    onglets: base.onglets.map((o) => ({ mois: o.mois, nb: o.nb })),
    vues: Object.fromEntries(VUES_ASSISTANT.map((v) => [v, { nb: base.vues[v].nb, nb_lignes: base.vues[v].nb_lignes, total: euros(base.vues[v].total) }])),
    bandeau: chiffres(base.bandeau),
    totaux: { a_payer: euros(base.totaux.a_payer), a_recevoir: euros(base.totaux.a_recevoir), delegation: euros(base.totaux.delegation) },
    total_lignes: lignes.length, page, limite, tronque: rendues.length < lignes.length,
    lignes: rendues.map(ligneEcheancier),
  };
}

export function formerPrevision(base, demande, estSalaire) {
  const sortie = {
    aujourdhui: base.aujourdhui, fin_mois: base.fin_mois, fin_repetitions: base.fin_repetitions,
    saisie: base.saisie ? { montant: euros(base.saisie.montant), date: base.saisie.date, saisi_jour: base.saisie.saisi_jour } : null,
    solde_calcule: euros(base.solde_calcule), paye_depuis: euros(base.paye_depuis), recu_depuis: euros(base.recu_depuis),
    a_payer_fin_mois: euros(base.a_payer_fin_mois), a_recevoir_fin_mois: euros(base.a_recevoir_fin_mois), dont_en_retard: euros(base.dont_en_retard),
    nb_sans_date: base.nb_sans_date, nb_a_recevoir_sans_date: base.nb_a_recevoir_sans_date, va_rester: euros(base.va_rester),
    semaines: base.semaines.map((s) => ({ rang: s.rang, debut: s.debut, fin: s.fin, a_payer: euros(s.a_payer), a_recevoir: euros(s.a_recevoir), solde_fin: euros(s.solde_fin) })),
  };
  if (demande.detail !== true) return sortie;
  const r = regrouperPrevision(base.lignes, base.rubriques, estSalaire);
  sortie.lignes = Object.fromEntries(r.lignes.map((l) => [l.echeance_id, {
    echeance_id: l.echeance_id, nom: l.nom, numero: l.numero, montant: euros(l.montant), date_echeance: l.date_echeance, regle: l.regle, urgent: l.urgent, a_confirmer: l.a_confirmer, en_retard: l.en_retard,
  }]));
  sortie.rubriques = { paye: r.rubriques.paye, recu: r.rubriques.recu, a_payer: r.rubriques.a_payer, a_recevoir: r.rubriques.a_recevoir };
  return sortie;
}

export function formerSocietes(base, estSalaire) {
  return {
    societes: regrouperSocietes(base.societes, estSalaire).map((s) => ({
      id: s.id, nom: s.nom, sens: s.sens, famille: s.famille, fournisseur_nom: s.fournisseur_nom, nb_lignes: s.nb_lignes, nb_repetitions: s.nb_repetitions,
      derniere_activite: s.derniere_activite, nb_societes: s.nb_societes,
    })),
  };
}

export function formerRepetitions(base, estSalaire) {
  return {
    aujourdhui: base.aujourdhui,
    repetitions: regrouperRepetitions(base.repetitions, estSalaire).map((r) => ({
      id: r.id, societe_nom: r.societe_nom, sens: r.sens, periodicite: r.periodicite, jour: r.jour, montant: euros(r.montant), montant_prochain: euros(r.montant_prochain), moyen: r.moyen,
      avoir: r.avoir, prochaine_le: r.prochaine_le, arretee: r.arretee, nb_lignes: r.nb_lignes, prochaine_ligne: r.prochaine_ligne,
    })),
  };
}

// ————— Les quatre lectures d'une voie d'assistant : clés permises (liste fermée), forme, lecture dans la transaction, réponse —————

/** `lectures` : les lectures de l'écran (tresorerie-base.js) ; `DemandeInvalide` : l'erreur de forme de la porte. */
export function lecturesAssistant(lectures, { DemandeInvalide }) {
  const exiger = (ok) => { if (!ok) throw new DemandeInvalide(); };
  const absent = (v) => v === undefined || v === null;
  const entier = (v, defaut, max) => {
    if (absent(v)) return defaut;
    exiger(Number.isInteger(v) && v >= 1 && v <= max);
    return v;
  };
  const marques = async (cx, sql) => (await cx.interroger(sql)).rows;
  return Object.freeze({
    tresorerie_lire_tableau: {
      cles: ['mois', 'vue', 'recherche', 'limite', 'page'],
      valider(d) {
        exiger(absent(d.mois) || moisValide(d.mois));
        exiger(absent(d.vue) || VUES_ASSISTANT.includes(d.vue));
        exiger(absent(d.recherche) || (typeof d.recherche === 'string' && d.recherche.length <= RECHERCHE_MAX));
        const vue = d.vue ?? 'tout';
        return {
          mois: d.mois ?? null, vue, vuePorte: VUES_DU_MOIS.includes(vue) ? 'mois' : vue, recherche: d.recherche ?? '',
          limite: entier(d.limite, LIMITE_ASSISTANT_DEFAUT, LIMITE_ASSISTANT_MAX), page: entier(d.page, 1, PAGE_ASSISTANT_MAX),
        };
      },
      lire: async (cx) => ({ ...(await lectures.tresorerie_lire_tableau.lire(cx, {})), marques: await marques(cx, SQL_MARQUES_ECHEANCES) }),
      construire(lu, p) {
        const base = lectures.tresorerie_lire_tableau.construire(lu, { mois: p.mois, vue: p.vuePorte });
        return formerEcheancier(base, p, lecteurDeMarques(lu.marques.map((m) => [m.echeance_id, m.salaires])));
      },
    },
    tresorerie_lire_prevision: {
      cles: ['detail'],
      valider(d) {
        exiger(absent(d.detail) || typeof d.detail === 'boolean');
        return { detail: d.detail === true };
      },
      lire: async (cx) => ({ ...(await lectures.tresorerie_lire_prevision.lire(cx, {})), marques: await marques(cx, SQL_MARQUES_ECHEANCES) }),
      construire(lu, p) {
        const base = lectures.tresorerie_lire_prevision.construire(lu);
        return formerPrevision(base, p, lecteurDeMarques(lu.marques.map((m) => [m.echeance_id, m.salaires])));
      },
    },
    tresorerie_lire_societes: {
      cles: [],
      valider: () => ({}),
      lire: (cx) => lectures.tresorerie_lire_societes.lire(cx, {}),
      construire(lu) {
        const base = lectures.tresorerie_lire_societes.construire(lu);
        return formerSocietes(base, lecteurDeMarques(lu.societes.map((s) => [s.id, s.salaires])));
      },
    },
    tresorerie_lire_repetitions: {
      cles: [],
      valider: () => ({}),
      lire: async (cx) => ({ ...(await lectures.tresorerie_lire_repetitions.lire(cx, {})), marques: await marques(cx, SQL_MARQUES_SOCIETES) }),
      construire(lu) {
        const base = lectures.tresorerie_lire_repetitions.construire(lu);
        const deLaSociete = new Map(lu.marques.map((m) => [m.id, m.salaires]));
        return formerRepetitions(base, lecteurDeMarques(base.repetitions.map((r) => [r.id, deLaSociete.get(r.societe_id)])));
      },
    },
  });
}
