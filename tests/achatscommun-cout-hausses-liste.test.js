// Machine à calculer les hausses, étapes 5 et 6 : « Coût de la hausse depuis le 01/01/.. » des listes Fournisseurs et Articles (logique pure). Exemples inventés, années relatives à l'année en cours.
//  CL1 la case d'un fournisseur ; CL2 celle d'un article (chaque raison) ; CL3 celle d'un article interne (somme, moyenne pondérée) ; CL4 l'écriture ; CL5 les colonnes et les tris ;
//  CL6 les lectures (absente, panne, trop longue) ; CL7 la source de « Avoir envisageable » et celle du coût récent ; CL8 les vues enregistrées avec un ancien tri ; CL9 seules les dates affichées sont lues.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../js/modules/achatscommun/cout-hausses-liste.js';
import { lireAnneesCouts, lireCoutsArticles, lireCoutsFournisseurs } from '../js/modules/achatscommun/cout-hausses-liste-donnees.js';
import { avoirDeListe, lireAvoirsListe } from '../js/modules/achatscommun/negociation-fournisseur-avoir.js';
import { decisionsDesArticles, lireCarnetsOuverts } from '../js/modules/achatscommun/negociation-carnets-ouverts.js';
import { totauxEnCours } from '../js/modules/achatscommun/negociation-carnets-ecran.js';
import { etatValide as valideFournisseurs, VUES_FOURNISSEURS } from '../js/modules/achatsfournisseurs/vues.js';
import { etatValide as valideArticles } from '../js/modules/achatsarticles/vue-negociations.js';
import { colonnesVisibles, defautDeLaVue } from '../js/modules/achatscommun/preferences-listes.js';

const AN = L.ANNEE_COUT;
const debut = (a) => `${a}-01-01`;
const an2 = (a) => String(a).slice(2);
const sain = (t) => t.replace(/\s/g, ' ');
const ok = (...lignes) => ({ lecture: 'ok', lignes });
const four = (id, annee, total, pct, sans = 0) => ({ fournisseur_id: id, date_depart: debut(annee), total_euros: total, pourcentage: pct, nb_articles_sans_calcul: sans });
const art = (id, annee, etat, x = {}) => ({ article_fournisseur_id: id, date_depart: debut(annee), etat, unite_normalisee: 'u', reference_date: null, total_euros: null, depense_ht: null, pourcentage: null, nb_hors_unite: 0, ...x });

test('CL1 fournisseur : montant et pourcentage de la date demandée ; « N articles sans achat… » ; jamais 0 pour une valeur absente', () => {
  const lus = ok(four('f', AN, '220', '10'), four('f', AN - 1, '520.5', '21', 2), four('g', AN, null, null, 3), four('h', AN, '220', null));
  assert.deepEqual(L.coutFournisseur(lus, 'f', AN), { etat: 'montant', euros: 220, pourcentage: 10, sans: 0, raison: null });
  const avant = L.coutFournisseur(lus, 'f', AN - 1);
  assert.deepEqual([avant.euros, avant.sans, avant.raison], [520.5, 2, `2 articles sans achat depuis le 01/01/${an2(AN - 1)} ne sont pas comptés.`]);
  assert.deepEqual([L.coutFournisseur(lus, 'g', AN).euros, L.coutFournisseur(lus, 'g', AN).raison], [null, `Aucun article avec un coût calculé depuis le 01/01/${an2(AN)}.`]);
  assert.equal(L.coutFournisseur(lus, 'h', AN).raison, 'Pas d\'achat récent pour donner un pourcentage.'); // M9
  assert.match(L.coutFournisseur(lus, 'inconnu', AN).raison, /pas encore calculé pour ce fournisseur/);
});

