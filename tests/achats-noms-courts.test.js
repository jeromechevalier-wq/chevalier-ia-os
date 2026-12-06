// 062 (06/12/2026) : le dictionnaire des noms courts et sa règle d'affichage unique (NC-7, NC-8, NC-10, NC-11 : la partie « logique », sans écran).
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import * as nc from '../js/modules/achatscommun/noms-courts.js';

const F1 = 'f1', F2 = 'f2', F3 = 'f3';
const dico = nc.construireDictionnaire({
  fournisseurs: [
    { id: F1, siren: '123456789', nom: 'Matériaux Provence Sud et Fils', nom_court: ' Matériaux Sud ' },
    { id: F2, siren: '987654321', nom: 'Fer et Fils', nom_court: 'Fer' },
    { id: F3, siren: '555555555', nom: 'Fer et Fils', nom_court: 'Fer 2' }, // même vrai nom que F2
    { id: 'f4', siren: '111111111', nom: 'Sans court', nom_court: null },
  ],
  articles: [{ id: 'a1', nom_court: 'Planche 27' }, { id: 'a2', nom_court: '' }],
  agences: [{ id: 'ag1', fournisseur_id: F1 }, { id: 'ag2', fournisseur_id: 'f4' }],
});

describe('NC-7 règle d’affichage : nom court sinon vrai nom, vrai nom en infobulle', () => {
  test('par identifiant', () => {
    assert.equal(nc.nomFournisseurAffiche({ id: F1, nom: 'Matériaux Provence Sud et Fils' }, dico), 'Matériaux Sud');
    assert.equal(nc.nomFournisseurAffiche({ id: 'f4', nom: 'Sans court' }, dico), 'Sans court');
    assert.equal(nc.nomFournisseurAffiche({ id: 'inconnu', nom: 'Autre' }, dico), 'Autre');
    assert.equal(nc.nomFournisseurAffiche({ id: F1, nom: 'Vrai' }, nc.dictionnaireVide()), 'Vrai');
  });
  test('par SIREN (factures : 9 premiers chiffres du SIRET de l’agence) et par agence (lignes de prix)', () => {
    assert.equal(nc.nomFournisseurParSiren('12345678900012', dico, 'Lu sur la facture'), 'Matériaux Sud');
    assert.equal(nc.nomFournisseurParSiren('999999999', dico, 'Lu sur la facture'), 'Lu sur la facture');
    assert.equal(nc.nomFournisseurParSiren(null, dico, 'Lu'), 'Lu');
    assert.equal(nc.nomFournisseurParAgence('ag1', dico, 'Texte'), 'Matériaux Sud');
    assert.equal(nc.nomFournisseurParAgence('ag2', dico, 'Sans court'), 'Sans court'); // l'agence d'un fournisseur sans nom court
    assert.equal(nc.nomFournisseurParAgence('inconnue', dico, 'Texte'), 'Texte');
  });
  test('dernier recours par le nom : exact et unique ; deux fournisseurs de même nom = vrai nom gardé', () => {
    assert.equal(nc.nomFournisseurParNom('  matériaux provence SUD et fils ', dico), 'Matériaux Sud');
    assert.equal(nc.nomFournisseurParNom('Fer et Fils', dico), 'Fer et Fils');
    assert.equal(nc.nomFournisseurParNom('Autre nom', dico), 'Autre nom');
    assert.equal(nc.nomFournisseurParNom('', dico), '');
  });
  test('article fournisseur : par identifiant seulement ; nom court vide ignoré', () => {
    assert.equal(nc.designationAffichee({ id: 'a1', designation: 'Planche sapin 27 mm raboutée 2,50 m' }, dico), 'Planche 27');
    assert.equal(nc.designationAffichee({ id: 'a2', designation: 'Vraie' }, dico), 'Vraie');
    assert.equal(nc.designationAffichee({ id: null, designation: 'Vraie' }, dico), 'Vraie');
  });
  test('libelleAvecSurvol : l’infobulle ne répète jamais le texte', () => {
    assert.deepEqual(nc.libelleAvecSurvol('Court', 'Vrai nom long'), { texte: 'Court', titre: 'Vrai nom long' });
    assert.deepEqual(nc.libelleAvecSurvol(null, 'Vrai'), { texte: 'Vrai', titre: '' });
    assert.deepEqual(nc.libelleAvecSurvol('  ', 'Vrai'), { texte: 'Vrai', titre: '' });
    assert.deepEqual(nc.libelleAvecSurvol('Vrai', 'Vrai'), { texte: 'Vrai', titre: '' });
  });
  test('le nom court n’est jamais coupé par ce fichier (la coupe « … » est celle de l’écran)', () => {
    const long = 'x'.repeat(14);
    assert.equal(nc.nomFournisseurAffiche({ id: 'z', nom: 'n' }, nc.construireDictionnaire({ fournisseurs: [{ id: 'z', nom: 'n', nom_court: long }] })), long);
  });
});

