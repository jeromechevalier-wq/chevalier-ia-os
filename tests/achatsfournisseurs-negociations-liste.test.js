// Chantier « Négociations », PR 1 (06/12/2026) : la liste des fournisseurs filtrée par statut, la colonne « Négociations », l'entrée de menu (statuts : A15, 07/12/2026). Règles pures (sans navigateur).
// Un nom de test commence par le numéro du critère du brief (N7, N8, N10, N30…). Fournisseurs inventés.
import { montantArticle, carteKanban, moisCouverts, RAISONS_MONTANT } from '../js/modules/achatsfournisseurs/kanban.js';
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  CRITERES_FOURNISSEURS_VIDES, CRITERES_TRI_FOURNISSEURS, colonneFiltreeFournisseur, filtrerFournisseurs, lireAdresseFournisseurs, lignesStatuts,
  nombreFiltresFournisseurs, pastillesFournisseurs, retirerCritereFournisseur, ROUTE_NEGOCIATIONS, trierFournisseurs, ouOnEnEst, prioriteFournisseur, articleTrouve,
} from '../js/modules/achatsfournisseurs/logique.js';
import { ENTETES_FOURNISSEURS, fournisseursCsv, comptesCsv } from '../js/modules/achatsfournisseurs/csv.js';
import { lireTotauxNegociations } from '../js/modules/achatscommun/negociations-donnees.js';
import { lireBasePartagee, oublierStatutsPartages, lireStatutsFournisseurs, nombreFournisseursEnCours, statutsParFournisseur, colonneKanban, STATUTS_EN_COURS } from '../js/modules/achatscommun/statuts-fournisseurs.js';
import { fichierNegociations, fichierNegociationsDetail } from '../js/modules/achatscommun/negociations-lignes.js';
import { lignesEcran } from '../js/modules/achatscommun/negociations-lignes.js';
import { texteVue, vueParId } from '../js/modules/achatsfournisseurs/vues.js';
import { entreesAllumees } from '../js/os/postes-coque.js';
import { blocsDuMenu } from '../js/os/registre.js';

const f = (id) => ({ cle: id, fournisseurId: id, nom: `Fournisseur de test ${id}`, siren: null, ibans: [], etat: null, nbFactures: null });
const liste = [f('a'), f('b'), f('c')];
const lignes = new Map([
  ['a', { statuts: { a_decider: [], a_negocier: [{ id: 'x' }], en_negociation: [], termine: [] }, nombre: 1 }],
  ['b', { statuts: { a_decider: [{ id: 'y' }], a_negocier: [{ id: 'z' }], en_negociation: [{ id: 'w' }], termine: [] }, nombre: 2 }],
  ['c', { statuts: { a_decider: [], a_negocier: [], en_negociation: [], termine: [{ id: 't' }] }, nombre: 0 }],
]);
const ligneDe = (x) => lignes.get(x.fournisseurId);
const valeur = (x) => ligneDe(x)?.nombre ?? 0;
const avec = { ...CRITERES_FOURNISSEURS_VIDES, statuts: [...STATUTS_EN_COURS] };
const ids = (l) => l.map((x) => x.cle);