test('CL2 article : la raison de chaque état (M1, M1b, M2, M3), le montant gardé quand il existe', () => {
  const lus = ok(art('m1', AN, 'premier_achat', { total_euros: '40', pourcentage: '4', reference_date: `${AN}-03-05` }), art('m1b', AN, 'un_seul_achat'), art('m2', AN, 'aucun_achat'), art('m3', AN, 'calcule', { total_euros: '100', pourcentage: '5', nb_hors_unite: 1 }));
  assert.deepEqual([L.coutArticle(lus, 'm1', AN).euros, L.coutArticle(lus, 'm1', AN).raison], [40, `Premier achat le 05/03/${an2(AN)} : pas de prix avant cette date.`]);
  assert.equal(L.coutArticle(lus, 'm1b', AN).raison, `Un seul achat depuis le 01/01/${an2(AN)} : pas de hausse à mesurer`);
  assert.equal(L.coutArticle(lus, 'm2', AN).raison, `Aucun achat depuis le 01/01/${an2(AN)} : rien à compter.`);
  assert.deepEqual([L.coutArticle(lus, 'm3', AN).euros, L.coutArticle(lus, 'm3', AN).raison], [100, '1 achat non compté : facturé dans une autre unité.']);
  for (const id of ['m1b', 'm2', 'absent']) assert.equal(L.valeurCout(L.coutArticle(lus, id, AN)), null, id);
});

test('CL3 article interne : la somme de ses articles ; 300 € à +10 % et 100 € à +30 % = +15 % (Q6) ; un article sans calcul est compté à part', () => {
  const lus = ok(art('a', AN, 'calcule', { total_euros: '30.10', depense_ht: '300', pourcentage: '10' }), art('b', AN, 'calcule', { total_euros: '30.20', depense_ht: '100', pourcentage: '30' }), art('c', AN, 'aucun_achat'));
  const g = L.coutGroupe(lus, ['a', 'b', 'c'], AN);
  assert.deepEqual([g.euros, g.pourcentage, g.sans], [60.3, 15, 1]);
  assert.equal(g.raison, `1 article sans achat depuis le 01/01/${an2(AN)} n’est pas compté.`);
  assert.equal(L.coutGroupe(lus, ['c'], AN).euros, null);
  assert.equal(L.coutGroupe(lus, [], AN).etat, 'manque');
});

test('CL4 l’écriture : « 220 € », « −12 € », « moins de 1 € », « 0 € » ; « +10 % », « −2 % », « 0 % »', () => {
  assert.deepEqual([220, -12, 0.3, -0.3, 0].map((v) => sain(L.texteEuros(v))), ['220 €', '−12 €', 'moins de 1 €', 'baisse de moins de 1 €', '0 €']);
  assert.deepEqual([10, 4.26, -2, 0, -0.01].map((v) => sain(L.textePourcentage(v))), ['+10 %', '+4,3 %', '−2 %', '0 %', '0 %']);
});

test('CL5 colonnes : deux dates par défaut, les plus anciennes « sur demande » ; le défaut des montants seuls est l’année précédente ; un ancien identifiant enregistré est ignoré', () => {
  assert.equal(L.ANNEE_COUT_DEFAUT, AN - 1);
  const colonnes = [{ id: 'nom', libelle: 'Nom' }, L.colonneCout(AN), L.colonneCout(AN - 1), { id: 'ou', libelle: 'Où' }];
  L.completerColonnes(colonnes, ok(four('f', AN - 3, '1', '1'), four('f', AN - 2, '1', '1')));
  L.completerColonnes(colonnes, ok(four('f', AN - 2, '1', '1'))); // deux fois : pas de doublon
  assert.deepEqual(colonnes.map((c) => c.id), ['nom', `cout${AN}`, `cout${AN - 1}`, `cout${AN - 2}`, `cout${AN - 3}`, 'ou']);
  assert.deepEqual(defautDeLaVue(colonnes, { id: 'tous' }), ['nom', `cout${AN}`, `cout${AN - 1}`, 'ou']);
  assert.deepEqual(colonnesVisibles(colonnes, { colonnes: ['nom', 'surcout', 'hausse', 'ou'], connues: ['nom', 'surcout', 'hausse', 'ou'] }), ['nom', `cout${AN}`, `cout${AN - 1}`, 'ou']);
  assert.equal(L.colonneCout(AN).libelle, `Coût de la hausse depuis le 01/01/${an2(AN)}`);
  assert.deepEqual(L.CRITERES_TRI_COUT.filter((c) => c.menu !== false).map((c) => c.id), [...L.COUTS_PAR_DEFAUT]);
  assert.deepEqual(VUES_FOURNISSEURS.find((v) => v.id === 'negociations').colonnes, ['fournisseur', 'recent', 'ou']);
});

