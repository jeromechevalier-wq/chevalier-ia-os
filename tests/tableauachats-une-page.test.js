// Tableau de bord des achats « une page » (23/12/2026) : les calculs des cinq cases, les adresses du dernier clic, les options des graphiques, et les verrous
// (aucun rouge, ECharts seulement, l'ancien tableau de bord à onglets n'est plus branché, les exports de sauvegarde restent (six depuis le lot C)). Données fictives, exemples à partir de 100 €.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as L from '../js/modules/tableauachats/une-page-logique.js';
import * as G from '../js/modules/tableauachats/une-page-graphiques.js';
import { construireDictionnaire } from '../js/modules/achatscommun/noms-courts.js';
import { nomFournisseurAffiche as nomDansLaListeDesFactures } from '../js/modules/achatsfactures/logique.js';
import { requeteDeValeurs as requeteFactures } from '../js/modules/achatsfactures/adresse-schema.js';
import { requeteDeValeurs as requeteHausses } from '../js/modules/tableauachats/adresse-schema.js';

const lire = (chemin) => readFileSync(fileURLToPath(new URL(`../${chemin}`, import.meta.url)), 'utf8');
const existe = (chemin) => existsSync(fileURLToPath(new URL(`../${chemin}`, import.meta.url)));
const sansComm = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
let n = 0;
const f = (mois, montant, statut = 'acceptee', plus = {}) => ({ facture_id: `f${++n}`, fournisseur: 'Fournisseur A', statut, montant_ht: montant, mois, date_ref: mois, created_at: `${mois.slice(0, 8)}05T10:00:00Z`, jours_attente: null, ...plus });

test('1 période : seul un mois terminé ET complet est montré ; il est complet le 10 du mois suivant', () => {
  assert.deepEqual(L.dernierMoisComplet('2026-12-23'), { mois: '2026-11-01', arreteAu: '2026-12-10' });
  assert.deepEqual(L.dernierMoisComplet('2026-12-10'), { mois: '2026-11-01', arreteAu: '2026-12-10' });
  assert.deepEqual(L.dernierMoisComplet('2026-12-09'), { mois: '2026-10-01', arreteAu: '2026-11-10' }); // novembre n'est pas encore complet
  assert.deepEqual(L.dernierMoisComplet('2027-01-09'), { mois: '2026-11-01', arreteAu: '2026-12-10' });
  assert.deepEqual(L.dernierMoisComplet('2027-01-10'), { mois: '2026-12-01', arreteAu: '2027-01-10' });
  assert.equal(L.nomMois('2026-11-01', { majuscule: true }), 'Novembre 2026');
  assert.equal(L.jourEnClair('2026-12-10'), '10 décembre');
  assert.equal(L.jourEnClair('2025-01-01', { annee: true }), '1er janvier 2025');
  assert.equal(L.finDeMois('2026-11-01'), '2026-11-30');
  assert.equal(L.finDeMois('2028-02-01'), '2028-02-29');
});

test('2 achats : toutes les factures non rejetées (avoir en moins), « dont à contrôler », même mois un an avant, jamais le mois en cours', () => {
  const factures = [
    f('2026-11-01', 100), f('2026-11-01', 200, 'a_valider'), f('2026-11-01', -50), f('2026-11-01', 999, 'refusee'),
    f('2026-12-01', 700), // mois en cours : jamais montré
    f('2025-11-01', 200), f('2025-10-01', 300), f('2025-09-01', 10), f('2026-10-01', 400), f('2026-01-01', 100),
    f('2026-11-01', 100, 'acceptee', { created_at: '2026-12-15T09:00:00Z' }), // arrivée après le 10
    f('2026-11-01', 5000, 'acceptee', { date_future: true }),
  ];
  const a = L.calculerAchats(factures, '2026-12-23');
  assert.equal(a.mois, '2026-11-01');
  assert.equal(a.total, 350);
  assert.equal(a.aControler, 200);
  assert.equal(a.anPasse, 200);
  assert.equal(a.variation, 75);
  assert.equal(a.historique, true);
  assert.equal(a.arriveesApres, 1);
  assert.equal(a.serie.length, 12);
  assert.equal(a.serie.at(-1).mois, '2026-11-01');
  assert.equal(a.serie[0].mois, '2025-12-01');
  assert.equal(a.serie.at(-2).total, 400);
  assert.equal(a.serie.at(-2).avant, 300);
  assert.equal(a.serie.some((x) => x.mois === '2026-12-01'), false);
  assert.deepEqual(a.cumul, { du: '2026-01-01', au: '2026-11-01', total: 850, avant: null }); // janvier 2025 n'a pas d'historique : pas de comparaison du cumul
  assert.equal(a.parFournisseur[0].montant, 350);
});