describe('N2 N3 filtre « Statut »', () => {
  test('N2 seuls les fournisseurs qui ont au moins un article dans un statut coché restent ; en lecture : aucun pour l’instant ; en échec : la liste complète', () => {
    assert.deepEqual(ids(filtrerFournisseurs(liste, avec, undefined, ligneDe)), ['a', 'b']);
    assert.deepEqual(ids(filtrerFournisseurs(liste, avec, undefined, () => null, 'attente')), []);
    assert.deepEqual(ids(filtrerFournisseurs(liste, avec, undefined, () => null, 'echec')), ['a', 'b', 'c']);
    assert.deepEqual(ids(filtrerFournisseurs(liste, CRITERES_FOURNISSEURS_VIDES, undefined, ligneDe)), ['a', 'b', 'c']);
    assert.deepEqual(ids(filtrerFournisseurs(liste, { ...avec, statuts: ['termine'] }, undefined, ligneDe)), ['c'], '4 « Terminé » coché montre les terminés');
  });
  test('N3 les statuts cochés colorent l’entonnoir, ont chacun leur pastille « Statut : … » et se retirent un par un', () => {
    assert.equal(colonneFiltreeFournisseur(avec, 'negociation'), true);
    const p = pastillesFournisseurs(avec);
    assert.deepEqual(p.map((x) => x.libelle), ['Statut : À décider', 'Statut : À négocier', 'Statut : En négociation']);
    assert.ok(nombreFiltresFournisseurs(avec) >= 1);
    assert.deepEqual(retirerCritereFournisseur(avec, p[1]).statuts, ['a_decider', 'en_negociation']);
  });
  test('N6 tri décroissant d’abord ; sans article ou nombre inconnu en dernier, dans les deux sens ; critère hors du menu « Trier par »', () => {
    const tri = (sens) => ids(trierFournisseurs(liste, { critere: 'negociation', sens }, undefined, undefined, valeur));
    assert.deepEqual(tri('desc'), ['b', 'a', 'c']);
    assert.deepEqual(tri('asc'), ['a', 'b', 'c']);
    const c = CRITERES_TRI_FOURNISSEURS.find((x) => x.id === 'negociation');
    assert.deepEqual([c.sens, c.menu], ['desc', false]);
  });
});

describe('N30 statuts, nombre et silence par fournisseur', () => {
  const maintenant = new Date('2026-12-07T12:00:00Z');
  const l = (id, f, depuis, etat = 'a_negocier') => ({ decision_id: id, article_fournisseur_id: `art${id}`, fournisseur_id: f, etat, depuis });
  const negociations = lignesEcran([l('1', 'a', '2026-10-31'), l('2', 'a', '2026-12-01'), l('3', 'b', '2026-12-04'), l('4', 'c', '2026-11-01', 'refusee')], [], 'absente');
  const aDecider = new Set(['art9']);
  const fournisseurDe = new Map([['art9', 'c']]);
  test('N30 chaque article a un seul statut ; le nombre compte à négocier + en négociation, le silence est le plus long des négociations ouvertes ; journal illisible : rien n’est calculé', () => {
    const r = statutsParFournisseur({ negociations, aDecider, fournisseurDe, journal: [] }, maintenant);
    assert.deepEqual([...r].map(([id, x]) => [id, x.nombre, x.inactivite?.jours ?? null]).sort(), [['a', 2, 37], ['b', 1, 3], ['c', 0, null]]);
    assert.deepEqual(lignesStatuts(r.get('c')).length, 2, '3 une ligne par statut présent (à décider, terminé)');
    assert.equal(nombreFournisseursEnCours(r), 3);
    assert.equal(nombreFournisseursEnCours(r), liste.filter((x) => filtrerFournisseurs([x], avec, undefined, (y) => r.get(y.fournisseurId)).length).length, '2 le chiffre du menu = les lignes du filtre');
    assert.equal(nombreFournisseursEnCours(null), null);
    assert.equal(statutsParFournisseur({ negociations, journal: null }, maintenant).get('a').inactivite, null);
  });
});

describe('R4 phrase de la vue', () => {
  test('R4 « Terminé » seul coché est dit « terminé », jamais « tous les fournisseurs »', () => {
    const vue = vueParId('negociations');
    assert.equal(texteVue({ statuts: ['termine'] }, vue), 'au moins un article terminé');
    // N4 : l'entrée de menu arrive avec les QUATRE cases cochées (Terminé comprise) ; Terminé décochée, on retrouve les trois « en cours ».
    assert.equal(texteVue({ statuts: [...STATUTS_EN_COURS, 'termine'] }, vue), 'au moins un article à décider, à négocier, en négociation ou terminé');
    assert.equal(texteVue({ statuts: [...STATUTS_EN_COURS] }, vue), 'au moins un article à décider, à négocier ou en négociation');
    assert.equal(texteVue({ statuts: [] }, vue), 'tous les fournisseurs');
  });
});

