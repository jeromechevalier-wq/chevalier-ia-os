// MCP1-C (19/12/2026) : lister_articles_achat « pilotable » (tri, compter, champs, erreurs qui disent quoi corriger, adresse de l'écran) avec le module commun parametres-liste.js.
// Critères C1 à C13 du brief MCP1. Faux `pg` en mémoire (tests/_achats-essai.js), articles INVENTÉS (tests/_achats-articles-essai.js) : aucune donnée réelle, aucun prénom.
// Période et montant : « non applicable » (le dernier prix n'est lu que pour la page rendue) : prouvé en C5.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { OUTILS_ACHATS, lister_articles_achat } from '../functions/src/mcp/outils/achats.js';
import { annotationsDe } from '../functions/src/mcp/outils/index.js';
import { PARAMETRES_ARTICLES, TRIS_ARTICLES_OUTIL, TRIS_ECRAN_NON_TENUS, SENS_NATUREL_ARTICLES, CHAMPS_ARTICLES, RAISONS_DES_CHAMPS, ADRESSE_ECRAN_ARTICLES, ETAT_ADRESSE_ARTICLES, garderChampsArticle } from '../functions/src/mcp/outils/liste-articles.js';
import { ErreurParametre } from '../functions/src/mcp/outils/parametres-liste.js';
import { MESSAGE_ACCES_REFUSE } from '../functions/src/base/assistant-achats.js';
import { RAISONS_ARTICLES, PAGES_MAX_TABLE, TAILLE_PAGE_LECTURE, SANS_FOURNISSEUR_ECRAN } from '../functions/src/base/assistant-articles.js';
import { CRITERES_TRI_ARTICLES, SANS_FOURNISSEUR, construireListe, trierArticles } from '../js/modules/achatsarticles/logique.js';
import { service, EMAIL, INTRUS } from './_achats-essai.js';
import { base, jeu, FA, FB, R1, A1, A2, A3, A4, A5, id } from './_achats-articles-essai.js';

const lister = (e, args = {}) => e.s.listerArticlesAchat({ email: EMAIL, ...args });
const ids = (r) => r.articles.map((a) => a.articleFournisseurId);
const SANS_ADRESSE = (r) => { const { adresse_ecran: _a, adresse_ecran_etat: _b, ...reste } = r; return reste; };
const propre = (v) => JSON.parse(JSON.stringify(v));
/** Appel par l'OUTIL (comme le serveur MCP). */
const parOutil = (e, args = {}, email = EMAIL) => lister_articles_achat.executer({ email, args, achats: () => e.s });
const AVANT = JSON.parse(readFileSync(new URL('./fixtures/mcp-liste-articles-avant.json', import.meta.url), 'utf8'));

