// Fiche « Rentabilité » d'un chantier : la logique d'écran (RC2-L1 à RC2-L8) et la déclaration du module (RC2-M1, RC2-M2). Sans réseau ni émulateur, données inventées.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as L from '../js/modules/rentabilite/fiche-logique.js';
import { vueAbsenteDeLaBase, creerDonnees } from '../js/modules/rentabilite/donnees.js';
import { CATEGORIES_AFFECTATION } from '../js/modules/achatsfactures/affectation-mots.js';
import { lireBudget } from '../js/modules/achatschantiers/logique.js';
import { MODULES_DECLARES, moduleDeclare, blocsDuMenu, interrupteursDeLaMaison, interrupteursDuClient, versionsDesModules } from '../js/os/registre.js';
import { modulesDeLaMaison } from '../js/os/maison-modules.js';

/** Espaces insécables rendus simples : les textes attendus se lisent mieux. */
const simple = (x) => (typeof x === 'string' ? x.replace(/[\u00a0\u202f]/g, ' ') : x);
const CHIFFRES = { chantier_id: 'c', code: 'CH-0012', chantier: 'Chantier A', client: 'Client 1', statut_fr: 'En cours', archive: false, mode: 'autonome', vendu_ht: 1000, achats_ht: 300, nb_factures_comptees: 2, main_oeuvre_ht: 0, heures: 0, marge_ht: 700, marge_pct: 70, marge_etat: 'ok' };
const VENDU = { chantier_id: 'c', vendu_ht: 1000, vendu_depuis_le: '2026-12-01', vendu_origine: 'saisie' };
const facture = (x) => ({ facture_id: 'f1', numero: 'F-1', fournisseur_affiche: 'Fournisseur 1', date_facture: '2026-12-02', date_ref: '2026-12-02', type_document: 'facture', montant_ht: 200, compte: true, categories: ['materiaux'], sous_traitance_ht: 0, ...x });
const cartes = (chiffres = {}, vendu = VENDU, factures = [facture({ sous_traitance_ht: 100 })]) => Object.fromEntries(L.cartes({ chiffres: { ...CHIFFRES, ...chiffres }, vendu, factures }).map((c) => [c.id, { ...c, valeur: simple(c.valeur), detail: simple(c.detail) }]));

test('RC2-L1 les quatre cartes : les chiffres de la base, tels quels, et d’où ils viennent', () => {
  const brut = L.cartes({ chiffres: CHIFFRES, vendu: VENDU, factures: [facture({ sous_traitance_ht: 100 })] });
  assert.deepEqual(brut.map((c) => c.mot), ['Vendu HT', 'Achats', 'Main-d\'œuvre', 'Marge']);
  assert.match(brut[0].valeur, /00\u00a0€$/, 'espace insécable avant €');
  assert.match(brut[3].detail, /70,0\u00a0% du vendu/);
  const c = cartes();
  assert.deepEqual([c.vendu.valeur, c.vendu.detail], ['1 000,00 €', 'saisi ici · depuis le 01/12/2026']);
  assert.deepEqual([c.achats.valeur, c.achats.detail], ['300,00 €', '2 factures · dont sous-traitance 100,00 €']);
  // L2 : la main-d'œuvre est comptée ; « – ⓘ » seulement si on dit qu'elle ne l'est pas.
  assert.deepEqual([simple(c['main-oeuvre'].valeur), c['main-oeuvre'].manque, simple(c['main-oeuvre'].detail)], ['0,00 €', null, '0 h · saisies ici']);
  const pasComptee = L.cartes({ chiffres: CHIFFRES, vendu: VENDU, factures: [], comptee: false })[2];
  assert.deepEqual([pasComptee.valeur, pasComptee.manque, pasComptee.detail], [null, L.BULLES.mainOeuvre, '']);
  assert.deepEqual([c.marge.valeur, c.marge.detail, c.marge.alerte], ['700,00 €', '70,0 % du vendu', false]);
  // Rien n'est recalculé : des chiffres incohérents entre eux restent ceux de la base (rendus aussi en texte par certains serveurs).
  const t = cartes({ vendu_ht: '1000.00', achats_ht: '1.00', marge_ht: '5.55', marge_pct: '12.3', nb_factures_comptees: 1 });
  assert.deepEqual([t.marge.valeur, t.marge.detail, t.achats.detail], ['5,55 €', '12,3 % du vendu', '1 facture · dont sous-traitance 100,00 €']);
  assert.equal(cartes({ nb_factures_comptees: 0 }, VENDU, []).achats.detail, '0 facture');
  assert.equal(cartes({}, VENDU, null).achats.detail, '2 factures', 'factures non lues : pas de « dont »');
  assert.equal(cartes({}, { ...VENDU, vendu_origine: 'reprise' }).vendu.detail, 'repris du budget · depuis le 01/12/2026');
});