describe('N10 export', () => {
  const lignesCsv = (neg) => fournisseursCsv(liste, null, null, neg).split('\r\n').filter(Boolean);
  test('N10 « Articles en négociation » à sa place, « Articles à décider » et « Articles terminés » à la fin ; vide sans article', () => {
    assert.deepEqual([ENTETES_FOURNISSEURS.at(-7), ...ENTETES_FOURNISSEURS.slice(-5, -1)], ['Articles en négociation', 'Articles à décider', 'Articles terminés', 'Avoir envisageable (€)', 'Hausse sur un an (€)']);
    assert.equal(ENTETES_FOURNISSEURS.at(-1), 'À relancer (jours)'); // N4 : la colonne ajoutée À LA FIN
    const l = lignesCsv({ lues: true, valeurDe: valeur, comptesDe: (x) => comptesCsv(ligneDe(x)) });
    assert.deepEqual(l.slice(1).map((x) => { const c = x.split(';'); return [c.at(-7), c.at(-5), c.at(-4)]; }), [['1', '', ''], ['2', '1', ''], ['', '', '1']]);
  });
  test('N10 nombre non lu : colonnes vides et « Remarque » le dit', () => {
    const l = lignesCsv({ lues: false });
    assert.ok(l.slice(1).every((x) => x.endsWith(';;;;;;;') && x.includes('Articles en négociation, à décider et terminés : pas disponible pour l’instant')));
  });
});

describe('N8 adresses', () => {
  test('N8 `negociations` n’est jamais un identifiant de fournisseur ; la fiche garde sa place ; une adresse en trop est refusée', () => {
    assert.deepEqual(lireAdresseFournisseurs(['liste']), { valide: true, negociation: false, fiche: null });
    assert.deepEqual(lireAdresseFournisseurs(['liste', 'f1']), { valide: true, negociation: false, fiche: 'f1' });
    assert.deepEqual(lireAdresseFournisseurs(['liste', 'negociations']), { valide: true, negociation: true, fiche: null });
    assert.deepEqual(lireAdresseFournisseurs(['liste', 'negociations', 'f1']), { valide: true, negociation: true, fiche: 'f1' });
    assert.equal(lireAdresseFournisseurs(['liste', 'f1', 'x']).valide, false);
    assert.equal(lireAdresseFournisseurs(['liste', 'negociations', 'f1', 'x']).valide, false);
    assert.equal(lireAdresseFournisseurs([]).valide, false);
  });
});

describe('N7 menu allumé', () => {
  const entrees = blocsDuMenu(['achatsfactures', 'achatsfournisseurs', 'achatschantiers', 'achatsarticles', 'tableauachats'])[0].sections.flat().filter((e) => e.chemin);
  const allumees = (route) => entreesAllumees(route, entrees).map((oui, i) => (oui ? entrees[i].libelle : null)).filter(Boolean);
  test('N7 une seule entrée allumée sur chaque adresse', () => {
    assert.deepEqual(allumees(ROUTE_NEGOCIATIONS), ['Négociations']);
    assert.deepEqual(allumees(`${ROUTE_NEGOCIATIONS}/f1`), ['Négociations']);
    assert.deepEqual(allumees('achatsfournisseurs/liste'), ['Fournisseurs']);
    assert.deepEqual(allumees('achatsfactures/fournisseur/f1'), ['Fournisseurs']);
    assert.deepEqual(allumees('tableauachats/negociations'), ['Négociations (ancien écran)']);
    assert.deepEqual(allumees('tableauachats/negociations/decision/d1'), ['Négociations (ancien écran)']);
  });
});