test('2 achats : sans facture plus ancienne que le mois comparé, pas de comparaison (jamais « 0 € l’an dernier » ni « +100 % »)', () => {
  const a = L.calculerAchats([f('2026-11-01', 100), f('2025-11-01', 50)], '2026-12-23'); // novembre 2025 est le plus ancien mois : peut-être incomplet
  assert.equal(a.historique, false);
  assert.equal(a.anPasse, null);
  assert.equal(a.variation, null);
  assert.equal(a.serie.every((x) => x.avant === null), true);
  const vide = L.calculerAchats([], '2026-12-23');
  assert.equal(vide.aucuneFacture, true);
  assert.equal(vide.total, 0);
  assert.equal(L.variationPct(100, 0), null);
});

test('2 achats : un an avant à 0 € n’est pas « pas d’historique » (relecture de la PR 1453) : l’historique existe, seul le pourcentage manque', () => {
  // Des factures plus anciennes que novembre 2025 existent, mais aucune en novembre 2025 : un an avant = 0 €.
  const a = L.calculerAchats([f('2026-11-01', 300), f('2025-06-01', 100)], '2026-12-23');
  assert.equal(a.historique, true);
  assert.equal(a.anPasse, 0);
  assert.equal(a.variation, null); // pas de « + 100 % » inventé
  // L'écran décide sur `historique` (jamais sur `variation`) : verrou sur le code de la case.
  const ecran = sansComm(lire('js/modules/tableauachats/une-page.js'));
  assert.match(ecran, /!a\.historique \? h\('small', \{ dataset: \{ role: 'tdb-sans-historique' \} \}/);
  assert.match(ecran, /role: 'tdb-un-an-avant'/);
});

test('7b dernier clic par fournisseur (relecture de la PR 1453) : le nom envoyé à la liste des Factures est celui sur lequel elle filtre (nom court, sinon fiche, sinon nom lu)', () => {
  const dico = construireDictionnaire({ fournisseurs: [{ id: 'fa', nom: 'Fournisseur Alpha Matériaux', nom_court: 'Alpha', siren: '123456789' }, { id: 'fb', nom: 'Fournisseur Bravo', nom_court: 'Bravo' }] });
  const vue = [
    f('2026-11-01', 300, 'a_valider', { fournisseur: 'FOURN. ALPHA MAT', fournisseur_affiche: 'Fournisseur Alpha Matériaux', siret_agence: '12345678900012' }), // par le SIREN de l'agence
    f('2026-11-01', 200, 'a_valider', { fournisseur: 'Bravo SARL', fournisseur_affiche: 'Fournisseur Bravo', siret_agence: null }),                                // par le nom de la fiche
    f('2026-11-01', 100, 'a_valider', { fournisseur: 'Fournisseur Charlie', fournisseur_affiche: 'Fournisseur Charlie', siret_agence: null }),                      // pas de nom court
    f('2026-11-01', 100, 'a_valider', { fournisseur: '', fournisseur_affiche: null }),
  ];
  const factures = L.poserNomsCourts(vue, dico);
  assert.deepEqual(factures.map(L.nomFournisseur), ['Alpha', 'Bravo', 'Fournisseur Charlie', 'Fournisseur inconnu']);
  assert.equal(vue[0].nom_court_fournisseur, undefined); // rien n'est modifié sur place
  // Les mêmes factures, telles que la liste des Factures les voit (fiche rattachée, nom court posé) : le MÊME nom, donc son filtre « Fournisseur » les trouve.
  const liste = [
    { fournisseur: 'FOURN. ALPHA MAT', fiche_fournisseur: { nom: 'Fournisseur Alpha Matériaux' }, nom_court_fournisseur: 'Alpha' },
    { fournisseur: 'Bravo SARL', fiche_fournisseur: { nom: 'Fournisseur Bravo' }, nom_court_fournisseur: 'Bravo' },
    { fournisseur: 'Fournisseur Charlie', fiche_fournisseur: { nom: 'Fournisseur Charlie' } },
    { fournisseur: '' },
  ];
  assert.deepEqual(factures.map(L.nomFournisseur), liste.map(nomDansLaListeDesFactures));
  assert.deepEqual(L.calculerAControler(factures).parFournisseur.map((x) => x.nom), ['Alpha', 'Bravo', 'Fournisseur Charlie', 'Fournisseur inconnu']);
  // Sans dictionnaire (lecture ratée ou aucun nom court) : le nom de la fiche, comme avant.
  assert.equal(L.poserNomsCourts(vue, null), vue);
  assert.deepEqual(L.poserNomsCourts(vue, construireDictionnaire({})).map(L.nomFournisseur), ['Fournisseur Alpha Matériaux', 'Fournisseur Bravo', 'Fournisseur Charlie', 'Fournisseur inconnu']);
  // Hausses : la liste des prix filtre sur le nom de la FICHE (tableauachats/prix.js) : le nom court est montré, le vrai nom est envoyé.
  const x = L.calculerHausses({ couts: { lecture: 'ok', lignes: [{ fournisseur_id: 'fa', date_depart: '2025-01-01', total_euros: 720 }] }, parMois: null,
    noms: new Map([['fa', 'Alpha']]), vraisNoms: new Map([['fa', 'Fournisseur Alpha Matériaux']]), anneeDepart: 2025, anneeCourante: 2026 });
  assert.deepEqual(x.parFournisseur.map((l) => [l.nom, l.vraiNom]), [['Alpha', 'Fournisseur Alpha Matériaux']]);
  assert.match(sansComm(lire('js/modules/tableauachats/une-page.js')), /adressePrixEnHausse\(\{ fournisseur: f\.vraiNom \|\| f\.nom \}\)/);
});

test('3 à contrôler : N sur toutes les factures reçues non rejetées, montant, plus ancienne attente, par fournisseur', () => {
  const a = L.calculerAControler([
    f('2026-12-01', 100, 'a_valider', { jours_attente: 2 }), f('2026-11-01', 300, 'a_valider', { jours_attente: 6, fournisseur: 'Fournisseur B' }),
    f('2026-11-01', 200, 'a_valider', { fournisseur: 'fournisseur b', fournisseur_affiche: 'Fournisseur B' }), f('2026-10-01', 400), f('2026-10-01', 900, 'refusee'),
  ]);
  assert.equal(a.nb, 3);
  assert.equal(a.sur, 4);
  assert.equal(a.montant, 600);
  assert.equal(a.plusAncienneJours, 6);
  assert.deepEqual(a.parFournisseur.map((x) => [x.nom, x.nb, x.montant]), [['Fournisseur B', 2, 500], ['Fournisseur A', 1, 100]]);
  assert.deepEqual(L.calculerAControler([]), { nb: 0, sur: 0, montant: 0, plusAncienneJours: null, parFournisseur: [] });
});

test('4 budgets : chantiers en cours, la plus grande part d’abord, « sans budget » à part (jamais « 1 sur 3 »), part encore à contrôler', () => {
  const b = L.calculerBudgets([
    { chantier_id: 'c1', chantier: 'Chantier A', statut: 'en_cours', archive: false, budget_ht: 1000, budget_renseigne: true, accepte_ht: 500, en_attente_ht: 100 },
    { chantier_id: 'c2', chantier: 'Chantier B', statut: 'en_cours', archive: false, budget_ht: 1000, budget_renseigne: true, accepte_ht: 940, en_attente_ht: 80 },
    { chantier_id: 'c3', chantier: 'Chantier C', statut: 'en_cours', archive: false, budget_ht: 0, budget_renseigne: false, accepte_ht: 300, en_attente_ht: 0 },
    { chantier_id: 'c4', chantier: 'Chantier D', statut: 'termine', archive: false, budget_ht: 100, budget_renseigne: true, accepte_ht: 100, en_attente_ht: 0 },
    { chantier_id: 'c5', chantier: 'Chantier E', statut: 'en_cours', archive: true, budget_ht: 100, budget_renseigne: true, accepte_ht: 100, en_attente_ht: 0 },
  ], { nb: 2, montant: 390 });
  assert.deepEqual(b.lignes.map((l) => [l.nom, l.pct, l.pctAttente]), [['Chantier B', 94, 8], ['Chantier A', 50, 10], ['Chantier C', null, null]]);
  assert.equal(b.nbPlus90, 1);
  assert.equal(b.nbSansBudget, 1);
  assert.equal(b.nbAvecBudget, 2);
  assert.deepEqual(b.sansChantier, { nb: 2, montant: 390 });
});

test('5 factures rangées : chantier et bons calculés sur le mois, « indisponible » sans la vue, compte éteint si l’espace ne l’a pas', () => {
  const factures = [f('2026-11-01', 100), f('2026-11-01', 200), f('2026-11-01', 300), f('2026-11-01', 400, 'refusee'), f('2026-10-01', 500)];
  const [a, b, c, d, e] = factures.map((x) => x.facture_id);
  const avancement = [
    { facture_id: a, chantiers_reste: 0, chantiers_montants: 1, chantiers_total_ht: 100, chantiers_fait_ht: 100 },
    { facture_id: b, chantiers_reste: 1, chantiers_montants: 2, chantiers_total_ht: 200, chantiers_fait_ht: 50 },
    { facture_id: c, chantiers_reste: 1, chantiers_montants: 0, chantiers_total_ht: null, chantiers_fait_ht: null }, // rien de mesurable : hors du taux
    { facture_id: d, chantiers_reste: 1, chantiers_montants: 1, chantiers_total_ht: 400, chantiers_fait_ht: 0 }, // rejetée
    { facture_id: e, chantiers_reste: 1, chantiers_montants: 1, chantiers_total_ht: 500, chantiers_fait_ht: 0 }, // autre mois
  ];
  // Rangées de v_bl_factures_avancement (la colonne « BL » de la liste) : un morceau par ligne de facture, avec le choix fait sur CHAQUE ligne.
  const bl = (facture_id, morceaux, reste, total_ht, fait_ht, montants = morceaux) => ({ facture_id, morceaux, reste, montants, total_ht, fait_ht });
  const bons = [bl(a, 2, 0, 100, 100), bl(b, 3, 2, 200, 60), bl(c, 1, 1, null, null, 0), bl(e, 1, 1, 500, 0)];
  const r = L.calculerRangement(factures, '2026-11-01', { avancement, bons });
  assert.equal(r.nbFactures, 3);
  assert.deepEqual(r.chantier, { etat: 'ok', pct: 50, mesurees: 2, restantes: { nb: 1, montant: 150 } });
  assert.deepEqual(r.bons, { etat: 'ok', pct: 53, mesurees: 2, restantes: { nb: 1, montant: 140 } }); // en euros : 160 € sur 300 €
  assert.equal(r.compte.etat, 'eteint');
  const sans = L.calculerRangement(factures, '2026-11-01', {});
  assert.equal(sans.chantier.etat, 'indisponible');
  assert.equal(sans.chantier.pct, null);
  assert.equal(sans.bons.etat, 'indisponible');
  assert.equal(sans.bons.pct, null);
  assert.equal(L.calculerRangement(factures, '2026-11-01', { avancement: [], bons: [] }).chantier.etat, 'vide');
});

test('22 le rond « bons » suit la colonne « BL » de la liste : mêmes factures, mêmes choix par ligne, même « fait » ou « pas fait »', async () => {
  const { poserAvancement } = await import('../js/modules/achatsfactures/logique.js');
  const factures = [f('2026-11-01', 100), f('2026-11-01', 200), f('2026-11-01', 300), f('2026-11-01', 400), { ...f('2026-11-01', 999), archivee_le: '2026-11-20' }];
  const rangee = (i, morceaux, reste, total_ht, fait_ht, montants = morceaux) => ({ facture_id: factures[i].facture_id, morceaux, reste, montants, total_ht, fait_ht });
  // 0 : toutes les lignes « Aucun BL » (aucun bon cité : l'ancien rond l'ignorait) ; 1 : une ligne sur deux à choisir (aucun bon cité non plus : la colonne dit 50 %) ;
  // 2 : sans montant (« – » dans la colonne) ; 3 : des bons tous reliés ; 4 : archivée (« – » dans la colonne).
  const bons = [rangee(0, 2, 0, 100, 100), rangee(1, 2, 1, 200, 100), rangee(2, 1, 1, null, null, 0), rangee(3, 2, 0, 400, 400), rangee(4, 1, 1, 999, 0)];
  const colonne = poserAvancement(factures.map((x) => ({ id: x.facture_id, archivee_le: x.archivee_le })), [], { bl: bons }).map((x) => x.avancement.bl.pct);
  assert.deepEqual(colonne, [100, 50, null, 100, null]);
  const r = L.calculerRangement(factures, '2026-11-01', { avancement: [], bons });
  const mesurees = colonne.filter((p) => p !== null);
  assert.deepEqual(r.bons, { etat: 'ok', pct: 85, /* en euros : 600 € sur 700 € */ mesurees: mesurees.length, restantes: { nb: mesurees.filter((p) => p < 100).length, montant: 100 } });
});

test('22 les textes du rond ne parlent plus de bons « cités » (l’ancienne règle)', () => {
  assert.doesNotMatch(lire('js/modules/tableauachats/une-page.js'), /cite un bon|bons cités/);
});

test('22 les trois taux se comptent en % des EUROS, avec la règle de la fiche et de la liste : 100 € finis sur 1 000 € = 10 %, jamais 100 tant qu’il reste quelque chose', async () => {
  const { pourcentDeSommes } = await import('../js/modules/achatsfactures/logique.js');
  const factures = [f('2026-11-01', 100), f('2026-11-01', 900)];
  const [a, b] = factures.map((x) => x.facture_id);
  const calcul = (petite, grande) => {
    const ligne = (facture_id, total, fini) => ({ facture_id, morceaux: 1, reste: fini === total ? 0 : 1, montants: 1, total_ht: total, fait_ht: fini });
    return L.calculerRangement(factures, '2026-11-01', {
      avancement: [[a, 100, petite], [b, 900, grande]].map(([facture_id, total, fini]) => ({ facture_id, chantiers_reste: fini === total ? 0 : 1, chantiers_montants: 1, chantiers_total_ht: total, chantiers_fait_ht: fini })),
      bons: [ligne(a, 100, petite), ligne(b, 900, grande)],
      comptes: [[a, 100, petite], [b, 900, grande]].map(([facture_id, total, fini]) => ({ facture_id, ligne_id: `l-${facture_id}`, montant_ht: total, etat_compte: fini === total ? 'valide' : 'propose' })),
    });
  };
  const dix = calcul(100, 0);
  for (const nom of ['chantier', 'bons', 'compte']) assert.deepEqual(dix[nom], { etat: 'ok', pct: 10, mesurees: 2, restantes: { nb: 1, montant: 900 } }, nom);
  assert.equal(dix.chantier.pct, pourcentDeSommes({ nombre: 2, reste: 1, montants: 2, total: 100000, fait: 10000 }).pct);
  const presque = L.calculerRangement([f('2026-11-01', 1000)], '2026-11-01', {
    avancement: [{ facture_id: `f${n}`, chantiers_reste: 1, chantiers_montants: 2, chantiers_total_ht: 1000, chantiers_fait_ht: 999.99 }],
  });
  assert.equal(presque.chantier.pct, 99);
  const tout = calcul(100, 900);
  for (const nom of ['chantier', 'bons', 'compte']) assert.equal(tout[nom].pct, 100, nom);
});

test('6 hausses : le coût net lu dans les carnets depuis le 1er janvier de l’année d’avant, « dont cette année », articles non calculés, à décider, négociations en cours', () => {
  const couts = { lecture: 'ok', lignes: [
    { fournisseur_id: 'a', date_depart: '2025-01-01', total_euros: '720', nb_articles_sans_calcul: 3 },
    { fournisseur_id: 'b', date_depart: '2025-01-01', total_euros: 520, nb_articles_sans_calcul: 1 },
    { fournisseur_id: 'c', date_depart: '2025-01-01', total_euros: -40, nb_articles_sans_calcul: 0 }, // une baisse : déduite
    { fournisseur_id: 'a', date_depart: '2026-01-01', total_euros: 9999, nb_articles_sans_calcul: 9 }, // autre date de départ : ignorée
  ] };
  const parMois = { lecture: 'ok', lignes: [{ fournisseur_id: 'a', date_depart: '2025-01-01', mois: '2025-06-01', total_euros: 600 }, { fournisseur_id: 'a', date_depart: '2025-01-01', mois: '2026-03-01', total_euros: 120 }, { fournisseur_id: 'b', date_depart: '2025-01-01', mois: '2026-01-01', total_euros: 290 }] };
  const negociations = [{ etat: 'a_negocier', decision_archivee_le: null, jours_depuis: 12 }, { etat: 'a_negocier', decision_archivee_le: null, jours_depuis: 3 }, { etat: 'negociee', jours_depuis: 40 }, { etat: 'a_negocier', decision_archivee_le: '2026-01-01', jours_depuis: 90 }];
  const x = L.calculerHausses({ couts, parMois, aDecider: 3, negociations, noms: new Map([['a', 'Fournisseur A'], ['b', 'Fournisseur B']]), anneeDepart: 2025, anneeCourante: 2026 });
  assert.equal(x.total, 1200);
  assert.equal(x.cetteAnnee, 410);
  assert.equal(x.nonCalcules, 4);
  assert.equal(x.depart, '2025-01-01');
  assert.equal(x.aDecider, 3);
  assert.deepEqual(x.negociations, { nb: 2, plusAncienneJours: 12 });
  assert.deepEqual(x.parFournisseur.map((l) => [l.nom, l.montant]), [['Fournisseur A', 720], ['Fournisseur B', 520], ['Fournisseur sans nom', -40]]);
  // Carnets absents, en panne ou vides : pas de total (jamais 0), la raison est donnée ; le reste de la case garde ce qui se lit.
  for (const [lecture, raison] of [['absente', 'absente'], ['panne', 'panne'], ['trop', 'trop']]) {
    const y = L.calculerHausses({ couts: { lecture, lignes: [] }, parMois: null, aDecider: 2, negociations: null, anneeDepart: 2025, anneeCourante: 2026 });
    assert.equal(y.total, null); assert.equal(y.raison, raison); assert.equal(y.aDecider, 2); assert.equal(y.negociations, null);
  }
  assert.equal(L.calculerHausses({ couts: { lecture: 'ok', lignes: [] }, anneeDepart: 2025, anneeCourante: 2026 }).raison, 'sans_carnet');
  assert.equal(L.calculerHausses({ couts, parMois: { lecture: 'panne', lignes: [] }, anneeDepart: 2025, anneeCourante: 2026 }).cetteAnnee, null);
});

test('7 dernier clic : les adresses sont celles des écrans existants, écrites comme leur propre schéma d’adresse', () => {
  assert.deepEqual(L.adresseFactures({ statut: 'a_valider', fournisseur: 'Fournisseur A' }),
    { chemin: 'achatsfactures/liste', requete: requeteFactures({ tri: 'date', sens: 'desc', statuts: ['a_valider'], fournisseurs: ['Fournisseur A'] }) });
  assert.equal(L.adresseFactures({ fournisseur: 'Fournisseur & Fils', du: '2026-11-01', au: '2026-11-30' }).requete,
    requeteFactures({ tri: 'date', sens: 'desc', fournisseurs: ['Fournisseur & Fils'], du: '2026-11-01', au: '2026-11-30' }));
  assert.equal(L.adresseFactures({ chantiersFaits: 'a_faire', du: '2026-11-01', au: '2026-11-30' }).requete,
    requeteFactures({ tri: 'date', sens: 'desc', du: '2026-11-01', au: '2026-11-30', avChantiers: 'a_faire' }));
  assert.deepEqual(L.adressePrixEnHausse(), { chemin: 'tableauachats/prix-en-hausse', requete: '' });
  assert.deepEqual(L.adressePrixEnHausse({ fournisseur: 'Fournisseur A' }),
    { chemin: 'tableauachats/prix-en-hausse/tous', requete: requeteHausses({ tri: 'depense', sens: 'desc', fournisseurs: ['Fournisseur A'] }) });
  assert.deepEqual(L.adresseChantier('c1'), { chemin: 'achatschantiers/chantier/c1', requete: '' });
  assert.deepEqual(L.adresseChantier(null), { chemin: 'achatschantiers/liste', requete: '' });
});

test('8 adresses de la page : la page, le détail d’une case, une adresse inconnue', () => {
  assert.equal(L.caseDeSegments([]), null);
  assert.equal(L.caseDeSegments(['detail', 'achats']), 'achats');
  assert.equal(L.caseDeSegments(['detail', 'zzz']), undefined);
  assert.equal(L.caseDeSegments(['dirigeant']), undefined);
  assert.deepEqual(L.CASES.map((c) => c.id), ['a-controler', 'hausses', 'budgets', 'achats', 'rangees']);
  assert.equal(L.routeDetail('budgets'), 'tableauachats/tableau/detail/budgets');
});

test('9 graphiques : des barres ECharts, triées par l’appelant ; un budget à 90 % ou plus est d’un jaune plus foncé ; « à contrôler » est hachuré ; aucun rouge', () => {
  const p = G.palette({ accent: '#ecbc06', texte: '#111111', texte2: '#666666', bordure: '#dddddd', panneau: '#ffffff' });
  assert.equal(p.jaune, '#ecbc06');
  assert.equal(G.foncer('#ecbc06'), '#896d03');
  assert.equal(G.foncer('rgb(236, 188, 6)'), '#896d03');
  assert.equal(G.foncer('var(--x)'), 'var(--x)');
  const o = G.optionBarres({ lignes: [
    { nom: 'Chantier B', morceaux: [{ valeur: 94, sorte: 'fonce' }, { valeur: 8, sorte: 'hachure-fonce' }], texte: '94 %' },
    { nom: 'Chantier A', morceaux: [{ valeur: 50, sorte: 'plein' }, { valeur: 10, sorte: 'hachure' }], texte: '50 %' },
    { nom: 'Chantier C', morceaux: [{ valeur: 102, sorte: 'vide' }], texte: '?' },
  ], couleurs: p, max: 102, repere: { valeur: 90 } });
  assert.equal(o.series.every((x) => x.type === 'bar'), true);
  assert.deepEqual(o.yAxis[0].data, ['Chantier B', 'Chantier A', 'Chantier C']);
  assert.equal(o.yAxis[0].inverse, true); // la première ligne en haut
  assert.equal(o.series[0].data[0].itemStyle.color, p.fonce);
  assert.equal(o.series[0].data[1].itemStyle.color, p.jaune);
  assert.ok(o.series[1].data[1].itemStyle.decal);
  assert.equal(o.series[0].markLine.data[0].xAxis, 90);
  // Relecture de la PR 1453 : avec le trait des 90 %, les textes sont écrits à DROITE, hors de la zone des barres (un second axe), jamais sur les barres : le trait n'est pas coupé.
  assert.equal(o.series.some((x) => x.label), false);
  assert.deepEqual(o.yAxis[1].data, ['94 %', '50 %', '?']);
  assert.equal(o.yAxis[1].position, 'right');
  assert.equal(o.yAxis[1].inverse, true);
  assert.ok(o.yAxis[1].axisLabel.width <= o.grid.right);
  // Sans trait : le chiffre reste écrit au bout de sa barre.
  const sansTrait = G.optionBarres({ lignes: [{ nom: 'Fournisseur A', morceaux: [{ valeur: 2, sorte: 'plein' }], texte: '2' }], couleurs: p });
  assert.equal(sansTrait.yAxis.length, 1);
  assert.equal(sansTrait.series[0].label.formatter({ dataIndex: 0 }), '2');
  assert.equal(sansTrait.series[0].markLine, undefined);
  assert.equal(o.xAxis.max, 102);
  const serie = Array.from({ length: 12 }, (_, i) => ({ mois: L.decalerMois('2025-12-01', i), total: 100 + i, aControler: i === 11 ? 30 : 0, avant: 90 }));
  const m = G.optionMois({ serie, nomsMois: serie.map((x) => x.mois), couleurs: p });
  assert.deepEqual(m.series.map((x) => x.type), ['bar', 'bar', 'bar']);
  assert.equal(m.series[1].data[11].value, 81);
  assert.equal(m.series[2].data[11].value, 30);
  assert.equal(m.series[1].data[11].itemStyle.opacity, undefined); // le mois de la case : jaune vif
  assert.equal(m.series[1].data[0].itemStyle.opacity, 0.45);
  assert.equal(G.optionMois({ serie: serie.map((x) => ({ ...x, avant: null })), nomsMois: serie.map((x) => x.mois), couleurs: p }).series.length, 2); // sans historique : pas de barres grises
  assert.doesNotMatch(JSON.stringify([o, m]), /#d6452b|#b3261e|#ff8f86|red/i);
});

test('10 verrous : aucun rouge, ECharts seulement, pas de filtre ni d’onglets, le compte n’est jamais « bientôt »', () => {
  const fichiers = ['js/modules/tableauachats/une-page.js', 'js/modules/tableauachats/une-page-logique.js', 'js/modules/tableauachats/une-page-graphiques.js', 'js/modules/tableauachats/une-page-donnees.js'];
  const css = sansComm(lire('css/tableauachats-une-page.css'));
  for (const t of [...fichiers.map((x) => sansComm(lire(x))), css]) {
    assert.doesNotMatch(t, /--retard|--corail|--sur-retard|mauvais|\brouge\b|ta-mauvais/);
    assert.doesNotMatch(t, /type: '(pie|line)'/); // des barres partout, pas de camembert
  }
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b|font-size:\s*\d/i); // aucune couleur ni taille de texte en dur
  const ecran = sansComm(lire('js/modules/tableauachats/une-page.js'));
  assert.match(ecran, /import \{ lireCouleurs, graphique \} from '\.\/composants\.js'/); // le graphique ECharts de l'appli (achatscommun/graphique.js)
  assert.doesNotMatch(fichiers.map((x) => lire(x)).join('\n'), /from '(https?:|\.\.\/\.\.\/\.\.\/assets\/vendor\/(?!echarts))/);
  assert.doesNotMatch(ecran, /filtresBarre|ta-onglets|type: 'periode'|<select/);
  assert.doesNotMatch(ecran, /bientôt/);
  // Aucun module n'importe un autre module (seul le code commun des Achats, la coque et la barre de liste commune).
  for (const x of fichiers) for (const m of lire(x).matchAll(/from '(\.\.\/[^']+)'/g)) assert.match(m[1], /^\.\.\/(\.\.\/os\/|achatscommun\/|crm\/barre-liste\.js)/, `${x} : ${m[1]}`);
});

const rc = (facture_id, etat_compte, montant_ht, ligne_id = null) => ({ facture_id, etat_compte, montant_ht, ligne_id });

test('T31-1 compte : part des factures du mois dont tout le compte est choisi (une proposition ne compte pas ; rejetées et autres mois écartés)', () => {
  const factures = [f('2026-11-01', 100), f('2026-11-01', 200), f('2026-11-01', 300), f('2026-11-01', 400, 'refusee'), f('2026-10-01', 500)];
  const [a, b, c, d, e] = factures.map((x) => x.facture_id);
  const comptes = [rc(a, 'valide', 60, 'l1'), rc(a, 'valide', 40, 'l2'), rc(a, 'a_choisir', 0), rc(b, 'valide', 150, 'l3'), rc(b, 'propose', 50, 'l4'), rc(c, 'valide', 300), rc(d, 'a_choisir', 400), rc(e, 'a_choisir', 500)];
  assert.deepEqual(L.calculerRangement(factures, '2026-11-01', { comptes }).compte, { etat: 'ok', pct: 91, mesurees: 3, restantes: { nb: 1, montant: 50 } }); // en euros : 550 € sur 600 €
});

test('T31-2 compte, cas vide : aucune facture à mesurer, jamais un pourcentage', () => {
  assert.deepEqual(L.calculerRangement([], '2026-11-01', { comptes: [] }).compte, { etat: 'vide', pct: null, mesurees: 0, restantes: { nb: 0, montant: 0 } });
});

test('T31-3 compte, lecture en panne : indisponible, jamais 0 %', () => {
  const r = L.calculerRangement([f('2026-11-01', 100)], '2026-11-01', { comptes: null }).compte;
  assert.equal(r.etat, 'indisponible');
  assert.equal(r.pct, null);
});

test('T31-4 comptes éteints (false ou absent) : la ligne est marquée éteinte', () => {
  for (const comptes of [false, undefined]) assert.equal(L.calculerRangement([f('2026-11-01', 100)], '2026-11-01', { comptes }).compte.etat, 'eteint');
});

// (le montant des achats sans chantier : vérifié à l'écran, tests/e2e/tableauachats-une-page.spec.js P1)
test('11 l’ancien tableau de bord est supprimé : `tableau` ouvre la page, plus aucun des cinq onglets ; les exports de sauvegarde restent (six depuis le lot C)', () => {
  const ecrans = sansComm(lire('js/modules/tableauachats/ecrans.js'));
  assert.match(ecrans, /montee = rendreTableauDeBord\(conteneur, \{ caseId \}\)/);
  const ecran = sansComm(lire('js/modules/tableauachats/ecran.js'));
  assert.doesNotMatch(ecran, /rendreDirigeant|rendrePilotage|rendreListe|rendreLignes|rendreFournisseurs|ta-onglets|onglets-factures|onglet-lignes|onglet-fournisseurs/);
  for (const nom of ['onglets-factures', 'onglet-lignes', 'onglet-fournisseurs', 'case-economies', 'options']) {
    assert.equal(existe(`js/modules/tableauachats/${nom}.js`), false, nom);
    assert.equal(existe(`outils/a-retirer/js/modules/tableauachats/${nom}.js.to-be-removed`), true, nom); // rangé, jamais supprimé
  }
  assert.equal((ecrans.match(/zoneSauvegardesAchats\(page, \{ module: 'tableauachats'/g) ?? []).length, 6); // lot C : + les prix en hausse
  for (const table of ['Tableau de bord', 'Prix en hausse', 'Décisions sur les hausses', 'Résultats des négociations', 'Contestations', 'Résultats des contestations']) assert.match(ecrans, new RegExp(`table: '${table}'`));
  // Les liens qui dépendaient de l'ancien module sont rebranchés : la fiche d'un article ouvre « Prix en hausse », « Prix et hausses » garde ses adresses.
  assert.match(lire('js/modules/achatsarticles/fiche-article.js'), /lien\('tableauachats\/prix-en-hausse\/tous'\), dataset: \{ action: 'voir-prix-hausses' \}/);
  assert.match(ecrans, /segs\[1\] === FILTRE_HAUSSES \|\| \(segs\[1\] === SEGMENT_PRIX && segs\.length === 2\)/);
});

test('budgets : l’arrondi ne franchit ni les 90 % ni les 100 % (sinon la page contredit la fiche du chantier)', () => {
  const ch = (id, budget, accepte) => ({ chantier_id: id, chantier: id, statut: 'en_cours', archive: false, budget_ht: budget, budget_renseigne: true, accepte_ht: accepte, en_attente_ht: 0 });
  const b = L.calculerBudgets([ch('a', 1000, 895), ch('b', 1000, 996), ch('c', 1000.1, 900.09), ch('d', 1000, 1000), ch('e', 1000, 894)]);
  const pct = Object.fromEntries(b.lignes.map((l) => [l.id, l.pct]));
  assert.deepEqual(pct, { a: 89, b: 99, c: 90, d: 100, e: 89 });
  assert.equal(b.nbPlus90, 3); // b, c, d : 89,5 % n'est pas « 90 % ou plus »
});

test('factures rangées : 29 sur 50 font 58 %, pas 57 % (calcul à virgule)', () => {
  const factures = Array.from({ length: 50 }, () => f('2026-11-01', 100));
  const avancement = factures.map((x, i) => ({ facture_id: x.facture_id, chantiers_reste: i < 29 ? 0 : 1, chantiers_montants: 1, chantiers_total_ht: 100, chantiers_fait_ht: i < 29 ? 100 : 0 }));
  assert.equal(L.calculerRangement(factures, '2026-11-01', { avancement }).chantier.pct, 58);
});

test('arrondi des demis : variation et part en attente comptées juste', () => {
  assert.equal(L.variationPct(29, 40), -27); // −27,5 % : −27 (le demi vers le haut), jamais −28
  assert.equal(L.variationPct(0.29, 0.4), -27);
  const b = L.calculerBudgets([{ chantier_id: 'c1', chantier: 'Chantier', statut: 'en_cours', archive: false, budget_ht: 40, budget_renseigne: true, accepte_ht: 0, en_attente_ht: 23 }]);
  assert.equal(b.lignes[0].pctAttente, 58); // 57,5 %
});