test('RC2-L2 vendu absent : « – ⓘ » sur Vendu et Marge, la bulle mot pour mot, aucune ligne « depuis le »', () => {
  const c = cartes({ vendu_ht: null, marge_ht: null, marge_pct: null, marge_etat: 'vendu_absent' }, { ...VENDU, vendu_ht: null });
  for (const id of ['vendu', 'marge']) assert.deepEqual([c[id].valeur, c[id].manque, c[id].detail], [null, 'Vendu non renseigné : saisis-le dans la fiche du chantier.', ''], id);
  assert.equal(c.achats.valeur, '300,00 €');
});

test('RC2-L3 aucun coût arrivé : la marge est cachée, jamais « 100 % »', () => {
  const c = cartes({ achats_ht: 0, nb_factures_comptees: 0, marge_ht: 1000, marge_pct: 100, marge_etat: 'aucun_cout' }, VENDU, []);
  assert.equal(L.MARGE_CACHEE_SANS_COUT, true);
  assert.deepEqual([c.marge.valeur, c.marge.detail, c.marge.manque], [null, '', 'Aucun coût arrivé pour l\'instant : la marge ne se calcule pas encore.']);
  assert.equal(c.vendu.valeur, '1 000,00 €');
  const n = cartes({ marge_ht: -250, marge_pct: -25 });
  assert.deepEqual([n.marge.valeur, n.marge.detail, n.marge.alerte], ['-250,00 €', '-25,0 % du vendu', true]);
});

test('RC2-L4 une facture qui ne compte pas est marquée ; le total est celui de la base, jamais une somme des rangées', () => {
  const l = L.lignesFactures([facture({ facture_id: 'a', compte: true }), facture({ facture_id: 'b', numero: 'F-2', compte: false })]);
  assert.deepEqual(l.map((f) => f.compte), [false, true]); // L6 (D2) : « à valider » d'abord
  const t = L.totalQuiCompte({ achats_ht: 123.45, nb_factures_comptees: 7 });
  assert.deepEqual(t, { libelle: 'Total qui compte · 7 factures', montant: 123.45 });
  assert.equal(L.totalQuiCompte({ achats_ht: 100, nb_factures_comptees: 1 }).libelle, 'Total qui compte · 1 facture');
});

test('RC2-L5 les catégories : copie égale à celle des Factures, mot pour mot et dans le même ordre ; une, plusieurs, aucune ; les origines', () => {
  assert.deepEqual(L.CATEGORIES.map((c) => ({ ...c })), CATEGORIES_AFFECTATION.map((c) => ({ ...c })));
  assert.equal(L.motsCategories(['materiaux']), 'Matériaux');
  assert.equal(L.motsCategories(['materiaux', 'sous_traitants']), 'Matériaux, Sous-traitants');
  assert.equal(L.motsCategories([]), '');
  assert.equal(L.motsCategories(null), '');
  const h = L.lignesHistorique([{ ordre: 3, depuis_le: '2026-12-03', montant_ht: 0, origine: 'saisie', en_cours: true }, { ordre: 2, depuis_le: '2026-12-02', montant_ht: 500, origine: 'reprise', en_cours: false }, { ordre: 1, depuis_le: '2026-12-01', montant_ht: 400, origine: 'logiciel_chantier', en_cours: false }]);
  assert.deepEqual(h.map((x) => [x.date, simple(x.montant), x.origine, x.enCours]), [['03/12/2026', '0,00 €', 'saisi ici', true], ['02/12/2026', '500,00 €', 'repris du budget', false], ['01/12/2026', '400,00 €', 'logiciel de chantier', false]]);
});

test('RC2-L6 le montant tapé : virgule, point et espaces acceptés, 0 aussi ; texte, vide, négatif, trois décimales, trop grand : refusés', () => {
  for (const [saisie, attendu] of [['12 500,50', 12500.5], ['12500.5', 12500.5], ['12\u202f500,50', 12500.5], ['12\u00a0500', 12500], ['0', 0], ['9999999999,99', 9999999999.99]]) {
    assert.equal(L.lireMontant(saisie), attendu, saisie);
    assert.equal(lireBudget(saisie), attendu, `même lecture que le budget d'un chantier : ${saisie}`);
  }
  for (const saisie of ['abc', '', '   ', '−5', '-5', '1,234', '10000000000', '1e3', null, undefined]) assert.equal(L.lireMontant(saisie), null, String(saisie));
  assert.equal(L.montantPourChamp(null), '');
  assert.equal(L.lireMontant(L.montantPourChamp(12500.5)), 12500.5, 'le montant proposé se relit');
});