describe('N5 vue absente ou refusée', () => {
  const client = (totaux) => ({ lire: async () => { if (totaux instanceof Error) throw totaux; return { lignes: totaux }; } });
  test('N5 sans ligne « total » (vue absente ou refusée) l’ancien écran passe par l’échec ; avec elle et zéro négociation, la ligne « total » est là', async () => {
    for (const codeServeur of ['relation_inconnue', 'lecture_refusee']) assert.equal((await lireTotauxNegociations(client(Object.assign(new Error('x'), { codeServeur })))).espace, null);
    assert.notEqual((await lireTotauxNegociations(client([{ fournisseur_id: null, total: true, nb_a_negocier: 0 }]))).espace, null);
  });
  test('10 les trois lectures en échec (négociations, discussions, « à décider ») rendent null, jamais « aucun article » ni un nombre partiel ; base sans 052 : les états se déduisent', async () => {
    const base = (panne, codeServeur = 'erreur') => ({ lire: async (vue) => { if (vue === panne) throw Object.assign(new Error('x'), { codeServeur }); return { lignes: [], tronque: false }; } });
    for (const vue of ['v_negociations', 'v_discussions', 'v_hausses_a_traiter']) assert.equal(await lireStatutsFournisseurs(base(vue)), null, vue);
    assert.equal(await lireStatutsFournisseurs(base('v_negociations', 'relation_inconnue')), null);
    assert.ok(await lireStatutsFournisseurs(base('v_discussions', 'relation_inconnue')) instanceof Map);
    assert.ok(await lireStatutsFournisseurs(base(null)) instanceof Map);
    assert.equal(await lireStatutsFournisseurs({ lire: async () => ({ lignes: [], tronque: true }) }), null, 'lecture coupée');
  });
});

describe('A15 relecture : jamais un nombre partiel, lots et lecture partagée', () => {
  test('10 un article sans fournisseur connu : tout le calcul est illisible', () => {
    assert.throws(() => statutsParFournisseur({ aDecider: new Set(['x']) }));
  });
  test('les filtres « in » partent par lots de 100', async () => {
    const ids = Array.from({ length: 250 }, (_, i) => `a${i}`);
    const lots = [];
    const c = { lire: async (vue, { filtres } = {}) => {
      if (vue === 'v_hausses_a_traiter') return { lignes: ids.map((article_fournisseur_id) => ({ article_fournisseur_id })) };
      const lot = filtres?.[0]?.[2] ?? [];
      if (vue === 'v_hausses_etat') { lots.push(lot.length); return { lignes: lot.map((article_fournisseur_id) => ({ article_fournisseur_id, a_traiter: true })) }; }
      if (vue === 'articles_fournisseur') return { lignes: lot.map((id) => ({ id, fournisseur_id: 'f' })) };
      return { lignes: [] };
    } };
    assert.equal((await lireStatutsFournisseurs(c)).get('f').statuts.a_decider.length, 250);
    assert.deepEqual(lots, [100, 100, 50]);
  });
  test('le menu et la liste partagent une lecture ; un retour ou un recomptage relit ; un échec n’est pas gardé', async () => {
    let n = 0; let t = 1000;
    const lire = async () => { n += 1; return n; };
    const l = (qui) => lireBasePartagee(qui, lire, () => t);
    oublierStatutsPartages();
    assert.deepEqual([await l('menu'), await l('liste')], [1, 1]);
    assert.equal(await l('liste'), 2);
    t += 500;
    assert.deepEqual(await Promise.all([l('recompte'), l('recompte')]), [3, 3]);
    t += 500;
    assert.equal(await l('recompte'), 4);
    t += 6000;
    assert.equal(await l('menu'), 5);
    oublierStatutsPartages();
    await assert.rejects(lireBasePartagee('menu', async () => { throw new Error('panne'); }));
    assert.equal(await l('liste'), 6);
  });
});