describe('NC-8 recherche : le vrai nom ET le nom court', () => {
  test('texteRecherche', () => {
    assert.equal(nc.texteRecherche('Matériaux Provence', 'Mat Sud'), 'Matériaux Provence Mat Sud');
    assert.equal(nc.texteRecherche('Matériaux Provence', null), 'Matériaux Provence');
    assert.equal(nc.texteRecherche('', ''), '');
  });
});

describe('NC-11 deux noms courts identiques ne fusionnent jamais ; doublon = avertissement', () => {
  test('les deux fournisseurs gardent chacun leur identifiant et leur vrai nom', () => {
    const d = nc.construireDictionnaire({ fournisseurs: [{ id: 'a', nom: 'Alpha SARL', nom_court: 'Mat' }, { id: 'b', nom: 'Beta SARL', nom_court: 'Mat' }] });
    assert.equal(nc.nomFournisseurAffiche({ id: 'a', nom: 'Alpha SARL' }, d), nc.nomFournisseurAffiche({ id: 'b', nom: 'Beta SARL' }, d));
    assert.notEqual(nc.libelleAvecSurvol('Mat', 'Alpha SARL').titre, nc.libelleAvecSurvol('Mat', 'Beta SARL').titre);
    assert.equal(nc.nomCourtFournisseurPris('mat', 'a', d), true);
    assert.equal(nc.nomCourtFournisseurPris('Mat', 'a', nc.construireDictionnaire({ fournisseurs: [{ id: 'a', nom: 'A', nom_court: 'Mat' }] })), false);
    assert.equal(nc.nomCourtFournisseurPris('', 'a', d), false);
  });
  test('doublon d’article : dans le MÊME fournisseur seulement', () => {
    const d = nc.construireDictionnaire({ articles: [{ id: 'x1', nom_court: 'Planche' }, { id: 'x2', nom_court: 'Planche' }] });
    const fo = (id) => ({ x1: 'F1', x2: 'F2' }[id]);
    assert.equal(nc.nomCourtArticlePris('Planche', 'x3', 'F1', d, fo), true);
    assert.equal(nc.nomCourtArticlePris('Planche', 'x3', 'F9', d, fo), false);
  });
});

describe('saisie et compteur', () => {
  test('espaces rangés, vide = null, compteur « N / limite »', () => {
    assert.equal(nc.normaliserSaisieNomCourt('  Mat.   Sud '), 'Mat. Sud');
    assert.equal(nc.normaliserSaisieNomCourt('   '), null);
    assert.equal(nc.normaliserSaisieNomCourt(null), null);
    assert.equal(nc.normaliserSaisieNomCourt('\u00a0Mat.\u00a0\u00a0Sud\u00a0'), 'Mat. Sud'); // espace insécable = espace
    assert.equal(nc.normaliserSaisieNomCourt('\u00a0\u00a0'), null);
    assert.equal(nc.compteurNomCourt('Mat. Sud', nc.LIMITE_NOM_COURT_FOURNISSEUR), '8 / 14');
    assert.equal(nc.compteurNomCourt('', nc.LIMITE_NOM_COURT_ARTICLE), '0 / 24');
    assert.equal(nc.LIMITE_NOM_COURT_FOURNISSEUR, 14);
    assert.equal(nc.LIMITE_NOM_COURT_ARTICLE, 24);
  });
});

