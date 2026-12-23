// Module Achats « Tableau de bord 2 » : les trois onglets lus dans les factures et les chantiers : Dirigeant, Pilotage, Liste des factures. Lecture seule.
// Chaque fonction reçoit le contexte de l'écran (`ctx`) et les données déjà filtrées, et rend l'élément à poser dans l'écran.
import { h } from '../../os/ui.js';
import { carte, chiffre, phrases, tableau, vide, graphique } from './composants.js';
import { formater, nombre, variation } from './formats.js';
import { nomFournisseur } from './filtrage.js';
import * as K from './calculs.js';
import * as O from './options.js';
import { fichierChantiers, fichierFactures } from './csv.js';
import { creerCaseEconomies } from './case-economies.js';
import { MOTS_AVANT } from './mots-factures.js';

const euros = (v) => formater(v, 'euros_abrege');

/** Carte + graphique (ou « pas de données » / « aucun résultat avec ces filtres »). */
export function carteGraphique(ctx, { titre, aide, option, hauteur = 280, large = 'moitie', vide: estVide, filtre }) {
  return carte({ titre, aide, large, role: 'graphique-carte' }, estVide ? vide(filtre) : graphique(ctx.graphiques, option, hauteur, titre, { charger: ctx.chargerEcharts }));
}

/** Dirigeant : aucun filtre, les chiffres du jour. `d` = { factures, chantiers, aDecider, voirADecider, mots } (`mots` : mots-factures.js, ceux d'avant par défaut). */
export function rendreDirigeant(ctx, d) {
  const { factures, chantiers, mots = MOTS_AVANT } = d, c = ctx.couleurs();
  const estVide = factures.length === 0;
  const mois = K.achatsParMois(factures);
  const a = K.aValider(factures), s = K.aSurveiller(chantiers), t3 = K.top3Fournisseurs(factures);
  const dernier = nombre(mois[11]?.total_ht), avant = nombre(mois[10]?.total_ht);
  const enCours = chantiers.filter((x) => x.statut === 'en_cours');
  ctx.exporter(fichierChantiers(enCours));
  return h('div', { class: 'ta-grille', dataset: { onglet: 'dirigeant' } },
    chiffre({ large: 'quart', titre: mots.aDecider, aide: mots.aideADecider, valeur: a.nb ? a.total_ht : 0, format: 'euros0', vide: estVide,
      sous: a.nb === 0 ? 'Rien n’attend.' : `${a.nb} ${a.nb === 1 ? 'facture' : 'factures'}, la plus ancienne depuis ${a.attente_max_jours} ${a.attente_max_jours <= 1 ? 'jour' : 'jours'}`, couleur: a.nb === 0 ? 'bon' : 'attention' }),
    chiffre({ large: 'quart', titre: 'Achats du mois', aide: mots.aideAchatsDuMois, valeur: dernier, format: 'euros0', vide: estVide,
      variation: { pct: variation(dernier, avant), texte: `par rapport à ${formater(mois[10]?.mois, 'mois_annee')}`, mauvaiseHausse: true } }),
    chiffre({ large: 'quart', titre: 'Chantiers à surveiller', aide: 'Chantiers en cours à 90 % de leur budget ou plus.', valeur: s.length, format: 'entier', sous: s.map((x) => x.chantier).join(', ') || 'Aucun chantier à 90 %.', couleur: s.length === 0 ? 'bon' : 'attention', vide: chantiers.length === 0 }),
    chiffre({ large: 'quart', titre: 'Les 3 premiers fournisseurs', aide: mots.aideTop3, valeur: t3.part_top3_pct, format: 'pourcent1', sous: t3.nb_fournisseurs ? `sur ${t3.nb_fournisseurs} fournisseurs` : undefined, vide: estVide }),
    // Négociation des hausses (PR B2, dessin v2 diapo 6) : la case « Économies obtenues », seule sur sa ligne ; elle se lit toute seule (le reste du Dirigeant ne l'attend pas).
    ctx.etatOnglet('economies', () => { const c = creerCaseEconomies(); ctx.surArret?.(c.liberer); return c; }).element, // créée UNE fois (un redessin ne la relit pas et ne la fait pas sauter)
    phrases({ titre: 'Résumé du jour', phrases: K.resumeDuJour(factures, chantiers, mots) }),
    d.aDecider > 0 ? h('p', { class: 'ta-rappel', style: { gridColumn: '1 / -1' } }, h('button', { type: 'button', class: 'ta-fb-bouton', dataset: { action: 'voir-a-decider' }, onclick: d.voirADecider }, mots.voirADecider(d.aDecider))) : null,
    carteGraphique(ctx, { titre: mots.achatsParMois, aide: mots.aideAchatsParMois, option: O.barresMensuelles(mois, c), vide: estVide, filtre: false, large: 'pleine' }),
    tableau({ titre: 'Chantiers en cours', filtre: false, lignes: enCours, tri0: { cle: 'pct_budget_consomme', sens: 'desc' },
      colonnes: [{ cle: 'chantier', titre: 'Chantier' }, { cle: 'client', titre: 'Client' }, { cle: 'budget_ht', titre: 'Budget', format: 'euros0', droite: true }, { cle: 'accepte_ht', titre: mots.colonneAccepte, format: 'euros0', droite: true }, { cle: 'en_attente_ht', titre: 'En attente', format: 'euros0', droite: true },
        { cle: 'pct_budget_consomme', titre: '% du budget', format: 'pourcent1', droite: true, couleur: (l) => (l.niveau === 'depasse' ? 'mauvais' : l.niveau === 'a_surveiller' ? 'attention' : null) }] }));
}