// ---- Kanban des négociations (07/12/2026) : « € par an » et les repères des cartes.
const detailsEssai = (x = {}) => ({
  prix: new Map([['a', { nb_dates: 2, prix_premier: 100, prix_dernier: 110 }]]),
  negos: [{ decision_id: 'd', article_fournisseur_id: 'a', resultat: null, prix_obtenu: null, quantite_an: 10, decide_le: '2026-11-01', decision_archivee_le: null }],
  contacts: new Map(), quantites: new Map([['a', 20]]), moisCouverts: 12, ...x,
});

test('Kanban : (110 − 100) × 10 = 100 € ; à décider : quantité de la période ramenée à un an', () => {
  assert.deepEqual(montantArticle('a_negocier', 'a', detailsEssai()), { montant: 100 });
  assert.deepEqual(montantArticle('a_decider', 'a', detailsEssai()), { montant: 200 }); // 20 achetés sur 12 mois
});

test('Kanban terminé : accord à 105 = 50 € ; accord sous le prix d’avant = 0 ; refus = dernier prix ; sans résultat ou sans prix convenu : la raison', () => {
  const avec = (n) => detailsEssai({ negos: [{ ...detailsEssai().negos[0], ...n }] });
  assert.deepEqual(montantArticle('termine', 'a', avec({ resultat: 'obtenu', prix_obtenu: 105 })), { montant: 50 });
  assert.deepEqual(montantArticle('termine', 'a', avec({ resultat: 'obtenu', prix_obtenu: 90 })), { montant: 0 });
  assert.deepEqual(montantArticle('termine', 'a', avec({ resultat: 'refuse' })), { montant: 100 });
  assert.equal(montantArticle('termine', 'a', avec({ resultat: 'obtenu' })).raison, RAISONS_MONTANT.convenu);
  assert.equal(montantArticle('termine', 'a', avec({})).raison, RAISONS_MONTANT.sansResultat);
});

test('Kanban : données manquantes dites, somme des seuls calculables, repère « à relancer » comme la liste', () => {
  assert.equal(montantArticle('a_negocier', 'b', detailsEssai()).raison, RAISONS_MONTANT.avant);
  assert.equal(montantArticle('a_decider', 'a', detailsEssai({ moisCouverts: null })).raison, RAISONS_MONTANT.quantiteNonLue);
  assert.equal(montantArticle('a_decider', 'a', detailsEssai({ quantites: null })).raison, RAISONS_MONTANT.quantiteNonLue);
  assert.equal(montantArticle('a_decider', 'a', detailsEssai({ quantites: new Map() })).raison, RAISONS_MONTANT.quantite);
  for (const q of [0, -5]) assert.equal(montantArticle('a_decider', 'a', detailsEssai({ quantites: new Map([['a', q]]) })).raison, RAISONS_MONTANT.quantiteNulle);
  assert.equal(montantArticle('a_negocier', 'a', null).raison, RAISONS_MONTANT.nonLu);
  const ligne = (statuts, extra = {}) => { const l = { statuts: { a_decider: [], a_negocier: [], en_negociation: [], termine: [], ...statuts }, ...extra }; l.colonne = colonneKanban(l); return l; };
  const c = carteKanban(ligne({ a_negocier: [{ id: 'a', inactivite: { jours: 31, aRelancer: true } }, { id: 'b', inactivite: { jours: 1, aRelancer: false } }] }, { inactivite: { jours: 31, aRelancer: true } }), detailsEssai());
  assert.deepEqual([c.statut, c.nombre, c.total, c.sansCalcul, c.relancer, c.jours], ['a_negocier', 2, 100, 1, true, 31]);
  assert.equal(carteKanban(ligne({ a_negocier: [{ id: 'a', inactivite: null }] }), detailsEssai()).relancer, null);
});

test('Kanban : une seule date d’achat = pas de prix d’avant (jamais « 0 € ») ; la négociation sans quantité de la base prend celle des achats', () => {
  for (const s of ['a_decider', 'a_negocier']) assert.equal(montantArticle(s, 'a', detailsEssai({ prix: new Map([['a', { nb_dates: 1, prix_premier: 110, prix_dernier: 110 }]]) })).raison, RAISONS_MONTANT.avant);
  const sans = detailsEssai({ negos: [{ ...detailsEssai().negos[0], quantite_an: null }] });
  assert.deepEqual(montantArticle('a_negocier', 'a', sans), { montant: 200 });
});