test('RC2-L6 le geste envoie un nombre, et rien d’autre que le chantier et le montant', async () => {
  const recus = [];
  const d = creerDonnees({ client: {}, actions: { appelerActionMetier: async (nom, corps) => { recus.push([nom, corps]); return { ok: true, inchange: true }; } } });
  assert.deepEqual(await d.changerVendu('c', 1200), { ok: true, inchange: true });
  assert.deepEqual(recus, [['changer_vendu_chantier', { chantier_id: 'c', montant_ht: 1200 }]]);
});

test('RC2-L7 les textes : ni nom d’outil, ni « CRM », ni vouvoiement ; base sans la migration reconnue', () => {
  const textes = [...Object.values(L.TEXTES), ...Object.values(L.BULLES), ...Object.values(L.MOTS_ORIGINE)].join('\n');
  assert.doesNotMatch(textes, /\bCRM\b|n8n|Cloud SQL|Supabase|Firebase|OpenRouter|\bvous\b|\bvotre\b|\bvos\b/i);
  const dossier = new URL('../js/modules/rentabilite/', import.meta.url);
  // RC3 : la barre de liste commune (une seule dans l'appli) ; L2 : la liste de choix unique (aucun écran ne refait la sienne). Rien d'autre hors de la coque et du code commun.
  for (const f of readdirSync(dossier)) {
    const imports = [...readFileSync(new URL(f, dossier), 'utf8').matchAll(/from '(\.\.\/[^']+)'/g)].map((m) => m[1]);
    for (const i of imports) assert.match(i, /^\.\.\/(achatscommun\/|\.\.\/os\/|crm\/barre-liste\.js$|crm\/recherche-texte\.js$|regles\/liste-choix\.js$)/, `${f} : ${i}`);
  }
  for (const e of [{ statut: 404 }, { codeServeur: 'relation_inconnue' }, { statut: 403, codeServeur: 'lecture_refusee' }]) assert.equal(vueAbsenteDeLaBase(e), true);
  for (const e of [null, {}, { statut: 500 }, { statut: 403, codeServeur: 'acces_refuse' }]) assert.equal(vueAbsenteDeLaBase(e), false);
});

test('RC2-L8 en-tête sans « · » orphelin ; tri du plus récent au plus ancien (L6, D2) ; sous-traitance des seules factures qui comptent ; avoir en négatif', () => {
  assert.equal(L.sousTitre(CHIFFRES), 'CH-0012 · Client 1');
  assert.equal(L.sousTitre({ code: null, client: 'Client 1' }), 'Client 1');
  assert.equal(L.sousTitre({ code: 'CH-0012', client: ' ' }), 'CH-0012');
  assert.equal(L.sousTitre({}), '');
  const l = L.lignesFactures([
    facture({ facture_id: 'recente', date_ref: '2026-12-20' }), facture({ facture_id: 'sans', date_ref: null, date_facture: null }), facture({ facture_id: 'n10', numero: 'F-10', date_ref: '2026-12-05' }),
    facture({ facture_id: 'n9', numero: 'F-9', date_ref: '2026-12-05' }), facture({ facture_id: 'avoir', date_ref: '2026-11-01', date_facture: null, type_document: 'avoir', montant_ht: -100 }),
  ]);
  assert.deepEqual(l.map((f) => f.id), ['recente', 'n10', 'n9', 'avoir', 'sans']); // à date égale : l'identifiant
  assert.deepEqual([l[3].date, simple(l[3].montant)], ['01/11/2026', '-100,00 €']);
  assert.equal(l[4].date, '');
  const st = [facture({ sous_traitance_ht: 100.1 }), facture({ sous_traitance_ht: 200.2 }), facture({ sous_traitance_ht: 5000, compte: false }), facture({ sous_traitance_ht: -50, type_document: 'avoir' })];
  assert.equal(L.sousTraitance(st), 250.3);
  assert.equal(L.sousTraitance(null), null);
  assert.equal(cartes({}, VENDU, [facture({ sous_traitance_ht: 0 }), facture({ sous_traitance_ht: 900, compte: false })]).achats.detail, '2 factures', 'absente si elle vaut 0');
});

