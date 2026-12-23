// PR « Tous les articles sur les onglets à deux niveaux » (rang 3 sur 4, 05/12/2026) : tests logiques, sans serveur ni navigateur.
//  B1 un clic de ligne vise le poste de l'article interne (une clé par article, une adresse par sous-onglet) ; B2 le moins cher et le surcoût total (la phrase de conclusion est supprimée, SIMPLIF-FICHE 19/12/2026) ; B3 le tableau unique, les lettres et le seuil de 5 % ;
//  B4 la quantité à côté de « Acheté » ; B5 la courbe en euros ; B6 l'article lu ; B9 la coque (extension à éléments multiples, rétrocompatible) ; verrous de code (modules, prénoms, aucune nouvelle porte).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { posteDeArticle, posteDeArticleSeul, adresseArticle, adresseLueDeArticle, adresseFactureDeArticle, titreSousLu } from '../js/modules/achatscommun/onglet-article-liens.js';
import { modeleFiche, modeleLu, lignesDeLu, totalQuantites, initialesArticle, BULLES_FICHE_ARTICLE } from '../js/modules/achatsarticles/fiche-article-logique.js';
import { construireListe, statistiquesLignes } from '../js/modules/achatsarticles/logique.js';
import { posteDeChose, POSTES_DE_CHOSE } from '../js/os/postes-coque.js';
import { cleDeChose } from '../js/os/postes.js';
import { enEuros } from '../js/modules/achatscommun/courbe-prix.js';
import { lireNomArticle } from '../js/modules/achatscommun/onglet-article-donnees.js';
import { COLONNES_LIGNES_FICHE } from '../js/modules/achatsarticles/donnees.js';
import { COLONNES_PRIX_LIGNES } from '../js/modules/tableauachats/colonnes.js';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (f) => readFileSync(join(RACINE, f), 'utf8');
const sansComm = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
const lienDe = (r) => `#/${r}`;

/** L'exemple à 100 € : le sac à 100 € chez C, 105 € chez A, `prixB` chez B (110 € par défaut). Trois articles du fournisseur, un article interne (unité : sac). */
function groupe({ prixB = 110, surcouts = null } = {}) {
  const articles = [
    { id: 'a1', fournisseur_id: 'f1', reference: 'R1', designation: 'Ciment sac', unite: 'sac', fournisseurs: { nom: 'Fournisseur Un' } },
    { id: 'a2', fournisseur_id: 'f2', reference: null, designation: 'Ciment 35 kg', unite: 'sac', fournisseurs: { nom: 'Fournisseur Deux' } },
    { id: 'a3', fournisseur_id: 'f3', reference: null, designation: 'Ciment palette', unite: 'sac', fournisseurs: { nom: 'Fournisseur Trois' } },
  ];
  const references = [{ id: 'r1', nom: 'Ciment gris', unite_reference: 'sac', actif: true }];
  const rapprochements = articles.map((a) => ({ article_fournisseur_id: a.id, article_reference_id: 'r1', coefficient: 1, valide_le: '2026-02-01T10:00:00Z', valide_par: 'Essai', suggere_par_ia: false }));
  const date = '2026-11-10';
  const lignesBase = [
    { id: 'l1', article_fournisseur_id: 'a1', quantite: 6, montant_ht: 630, factures: { date_facture: date, created_at: `${date}T10:00:00Z` } },
    { id: 'l2', article_fournisseur_id: 'a2', quantite: 3, montant_ht: Math.round(prixB * 3 * 100) / 100, factures: { date_facture: date, created_at: `${date}T10:00:00Z` } },
    { id: 'l3', article_fournisseur_id: 'a3', quantite: 1, montant_ht: 100, factures: { date_facture: date, created_at: `${date}T10:00:00Z` } },
  ];
  const liste = construireListe(articles, rapprochements, references, statistiquesLignes(lignesBase), null);
  const lignes = [
    { ligne_id: 'l1', article_fournisseur_id: 'a1', date_prix: date, quantite: 6, montant_ht: 630, unite: 'sac', unite_reference: 'sac', prix_unite_reference: 105, facture_id: 'f-1', numero: 'FA-1', chantier_id: 'c1', chantier: 'Chantier Un' },
    { ligne_id: 'l2', article_fournisseur_id: 'a2', date_prix: date, quantite: 3, montant_ht: Math.round(prixB * 3 * 100) / 100, unite: 'sac', unite_reference: 'sac', prix_unite_reference: prixB, facture_id: 'f-2', numero: null, chantier_id: null, chantier: null },
    { ligne_id: 'l3', article_fournisseur_id: 'a3', date_prix: date, quantite: 1, montant_ht: 100, unite: 'sac', unite_reference: 'sac', prix_unite_reference: 100, facture_id: 'f-3', numero: 'FA-3', chantier_id: null, chantier: null },
  ];
  const cartes = surcouts === undefined ? null : new Map(Object.entries(surcouts ?? { a1: 100, a2: 50 }).map(([id, s]) => [id, { article_fournisseur_id: id, periode_mois: 12, article_reference_id: 'r1', article_moins_cher_id: 'a3', surcout_an: s }]));
  return { refId: 'r1', liste, lignes, surcouts: cartes, fenetre: { du: '2026-01-01', au: '2026-12-31' } };
}