test('Kanban : mois couverts comme la base (046) : la période, sinon l’âge du plus ancien achat, 3 au moins', () => {
  assert.equal(moisCouverts('2024-01-01', 12, '2026-12-07'), 12);
  assert.equal(moisCouverts('2026-06-07', 12, '2026-12-07'), 6);
  assert.equal(moisCouverts('2026-11-22', 12, '2026-12-07'), 3);
  assert.equal(moisCouverts('2026-05-22', 24, '2026-12-07'), 6.5333333333333332);
  assert.equal(moisCouverts(null, 24, '2026-12-07'), 24);
});

test('Kanban : journal illisible = pas de date de contact', () => {
  const ligne = { statuts: { a_decider: [], a_negocier: [], en_negociation: [{ id: 'a', inactivite: null }], termine: [] } };
  assert.equal(carteKanban({ ...ligne, colonne: colonneKanban(ligne) }, detailsEssai({ contacts: null })).contactIllisible, true);
});

const lg = (statuts, extra = {}) => ({ statuts: { a_decider: [], a_negocier: [], en_negociation: [], termine: [], ...statuts }, ...extra });

test('N4-02/03/04 colonneKanban : la colonne la plus avancée ; « Terminé » seulement quand il ne reste rien d’ouvert', () => {
  assert.equal(colonneKanban(lg({ en_negociation: [{}], a_decider: [{}] })), 'en_negociation');
  assert.equal(colonneKanban(lg({ termine: [{}], en_negociation: [{}] })), 'en_negociation');
  assert.equal(colonneKanban(lg({ termine: [{}], a_negocier: [{}] })), 'a_negocier');
  assert.equal(colonneKanban(lg({ a_negocier: [{}], a_decider: [{}] })), 'a_negocier');
  assert.equal(colonneKanban(lg({ a_decider: [{}] })), 'a_decider');
  assert.equal(colonneKanban(lg({ termine: [{}, {}] })), 'termine');
  assert.equal(colonneKanban(lg({})), null);
});

test('N4-05/08 ouOnEnEst : « à relancer (N j) » seulement à partir de 7 jours ; un fournisseur fermé dit « fermé le » ; sans article : null', () => {
  assert.deepEqual(ouOnEnEst(lg({ en_negociation: [{}], a_decider: [{}] }, { inactivite: { jours: 7, aRelancer: true } })), { relancer: 7, pastilles: [{ statut: 'a_decider', texte: '1 à décider' }, { statut: 'en_negociation', texte: '1 en négociation' }], ferme: null });
  assert.equal(ouOnEnEst(lg({ a_negocier: [{}] }, { inactivite: { jours: 6, aRelancer: false } })).relancer, null);
  assert.equal(ouOnEnEst(lg({ a_negocier: [{}] }, { inactivite: null })).relancer, null); // date inconnue : jamais de pastille inventée
  assert.deepEqual(ouOnEnEst(lg({ termine: [{}] }, { fermeLe: '2026-12-06' })).ferme, { le: '2026-12-06' });
  assert.equal(ouOnEnEst(lg({})), null);
  assert.equal(ouOnEnEst(undefined), null);
});

test('N4-08 prioriteFournisseur : à relancer d’abord (le plus ancien en premier), puis « à décider », puis la hausse', () => {
  const relancer = (j) => lg({ en_negociation: [{}] }, { inactivite: { jours: j, aRelancer: j >= 7 } });
  assert.ok(prioriteFournisseur(relancer(30)) > prioriteFournisseur(relancer(8)));
  assert.ok(prioriteFournisseur(relancer(7)) > prioriteFournisseur(lg({ a_decider: [{}] }), 99999));
  assert.ok(prioriteFournisseur(lg({ a_decider: [{}] })) > prioriteFournisseur(lg({ a_negocier: [{}] }), 5000));
  assert.ok(prioriteFournisseur(lg({ a_negocier: [{}] }), 200) > prioriteFournisseur(lg({ a_negocier: [{}] }), 100));
  assert.equal(prioriteFournisseur(undefined), 0);
});

