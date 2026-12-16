// Module Trésorerie, PR 6 : la lecture « Prévision » de la porte (`tresorerie_lire_prevision`). Les CALCULS sont dans la base (vues tresorerie_v_prevision et tresorerie_v_semaines, migration 082) :
// le solde calculé, ce qu'il reste à payer et à recevoir d'ici la fin du mois, le cumul semaine par semaine. Ici, seulement : lire les deux vues, lire les lignes qui expliquent chaque chiffre
// (un clic sur un montant calculé ou sur une barre les montre), traduire les dates et les montants (centimes entiers), jamais une règle de calcul nouvelle.
// Les lignes d'explication suivent les MÊMES conditions que les vues (un test joue les deux sur une vraie base et compare les sommes). Sans solde saisi : les chiffres qui en dépendent sont
// `null` (jamais zéro) et il n'y a aucune semaine : l'écran dit « Tape le solde lu à la banque. ».
// Aucun mot d'écriture dans ce fichier : la saisie du solde est une écriture de tresorerie-ecritures.js.

const DATE = /^(\d{4}-\d{2}-\d{2})/;
/** Un jour de la base, quelle que soit la forme lue (« 2026-12-12 », « 2026-12-12 10:11:12+00 »…) → « AAAA-MM-JJ » ; autre chose = null. */
export const jour = (v) => (typeof v === 'string' && DATE.test(v.trim()) ? DATE.exec(v.trim())[1] : null);
const texteOuNull = (v) => (typeof v === 'string' && v !== '' ? v : null);

export const LIGNES_PREVISION_MAX = 20_000;
const SOLDE_COURANT = '(select pr.saisi_le from public.tresorerie_v_prevision pr)';

// Colonnes NOMMÉES, dates et montants en TEXTE (jamais un objet Date ni un nombre à virgule). La date de la saisie est ramenée au jour de Paris par la base.
export const SQL_PREVISION = 'select solde_saisi::text as solde_saisi, date_solde::text as date_solde, '
  + "to_char(saisi_le at time zone 'Europe/Paris', 'YYYY-MM-DD') as saisi_jour, "
  + 'paye_depuis::text as paye_depuis, recu_depuis::text as recu_depuis, solde_calcule::text as solde_calcule, a_payer_fin_mois::text as a_payer_fin_mois, '
  + 'nb_sans_date::int as nb_sans_date, a_recevoir_fin_mois::text as a_recevoir_fin_mois, dont_en_retard::text as dont_en_retard, va_rester::text as va_rester, '
  + "(date_trunc('month', public.tresorerie_aujourdhui()::timestamp) + interval '1 month - 1 day')::date::text as fin_mois, "
  // Le dernier jour où les dépenses qui reviennent sont déjà créées en base : MÊME formule que l'horizon de la migration 084 (tresorerie_creer_lignes_repetition). Après lui, le graphique de 3 mois
  // ne les compte pas encore (l'écran le dit). Aucune migration : la date est seulement lue.
  + "(date_trunc('month', public.tresorerie_aujourdhui()::timestamp) + interval '3 month - 1 day')::date::text as fin_repetitions "
  + 'from public.tresorerie_v_prevision';
export const SQL_PREVISION_SEMAINES = 'select rang_semaine::int as rang, debut::text as debut, fin::text as fin, a_payer::text as a_payer, a_recevoir::text as a_recevoir, solde_fin::text as solde_fin '
  + 'from public.tresorerie_v_semaines order by rang_semaine';
// Les lignes qui comptent dans un chiffre : les pas encore réglées (hors délégation), et celles cochées depuis la dernière saisie du solde. Rangées par date d'échéance (les sans date en tête).
export const SQL_PREVISION_LIGNES = 'select e.echeance_id::text as echeance_id, e.nom, e.numero, e.montant_signe::text as montant_signe, e.date_echeance::text as date_echeance, '
  + 'e.est_regle, e.delegation, e.urgent, e.a_confirmer, e.origine, '
  + `(e.coche_le is not null and e.coche_le > ${SOLDE_COURANT}) as depuis_saisie `
  + 'from public.tresorerie_v_echeances e '
  + `where e.montant_signe is not null and ((not e.est_regle and not e.delegation) or (e.coche_le is not null and e.coche_le > ${SOLDE_COURANT})) `
  + `order by e.date_echeance nulls first, lower(coalesce(e.nom, '')), e.echeance_id limit ${LIGNES_PREVISION_MAX + 1}`;

/**
 * Les trois lectures → la réponse de la porte. `enCentimes` : « 123.45 » → 12345 (tresorerie-base.js). Rend :
 * { ok, aujourdhui, fin_mois, fin_repetitions, saisie: { montant, date, saisi_jour } | null, solde_calcule, paye_depuis, recu_depuis, a_payer_fin_mois, a_recevoir_fin_mois, dont_en_retard, nb_sans_date, va_rester,
 *   semaines: [{ rang, debut, fin, a_payer, a_recevoir, solde_fin, retard? }], mouvements: [{ id, date | null, montant, repetition }], lignes: { <echeance_id>: {...} }, rubriques: { paye, recu, a_payer, a_recevoir (ids) }, semaines[i].a_payer_ids / a_recevoir_ids }
 * Les montants des lignes sont signés (− à payer, + à recevoir), en centimes.
 */