describe('Tous les articles sur les onglets', () => {
  test('B1 la liste vise le poste de l’article interne : une clé par article, l’adresse de la fiche, un titre jamais vide', () => {
    const p = posteDeArticle('r1', 'Ciment gris');
    assert.deepEqual([p.cle, p.type, p.titre, p.adresse], [cleDeChose('article', 'r1'), 'article', 'Ciment gris', 'achatsarticles/article/r1']);
    for (const nom of [null, undefined, '', '   ', 12]) assert.equal(posteDeArticle('r1', nom).titre, 'Article interne');
    assert.equal(posteDeArticle(null, 'x'), null);
    assert.notEqual(posteDeArticle('r1', 'x').cle, posteDeArticle('r2', 'x').cle);
    assert.equal(adresseArticle('a/b c'), 'achatsarticles/article/a%2Fb%20c');
  });

  test('B6 l’article lu et la facture sont des sous-onglets du MÊME onglet : même clé, adresses du bon module', () => {
    const fiche = posteDeArticle('r1', 'Ciment gris');
    const lu = posteDeArticle('r1', 'Ciment gris', { lu: 'a1' });
    const facture = posteDeArticle('r1', 'Ciment gris', { facture: 'f9' });
    assert.equal(lu.cle, fiche.cle);
    assert.equal(facture.cle, fiche.cle);
    assert.equal(lu.adresse, 'achatsarticles/lu/r1/a1');
    assert.equal(facture.adresse, 'achatsfactures/article/r1/f9');
    assert.equal(adresseLueDeArticle('r1', 'a b'), 'achatsarticles/lu/r1/a%20b');
    assert.equal(adresseFactureDeArticle('r1', 'a b'), 'achatsfactures/article/r1/a%20b');
  });

  test('B6 le titre d’un sous-onglet lu : « A · désignation », jamais vide', () => {
    assert.equal(titreSousLu('A', 'Ciment sac'), 'A · Ciment sac');
    assert.equal(titreSousLu('', 'Ciment sac'), 'Ciment sac');
    assert.equal(titreSousLu('A', ''), 'A · Article fournisseur');
    assert.equal(titreSousLu(null, null), 'Article fournisseur');
  });

  test('B9 la coque lit les trois familles d’adresses de l’article ; fournisseur et chantier sont inchangés', () => {
    const fiche = posteDeChose('achatsarticles/article/r1', lienDe);
    assert.deepEqual([fiche.cle, fiche.chose, fiche.sous], [cleDeChose('article', 'r1'), true, null]);
    assert.equal(fiche.fiche.titre, 'Fiche de l’article interne');
    const lu = posteDeChose('achatsarticles/lu/r1/a1', lienDe);
    assert.equal(lu.cle, fiche.cle);
    assert.equal(lu.sous.cle, 'lu:a1');
    const facture = posteDeChose('achatsfactures/article/r1/f9', lienDe);
    assert.equal(facture.cle, fiche.cle);
    assert.equal(facture.sous.cle, 'facture:f9');
    assert.equal(posteDeChose('achatsarticles/liste', lienDe), null);
    assert.equal(posteDeChose('achatsarticles/article//a1', lienDe), null);
    // les autres familles : même résultat qu'avant
    assert.equal(posteDeChose('achatschantiers/chantier/c1', lienDe)?.type, 'chantier');
    assert.equal(posteDeChose('achatsfactures/chantier/c1/a1', lienDe)?.sous?.cle, 'facture:a1');
    assert.equal(posteDeChose('achatsfactures/fournisseur/f1', lienDe)?.type, 'fournisseur');
    assert.ok(POSTES_DE_CHOSE.some((t) => t.type === 'article'));
  });

  test('B2 l’exemple à 100 € : C est le moins cher (100 €), 150 € de trop par an chez A et B ; plus de phrase de conclusion dans le modèle', () => {
    const m = modeleFiche(groupe());
    assert.equal(m.membres.find((r) => r.moinsCher).lettre, 'C');
    assert.equal(m.membres.find((r) => r.moinsCher).prix, 100);
    assert.deepEqual(m.membres.filter((r) => r.enTrop.valeur > 0).map((r) => r.lettre), ['A', 'B']);
    assert.equal(m.resume.surcout.valeur, 150);
    assert.equal('conclusion' in m, false, 'SIMPLIF-FICHE : la phrase de conclusion est supprimée');
  });

  test('B2 sans comparaison possible : pas de surcoût (« – » avec sa raison, la bulle de la liste des Articles reste) ; prix égaux : 0 €', () => {
    const seul = groupe();
    const un = modeleFiche({ ...seul, lignes: seul.lignes.filter((l) => l.article_fournisseur_id === 'a1') });
    assert.equal(un.resume.surcout, null);
    assert.ok(BULLES_FICHE_ARTICLE.conclusion.length > 10);
    const egal = modeleFiche({ ...groupe({ prixB: 100 }), lignes: groupe({ prixB: 100 }).lignes.map((l) => (l.article_fournisseur_id === 'a1' ? { ...l, montant_ht: 600, prix_unite_reference: 100 } : l)) });
    assert.equal(egal.comparaison.egal, true);
    assert.equal(egal.resume.surcout.valeur, 0);
  });

  test('B3 UN tableau : lettres classées par dépense, un seul « moins cher », écart rouge dès 5 % (5,0 % rouge, 4,9 % non)', () => {
    const m = modeleFiche(groupe());
    assert.deepEqual(m.membres.map((r) => [r.lettre, r.id]), [['A', 'a1'], ['B', 'a2'], ['C', 'a3']]);
    assert.deepEqual(m.membres.filter((r) => r.moinsCher).map((r) => r.id), ['a3']);
    const a = m.membres.find((r) => r.id === 'a1');
    assert.equal(a.ecart.pct, 5);
    assert.equal(a.ecart.fort, true);
    assert.equal(m.membres.find((r) => r.id === 'a2').ecart.pct, 10);
    assert.equal(m.membres.find((r) => r.id === 'a3').ecart, null);
    // 104,90 € contre 100 € : 4,9 %, pas rouge
    const g = groupe();
    const leger = modeleFiche({ ...g, lignes: g.lignes.map((l) => (l.article_fournisseur_id === 'a1' ? { ...l, montant_ht: 629.4, prix_unite_reference: 104.9 } : l)) });
    const e = leger.membres.find((r) => r.id === 'a1').ecart;
    assert.equal(e.pct, 4.9);
    assert.equal(e.fort, false);
  });

  test('B3 « en trop par an » : celui de la base ; le moins cher 0 € ; sans la lecture « – » avec sa raison', () => {
    const m = modeleFiche(groupe());
    assert.equal(m.membres.find((r) => r.id === 'a1').enTrop.valeur, 100);
    assert.equal(m.membres.find((r) => r.id === 'a3').enTrop.valeur, 0);
    const sans = modeleFiche(groupe({ surcouts: {} }));
    assert.equal(sans.membres.find((r) => r.id === 'a1').enTrop.manque, true);
    assert.equal(sans.membres.find((r) => r.id === 'a1').enTrop.lecture, false);
    assert.equal(sans.resume.surcout.valeur, null);
    const illisible = modeleFiche({ ...groupe(), surcouts: null });
    assert.equal(illisible.membres.find((r) => r.id === 'a1').enTrop.lecture, true);
    assert.equal(illisible.resume.surcout.valeur, null);
    assert.equal(illisible.resume.surcout.lecture, true);
  });

  test('B4 la quantité est à côté de « Acheté » : 10 sacs pour 1 060 € (6 + 3 + 1 sacs)', () => {
    const m = modeleFiche(groupe());
    assert.equal(m.resume.achete.quantite, 10);
    assert.equal(m.resume.achete.montant, 1060);
    assert.equal(m.resume.groupe, 3);
    assert.equal(m.resume.surcout.valeur, 150);
    assert.equal(m.resume.surcout.partiel, false);
    assert.equal(Math.round(m.resume.prixMoyen * 100) / 100, 106);
  });

  test('B5 la courbe en euros garde les prix à l’unité (jamais de base 100)', () => {
    const m = modeleFiche(groupe());
    assert.ok(m.series.length >= 1);
    const e = enEuros(m.series, { du: '2026-01-01', au: '2026-12-31' }, []).series;
    const prix = e.flatMap((s) => s.points.map((p) => p.prix));
    assert.ok(prix.length > 0);
    assert.ok(prix.every((p) => Number.isFinite(p) && p > 50), 'des euros à l’unité, pas des indices de base 100');
  });

  test('B6 l’article lu : lignes de la plus récente à la plus ancienne, avec quantité, chantier et facture ; total des quantités', () => {
    const g = groupe();
    const dernieres = [...g.lignes, { ...g.lignes[0], ligne_id: 'l0', date_prix: '2026-05-01', quantite: 2, montant_ht: 210, numero: 'FA-0' }];
    const l = lignesDeLu(dernieres, 'a1');
    assert.deepEqual(l.map((x) => x.id), ['l1', 'l0']);
    assert.deepEqual([l[0].facture, l[0].numero, l[0].chantier, l[0].quantite, l[0].prix], ['f-1', 'FA-1', 'Chantier Un', 6, 105]);
    assert.deepEqual(totalQuantites(l), { total: 8, unite: 'sac' });
    assert.equal(totalQuantites([]), null);
    assert.equal(lignesDeLu(g.lignes, 'a2')[0].numero, null);
  });

  test('Fable 2 : somme incomplète = « au moins ≈ X € » (partiel), jamais un total présenté comme complet', () => {
    const m = modeleFiche(groupe({ surcouts: { a2: 50 } }));
    assert.equal(m.resume.surcout.valeur, 50);
    assert.equal(m.resume.surcout.partiel, true);
  });

  test('Fable 3 : la base qui calcule sur une AUTRE période (24 mois pour 12) = « – » avec sa raison (cas G3 de la fenêtre « Groupe »)', () => {
    const g = groupe();
    const autre = new Map([...g.surcouts].map(([id, c]) => [id, { ...c, periode_mois: 24 }]));
    const m = modeleFiche({ ...g, surcouts: autre });
    assert.equal(m.resume.surcout.valeur, null);
    assert.equal(m.resume.surcout.raison, 'G3');
    assert.equal(m.membres.find((r) => r.id === 'a1').enTrop.manque, true);
  });

  test('B5 sans prix en unité de référence dans la base : la quantité et le prix moyen se calculent avec le coefficient enregistré', () => {
    const g = groupe();
    const sans = g.lignes.map((l) => ({ ...l, prix_unite_reference: null }));
    const m = modeleFiche({ ...g, lignes: sans });
    assert.equal(m.resume.achete.quantite, 10);
    assert.equal(Math.round(m.resume.prixMoyen * 100) / 100, 106);
  });

  test('Fable 4 : un avoir ou une ligne sans quantité reste visible (prix « – »), hors de « Dépensé » et de « Acheté »', () => {
    const g = groupe();
    const avoir = { ...g.lignes[0], ligne_id: 'l9', date_prix: '2026-11-20', quantite: 0, montant_ht: -50, numero: 'AV-1' };
    const negatif = { ...g.lignes[0], ligne_id: 'l8', date_prix: '2026-11-21', quantite: -2, montant_ht: -210, numero: 'AV-2' };
    const l = lignesDeLu([...g.lignes, avoir, negatif], 'a1');
    assert.deepEqual(l.map((x) => x.id), ['l8', 'l9', 'l1']);
    assert.equal(l[0].prix, null);
    assert.equal(l[1].prix, null);
    assert.equal(l[2].prix, 105);
    assert.deepEqual(totalQuantites(l), { total: 6, unite: 'sac' });
    const m = modeleFiche({ ...g, lignes: [...g.lignes, avoir, negatif] });
    assert.equal(m.resume.achete.montant, 1060);
    assert.equal(m.membres.find((r) => r.id === 'a1').depense, 630);
  });

  test('B1 les initiales de la pastille ne sont jamais vides', () => {
    assert.equal(initialesArticle('Ciment gris 35 kg'), 'CG');
    assert.equal(initialesArticle(''), 'A');
    assert.equal(initialesArticle(null), 'A');
    assert.equal(initialesArticle('Vis'), 'VI');
  });

  test('modèle : article inconnu ou sans membre validé = null (la fiche dit « introuvable »)', () => {
    assert.equal(modeleFiche({ ...groupe(), refId: 'inconnu' }), null);
  });
});