test('N4-09 articleTrouve : le nom ou la référence d’un article trouve son fournisseur ; rien si le nom du fournisseur suffit', () => {
  const four = { nom: 'Fournisseur de test A', nomCourt: null, siren: null, ibans: [], etat: null, nbFactures: null };
  const articles = [{ designation: 'Ciment gris 35 kg', reference: 'REF-CIM-77' }, { designation: 'Parpaing creux', reference: null }];
  assert.equal(articleTrouve(four, 'ciment', articles), 'Ciment gris 35 kg');
  assert.equal(articleTrouve(four, 'ref-cim', articles), 'Ciment gris 35 kg');
  assert.equal(articleTrouve(four, 'gris 35', articles), 'Ciment gris 35 kg');
  assert.equal(articleTrouve(four, 'fournisseur de test', articles), null);
  assert.equal(articleTrouve(four, 'introuvable', articles), null);
  assert.equal(articleTrouve(four, 'test ciment', articles), 'Ciment gris 35 kg'); // un mot du nom + un mot de l'article : la mention dit l'article
  assert.equal(articleTrouve(four, 'fournisseur test', articles), null); // tout dans le nom : pas de mention
  assert.equal(articleTrouve(four, '', articles), null);
});

test('N4-11 export détaillé : les colonnes de l’ancien export, plus « Sans nouvelles depuis (jours) » ; fermé = vide ; non lu = dit', () => {
  const l = (x) => ({ decision_id: x.id, article_fournisseur_id: `a-${x.id}`, fournisseur_id: 'f', etat: 'a_negocier', etat_discussion: 'a_negocier', designation: `Article ${x.id}`, ...x });
  const lignesNeg = [l({ id: 'd1' }), l({ id: 'd2', etat_discussion: 'accord', etat: 'negociee' }), l({ id: 'd3', etat_discussion: 'en_discussion' })];
  const base = fichierNegociations(lignesNeg, new Map(), '2026-12-11');
  const detail = fichierNegociationsDetail(lignesNeg, new Map(), '2026-12-11', (x) => (x.decision_id === 'd1' ? { jours: 9 } : null));
  // Les 30 en-têtes de l'ancien export, écrits en dur (aucune colonne ne doit manquer), puis la colonne ajoutée.
  const ANCIENS = ["Article fournisseur","Référence","Fournisseur (lettre)","Fournisseur","État","Depuis","Résultat noté le","Noté par","Dernier prix facturé","Date du dernier prix facturé","Prix moyen sur 12 mois","Mois couverts","Prix convenu","Accord valable jusqu’au","Note","Surcoût sur un an : au dernier prix","Surcoût sur un an : au prix moyen","Surcoût sur un an : nature","Remarque","Facture d’origine","Date de la facture","Prix de référence","Prix facturé sur la facture d’origine","Écart demandé","Somme remboursée","Quantité","Contacté le","Contacté par","Prix de référence avant la négociation","Note de suivi"];
  assert.deepEqual(base.entetes, ANCIENS);
  assert.deepEqual(detail.entetes, [...ANCIENS, 'Sans nouvelles depuis (jours)']);
  assert.deepEqual(detail.lignes.map((r) => r.at(-1)), ['9', '', '']);
  assert.match(detail.lignes[2][detail.entetes.indexOf('Remarque')], /Sans nouvelles depuis : pas disponible pour l’instant/);
  assert.equal(detail.lignes[1][detail.entetes.indexOf('Remarque')], base.lignes[1][base.entetes.indexOf('Remarque')]); // un article fermé : rien de plus
});