test('CL6 lectures : filtre « annuel » pour les articles ; base sans les carnets, panne et liste trop longue sont trois états distincts, sans montant ; jamais d’exception', async () => {
  const demandes = [];
  const client = (r) => ({ lire: async (vue, o) => { demandes.push([vue, o.filtres]); if (r instanceof Error) throw r; return r; } });
  assert.deepEqual(await lireCoutsFournisseurs(client({ lignes: [four('f', AN, '1', '1')], tronque: false })), ok(four('f', AN, '1', '1')));
  await lireCoutsArticles([AN], client({ lignes: [], tronque: false }));
  assert.deepEqual(demandes, [['v_carnets_hausses_fournisseurs', undefined], ['v_carnets_hausses', [['sorte', 'eq', 'annuel'], ['date_depart', 'eq', debut(AN)]]]]);
  assert.equal((await lireCoutsArticles([AN], client({ lignes: [art('a', AN, 'calcule')], tronque: true }))).lecture, 'trop');
  assert.equal((await lireCoutsArticles([AN], client(Object.assign(new Error('x'), { statut: 404 })))).lecture, 'absente');
  assert.equal((await lireCoutsArticles([AN], client(new Error('réseau')))).lecture, 'panne');
  assert.equal(L.coutFournisseur(undefined, 'f', AN).etat, 'lecture');
  for (const lecture of ['absente', 'panne', 'trop']) { const c = L.coutFournisseur({ lecture, lignes: [] }, 'f', AN); assert.equal(c.etat, 'manque'); assert.ok(c.raison.length > 20, lecture); }
});

test('CL7 « Avoir envisageable » garde sa source (v_avoirs_envisageables, rang 1) ; « Coût de la hausse récente » lit les carnets ouverts, le même chiffre que l’écran et le message', async () => {
  const demandes = [];
  const base = { v_avoirs_envisageables: [{ decision_id: 'd1', article_fournisseur_id: 'a', total: '130', nb_factures: 2, raison: null, rang: 1 }],
    v_carnets_negociations: [['d1', 'a', '100'], ['d2', 'b', '-40'], ['d3', 'c', null]].map(([decision_id, article_fournisseur_id, total_euros]) => ({ decision_id, article_fournisseur_id, carnet_id: total_euros === null ? null : `c-${decision_id}`,
      etat: total_euros === null ? 'sans_carnet' : 'calcule', date_reference: debut(AN), unite_normalisee: 'u', reference_date: null, total_euros, nb_hors_unite: 0 })) };
  const client = { lire: async (vue, o) => { demandes.push([vue, o.filtres]); return { lignes: base[vue], tronque: false }; } };
  assert.equal(avoirDeListe(['a'], await lireAvoirsListe(client), 'aucune').total, 130);
  const lus = await lireCarnetsOuverts(client);
  assert.deepEqual(demandes, [['v_avoirs_envisageables', [['rang', 'eq', 1]]], ['v_carnets_negociations', [['date_arret', 'is', null]]]]);
  const r = totauxEnCours(lus, decisionsDesArticles(['a', 'b', 'c'], lus)).montant;
  assert.deepEqual([r.valeur, sain(r.texte), r.sans], [100, '100,00 €', 1]);
  assert.deepEqual(decisionsDesArticles(['nouveau'], lus), ['article:nouveau']);
  assert.equal((await lireCarnetsOuverts({ lire: async () => { throw new Error('réseau'); } })).lecture, 'panne');
});