/** Pilotage : Période et Chantier. `d` = { factures, facturesToutePeriode, parts, partsToutePeriode (AF2 : les parts des factures affectées), chantiers, filtre }. */
export function rendrePilotage(ctx, d) {
  const { factures, facturesToutePeriode, chantiers, filtre, mots = MOTS_AVANT, allume = false } = d, c = ctx.couleurs();
  const estVide = factures.length === 0;
  // Allumé (dessin validé le 23/12/2026) : le délai jusqu'à « Contrôles passés » quand une personne est intervenue, et les factures passées avec un point acquitté (des factures, pas des points).
  const delai = allume ? K.delaiControlesPassesJours(factures) : K.delaiMedianJours(factures), sc = K.sansChantier(d.partsToutePeriode ?? facturesToutePeriode), ma = allume ? K.pointAcquitteCeMois(factures) : K.malgreAlerteCeMois(factures);
  const avecBudget = chantiers.filter((x) => x.budget_renseigne);
  ctx.exporter(fichierChantiers(avecBudget));
  return h('div', { class: 'ta-grille', dataset: { onglet: 'pilotage' } },
    h('p', { class: 'ta-note', style: { gridColumn: '1 / -1' } }, 'Les chiffres de budget des chantiers ne suivent que le filtre Chantier, pas la Période.'),
    chiffre({ titre: mots.delai, aide: mots.aideDelai, valeur: delai.jours, format: 'jours', sous: delai.illisible ? undefined : delai.nb ? mots.sousDelai(delai.nb) : mots.aucunDelai, vide: estVide }),
    chiffre({ titre: 'Sans chantier', aide: mots.aideSansChantier, valeur: sc.montant_ht, format: 'euros0', sous: `${sc.nb} ${sc.nb === 1 ? 'facture' : 'factures'}`, couleur: sc.nb === 0 ? 'bon' : 'attention', vide: facturesToutePeriode.length === 0 }),
    chiffre({ titre: mots.alerte, aide: mots.aideAlerte, valeur: ma, format: 'entier', sous: ma === null ? undefined : mots.sousAlerte(ma), couleur: ma === 0 ? 'bon' : 'attention', vide: estVide }),
    carteGraphique(ctx, { titre: 'Budget consommé par chantier', aide: mots.aideBudget, option: O.budgetsOption(chantiers, c), hauteur: Math.max(200, 56 + avecBudget.length * 30), vide: avecBudget.length === 0, filtre, large: 'pleine' }),
    carteGraphique(ctx, { titre: 'Dépenses par mois et par chantier', aide: mots.aideDepenses, option: O.empile(K.depensesMoisChantier(d.parts ?? factures).map((l) => ({ mois: l.mois, cle: l.chantier, valeur: l.total_ht })), c, { format: euros, max: 6 }), vide: estVide, filtre, large: 'pleine', hauteur: 320 }),
    carteGraphique(ctx, { titre: mots.parStatut, option: O.empile(K.facturesParMoisStatut(factures).map((l) => ({ mois: l.mois, cle: l.statut_fr, valeur: l.nb_factures })), c, { format: (v) => String(v), couleurs: { [mots.statuts.acceptee]: c.bon, [mots.statuts.a_valider]: c.attention, [mots.statuts.refusee]: c.mauvais } }), vide: estVide, filtre }),
    carteGraphique(ctx, { titre: mots.refus, aide: mots.aideRefus, option: O.ligneTaux(K.tauxRefusParMois(factures), c, mots.serieRefus), vide: estVide, filtre }),
    carteGraphique(ctx, { titre: 'Attente par ancienneté', aide: mots.aideAttente, option: O.barresSimples(K.attenteParTranche(facturesToutePeriode).map((x) => ({ nom: x.tranche, valeur: x.nb_factures })), c, 'Factures', (v) => String(v)), vide: facturesToutePeriode.length === 0, filtre }));
}

/** Liste des factures : Période, Chantier, Statut, Fournisseur. `d` = { factures, filtre }. */
export function rendreListe(ctx, d) {
  const mots = d.mots ?? MOTS_AVANT;
  ctx.exporter(fichierFactures(d.factures));
  const lignes = d.factures.map((f) => ({ ...f, fournisseur_aff: nomFournisseur(f) }));
  return h('div', { class: 'ta-grille', dataset: { onglet: 'liste' } },
    tableau({ titre: 'Liste des factures', filtre: d.filtre, lignes, tri0: { cle: 'date_ref', sens: 'desc' },
      colonnes: [{ cle: 'date_ref', titre: 'Date', format: 'date' }, { cle: 'fournisseur_aff', titre: 'Fournisseur' }, { cle: 'numero', titre: 'N°' }, { cle: 'chantier', titre: 'Chantier' },
        { cle: 'statut_fr', titre: mots.filtreStatut, fond: true, couleur: (l) => (l.statut === 'acceptee' ? 'bon' : l.statut === 'refusee' ? 'mauvais' : 'attention') }, { cle: 'montant_ht', titre: 'HT', format: 'euros2', droite: true }, { cle: 'nb_alertes', titre: 'Alertes', format: 'entier', droite: true }] }));
}