describe('NC-10 la lecture est tolérante : dictionnaire vide, jamais d’exception, grisé seulement sur 400/403/404 et Supabase', () => {
  const client = (reponses, { supabase = false } = {}) => ({
    estSupabase: () => supabase,
    lire: async (table, opts) => {
      const r = reponses[table];
      if (r instanceof Error) throw r;
      assert.deepEqual(opts.filtres?.[0] ?? null, table === 'etablissements_fournisseur' ? null : ['nom_court', 'neq', ''], table);
      return r;
    },
  });
  const erreur = (statut) => Object.assign(new Error('x'), { statut });

  test('lecture normale : fournisseurs et articles (deux lectures seulement)', async () => {
    const d = await nc.lireNomsCourts(client({
      fournisseurs: { lignes: [{ id: F1, siren: '123456789', nom: 'Vrai', nom_court: 'Court' }], tronque: false },
      articles_fournisseur: { lignes: [{ id: 'a1', fournisseur_id: F1, nom_court: 'Art' }], tronque: false },
      etablissements_fournisseur: { lignes: [{ id: 'ag1', fournisseur_id: F1 }], tronque: false },
    }));
    assert.equal(d.fournisseurs.get(F1), 'Court');
    assert.equal(d.articles.get('a1'), 'Art');
    assert.equal(d.articleFournisseur.get('a1'), F1); // le fournisseur d'un article hors du groupe (avertissement de doublon)
    assert.equal(d.parSiren.get('123456789'), 'Court'); // pas de lecture des agences : le SIREN fait le lien
    assert.equal(d.definitif, false);
  });
  test('colonne inconnue (400) : vide et définitif ; réseau coupé : vide et PAS définitif', async () => {
    const a = await nc.lireNomsCourts(client({ fournisseurs: erreur(400), articles_fournisseur: erreur(400) }));
    assert.equal(a.fournisseurs.size + a.articles.size, 0);
    assert.equal(a.definitif, true);
    for (const statut of [401, 408, 429, 500, null]) {
      const b = await nc.lireNomsCourts(client({ fournisseurs: erreur(statut), articles_fournisseur: erreur(statut) }));
      assert.equal(b.definitif, false, String(statut));
    }
    for (const statut of [403, 404]) assert.equal((await nc.lireNomsCourts(client({ fournisseurs: erreur(statut), articles_fournisseur: erreur(statut) }))).definitif, true, String(statut));
  });
  test('deux lectures séparées : articles en échec, les noms courts des fournisseurs restent', async () => {
    const d = await nc.lireNomsCourts(client({
      fournisseurs: { lignes: [{ id: F1, siren: '123456789', nom: 'Vrai', nom_court: 'Court' }], tronque: false },
      articles_fournisseur: erreur(500),
      etablissements_fournisseur: { lignes: [], tronque: false },
    }));
    assert.equal(d.fournisseurs.get(F1), 'Court');
    assert.equal(d.articles.size, 0);
  });
  test('lecture coupée par le plafond : vide pour cette table, jamais un dictionnaire partiel', async () => {
    const d = await nc.lireNomsCourts(client({
      fournisseurs: { lignes: [{ id: F1, siren: '123456789', nom: 'Vrai', nom_court: 'Court' }], tronque: true },
      articles_fournisseur: { lignes: [{ id: 'a1', nom_court: 'Art' }], tronque: false },
    }));
    assert.equal(d.fournisseurs.size, 0);
    assert.equal(d.articles.get('a1'), 'Art');
  });
  test('base Supabase : aucune lecture, vide, définitif (grisé « Pas disponible sur cette base »)', async () => {
    const d = await nc.lireNomsCourts(client({}, { supabase: true }));
    assert.deepEqual([d.fournisseurs.size, d.definitif, d.supabase], [0, true, true]);
    assert.equal((await nc.lireNomsCourts(null)).fournisseurs.size, 0);
  });
  test('cache par base ; invalidation après une écriture ; les écrans abonnés se redessinent ; attente plafonnée', async () => {
    let lectures = 0;
    const c = { estSupabase: () => false, lire: async (table) => { lectures += table === 'fournisseurs' ? 1 : 0; return { lignes: [], tronque: false }; } };
    await nc.dictionnaireDe(c); await nc.dictionnaireDe(c);
    assert.equal(lectures, 1, 'lu une seule fois');
    let redessins = 0;
    const fin = nc.surNomsCourtsChanges(() => { redessins += 1; });
    nc.invaliderNomsCourts(c);
    assert.equal(redessins, 1);
    await nc.dictionnaireDe(c);
    assert.equal(lectures, 2, 'relu après l’invalidation');
    fin(); nc.invaliderNomsCourts(c);
    assert.equal(redessins, 1, 'désabonné');
    const lent = { estSupabase: () => false, lire: () => new Promise(() => {}) };
    const t0 = Date.now();
    const d = await nc.attendreNomsCourts(lent, 40);
    assert.ok(Date.now() - t0 < 1000);
    assert.equal(d.fournisseurs.size, 0, 'après le délai : vrais noms');
  });
});