export function construirePrevision({ aujourdhui, resume, semaines, lignes }, enCentimes) {
  if (!resume) throw new Error('prévision : la vue ne rend aucune ligne');
  const c = (v) => (v === null || v === undefined ? null : enCentimes(v));
  const fin = jour(resume.fin_mois);
  const saisi = resume.saisi_jour !== null && resume.saisi_jour !== undefined && resume.solde_saisi !== null && resume.solde_saisi !== undefined;
  const lignesBrutes = lignes.map((l) => ({
    id: l.echeance_id, nom: texteOuNull(l.nom), numero: texteOuNull(l.numero), montant: enCentimes(l.montant_signe), date_echeance: jour(l.date_echeance),
    regle: l.est_regle === true, delegation: l.delegation === true, urgent: l.urgent === true, a_confirmer: l.a_confirmer === true, depuis_saisie: l.depuis_saisie === true,
    repetition: l.origine === 'repetition',
  })).filter((l) => l.montant !== null);
  const nonRegle = (l) => !l.regle && !l.delegation;
  const duMois = (l) => l.date_echeance === null || l.date_echeance <= fin;
  const ids = (liste) => liste.map((l) => l.id);
  const rubriques = {
    paye: ids(lignesBrutes.filter((l) => l.depuis_saisie && l.montant < 0)),
    recu: ids(lignesBrutes.filter((l) => l.depuis_saisie && l.montant > 0)),
    a_payer: ids(lignesBrutes.filter((l) => nonRegle(l) && l.montant < 0 && duMois(l))),
    a_recevoir: ids(lignesBrutes.filter((l) => nonRegle(l) && l.montant > 0 && l.date_echeance !== null && l.date_echeance <= fin)),
  };
  const semainesRendues = (saisi ? semaines : []).map((s) => {
    const debut = jour(s.debut);
    const finSemaine = jour(s.fin);
    const dans = (l) => (Number(s.rang) === 0 ? l.date_echeance !== null && l.date_echeance <= finSemaine : l.date_echeance !== null && l.date_echeance >= debut && l.date_echeance <= finSemaine);
    const dansPayer = (l) => (Number(s.rang) === 0 ? l.date_echeance === null || l.date_echeance <= finSemaine : dans(l));   // la semaine en cours reçoit les retards et les sans date à payer
    return {
      rang: Number(s.rang), debut, fin: finSemaine, a_payer: c(s.a_payer), a_recevoir: c(s.a_recevoir), solde_fin: c(s.solde_fin),
      a_payer_ids: ids(lignesBrutes.filter((l) => nonRegle(l) && l.montant < 0 && dansPayer(l))),
      a_recevoir_ids: ids(lignesBrutes.filter((l) => nonRegle(l) && l.montant > 0 && dans(l))),
    };
  });
  // Graphique « du plus bas au plus haut » (16/12/2026) : les mouvements pas encore réglés, jour par jour, AUX MÊMES CONDITIONS que les semaines (hors délégation ; à payer sans date = tout de suite ;
  // à encaisser sans date = non compté, donc absent). L'écran les range par jour (logique-prevision.js) ; `repetition` dit si la ligne vient d'une dépense qui revient (pour la date de la
  // dernière facture connue). Aucune somme ici. Sans solde saisi : aucun mouvement (comme les semaines).
  const mouvements = saisi
    ? lignesBrutes.filter((l) => nonRegle(l) && l.montant !== 0 && !(l.montant > 0 && l.date_echeance === null)).map((l) => ({ id: l.id, date: l.date_echeance, montant: l.montant, repetition: l.repetition }))
    : [];
  const utiles = new Set([...Object.values(rubriques).flat(), ...semainesRendues.flatMap((s) => [...s.a_payer_ids, ...s.a_recevoir_ids]), ...mouvements.map((m) => m.id)]);
  const lignesRendues = {};
  for (const l of lignesBrutes) {
    if (!utiles.has(l.id)) continue;
    lignesRendues[l.id] = { echeance_id: l.id, nom: l.nom, numero: l.numero, montant: l.montant, date_echeance: l.date_echeance, regle: l.regle, urgent: l.urgent, a_confirmer: l.a_confirmer,
      en_retard: l.date_echeance !== null && l.date_echeance < aujourdhui && !l.regle && !l.delegation };
  }
  return {
    ok: true, aujourdhui, fin_mois: fin, fin_repetitions: jour(resume.fin_repetitions),
    saisie: saisi ? { montant: c(resume.solde_saisi), date: jour(resume.date_solde), saisi_jour: jour(resume.saisi_jour) } : null,
    solde_calcule: c(resume.solde_calcule), paye_depuis: c(resume.paye_depuis), recu_depuis: c(resume.recu_depuis),
    a_payer_fin_mois: c(resume.a_payer_fin_mois), a_recevoir_fin_mois: c(resume.a_recevoir_fin_mois), dont_en_retard: c(resume.dont_en_retard),
    nb_sans_date: Number(resume.nb_sans_date) || 0, va_rester: c(resume.va_rester),
    // Les lignes à recevoir sans date ne sont comptées nulle part (spec) : on le dit (règle « donnée manquante : on le dit »). Non réglées, hors délégation, montant > 0, date nulle.
    nb_a_recevoir_sans_date: lignesBrutes.filter((l) => nonRegle(l) && l.montant > 0 && l.date_echeance === null).length,
    semaines: semainesRendues, mouvements, rubriques, lignes: lignesRendues,
  };
}