describe('MCP1-C · lister_articles_achat pilotable', () => {
  test('C1 schéma : les neuf réglages d’avant d’abord, puis tri, sens, compter, champs ; ni période ni montant ; schéma strict', () => {
    assert.deepEqual(Object.keys(lister_articles_achat.schema), ['etat', 'nature', 'poids', 'texte', 'fournisseur', 'articleInterneId', 'avecRefus', 'limite', 'page', 'tri', 'sens', 'compter', 'champs']);
    const schema = z.strictObject(lister_articles_achat.schema);
    assert.equal(schema.safeParse({}).success, true);
    assert.equal(schema.safeParse({ etat: 'valide', tri: 'achete', sens: 'desc', champs: ['designation'], limite: 20 }).success, true);
    assert.equal(schema.safeParse({ compter: true, etat: 'suggere' }).success, true);
    for (const intrus of ['date_du', 'date_au', 'montant_min', 'montant_max', 'sans_chantier', 'anomalie', 'controles']) assert.equal(schema.safeParse({ [intrus]: '2026-01-01' }).success, false, intrus);
    assert.equal(schema.safeParse({ limite: 101 }).success, false, 'le plafond d’avant : 100');
    assert.deepEqual(PARAMETRES_ARTICLES.cles, ['limite', 'page', 'tri', 'sens', 'compter', 'champs', 'etat', 'nature', 'poids', 'texte', 'fournisseur', 'articleInterneId', 'avecRefus']);
  });

  test('C2 erreurs qui disent quoi corriger : réglage, valeur reçue, valeurs possibles, exemple ; aucune lecture de la base', async () => {
    const demandes = [
      [{ tri: 'prix' }, /« tri »/, /« prix »/, /designation, fournisseur, achete, poids, etat/],
      [{ tri: 'surcout' }, /« tri »/, /« surcout » est un tri de l'écran que l'assistant ne tient pas/, /lire les lignes d'achat de chaque article/],
      [{ tri: 'lignes' }, /« tri »/, /« lignes » est un tri de l'écran/, /Tris possibles : designation/],
      [{ tri: 'Designation' }, /« tri »/, /« Designation »/, /designation/],
      [{ sens: 'desc' }, /« sens »/, /il faut aussi « tri »/, /designation/],
      [{ tri: 'etat', sens: 'descendant' }, /« sens »/, /« descendant »/, /asc, desc/],
      [{ compter: true, page: 2 }, /« compter »/, /« page »/, /Exemple/],
      [{ compter: true, limite: 10 }, /« compter »/, /« limite »/, /Exemple/],
      [{ compter: true, champs: ['designation'] }, /« compter »/, /« champs »/, /Exemple/],
      [{ compter: 'oui' }, /« compter »/, /« oui »/, /true, false/],
      [{ champs: ['designation', 'prix_ramene'] }, /« champs »/, /« prix_ramene »/, /designation, nomCourt/],
      [{ champs: [] }, /« champs »/, /\[\]/, /designation/],
      [{ champs: 'designation' }, /« champs »/, /« designation »/, /designation/],
      [{ date_du: '2026-11-01' }, /« date_du »/, /« 2026-11-01 »/, /Valeurs possibles : limite, page, tri/],
      [{ montant_min: 100 }, /« montant_min »/, /100/, /Exemple/],
      [{ reglage_inconnu: 1 }, /« reglage_inconnu »/, /1/, /Exemple/],
    ];
    for (const [args, ...motifs] of demandes) {
      const e = service({ base: base() });
      await assert.rejects(lister(e, args), (err) => err instanceof ErreurParametre && motifs.every((m) => m.test(err.message)) && /Exemple : \{/.test(err.message), JSON.stringify(args));
      assert.equal(e.ouvertures.n, 0, `${JSON.stringify(args)} : aucune ouverture de la base`);
      assert.equal(e.base.journal.length, 0, `${JSON.stringify(args)} : aucune requête`);
    }
    // le compte est contrôlé AVANT les réglages : un compte refusé reçoit « accès refusé », jamais le détail des réglages
    for (const args of [{ tri: 'prix' }, { tri: 'inconnu' }, { date_du: '2026-01-01' }]) {
      await assert.rejects(service({ base: base() }).s.listerArticlesAchat({ email: INTRUS, ...args }), (x) => x.message === MESSAGE_ACCES_REFUSE && x.code === 'acces_refuse', JSON.stringify(args));
    }
    // une clé de 300 caractères n'est jamais recopiée en entier ; une valeur immense non plus
    const e = service({ base: base() });
    await assert.rejects(lister(e, { ['x'.repeat(300)]: 'y' }), (err) => err.message.length < 400);
    await assert.rejects(lister(e, { tri: 'z'.repeat(5000) }), (err) => err.message.length < 400);
    // les erreurs d'avant gardent leur message
    await assert.rejects(lister(service({ base: base() }), { etat: 'refuse' }), { message: 'État inconnu : a_rapprocher, suggere ou valide.' });
    await assert.rejects(lister(service({ base: base() }), { nature: 'x' }), { message: 'Nature inconnue : article, frais, charge ou toutes.' });
  });

  test('C3 non-régression : sans nouveau réglage, la réponse d’avant (calculée avec le code de origin/main), plus adresse_ecran ; ordre d’avant figé', async () => {
    for (const [nom, cas] of Object.entries(AVANT)) {
      const e = service({ base: base(cas.base === 'sans poids' ? { sans: ['v_td_articles_poids'] } : {}) });
      const r = propre(await lister(e, cas.args));
      assert.deepEqual(SANS_ADRESSE(r), cas.reponse, nom);
      assert.equal(r.adresse_ecran, ADRESSE_ECRAN_ARTICLES, nom);
      assert.equal(r.adresse_ecran_etat, ETAT_ADRESSE_ARTICLES, nom);
    }
    // l'ordre implicite d'avant : la dépense de la période d'abord, puis la désignation ; sans le poids : la désignation
    const e = service({ base: base() });
    assert.deepEqual(ids(await lister(e, { nature: 'toutes' })), [A2, A1, A5, A4, A3]);
    const sansPoids = service({ base: base({ sans: ['v_td_articles_poids'] }) });
    assert.deepEqual(ids(await lister(sansPoids, { nature: 'toutes' })), [A5, A4, A1, A2, A3]);
    // seul écart de texte avec l'avant (cas dégénéré, dit dans la PR) : la page hors limites est dite, la liste reste vide
    const hors = await lister(e, { page: 99 });
    assert.deepEqual([hors.articles.length, hors.total, hors.incomplet], [0, 4, false]);
    assert.match(hors.message, /^4 article\(s\) de fournisseurs pour ces filtres ; page 99 : 0 article\(s\)\. Page hors limites : il y a 1 page \(50 par page\)\./);
    // passer `tri: designation` n'est pas « sans réglage » : l'ordre implicite reste celui d'avant tant qu'on ne demande rien
    assert.deepEqual(ids(await lister(e, { nature: 'toutes', champs: ['designation'] })), [A2, A1, A5, A4, A3], 'champs seul ne change pas l’ordre');
    // par l'outil : mêmes réponses qu'avec le service
    assert.deepEqual(propre(await parOutil(e, { etat: 'valide' })), propre(await lister(e, { etat: 'valide' })));
  });

  test('C4 tri : cinq tris, deux sens, comme l’écran (trierArticles), stable ; le sens d’avant est celui de l’écran', async () => {
    const d = jeu();
    const e = service({ base: base({ donnees: d }) });
    const attendu = {
      designation: { asc: [A5, A4, A2, A1, A3], desc: [A3, A1, A2, A4, A5] },
      fournisseur: { asc: [A5, A1, A3, A4, A2], desc: [A4, A2, A5, A1, A3] },
      achete: { desc: [A2, A1, A5, A4, A3], asc: [A5, A4, A3, A1, A2] },
      poids: { asc: [A2, A1, A5, A3, A4], desc: [A5, A3, A4, A1, A2] },
      etat: { asc: [A1, A5, A3, A4, A2], desc: [A2, A5, A3, A4, A1] },
    };
    // le même rangement par l'écran : les mêmes articles passés à construireListe puis trierArticles
    const poidsDe = new Map(d.v_td_articles_poids.map((p) => [p.article_fournisseur_id, { achete: p.achete_ht_12_mois, nbFactures: p.nb_factures_12_mois, classe: p.poids }]));
    const articles = d.articles_fournisseur.map((a) => ({ ...a, fournisseurs: d.fournisseurs.find((f) => f.id === a.fournisseur_id) }));
    const ecran = construireListe(articles, d.rapprochements_articles, d.articles_reference, new Map()).map((x) => ({ ...x, poids: poidsDe.get(x.article.id) ?? { achete: 0, nbFactures: 0, classe: 'C' } }));
    for (const critere of TRIS_ARTICLES_OUTIL) {
      for (const sens of ['asc', 'desc']) {
        const r = await lister(e, { nature: 'toutes', tri: critere, sens });
        assert.deepEqual(ids(r), attendu[critere][sens], `${critere} ${sens} (calculé à la main)`);
        assert.deepEqual(ids(r), trierArticles(ecran, { critere, sens }).map((x) => x.article.id), `${critere} ${sens} (même rangement que l'écran)`);
      }
      const sansSens = await lister(e, { nature: 'toutes', tri: critere });
      assert.deepEqual(ids(sansSens), attendu[critere][SENS_NATUREL_ARTICLES[critere]], `${critere} : le sens habituel de la colonne`);
    }
    // les constantes recopiées sont celles de l'écran (C13)
    for (const c of TRIS_ARTICLES_OUTIL) assert.equal(SENS_NATUREL_ARTICLES[c], CRITERES_TRI_ARTICLES.find((x) => x.id === c).sens, c);
    assert.equal(SANS_FOURNISSEUR_ECRAN, SANS_FOURNISSEUR);
    // « surcout » : l'écran ne l'a plus (étape 6, 23/12/2026) ; l'assistant le refuse encore avec sa raison, jusqu'à son étape de la machine à calculer les hausses.
    assert.ok(TRIS_ECRAN_NON_TENUS.includes('surcout'));
    assert.deepEqual([...TRIS_ARTICLES_OUTIL, ...TRIS_ECRAN_NON_TENUS].filter((t) => t !== 'surcout').sort(), CRITERES_TRI_ARTICLES.map((c) => c.id).sort(), 'tris tenus + tris refusés = tous les tris de l’écran');
    // un jeu plus riche : nom court vide ou avec espaces, accents, ex aequo complet, fournisseur absent : même rangement que l'écran
    const r = jeu();
    r.articles_fournisseur.push(
      { id: id(3280), fournisseur_id: FA, reference: null, designation: 'Équerre', unite: 'u', nom_court: '   ' },
      { id: id(3281), fournisseur_id: FA, reference: null, designation: 'Equerre', unite: 'u', nom_court: null },
      { id: id(3282), fournisseur_id: FB, reference: null, designation: 'Vis', unite: 'u', nom_court: '  Boulon  ' },
      { id: id(3283), fournisseur_id: FB, reference: null, designation: 'Vis', unite: 'u', nom_court: '  Boulon  ' },
      { id: id(3284), fournisseur_id: null, reference: null, designation: 'Zinc', unite: 'u', nom_court: '' });
    r.v_td_articles_poids.push({ article_fournisseur_id: id(3282), achete_ht_12_mois: 310, nb_factures_12_mois: 1, poids: 'B' }, { article_fournisseur_id: id(3283), achete_ht_12_mois: 310, nb_factures_12_mois: 1, poids: 'B' });
    const poidsR = new Map(r.v_td_articles_poids.map((p) => [p.article_fournisseur_id, { achete: p.achete_ht_12_mois, nbFactures: p.nb_factures_12_mois, classe: p.poids }]));
    const ecranR = construireListe(r.articles_fournisseur.map((a) => ({ ...a, fournisseurs: r.fournisseurs.find((f) => f.id === a.fournisseur_id) })), r.rapprochements_articles, r.articles_reference, new Map())
      .map((x) => ({ ...x, poids: poidsR.get(x.article.id) ?? { achete: 0, nbFactures: 0, classe: 'C' } }));
    const eR = service({ base: base({ donnees: r }) });
    for (const critere of TRIS_ARTICLES_OUTIL) for (const sens of ['asc', 'desc']) {
      assert.deepEqual(ids(await lister(eR, { nature: 'toutes', tri: critere, sens, limite: 100 })), trierArticles(ecranR, { critere, sens }).map((x) => x.article.id), `jeu riche : ${critere} ${sens}`);
    }
    // un fournisseur inconnu : le texte de l'écran, rangé avec lui ; un article ex aequo garde un ordre stable (identifiant)
    const g = jeu();
    g.articles_fournisseur.push({ id: id(3290), fournisseur_id: null, reference: null, designation: 'Colle', unite: 'u', nom_court: null }, { id: id(3291), fournisseur_id: null, reference: null, designation: 'Colle', unite: 'u', nom_court: null });
    const rg = await lister(service({ base: base({ donnees: g }) }), { nature: 'toutes', tri: 'designation', sens: 'asc' });
    assert.deepEqual(ids(rg).filter((x) => x === id(3290) || x === id(3291)), [id(3290), id(3291)], 'ex aequo : par identifiant');
    // le tri « poids » ou « achete » sans la vue du poids : refus qui le dit, les autres tris marchent
    const sansPoids = service({ base: base({ sans: ['v_td_articles_poids'] }) });
    for (const tri of ['achete', 'poids']) {
      await assert.rejects(lister(sansPoids, { tri }), (err) => err.code === 'poids_indisponible' && new RegExp(`« ${tri} »`).test(err.message) && /designation, fournisseur, etat/.test(err.message), tri);
    }
    assert.deepEqual(ids(await lister(sansPoids, { nature: 'toutes', tri: 'designation' })), attendu.designation.asc);
  });

  test('C5 période et montant : « non applicable », prouvé (aucun réglage, refus qui le dit, description qui le dit)', async () => {
    for (const c of ['date_du', 'date_au', 'montant_min', 'montant_max']) {
      assert.ok(!(c in lister_articles_achat.schema), c);
      assert.ok(!PARAMETRES_ARTICLES.cles.includes(c), c);
      await assert.rejects(lister(service({ base: base() }), { [c]: c.startsWith('date') ? '2026-11-01' : 100 }), (err) => err instanceof ErreurParametre && err.parametre === c);
    }
    assert.match(lister_articles_achat.description, /Pas de période ni de montant/);
  });

  test('C6 compter : le nombre calculé par le serveur, aucune liste, aucune lecture de lignes ; mêmes filtres ; page, limite et champs refusés', async () => {
    const e = service({ base: base() });
    const tout = await lister(e, { compter: true });
    assert.equal(tout.total, 4, 'par défaut : ce qui n’est pas un article et pas encore traité est masqué');
    assert.equal(Object.hasOwn(tout, 'articles'), false);
    assert.match(tout.message, /^4 articles de fournisseurs pour ces filtres\./);
    assert.match(tout.message, /masqué \(nature: toutes pour tout compter\)/);
    assert.equal(tout.incomplet, false);
    assert.equal(tout.adresse_ecran, ADRESSE_ECRAN_ARTICLES);
    assert.ok(!e.base.tablesLues().includes('lignes_facture'), 'compter ne lit pas les lignes d’achat');
    for (const [args, n] of [[{ nature: 'toutes' }, 5], [{ etat: 'valide' }, 1], [{ etat: 'a_rapprocher' }, 2], [{ poids: 'C' }, 2], [{ fournisseur: 'négoce b', nature: 'toutes' }, 2], [{ texte: 'sable' }, 2], [{ avecRefus: true }, 1], [{ articleInterneId: R1 }, 2], [{ etat: 'suggere', texte: 'zzz' }, 0]]) {
      const c = await lister(service({ base: base() }), { ...args, compter: true });
      const l = await lister(service({ base: base() }), { ...args, limite: 100 });
      assert.equal(c.total, n, JSON.stringify(args));
      assert.equal(c.total, l.articles.length, `${JSON.stringify(args)} : le même nombre que la liste`);
    }
    assert.match((await lister(service({ base: base() }), { compter: true, etat: 'suggere', texte: 'zzz' })).message, /^0 article de fournisseurs/);
    // lecture coupée : le total est un minimum et la réponse le dit
    const g = jeu();
    g.articles_fournisseur = Array.from({ length: PAGES_MAX_TABLE * TAILLE_PAGE_LECTURE + 1 }, (_, i) => ({ id: id(100000 + i), fournisseur_id: FA, reference: null, designation: `Article ${i}`, unite: 'u', nom_court: null }));
    const rg = await lister(service({ base: base({ donnees: g }) }), { compter: true });
    assert.deepEqual([rg.incomplet, rg.raisonIncomplet], [true, RAISONS_ARTICLES.trop_long_avance]);
    assert.match(rg.message, /le total est un minimum/);
    assert.equal(rg.raisonIncomplet, RAISONS_ARTICLES.trop_long_avance);
    assert.doesNotMatch(JSON.stringify(rg), /précise un filtre/, 'compter : jamais deux consignes contraires');
    // compter ne lit ni la vue lente du poids, ni les raisons de l'IA, ni les unités, ni la période (sauf le filtre poids, qui lit la vue)
    const leger = service({ base: base() });
    await lister(leger, { compter: true });
    for (const t of ['v_td_articles_poids', 'v_suggestions_ia_raisons', 'v_reglages_achats']) assert.ok(!leger.base.tablesLues().includes(t), t);
    assert.ok(!leger.base.sqls().some((q) => q.includes('liste_unites')), 'pas de liste des unités');
    const avecPoids = service({ base: base() });
    assert.equal((await lister(avecPoids, { compter: true, poids: 'A' })).total, 1);
    assert.ok(avecPoids.base.tablesLues().includes('v_td_articles_poids'), 'le filtre poids lit la vue');
    // compter n'a pas besoin du tri : « achete » sur une base sans poids ne le refuse pas
    assert.equal((await lister(service({ base: base({ sans: ['v_td_articles_poids'] }) }), { compter: true, tri: 'achete' })).total, 4);
    // le poids absent ou en panne n'empêche pas de compter
    assert.equal((await lister(service({ base: base({ sans: ['v_td_articles_poids'] }) }), { compter: true })).total, 4);
  });

  test('C7 champs : seulement les champs choisis (et l’identifiant), la raison d’une valeur absente reste ; sans champs, la lecture des prix est évitée', async () => {
    const e = service({ base: base() });
    const r = await lister(e, { nature: 'toutes', champs: ['designation', 'fournisseur'], limite: 100 });
    for (const a of r.articles) assert.deepEqual(Object.keys(a).sort(), ['articleFournisseurId', 'designation', 'fournisseur']);
    assert.ok(!e.base.tablesLues().includes('lignes_facture'), 'sans le prix demandé, les lignes d’achat ne sont pas lues');
    // une valeur absente garde sa raison à côté
    const p = await lister(service({ base: base({ sans: ['v_td_articles_poids'] }) }), { nature: 'toutes', champs: ['poids', 'depensePeriode'] });
    for (const a of p.articles) {
      assert.deepEqual(Object.keys(a).sort(), ['articleFournisseurId', 'depensePeriode', 'poids', 'raisonDepensePeriode', 'raisonPoids']);
      assert.equal(a.poids, null);
      assert.equal(a.raisonPoids, RAISONS_ARTICLES.poids_absent);
    }
    const prix = await lister(service({ base: base() }), { nature: 'toutes', champs: ['dernierPrix', 'prixRamene', 'contenu'] });
    const m = new Map(prix.articles.map((a) => [a.articleFournisseurId, a]));
    assert.equal(m.get(A1).dernierPrix, 100);
    assert.equal(m.get(A1).prixRamene, 4);
    assert.equal(m.get(A3).dernierPrix, null);
    assert.equal(m.get(A3).raisonDernierPrix, RAISONS_ARTICLES.aucun_achat, 'la raison suit le champ');
    assert.equal(m.get(A3).raisonContenu, RAISONS_ARTICLES.pas_rapproche);
    // dernierPrixLe et nbFacturesPeriode gardent la raison de leur valeur absente
    const le = await lister(service({ base: base() }), { nature: 'toutes', champs: ['dernierPrixLe'] });
    const a3 = le.articles.find((a) => a.articleFournisseurId === A3);
    assert.deepEqual([a3.dernierPrixLe, a3.raisonDernierPrix], [null, RAISONS_ARTICLES.aucun_achat]);
    const nb = await lister(service({ base: base({ sans: ['v_td_articles_poids'] }) }), { nature: 'toutes', champs: ['nbFacturesPeriode'] });
    for (const a of nb.articles) assert.deepEqual([a.nbFacturesPeriode, a.raisonPoids], [null, RAISONS_ARTICLES.poids_absent]);
    // règle générale : demandé seul, un null est toujours accompagné d'un champ « raison… » (sauf les champs dont le vide est une information)
    const VIDE_INFORMATION = ['nomCourt', 'reference', 'fournisseurNomCourt', 'natureRaison', 'articleInterne', 'suggestion', 'unite', 'fournisseurId', 'fournisseur'];
    for (const base_ of [base(), base({ sans: ['v_td_articles_poids'] })]) {
      for (const c of CHAMPS_ARTICLES.filter((x) => !VIDE_INFORMATION.includes(x))) {
        const rr = await lister(service({ base: base_ }), { nature: 'toutes', champs: [c], limite: 100 });
        for (const a of rr.articles) if (a[c] === null) assert.ok(Object.keys(a).some((k) => /^raison/.test(k)), `${c} null sans raison`);
      }
    }
    // les champs autorisés sont exactement ceux de la réponse d'aujourd'hui (aux raisons près)
    const complet = (await lister(service({ base: base() }), { nature: 'toutes', limite: 100 })).articles;
    const vus = new Set(complet.flatMap((a) => Object.keys(a)));
    const raisons = new Set(Object.values(RAISONS_DES_CHAMPS).flat());
    for (const k of vus) assert.ok(k === 'articleFournisseurId' || CHAMPS_ARTICLES.includes(k) || raisons.has(k) || /^raison/.test(k), `champ non déclaré : ${k}`);
    for (const c of CHAMPS_ARTICLES) assert.ok(vus.has(c), `champ déclaré mais jamais rendu : ${c}`);
    // tous les champs demandés = la réponse d'avant
    assert.deepEqual((await lister(service({ base: base() }), { nature: 'toutes', limite: 100, champs: [...CHAMPS_ARTICLES] })).articles, complet);
    assert.deepEqual(garderChampsArticle({ articleFournisseurId: 'x', a: 1 }, null), { articleFournisseurId: 'x', a: 1 });
    assert.deepEqual(garderChampsArticle({ articleFournisseurId: 'x', a: 1, b: 2, raisonPoids: 'r', poids: null }, ['poids']), { articleFournisseurId: 'x', raisonPoids: 'r', poids: null });
    // un champ inconnu : erreur qui le cite
    await assert.rejects(lister(service({ base: base() }), { champs: ['designation', 'coefficient'] }), (err) => /« coefficient »/.test(err.message) && /designation/.test(err.message));
  });

  test('C8 pages et total : total exact, incomplet tant qu’il reste des pages, page hors limites dite, aucune ligne perdue ni doublée', async () => {
    const d = jeu();
    d.articles_fournisseur = Array.from({ length: 120 }, (_, i) => ({ id: id(10000 + i), fournisseur_id: i % 2 ? FA : FB, reference: `R${i}`, designation: `Article ${String(i).padStart(3, '0')}`, unite: 'u', nom_court: null }));
    d.v_td_articles_poids = [];
    const e = service({ base: base({ donnees: d }) });
    const vus = [];
    for (const page of [1, 2, 3]) {
      const r = await lister(e, { tri: 'designation', sens: 'desc', page });
      assert.equal(r.total, 120);
      assert.equal(r.page, page);
      assert.equal(r.incomplet, page < 3);
      assert.equal(r.adresse_ecran, ADRESSE_ECRAN_ARTICLES);
      vus.push(...ids(r));
    }
    assert.equal(vus.length, 120);
    assert.equal(new Set(vus).size, 120, 'aucun doublon entre les pages');
    assert.deepEqual(vus, Array.from({ length: 120 }, (_, i) => id(10119 - i)), 'du dernier au premier');
    // lecture coupée : une demande avancée ne dit jamais « précise un filtre » ; la demande d'avant garde son texte
    const g = jeu();
    g.articles_fournisseur = Array.from({ length: PAGES_MAX_TABLE * TAILLE_PAGE_LECTURE + 1 }, (_, i) => ({ id: id(100000 + i), fournisseur_id: FA, reference: null, designation: `Article ${i}`, unite: 'u', nom_court: null }));
    const eg = service({ base: base({ donnees: g }) });
    const coupe = await lister(eg, { tri: 'fournisseur', limite: 1 });
    assert.equal(coupe.raisonIncomplet, RAISONS_ARTICLES.trop_long_avance);
    assert.doesNotMatch(JSON.stringify(coupe), /précise un filtre/);
    assert.match(coupe.message, /le tri ne porte que sur les 10 000 premiers articles lus/);
    assert.equal((await lister(eg, { limite: 1 })).raisonIncomplet, RAISONS_ARTICLES.trop_long, 'la demande d’avant garde son texte');
    const p9 = await lister(e, { tri: 'designation', page: 9 });
    assert.deepEqual([p9.articles.length, p9.total, p9.incomplet], [0, 120, false]);
    assert.match(p9.message, /Page hors limites : il y a 3 pages \(50 par page\)\./);
    const l = await lister(e, { tri: 'fournisseur', limite: 5, page: 2 });
    assert.equal(l.articles.length, 5);
    assert.equal(l.limite, 5);
    // le même état de la base pour toutes les lectures d'une demande avancée (plusieurs paquets) ; pas pour la demande d'avant
    const avance = service({ base: base() });
    await lister(avance, { tri: 'designation' });
    assert.ok(avance.base.transactions.every((t) => t.lectureSeule && t.figee === true), 'repeatable read pour une demande avancée');
    const simple = service({ base: base() });
    await lister(simple, {});
    assert.ok(simple.base.transactions.every((t) => t.lectureSeule && t.figee !== true), 'la demande d’avant : lecture simple, comme avant');
    const compte = service({ base: base() });
    await lister(compte, { compter: true });
    assert.ok(compte.base.transactions.every((t) => t.figee === true), 'compter aussi');
  });

  test('C9 adresse de l’écran : la liste sans requête, dite « liste seule » ; jamais une adresse qui promet un filtre ; relative', async () => {
    assert.equal(ADRESSE_ECRAN_ARTICLES, '#/achatsarticles/liste');
    const e = service({ base: base() });
    for (const args of [{}, { etat: 'valide', tri: 'achete' }, { compter: true }, { champs: ['designation'] }, { texte: 'sable', fournisseur: 'NA', page: 2 }]) {
      const r = await lister(e, args);
      assert.equal(r.adresse_ecran, '#/achatsarticles/liste', JSON.stringify(args));
      assert.match(r.adresse_ecran_etat, /^liste seule : /);
      assert.ok(!/[?&=]/.test(r.adresse_ecran), 'aucune requête dans l’adresse');
      assert.ok(!/@|https?:/.test(JSON.stringify([r.adresse_ecran, r.adresse_ecran_etat])), 'adresse relative : ni e-mail ni site');
    }
    // les avertissements d'avant restent
    assert.ok((await lister(e, {})).avertissement);
  });

  test('C10 permissions et lecture seule : refus avant toute lecture, lecture seule, rôle porte, aucune écriture, readOnlyHint', async () => {
    for (const email of [INTRUS, '', undefined, '   ']) {
      const e = service({ base: base() });
      await assert.rejects(e.s.listerArticlesAchat({ email, tri: 'etat' }), (x) => x.message === MESSAGE_ACCES_REFUSE && x.code === 'acces_refuse', String(email));
      assert.equal(e.ouvertures.n, 0);
      assert.equal(e.base.journal.length, 0);
    }
    const e = service({ base: base() });
    await lister(e, { tri: 'achete', champs: ['designation'] });
    await lister(e, { compter: true });
    assert.ok(e.base.transactions.length === 2 && e.base.transactions.every((t) => t.lectureSeule));
    assert.ok(e.base.sqls().some((s) => /^set local role "?porte"?/.test(s)));
    assert.ok(e.base.journal.some((j) => j.sql.startsWith("select set_config('app.espace_id'") && j.valeurs.includes('espace-essai')), 'l’espace vient du secret');
    assert.ok(!e.base.sqls().some((s) => /^(insert|update|delete)/i.test(s)), 'aucune écriture');
    assert.deepEqual(annotationsDe(lister_articles_achat), { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
    // valeur piégée : jamais d'injection (les valeurs voyagent en paramètres ; le tri et le compte se font en mémoire)
    const piege = service({ base: base() });
    const r = await lister(piege, { texte: "x'; drop table articles_fournisseur; --", fournisseur: '%_\\', tri: 'etat' });
    assert.equal(r.total, 0);
    assert.ok(!piege.base.sqls().some((s) => /drop table/i.test(s)));
    await assert.rejects(lister(piege, { tri: "etat'; drop table x; --" }), ErreurParametre);
  });

  test('C11 garde de périmètre : lister_articles_achat prend le socle et sort du tableau ; module commun pur ; aucun outil de plus', () => {
    assert.ok(lister_articles_achat.liste && Array.isArray(lister_articles_achat.liste.tris) && Number.isInteger(lister_articles_achat.liste.limiteMax));
    assert.equal(OUTILS_ACHATS.length, 95, 'aucun outil de plus ni de moins'); // 28/12 : + lire_comptes_a_proposer_achat, deposer_comptes_proposes_achat ; 232 : + lire_suggestions_comptes_achat, piloter_suggestions_comptes_achat ; 222 : + les quatre outils du rapprochement des BL ; 206 : + supprimer_piece_achat, remettre_piece_achat, lister_supprimes_achat ; 198 (R9d) : + defaire_meme_facture_achat ; 195 : + rapport_categories_achat ; 23/12/2026 : - valider_facture_achat ; 145 (PR B2) : + choisir_agence_facture_achat ; 137 (PR 2b) : + cout_hausses_fournisseurs_achat, regler_reference_negociation_achat ; 159 (AG1b) : + completer_siren_fournisseur_achat ; 143 : + changer_agence_facture_achat
    for (const fichier of ['liste-articles.js']) {
      const t = readFileSync(new URL(`../functions/src/mcp/outils/${fichier}`, import.meta.url), 'utf8');
      for (const m of t.matchAll(/^import .* from '([^']+)'/gm)) assert.ok(m[1] === 'zod' || m[1] === './parametres-liste.js', `${fichier} importe ${m[1]}`);
    }
    // seul lister_articles_achat (avec lister_factures_achat) prend le socle parmi les outils d'achats
    for (const o of OUTILS_ACHATS) if (!['lister_articles_achat', 'lister_factures_achat'].includes(o.nom)) assert.ok(!(o.schema && 'tri' in o.schema), o.nom);
  });

  test('C12 poids : schéma ajouté ≤ 1 500 caractères, description développée de 700 caractères au plus (la description d’avant en faisait 3 333), réponse ≤ 120 000 octets', async () => {
    const AVANT_DESCRIPTION = 3333;
    const description = lister_articles_achat.description;
    assert.ok(description.length - AVANT_DESCRIPTION <= 700, `description : ${description.length} (+${description.length - AVANT_DESCRIPTION})`);
    const ajoute = Object.fromEntries(Object.entries(lister_articles_achat.schema).filter(([k]) => ['tri', 'sens', 'compter', 'champs'].includes(k)));
    const taille = JSON.stringify(z.toJSONSchema(z.strictObject(ajoute))).length;
    assert.ok(taille <= 1500, `schéma ajouté : ${taille}`);
    for (const mot of ['tri', 'sens', 'compter', 'champs', 'adresse_ecran', 'Pas de période ni de montant', 'Exemple', 'Lecture seule']) assert.ok(description.includes(mot), mot);
    assert.equal((description.match(/Exemple :/g) ?? []).length, 1, 'un seul exemple');
    for (const t of TRIS_ARTICLES_OUTIL) assert.ok(description.includes(t), t);
    assert.doesNotMatch(description, /liste légère/, 'ici les champs sont tous rendus par défaut : champs allège');
    assert.match(lister_articles_achat.schema.champs.description, new RegExp(`tous par défaut.*${CHAMPS_ARTICLES.join(', ')}`));
    assert.doesNotMatch(description, /coefficient|\bfrais\b|\bcharges?\b|@/i, 'vocabulaire : jamais « frais », « charge » ni « coefficient »');
    assert.doesNotMatch(JSON.stringify(ajoute), /coefficient/i);
    const d = jeu();
    d.articles_fournisseur = Array.from({ length: 100 }, (_, i) => ({ id: id(20000 + i), fournisseur_id: FA, reference: `R${i}`, designation: `Article ${String(i).padStart(3, '0')}`, unite: 'u', nom_court: null }));
    const r = await lister(service({ base: base({ donnees: d }) }), { limite: 100, tri: 'designation' });
    assert.equal(r.articles.length, 100);
    assert.ok(Buffer.byteLength(JSON.stringify(r)) <= 120_000, `réponse : ${Buffer.byteLength(JSON.stringify(r))} octets`);
  });

  test('C13 transcription : trois appels sur la base de test (données inventées) : filtre et tri ; compter ; un refus et son message', async () => {
    const e = service({ base: base() });
    const un = await parOutil(e, { etat: 'a_rapprocher', tri: 'achete', sens: 'desc', champs: ['designation', 'fournisseur', 'poids'] });
    const deux = await parOutil(e, { compter: true, nature: 'toutes' });
    const trois = await parOutil(e, { tri: 'prix' }).catch((err) => ({ erreur: err.message }));
    console.log(`TRANSCRIPTION 1 ${JSON.stringify(un)}`);
    console.log(`TRANSCRIPTION 2 ${JSON.stringify(deux)}`);
    console.log(`TRANSCRIPTION 3 ${JSON.stringify(trois)}`);
    assert.deepEqual(un.articles.map((a) => a.designation), ['Ciment gris 35 kg', 'Tuile plate 165']);
    assert.equal(deux.total, 5);
    assert.match(trois.erreur, /Réglage « tri » refusé : « prix » est un tri de l'écran que l'assistant ne tient pas .*Tris possibles : designation, fournisseur, achete, poids, etat\. Exemple : /);
  });
});