test('CL9 articles : seules les dates demandées sont lues, une lecture par date ; au-delà du plafond avec toutes les dates, les dates affichées restent lues ; une date pas encore lue est « en lecture »', async () => {
  const PLAFOND = 20000, demandes = [];
  // 8 000 articles × 5 dates = 40 000 carnets : une lecture sans filtre de date serait coupée.
  const client = { lire: async (vue, o) => {
    demandes.push(o.filtres);
    const date = o.filtres.find((f) => f[0] === 'date_depart')?.[2];
    const annees = [4, 3, 2, 1, 0].map((n) => AN - n).filter((a) => !date || debut(a) === date);
    const toutes = Array.from({ length: 8000 * annees.length }, (_, i) => art(`a${i % 8000}`, annees[Math.floor(i / 8000)], 'calcule', { total_euros: '100' }));
    const max = (o.tailleLot ?? 1000) * (o.pagesMax ?? 20);
    return { lignes: toutes.slice(0, max), tronque: toutes.length > max };
  } };
  assert.equal((await client.lire('', { filtres: [] })).lignes.length, PLAFOND);
  demandes.length = 0;
  const lus = await lireCoutsArticles([AN, AN - 1], client);
  assert.deepEqual(demandes, [AN, AN - 1].map((a) => [['sorte', 'eq', 'annuel'], ['date_depart', 'eq', debut(a)]]));
  assert.deepEqual([lus.lecture, lus.lignes.length, lus.lues], ['ok', 16000, [AN, AN - 1]]);
  assert.equal(L.coutArticle(lus, 'a7999', AN - 1).euros, 100);
  assert.equal(L.coutArticle(lus, 'a7999', AN - 3).etat, 'lecture');
  assert.deepEqual(await lireAnneesCouts(client), [0, 1, 2, 3, 4].map((n) => AN - n));
  assert.deepEqual(L.anneesDesCouts({ ...lus, annees: await lireAnneesCouts(client) }), [0, 1, 2, 3, 4].map((n) => AN - n));
  // L'export lit les autres dates : complété, ou la raison si elles ne se lisent pas.
  assert.deepEqual(L.anneesManquantes(lus, [AN, AN - 3]), [AN - 3]);
  assert.equal(L.coutArticle(L.avecAutresDates(lus, await lireCoutsArticles([AN - 3], client)), 'a1', AN - 3).euros, 100);
  const rate = L.avecAutresDates(lus, null);
  assert.equal(L.coutArticle(rate, 'a1', AN - 3).etat, 'manque'); assert.match(L.coutArticle(rate, 'a1', AN - 3).raison, /pas pu être lu/); assert.equal(L.coutArticle(rate, 'a1', AN).euros, 100);
});

test('CL8 « Mes vues » : une vue enregistrée avec un ancien tri ou un ancien filtre reste lisible ; un tri inventé la grise toujours', () => {
  const fournisseurs = (tri) => ({ typeListe: 'fournisseur', vue: 'tous', filtresAjoutes: { surcoutDe: '100', surcoutA: '' }, recherche: '', tri });
  const articles = (tri) => ({ typeListe: 'article', vue: 'tous', filtresAjoutes: {}, recherche: '', tri });
  for (const [valide, etat] of [[valideFournisseurs, fournisseurs], [valideArticles, articles]]) {
    for (const critere of ['surcout', 'hausse', L.idCout(AN)]) assert.equal(valide(etat({ critere, sens: 'desc' })), true, critere);
    for (const tri of [{ critere: 'zzz', sens: 'desc' }, { critere: 'surcout', sens: 'haut' }]) assert.equal(valide(etat(tri)), false);
  }
});