const TOUS = MODULES_DECLARES.map((d) => ({ id: d.id, ...(d.seulJerome ? { seulJerome: true } : {}), ...(d.surReglage ? { surReglage: true } : {}) }));
const monte = (options) => modulesDeLaMaison(TOUS, options).modules.some((m) => m.id === 'rentabilite');

test('RC2-M1 le module est déclaré réservé, sur réglage, sans outil ni dépendance ; allumé, il a une seule entrée de menu (la liste)', () => {
  const m = moduleDeclare('rentabilite');
  assert.deepEqual([m.nom, m.version, m.prefixe, m.horsMenu, m.surReglage, m.seulJerome, m.entreeMenu, m.reglages.sections.length], ['Chantier : rentabilité', '0.7.0', 'rentabilite', undefined, true, true, 'rentabilite/liste', 6]); // Réglages : le mode, les taux (L2), la connexion, les chantiers à relier, l’historique, la sauvegarde (lot C)
  assert.deepEqual([m.ecrans.map((e) => e.route), m.outilsMcp, m.dependances, m.collections], [['rentabilite/liste', 'rentabilite/chantier', 'rentabilite/heures'], [], [], []]);
  assert.equal(versionsDesModules().rentabilite, '0.7.0');
  const blocs = blocsDuMenu(['rentabilite', 'achatsfactures', 'achatschantiers']);
  assert.deepEqual(blocs.flatMap((b) => b.sections.flat()).filter((e) => e.chemin.startsWith('rentabilite')).map((e) => [e.chemin, e.libelle]), [['rentabilite/heures', 'Heures de la semaine']]); // L6 : avec les Chantiers, la liste n'a qu'une ligne (« Chantiers ») ; reste la ligne des heures
});

test('RC2-M2 monté seulement si la maison le liste, même pour le titulaire ; sa ligne éteinte est dans le catalogue du titulaire seul', () => {
  for (const titulaire of [true, false]) {
    assert.equal(monte({ titulaire, brut: undefined }), false);
    assert.equal(monte({ titulaire, brut: ['achatsfactures'] }), false);
    assert.equal(monte({ titulaire, brut: ['achatsfactures', 'rentabilite'] }), true);
  }
  const ligne = interrupteursDeLaMaison(['achatsfactures'], { catalogue: true }).find((l) => l.id === 'rentabilite');
  assert.deepEqual([ligne.libelle, ligne.actif], ['Chantier : rentabilité', false]);
  assert.equal(interrupteursDeLaMaison(['achatsfactures']).some((l) => l.id === 'rentabilite'), false);
  assert.equal(interrupteursDuClient([]).some((l) => l.id === 'rentabilite'), false, 'jamais sur la plateforme des clients');
});

test('RR-H1 retour en autonome : la carte « Main-d’œuvre » dit d’où viennent les heures figées, seulement si la base les compte', () => {
  const recues = { heures: '4.00', main_oeuvre_ht: '140.00' };
  const personnes = [{ heures: '4.50' }, { heures: '1.50' }];
  const chiffres = { ...CHIFFRES, heures: '10.00', main_oeuvre_ht: '350.00' };
  const figees = L.heuresFigees({ chiffres, recues, personnes });
  assert.deepEqual(figees, { heures: 4, cout: 140, toutes: false });
  const detail = (o) => simple(L.cartes({ chiffres, vendu: VENDU, factures: [], figees: o })[2].detail);
  assert.equal(detail(figees), '10 h, dont 4 h reçues du logiciel de chantier (figées)');
  const toutes = L.heuresFigees({ chiffres: { ...chiffres, heures: 4 }, recues, personnes: [] });
  assert.equal(toutes.toutes, true);
  assert.equal(simple(L.cartes({ chiffres: { ...chiffres, heures: 4 }, vendu: VENDU, factures: [], figees: toutes })[2].detail), '4 h · reçues du logiciel de chantier (figées)');
  // Rien ne change : sans la donnée, sans la migration 212 (les reçues ne sont pas dans le total), en mode relié, ou heures saisies pas encore lues.
  assert.equal(L.heuresFigees({ chiffres, recues: undefined, personnes }), null);
  assert.equal(L.heuresFigees({ chiffres, recues: null, personnes }), null);
  assert.equal(L.heuresFigees({ chiffres: { ...chiffres, heures: 6 }, recues, personnes }), null);
  assert.equal(L.heuresFigees({ chiffres: { ...chiffres, mode: 'relie' }, recues, personnes }), null);
  assert.equal(L.heuresFigees({ chiffres, recues, personnes: null }), null);
  assert.equal(detail(null), '10 h · saisies ici');
});