describe('NC-4 fiche fournisseur : seul le nom court change ; vider envoie null', async () => {
  const { champsFournisseurModifies, verifierFournisseurFiche, fournisseursDuVolet } = await import('../js/modules/achatscommun/fiche-fournisseur-logique.js');
  const origine = { id: 'f1', nom: 'Matériaux Provence', emailSaisi: null, nomCourt: null };
  test('l’appel est { nom_court } et rien d’autre ; rien de changé = rien d’envoyé ; vider = null', () => {
    assert.deepEqual(champsFournisseurModifies(origine, { nom: 'Matériaux Provence', email: '', nom_court: ' Mat.  Sud ' }), { nom_court: 'Mat. Sud' });
    assert.deepEqual(champsFournisseurModifies({ ...origine, nomCourt: 'Mat. Sud' }, { nom: 'Matériaux Provence', email: '', nom_court: '' }), { nom_court: null });
    assert.deepEqual(champsFournisseurModifies({ ...origine, nomCourt: 'Mat. Sud' }, { nom: 'Matériaux Provence', email: '', nom_court: 'Mat. Sud' }), {});
    assert.deepEqual(champsFournisseurModifies(origine, { nom: 'Matériaux Provence' }), {}, 'champ grisé : absent de la saisie, jamais envoyé');
  });
  test('14 caractères passent, 15 sont refusés avec une phrase française', () => {
    assert.equal(verifierFournisseurFiche({ nom: 'N', email: '', nom_court: 'é'.repeat(14) }), null);
    assert.match(verifierFournisseurFiche({ nom: 'N', email: '', nom_court: 'é'.repeat(15) }), /14 caractères/);
  });
  test('NC-10 le champ est grisé avec sa raison seulement si la colonne manque (définitif) ou base Supabase', () => {
    const base = { fournisseurs: [{ id: 'f1', nom: 'N', siren: '123456789' }] };
    const pose = (nomsCourts) => fournisseursDuVolet({ ...base, nomsCourts })[0];
    assert.equal(pose({ ...nc.dictionnaireVide(), fournisseursAbsent: true, definitif: true }).nomCourtRaison, nc.RAISON_NOM_COURT_ABSENT);
    assert.equal(pose({ ...nc.dictionnaireVide(), supabase: true, definitif: true }).nomCourtRaison, nc.RAISON_NOM_COURT_SUPABASE);
    assert.equal(pose(nc.dictionnaireVide()).nomCourtRaison, null, 'panne passagère : rien de grisé');
    assert.equal(pose(null).nomCourtRaison, null);
    assert.equal(pose(nc.construireDictionnaire({ fournisseurs: [{ id: 'f1', nom: 'N', nom_court: 'C' }] })).nomCourt, 'C');
    assert.equal(pose(null).nom, 'N', 'le vrai nom reste celui de l’en-tête');
  });
});
test('062 : l\'espace insécable est remplacée AVANT btrim dans la migration (rangement et contrainte)', async () => {
  const { readFileSync } = await import('node:fs');
  const sql = readFileSync(new URL('../outils/base/migrations/062_nom_court.sql', import.meta.url), 'utf8');
  assert.equal((sql.match(/replace\(coalesce\(p_champs ->> 'nom_court', ''\), chr\(160\), ' '\)/g) ?? []).length, 2);
  assert.equal((sql.match(/position\(chr\(160\) in nom_court\) = 0/g) ?? []).length, 2);
});
