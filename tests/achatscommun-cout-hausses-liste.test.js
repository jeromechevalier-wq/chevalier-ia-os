// Machine à calculer les hausses, étapes 5 et 6 : « Coût de la hausse depuis le 01/01/.. » des listes Fournisseurs et Articles (logique pure). Exemples inventés, années relatives à l'année en cours.
//  CL1 la case d'un fournisseur ; CL2 celle d'un article (chaque raison) ; CL3 celle d'un article interne (somme, moyenne pondérée) ; CL4 l'écriture ; CL5 les colonnes et les tris ;
//  CL6 les lectures (absente, panne, trop longue) ; CL7 « Avoir envisageable » (même chiffre que le message) ; CL8 les vues enregistrées avec un ancien tri.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../js/modules/achatscommun/cout-hausses-liste.js';
import { lireCoutsArticles, lireCoutsFournisseurs } from '../js/modules/achatscommun/cout-hausses-liste-donnees.js';
import { avoirDeListe, lireAvoirsListe } from '../js/modules/achatscommun/negociation-avoir-liste.js';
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
  assert.deepEqual(VUES_FOURNISSEURS.find((v) => v.id === 'negociations').colonnes, ['fournisseur', L.idCout(L.ANNEE_COUT_DEFAUT), 'ou']);
});

test('CL6 lectures : filtre « annuel » pour les articles ; base sans les carnets, panne et liste trop longue sont trois états distincts, sans montant ; jamais d’exception', async () => {
  const demandes = [];
  const client = (r) => ({ lire: async (vue, o) => { demandes.push([vue, o.filtres]); if (r instanceof Error) throw r; return r; } });
  assert.deepEqual(await lireCoutsFournisseurs(client({ lignes: [four('f', AN, '1', '1')], tronque: false })), ok(four('f', AN, '1', '1')));
  await lireCoutsArticles(client({ lignes: [], tronque: false }));
  assert.deepEqual(demandes, [['v_carnets_hausses_fournisseurs', undefined], ['v_carnets_hausses', [['sorte', 'eq', 'annuel']]]]);
  assert.equal((await lireCoutsArticles(client({ lignes: [art('a', AN, 'calcule')], tronque: true }))).lecture, 'trop');
  assert.equal((await lireCoutsArticles(client(Object.assign(new Error('x'), { statut: 404 })))).lecture, 'absente');
  assert.equal((await lireCoutsArticles(client(new Error('réseau')))).lecture, 'panne');
  assert.equal(L.coutFournisseur(undefined, 'f', AN).etat, 'lecture');
  for (const lecture of ['absente', 'panne', 'trop']) { const c = L.coutFournisseur({ lecture, lignes: [] }, 'f', AN); assert.equal(c.etat, 'manque'); assert.ok(c.raison.length > 20, lecture); }
});

test('CL7 « Avoir envisageable » : la somme des carnets des négociations ouvertes, le même chiffre que l’écran et le message ; un avoir négatif n’enlève rien ; sans carnet : la raison M6', async () => {
  const neg = (decision_id, article_fournisseur_id, total_euros, etat = 'calcule') => ({ decision_id, article_fournisseur_id, carnet_id: etat === 'sans_carnet' ? null : `c-${decision_id}`, etat, date_reference: debut(AN), unite_normalisee: 'u', reference_date: null, total_euros, nb_hors_unite: 0 });
  let demande;
  const lus = await lireAvoirsListe({ lire: async (vue, o) => { demande = [vue, o.filtres]; return { lignes: [neg('d1', 'a', '100'), neg('d2', 'b', '-40'), neg('d3', 'c', null, 'sans_carnet')], tronque: false }; } });
  assert.deepEqual(demande, ['v_carnets_negociations', [['date_arret', 'is', null]]]);
  const r = avoirDeListe(['a', 'b', 'c'], lus, 'aucune');
  assert.deepEqual([r.total, sain(r.texte), r.nbSans], [100, '100,00 €', 1]);
  assert.equal(r.total, totauxEnCours(lus, ['d1', 'd2', 'd3']).montant.valeur);
  assert.equal(avoirDeListe(['b'], lus, '').texte, 'Pas d’avoir demandé');
  assert.deepEqual([avoirDeListe(['c'], lus, '').total, avoirDeListe(['c'], lus, '').pourquoi], [null, 'Négociation ouverte avant le nouveau calcul : pas de carnet.']);
  assert.equal(avoirDeListe([], lus, 'aucune').pourquoi, 'aucune');
  assert.match(avoirDeListe(['nouveau'], lus, '').pourquoi, /actualise la page/);
  const panne = await lireAvoirsListe({ lire: async () => { throw new Error('réseau'); } });
  assert.equal(avoirDeListe(['a'], panne, '').total, null);
});

test('CL8 « Mes vues » : une vue enregistrée avec un ancien tri ou un ancien filtre reste lisible ; un tri inventé la grise toujours', () => {
  const fournisseurs = (tri) => ({ typeListe: 'fournisseur', vue: 'tous', filtresAjoutes: { surcoutDe: '100', surcoutA: '' }, recherche: '', tri });
  const articles = (tri) => ({ typeListe: 'article', vue: 'tous', filtresAjoutes: {}, recherche: '', tri });
  for (const [valide, etat] of [[valideFournisseurs, fournisseurs], [valideArticles, articles]]) {
    for (const critere of ['surcout', 'hausse', L.idCout(AN)]) assert.equal(valide(etat({ critere, sens: 'desc' })), true, critere);
    for (const tri of [{ critere: 'zzz', sens: 'desc' }, { critere: 'surcout', sens: 'haut' }]) assert.equal(valide(etat(tri)), false);
  }
});