describe('Fable 1 : le nom d’un article ouvert à froid sur une facture', () => {
  test('lireNomArticle lit le nom par l’identifiant (colonnes nommées, tri), rend null sans nom ou en cas d’erreur', async () => {
    let demande = null;
    const client = { lire: async (vue, o) => { demande = { vue, o }; return { lignes: [{ id: 'r1', nom: '  Ciment gris  ' }] }; } };
    assert.equal(await lireNomArticle('r1', client), 'Ciment gris');
    assert.equal(demande.vue, 'articles_reference');
    assert.deepEqual(demande.o.colonnes, ['id', 'nom']);
    assert.deepEqual(demande.o.filtres, [['id', 'eq', 'r1']]);
    assert.ok(demande.o.tri.length > 0);
    assert.equal(await lireNomArticle('r1', { lire: async () => ({ lignes: [] }) }), null);
    assert.equal(await lireNomArticle('r1', { lire: async () => { throw new Error('panne'); } }), null);
    assert.equal(await lireNomArticle('', client), null);
  });
});

describe('verrous de code (suite)', () => {
  test('Fable 8 : les colonnes lues par la fiche sont toutes des colonnes de la vue lue par Prix et hausses (COLONNES_PRIX_LIGNES)', () => {
    for (const c of COLONNES_LIGNES_FICHE) assert.ok(COLONNES_PRIX_LIGNES.includes(c), `colonne inconnue de la vue : ${c}`);
  });
  test('Fable 6 : le crochet de test ne coupe que la décision du clic (ongletArticle:false), `poste` reste donné ; il est réservé aux émulateurs', () => {
    const ecrans = sansComm(lire('js/modules/achatsarticles/ecrans.js'));
    assert.match(ecrans, /MODE_EMULATEURS && window\.__articlesAncienne === true/);
    assert.match(ecrans, /const poste = ctx\?\.poste \?\? null/);
    assert.match(ecrans, /ongletArticle/);
  });
  test('Fable 7 : la fiche montre le coût de la hausse par date, l’ⓘ de son calcul (le même que la fiche du fournisseur) et « Voir dans Prix et hausses » ; la fenêtre « Groupe » garde son calcul', () => {
    const f = sansComm(lire('js/modules/achatsarticles/fiche-article.js'));
    for (const m of [/coutGroupe\(/, /infoCout\(/, /lireDetailCout\(/, /\[ANNEE_COUT_DEFAUT, ANNEE_COUT\]/, /Voir dans Prix et hausses/]) assert.match(f, m);
    assert.match(sansComm(lire('js/modules/achatsarticles/ecran-association.js')), /surcout-groupe\.js/);
  });

  test('SIMPLIF-FICHE lot 1 : ni « Résumé et détails », ni phrase de conclusion, ni « Premier → dernier prix » ; Repères, Notes tout en bas, tri A, B, C', () => {
    const f = sansComm(lire('js/modules/achatsarticles/fiche-article.js'));
    for (const m of [/Résumé et détails/, /fa-conclusion/, /conclusion\(\)/, /lignePremierDernier/, /Premier → dernier/, /bloc-resume-lu/]) assert.doesNotMatch(f, m);
    for (const m of [/bloc-reperes/, /'Repères'/, /valeurCoutHausse\(annee\)/]) assert.match(f, m);
    // Notes tout en bas : la fiche les pose après le détail des achats et les Repères.
    assert.match(f, /fiche\.element\.append\(blocAchats\(\), blocReperes\(\), notesBloc\.element\)/);
    // Les deux autres endroits de la ligne « Premier → dernier prix » (fenêtre « Groupe », tableau commun) : supprimée aussi.
    assert.doesNotMatch(sansComm(lire('js/modules/achatsarticles/ecran-association.js')), /lignePremierDernier|zonePremierDernier/);
    assert.doesNotMatch(sansComm(lire('js/modules/achatsarticles/tableau-groupe.js')), /lignePremierDernier|Premier → dernier/);
    // « Le moins cher » reste l'étiquette verte du tableau ; le tri est celui des lettres.
    assert.match(sansComm(lire('js/modules/achatsarticles/tableau-groupe.js')), /badgeMoinsCher/);
    assert.match(sansComm(lire('js/modules/achatsarticles/tableau-groupe.js')), /ordreComparaison = \(membres\) => \[\.\.\.membres\]\.sort\(\(a, b\) => a\.rang - b\.rang\)/);
  });

  test('SIMPLIF-FICHE : ordreComparaison classe A, B, C (le moins cher n’est plus mis en tête)', async () => {
    const { ordreComparaison } = await import('../js/modules/achatsarticles/tableau-groupe.js');
    const m = [{ lettre: 'C', rang: 2, prix: 90, moinsCher: true }, { lettre: 'A', rang: 0, prix: 110, moinsCher: false }, { lettre: 'B', rang: 1, prix: null, moinsCher: false }];
    assert.deepEqual(ordreComparaison(m).map((r) => r.lettre), ['A', 'B', 'C']);
  });
});

describe('verrous de code', () => {
  const FICHIERS = ['js/modules/achatsarticles/fiche-article.js', 'js/modules/achatsarticles/fiche-article-logique.js', 'js/modules/achatscommun/onglet-article-liens.js', 'js/modules/achatscommun/etat-articles-donnees.js', 'js/modules/achatscommun/pastille-etat.js'];
  test('un module Achats n’en importe pas un autre : le code partagé est dans achatscommun', () => {
    for (const f of FICHIERS) {
      const t = sansComm(lire(f));
      for (const m of t.matchAll(/from '\.\.\/(achats[a-z]+)\//g)) assert.ok(['achatscommun', 'achatsarticles'].includes(m[1]), `${f} importe ${m[1]}`);
    }
    const facturesEcrans = sansComm(lire('js/modules/achatsfactures/ecrans.js'));
    assert.match(facturesEcrans, /achatscommun\/onglet-article-liens\.js/);
    assert.doesNotMatch(facturesEcrans, /achatsarticles\//);
  });
  test('aucune écriture dans la fiche : seulement des lectures (donnees.js), aucune porte, aucun appel direct à la base', () => {
    for (const f of ['js/modules/achatsarticles/fiche-article.js', 'js/modules/achatsarticles/fiche-article-logique.js']) {
      // 062 et A14 : les SEULES écritures de la fiche sont la ligne « Nom court » (modifierNomCourtArticle) et, sur l'article seul, l'oubli d'un refus (oublierRefus) ;
      // C3-2a : + les crayons du nom (renommerReference) et de l'unité de référence (changerUniteReference) ; les notes s'écrivent dans notes-article.js. Aucune autre action n'est importée.
      // C3-2b : + le crayon du contenu (validerRapprochement : mise à jour sur place du lien).
      const t = sansComm(lire(f)).replace("import { changerUniteReference, modifierNomCourtArticle, oublierRefus, renommerReference, validerRapprochement } from './actions.js';", '');
      assert.doesNotMatch(t, /\.ecrire\(|\/action\/|fetch\(|appelerPorte|\.rpc\(|from '\.\/actions\.js'/, f);
    }
  });
  test('aucun prénom ni couleur écrite en dur dans les nouveaux fichiers', () => {
    for (const f of [...FICHIERS, 'css/achatsarticles.css']) {
      const t = sansComm(lire(f));
      assert.doesNotMatch(t, /\b(Jérôme|Jerome|Charles|Ingrid|Sandrine|Lucie)\b/, f);
    }
    const css = sansComm(lire('css/achatsarticles.css'));
    const nouveau = css.slice(css.indexOf('.fa-haut'));
    assert.doesNotMatch(nouveau, /#[0-9a-fA-F]{3,8}\b|rgb\(/, 'couleurs : seulement des variables de thème');
  });
  test('la fiche ne touche ni la version ni la migration ; la fenêtre « Groupe » reste ouverte par ouvrirAssociation', () => {
    const ecran = sansComm(lire('js/modules/achatsarticles/ecran.js'));
    assert.match(ecran, /ouvrirAssociation/);
    assert.match(sansComm(lire('js/modules/achatsarticles/fiche-article.js')), /adresseModifierGroupe/);
  });
});

describe('A14 l’article du fournisseur : chiffres dans son unité, et onglet de l’article seul', () => {
  const l = (date_prix, quantite, montant_ht, unite = 'sac') => ({ article_fournisseur_id: 'a', date_prix, quantite, montant_ht, unite, unite_reference: 'kg', prix_unite_reference: 3 });
  const article = { id: 'a', unite: 'sac', lettre: 'B', rang: 1, fournisseur: 'F' };
  const fenetre = { du: '2026-01-01', au: '2026-12-31' };
  test('1 prix net sans coefficient : moyen, plus bas, dernier, acheté ; hors période et montants nuls écartés', () => {
    const m = modeleLu({ article, fenetre, lignes: [l('2025-06-01', 1, 50), l('2026-02-01', 2, 200), l('2026-03-01', 3, 330), l('2026-04-01', 1, 0), l('2026-05-01', -1, -100)] });
    assert.deepEqual([m.prixMoyen, m.plusBas, m.dernier, m.achete], [106, 100, { prix: 110, date: '2026-03-01' }, { montant: 530, quantite: 5 }]);
    assert.equal(m.series.length, 1);
    assert.deepEqual([m.series[0].lettre, m.series[0].rang, m.series[0].unite], ['B', 1, 'sac']);
  });
  test('5 aucun achat sur la période : tout est vide', () => {
    const m = modeleLu({ article, fenetre, lignes: [] });
    assert.deepEqual([m.prixMoyen, m.plusBas, m.dernier, m.achete], [null, null, null, null]);
  });
  test('1 une seule unité sur les factures : c’est elle pour la quantité et la courbe', () => {
    const m = modeleLu({ article, fenetre, lignes: [l('2026-02-01', 2, 200, 'palette')] });
    assert.deepEqual([m.unite, m.series[0].unite], ['palette', 'palette']);
  });
  test('1 unités différentes : aucun prix, aucune quantité, aucune courbe', () => {
    const m = modeleLu({ article, fenetre, lignes: [l('2026-02-01', 2, 200), l('2026-03-01', 3, 330, 'palette')] });
    assert.deepEqual([m.unitesMelangees, m.prixMoyen, m.plusBas, m.dernier, m.achete, m.series], [true, null, null, null, { montant: 530, quantite: null }, []]);
  });
  test('9 le poste de l’article seul et son adresse de facture', () => {
    assert.deepEqual(posteDeArticleSeul('a 1', '  Pointe  '), { cle: cleDeChose('article-seul', 'a 1'), type: 'article-seul', titre: 'Pointe', adresse: 'achatsarticles/seul/a%201' });
    assert.equal(posteDeArticleSeul('a9', '', { facture: 'f1' }).adresse, 'achatsfactures/article-seul/a9/f1');
    assert.equal(posteDeArticleSeul('', 'x'), null);
    assert.equal(posteDeChose('achatsfactures/article-seul/a9/f1', (r) => `#/${r}`)?.cle, cleDeChose('article-seul', 'a9'));
  });
});
