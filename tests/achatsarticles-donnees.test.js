// Module Articles : lecture des données (js/modules/achatsarticles/donnees.js), exports et actions. Faux réseau en mémoire : aucun appel réel.
// Remplace le test « lecture par tranches » du code d'origine : la lecture par pages et le plafond de 20 pages sont ceux de js/os/supabase.js, on vérifie ici que le module les respecte et les dit.
// Adresses, clés et jetons : inventés (domaine réservé « .invalid »).
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { creerClient, PAGES_MAX, TAILLE_PAGE } from '../js/os/supabase.js';
import { creerActions } from '../js/os/actions-metier.js';
import { lireDonnees, lirePoids, lirePrixArticles, lireVilles, messageLecture, poidsAbsentDeLaBase, refusGardeParLaBase, COLONNES, COLONNES_PRIX_ARTICLES } from '../js/modules/achatsarticles/donnees.js';
import { construireListe, statistiquesLignes, TEXTE_ERREUR_LECTURE, TEXTE_TRONQUE } from '../js/modules/achatsarticles/logique.js';
import { compterSuggestionsDe, nombreSuggestions } from '../js/modules/achatsarticles/compteur-menu.js';
import { articlesCsv, ENTETES, BOM, protegerFormule, nomFichier, exporterTout, construireCsv } from '../js/modules/achatsarticles/export.js';

const BASE = ['https', '://base-essai.invalid'].join('');
const connexion = () => ({ adresseBase: BASE, clePublique: 'cle-publique-inventee', espace: 'essai', webhooks: { actions: ['https', '://n8n-essai.invalid/actions'].join(''), suggestions: ['https', '://n8n-essai.invalid/suggestions'].join('') } });
const badgeBon = async () => ({ jeton: 'badge-inventé', claims: { role: 'authenticated', espace_base: 'essai' } });

/** Faux réseau : `tables` = { nom: lignes } ; honore select, limit, offset, order, et les filtres eq/gt/in. Une table absente répond 404. */
function fauxReseau(tables) {
  const appels = [];
  const f = async (url) => {
    const u = new URL(url);
    appels.push(u);
    const nom = u.pathname.replace('/rest/v1/', '');
    const r = (status, corps, entetes = {}) => ({ ok: status < 300, status, headers: { get: (n) => entetes[n] ?? null }, json: async () => corps });
    if (!Object.hasOwn(tables, nom)) return r(404, { message: 'introuvable' });
    let lignes = tables[nom];
    for (const [cle, val] of u.searchParams) {
      if (['select', 'order', 'limit', 'offset'].includes(cle)) continue;
      const [op, ...reste] = val.split('.');
      const v = reste.join('.');
      if (op === 'eq') lignes = lignes.filter((l) => String(l[cle]) === v);
      else if (op === 'gt') lignes = lignes.filter((l) => Number(l[cle]) > Number(v));
      else if (op === 'in') { const liste = JSON.parse(`[${v.slice(1, -1)}]`); lignes = lignes.filter((l) => liste.includes(l[cle])); }
    }
    const debut = Number(u.searchParams.get('offset') ?? 0);
    const taille = Number(u.searchParams.get('limit') ?? TAILLE_PAGE);
    const page = lignes.slice(debut, debut + taille);
    return r(200, page, { 'Content-Range': `${page.length ? debut : '*'}-${debut + page.length - 1}/${lignes.length}` });
  };
  f.appels = appels;
  return f;
}
const clientDe = (tables) => { const f = fauxReseau(tables); return { f, c: creerClient({ lireConnexion: connexion, obtenirBadge: badgeBon, fetchImpl: f }) }; };

const FAUSSES = () => ({
  fournisseurs: [{ id: 'f1', nom: 'Bois du Sud' }, { id: 'f2', nom: 'Fer et Fils' }],
  articles_fournisseur: [
    { id: 'a1', fournisseur_id: 'f1', reference: 'R1', designation: 'Planche 27 mm', unite: 'u', created_at: '2026-01-02T10:00:00Z' },
    { id: 'a2', fournisseur_id: 'f2', reference: null, designation: 'Planche 27', unite: 'u', created_at: '2026-01-03T10:00:00Z' },
    { id: 'a3', fournisseur_id: 'f-inconnu', reference: null, designation: 'Vis', unite: 'boîte', created_at: '2026-01-04T10:00:00Z' },
  ],
  articles_reference: [{ id: 'r1', nom: 'Planche 27', unite_reference: 'u', actif: true }],
  rapprochements_articles: [{ article_fournisseur_id: 'a1', article_reference_id: 'r1', coefficient: '1', valide_le: '2026-02-01T10:00:00Z', valide_par: 'x', suggere_par_ia: false }],
  factures: [
    { id: 'fa1', statut: 'acceptee', type_document: 'facture', date_facture: '2026-03-01', created_at: '2026-03-02T10:00:00Z' },
    { id: 'fa2', statut: 'a_valider', type_document: 'facture', date_facture: '2026-03-05', created_at: '2026-03-06T10:00:00Z' },
    { id: 'fa3', statut: 'acceptee', type_document: 'avoir', date_facture: '2026-03-07', created_at: '2026-03-08T10:00:00Z' },
  ],
  lignes_facture: [
    { id: 'l1', article_fournisseur_id: 'a1', quantite: 2, montant_ht: 20, facture_id: 'fa1' },
    { id: 'l2', article_fournisseur_id: 'a1', quantite: 1, montant_ht: 99, facture_id: 'fa2' }, // facture pas acceptée : ignorée
    { id: 'l3', article_fournisseur_id: 'a1', quantite: 1, montant_ht: 50, facture_id: 'fa3' }, // avoir : ignoré
    { id: 'l4', article_fournisseur_id: null, quantite: 1, montant_ht: 5, facture_id: 'fa1' }, // sans article : ignorée
    { id: 'l5', article_fournisseur_id: 'a2', quantite: 0, montant_ht: 5, facture_id: 'fa1' }, // quantité nulle : ignorée
    { id: 'l6', article_fournisseur_id: 'a2', quantite: '4', montant_ht: '10', facture_id: 'fa1' },
  ],
  v_td_prix_lignes: [
    { ligne_id: 'l1', article_fournisseur_id: 'a1', nom_agence: null, ville: 'Manosque' },
    { ligne_id: 'l6', article_fournisseur_id: 'a2', nom_agence: 'Agence Nord', ville: 'Gap' },
  ],
});

describe('D1 lecture : jointures en JavaScript et filtres', () => {
  test('D1 les articles reçoivent le nom de leur fournisseur ; les lignes ne gardent que les factures acceptées, de type facture, de quantité > 0 ; les nombres sont convertis', async () => {
    const { f, c } = clientDe(FAUSSES());
    const d = await lireDonnees(c);
    assert.deepEqual(d.articles.map((a) => [a.id, a.fournisseurs?.nom ?? null]), [['a1', 'Bois du Sud'], ['a2', 'Fer et Fils'], ['a3', null]]);
    assert.deepEqual(d.lignes.map((l) => l.id), ['l1', 'l6']);
    assert.equal(d.lignes[1].quantite, 4);
    assert.equal(d.lignes[1].montant_ht, 10);
    assert.equal(d.lignes[0].factures.statut, 'acceptee');
    assert.equal(d.tronque, false);
    assert.equal(d.refuseesIndisponibles, undefined); // A57 : plus de lecture des refus
    // Les colonnes sont nommées (aucune étoile) et les filtres partent à la base, pas dans le navigateur seulement.
    for (const u of f.appels) assert.doesNotMatch(u.searchParams.get('select'), /\*/);
    const lignes = f.appels.find((u) => u.pathname.endsWith('/lignes_facture'));
    assert.equal(lignes.searchParams.get('quantite'), 'gt.0');
    const factures = f.appels.find((u) => u.pathname.endsWith('/factures'));
    assert.equal(factures.searchParams.get('statut'), 'eq.acceptee');
    assert.equal(factures.searchParams.get('type_document'), 'eq.facture');
    // Même résultat que le code d'origine : dernier prix = montant HT / quantité de la dernière ligne comptée.
    const stats = statistiquesLignes(d.lignes);
    assert.equal(stats.get('a1').dernierPrix, 10);
    assert.equal(stats.get('a2').dernierPrix, 2.5);
    const liste = construireListe(d.articles, d.rapprochements, d.references, stats);
    assert.equal(liste.find((x) => x.article.id === 'a1').etat, 'valide');
    assert.equal(liste.find((x) => x.article.id === 'a3').fournisseur, 'Fournisseur inconnu');
  });
  test('D1 chaque table lue a des colonnes nommées valides pour la couche de lecture', () => {
    for (const [table, colonnes] of Object.entries(COLONNES)) {
      assert.match(table, /^[a-z_][a-z0-9_]*$/);
      assert.ok(colonnes.length > 0 && colonnes.every((x) => /^[a-z_][a-z0-9_]*$/.test(x)), table);
    }
  });
});

describe('D2 plafond de lecture : dit à voix haute, jamais une liste coupée en silence', () => {
  test('D2 au-delà de 20 pages de 1 000 lignes : `tronque` est vrai, 20 000 lignes sont lues, la phrase de l’écran existe', async () => {
    const t = FAUSSES();
    t.articles_fournisseur = Array.from({ length: PAGES_MAX * TAILLE_PAGE + 500 }, (_, i) => ({ id: `a${String(i).padStart(6, '0')}`, fournisseur_id: 'f1', reference: null, designation: `Article ${i}`, unite: 'u', created_at: '2026-01-01T00:00:00Z' }));
    const { f, c } = clientDe(t);
    const d = await lireDonnees(c);
    assert.equal(d.tronque, true);
    assert.equal(d.articles.length, PAGES_MAX * TAILLE_PAGE);
    assert.match(TEXTE_TRONQUE, /trop longue pour être lue en entier/);
    // Tri obligatoire dès la 2e page : chaque lecture porte un « order ».
    for (const u of f.appels) assert.ok(u.searchParams.get('order'), u.pathname);
  });
});

describe('D3 040 : l’écran lit les refus en cours par la vue v_refus_rapprochements (lecture de secours)', () => {
  test('R13 (remplace A57-7) jamais la table suggestions_refusees ; la vue des refus est lue ; vue absente (Supabase, 040 pas installée) → refus vide, le reste charge', async () => {
    const { f, c } = clientDe(FAUSSES());
    const d = await lireDonnees(c);
    assert.ok(!Object.hasOwn(COLONNES, 'suggestions_refusees'));
    assert.ok(!f.appels.some((u) => u.pathname.endsWith('/suggestions_refusees')));
    assert.ok(f.appels.some((u) => u.pathname.endsWith('/v_refus_rapprochements')), 'la vue des refus est demandée');
    // A75 : + baseSupabase, poids, poidsEtat, poidsIndisponible ; 040 : + refus.
    assert.deepEqual(Object.keys(d).sort(), ['articles', 'baseSupabase', 'horsArticles', 'lignes', 'naturesLues', 'pasArticles', 'poids', 'poidsEtat', 'poidsIndisponible', 'raisons', 'rapprochements', 'references', 'refus', 'refusGarde', 'tronque']);
    assert.deepEqual(d.refus, [], 'vue absente : aucune pastille, aucun bouton, sans erreur');
    assert.equal(d.refusGarde, false, 'A57 : base de la porte, le refus ne reste pas en rapprochement');
    assert.equal(refusGardeParLaBase({ estSupabase: () => true }), true, 'A57 : base Supabase de Jérôme, le refus reste en base');
    assert.equal(refusGardeParLaBase({ estSupabase: () => { throw new Error('x'); } }), false);
    assert.equal(refusGardeParLaBase(null), false);
    assert.equal(d.articles.length, 3);
  });
  test('R13 vue présente : les refus en cours sont rendus tels quels (colonnes nommées, jamais d’étoile)', async () => {
    const t = FAUSSES();
    t.v_refus_rapprochements = [{ article_fournisseur_id: 'a2', article_reference_id: 'r1', refuse_par: 'lea@exemple.invalid', refuse_le: '2026-11-30T10:00:00Z', par_ou: 'ecran' }];
    const { f, c } = clientDe(t);
    const d = await lireDonnees(c);
    assert.deepEqual(d.refus.map((r) => [r.article_fournisseur_id, r.article_reference_id, r.par_ou]), [['a2', 'r1', 'ecran']]);
    const u = f.appels.find((x) => x.pathname.endsWith('/v_refus_rapprochements'));
    assert.equal(u.searchParams.get('select'), COLONNES.v_refus_rapprochements.join(','));
  });
  test('D3 une autre table en panne fait échouer toute la lecture (jamais un écran à moitié faux)', async () => {
    const t = FAUSSES();
    delete t.articles_reference;
    const { c } = clientDe(t);
    await assert.rejects(() => lireDonnees(c));
  });
  test('D3 le message de l’écran : « Reconnecte-toi » tel quel, sinon la phrase habituelle', async () => {
    const lireReco = creerClient({ lireConnexion: connexion, obtenirBadge: async () => ({ jeton: 'x', claims: {} }), fetchImpl: fauxReseau({}) });
    let erreur = null;
    try { await lireDonnees(lireReco); } catch (e) { erreur = e; }
    assert.equal(erreur?.code, 'reconnexion');
    assert.match(messageLecture(erreur), /Reconnecte-toi/);
    assert.equal(messageLecture(new Error('autre')), TEXTE_ERREUR_LECTURE);
  });
});

describe('D3b A75 : « Poids € » lu en secours', () => {
  test('A75-1.7 vue absente (base Supabase, 035 pas installée) : poids null, poidsIndisponible vrai, le reste charge', async () => {
    const { c } = clientDe(FAUSSES());
    const d = await lireDonnees(c);
    assert.equal(d.poids, null);
    assert.equal(d.poidsIndisponible, true);
    assert.equal(d.articles.length, 3);
    assert.equal(d.baseSupabase, false);
  });
  test('A75-1.4 vue présente : Map article → { achete, nbFactures, classe }, nombres convertis, classe inconnue = C', async () => {
    const t = FAUSSES();
    t.v_td_articles_poids = [
      { article_fournisseur_id: 'a1', achete_ht_12_mois: '1234.56', nb_factures_12_mois: 3, poids: 'A' },
      { article_fournisseur_id: 'a2', achete_ht_12_mois: '0', nb_factures_12_mois: 0, poids: 'x' },
    ];
    const { f, c } = clientDe(t);
    const d = await lireDonnees(c);
    assert.equal(d.poidsIndisponible, false);
    assert.deepEqual(d.poids.get('a1'), { achete: 1234.56, nbFactures: 3, classe: 'A' });
    assert.deepEqual(d.poids.get('a2'), { achete: 0, nbFactures: 0, classe: 'C' });
    const u = f.appels.find((x) => x.pathname.endsWith('/v_td_articles_poids'));
    assert.equal(u.searchParams.get('select'), COLONNES.v_td_articles_poids.join(','));
  });
});

describe('P2 P3 liste plus rapide : le « Poids € » lu à part, ses pannes distinguées', () => {
  /** Client dont la vue du poids répond `reponse` (statut + corps, comme la porte ou la base) ou lève une erreur réseau (`reponse` = null). */
  const clientPoids = (reponse) => {
    const f = fauxReseau(FAUSSES());
    const g = async (url, init) => {
      if (new URL(url).pathname.endsWith('/v_td_articles_poids')) {
        if (!reponse) throw new TypeError('Failed to fetch');
        return { ok: false, status: reponse.status, headers: { get: () => null }, json: async () => reponse.corps };
      }
      return f(url, init);
    };
    return creerClient({ lireConnexion: connexion, obtenirBadge: badgeBon, fetchImpl: g });
  };
  test('P2 lireDonnees(avecPoids: false) : la vue du poids n’est pas lue (poidsEtat « non-lu »), le reste est identique', async () => {
    const { f, c } = clientDe({ ...FAUSSES(), v_td_articles_poids: [] });
    const d = await lireDonnees(c, { avecPoids: false });
    assert.ok(!f.appels.some((u) => u.pathname.endsWith('/v_td_articles_poids')));
    assert.equal(d.poidsEtat, 'non-lu');
    assert.equal(d.poids, null);
    assert.equal(d.articles.length, 3);
  });
  test('P3 lirePoids : vue lue = « ok » ; jamais d’exception', async () => {
    const t = FAUSSES();
    t.v_td_articles_poids = [{ article_fournisseur_id: 'a1', achete_ht_12_mois: '10', nb_factures_12_mois: 1, poids: 'A' }];
    const { c } = clientDe(t);
    const r = await lirePoids(c);
    assert.equal(r.etat, 'ok');
    assert.deepEqual(r.poids.get('a1'), { achete: 10, nbFactures: 1, classe: 'A' });
  });
  const cas = [
    ['vue absente sur une base Supabase (404 PGRST205)', { status: 404, corps: { code: 'PGRST205', message: 'Could not find the table' } }, 'absent'],
    ['ancienne base Supabase (404 42P01)', { status: 404, corps: { code: '42P01', message: 'relation does not exist' } }, 'absent'],
    ['porte, migration 035 pas installée (404 relation_inconnue)', { status: 404, corps: { code: 'relation_inconnue', message: 'Table ou vue inconnue.' } }, 'absent'],
    ['porte plus ancienne qui n’ouvre pas encore la vue (403 lecture_refusee)', { status: 403, corps: { code: 'lecture_refusee', message: 'Lecture refusée pour cette table.' } }, 'absent'],
    ['délai de la base dépassé derrière la porte (500 erreur_base)', { status: 500, corps: { code: 'erreur_base', message: 'La base a un souci, réessaie dans un instant.' } }, 'erreur'],
    ['délai dépassé sur Supabase (500 57014)', { status: 500, corps: { code: '57014', message: 'canceling statement due to statement timeout' } }, 'erreur'],
    ['base injoignable (503)', { status: 503, corps: { code: 'base_injoignable' } }, 'erreur'],
    ['passerelle trop lente (504)', { status: 504, corps: null }, 'erreur'],
    ['réseau coupé', null, 'erreur'],
  ];
  for (const [nom, reponse, attendu] of cas) {
    test(`P3 ${nom} : « ${attendu} »`, async () => {
      const r = await lirePoids(clientPoids(reponse));
      assert.equal(r.etat, attendu);
      assert.equal(r.poids, null);
    });
  }
  test('P3 poidsAbsentDeLaBase : seulement relation inconnue ou vue pas ouverte', () => {
    assert.equal(poidsAbsentDeLaBase(null), false);
    assert.equal(poidsAbsentDeLaBase(new Error('x')), false);
    assert.equal(poidsAbsentDeLaBase({ statut: 404 }), true);
    assert.equal(poidsAbsentDeLaBase({ statut: 403, codeServeur: 'lecture_refusee' }), true);
    assert.equal(poidsAbsentDeLaBase({ statut: 403, codeServeur: 'acces_refuse' }), false);
    assert.equal(poidsAbsentDeLaBase({ statut: 500, codeServeur: 'erreur_base' }), false);
  });
});

describe('D4 villes d’achat', () => {
  test('D4 lues dans la vue des prix, filtrées sur les articles demandés, agence sinon ville ; aucun appel sans article', async () => {
    const { f, c } = clientDe(FAUSSES());
    assert.deepEqual(await lireVilles([], c), {});
    assert.equal(f.appels.length, 0);
    const v = await lireVilles(['a1', 'a2'], c);
    assert.deepEqual(v, { a1: ['Manosque'], a2: ['Agence Nord'] });
    assert.equal(f.appels[0].searchParams.get('article_fournisseur_id'), 'in.("a1","a2")');
    assert.equal(f.appels[0].searchParams.get('order'), 'ligne_id.asc');
  });
  test('D4 vue absente : la lecture lève une erreur (la fenêtre s’ouvre quand même et dit « Villes indisponibles »)', async () => {
    const t = FAUSSES();
    delete t.v_td_prix_lignes;
    const { c } = clientDe(t);
    await assert.rejects(() => lireVilles(['a1'], c));
  });
});

describe('11 lignes d’achat de la fenêtre « Groupe » (D16)', () => {
  test('11 lues UNE fois dans la vue des prix, filtrées sur les articles de la fenêtre, colonnes nommées, les plus récentes d’abord, nombres convertis ; aucun appel sans article', async () => {
    const t = FAUSSES();
    t.v_td_prix_lignes = [{ ligne_id: 'l1', article_fournisseur_id: 'a1', date_prix: '2026-06-01', fournisseur: 'Bois du Sud', nom_agence: null, ville: 'Manosque', unite: 'u', quantite: '2', montant_ht: '20.5', unite_reference: 'u', prix_unite_reference: '10.25' }];
    const { f, c } = clientDe(t);
    assert.deepEqual(await lirePrixArticles([], c), []);
    assert.equal(f.appels.length, 0);
    const l = await lirePrixArticles(['a1'], c);
    assert.deepEqual(l, [{ ligne_id: 'l1', article_fournisseur_id: 'a1', date_prix: '2026-06-01', fournisseur: 'Bois du Sud', nom_agence: null, ville: 'Manosque', unite: 'u', quantite: 2, montant_ht: 20.5, unite_reference: 'u', prix_unite_reference: 10.25 }]);
    assert.equal(f.appels[0].searchParams.get('article_fournisseur_id'), 'in.("a1")');
    assert.equal(f.appels[0].searchParams.get('select'), COLONNES_PRIX_ARTICLES.join(','));
    assert.equal(f.appels[0].searchParams.get('order'), 'date_prix.desc,ligne_id.asc');
  });
  test('11 vue absente : la lecture lève une erreur (la fenêtre dit « Prix indisponibles pour l’instant »)', async () => {
    const t = FAUSSES();
    delete t.v_td_prix_lignes;
    await assert.rejects(() => lirePrixArticles(['a1'], clientDe(t).c));
  });
});

describe('D5 export CSV', () => {
  test('D5 fichier lisible dans Excel : marque d’ordre, « ; », virgule décimale, formules protégées, une ligne par article', async () => {
    const { c } = clientDe(FAUSSES());
    const d = await lireDonnees(c);
    const liste = construireListe(d.articles, d.rapprochements, d.references, statistiquesLignes(d.lignes));
    const csv = articlesCsv(liste);
    assert.ok(csv.startsWith(BOM));
    const lignes = csv.slice(1).split('\r\n');
    assert.equal(lignes[0], ENTETES.join(';'));
    assert.equal(lignes.length, 1 + liste.length + 1); // en-têtes + articles + fin de ligne
    assert.match(lignes[1], /^Bois du Sud;R1;Planche 27 mm;u;10;01\/03\/2026;1;Validé;Planche 27;u;1;1$/); // C3-2b : coefficient puis contenu
    assert.match(lignes[2], /^Fer et Fils;;Planche 27;u;2,5;01\/03\/2026;1;À rapprocher;;;;$/);
    assert.equal(protegerFormule('=SOMME(A1)'), '\'=SOMME(A1)');
    assert.equal(construireCsv(['a'], [['x;y']]), `${BOM}a\r\n"x;y"\r\n`);
  });
  test('D5 nom du fichier avec la date de Paris ; l’export de Réglages relit tout et dit quand la liste est tronquée', async () => {
    assert.equal(nomFichier(new Date('2026-11-24T23:30:00Z')), 'articles-2026-11-25.csv');
    const envois = [];
    const lu = { articles: [], references: [], rapprochements: [], lignes: [], tronque: false };
    const avis = [];
    const prevenir = (m) => avis.push(m);
    assert.equal(await exporterTout({ lire: async () => lu, telecharger: (nom, contenu) => envois.push([nom, contenu]), maintenant: new Date('2026-11-24T10:00:00Z'), prevenir }), true);
    assert.equal(envois.length, 1);
    assert.deepEqual(avis, ['0 article exporté']);
    assert.equal(await exporterTout({ lire: async () => ({ ...lu, tronque: true }), telecharger: () => {}, prevenir }), true);
    assert.match(avis[1], /trop longue/);
    assert.equal(envois[0][0], 'articles-2026-11-24.csv');
    assert.equal(await exporterTout({ lire: async () => { throw new Error('panne'); }, telecharger: () => { throw new Error('ne doit pas partir'); }, prevenir }), false);
    assert.equal(avis.at(-1), 'Export impossible : vérifie ta connexion à la base, puis réessaie.');
  });
});

describe('D6 écritures : seulement par les actions métier, un ticket neuf à chaque appel', () => {
  test('D6 chaque geste envoie son action et ses champs au webhook « actions » ; l’IA passe par « suggestions »', async () => {
    const envoyes = [];
    const tickets = [];
    const reseau = async (url, init) => {
      envoyes.push({ url, corps: JSON.parse(init.body), auth: init.headers.Authorization });
      return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ ok: true, article_reference_id: 'r9', suggestions: 3 }) };
    };
    const actions = creerActions({ lireConnexion: connexion, demanderTicket: async (usage) => { tickets.push(usage); return `ticket-${tickets.length}`; }, fetchImpl: reseau });
    const m = await import('../js/modules/achatsarticles/logique.js');
    await actions.appelerActionMetier('valider_rapprochement', m.corpsValidation('a1', 'r1', 0.5));
    await actions.appelerActionMetier('refuser_suggestion', m.corpsRefus('a2'));
    // A57 : sans porte (maison de Jérôme, Supabase), le retour en arrière part en ancien geste reprendre_suggestion, article seul.
    await actions.appelerActionMetier('annuler_refus_suggestion', m.corpsAnnulationRefus('a2', 'r1', 0.5));
    await actions.appelerActionMetier('dissocier_rapprochement', m.corpsDissociation('a1'));
    await actions.appelerActionMetier('renommer_reference', m.corpsRenommage('r1', '  Planche   27 '));
    await actions.appelerActionMetier('creer_article_reference', m.corpsCreationReference('Planche  28', ' u '));
    await actions.demanderSuggestions();
    assert.deepEqual(envoyes.map((e) => e.corps.action ?? 'suggestions'), ['valider_rapprochement', 'refuser_suggestion', 'reprendre_suggestion', 'dissocier_rapprochement', 'renommer_reference', 'creer_article_reference', 'suggestions']);
    assert.deepEqual(envoyes[0].corps, { article_fournisseur_id: 'a1', article_reference_id: 'r1', coefficient: 0.5, action: 'valider_rapprochement' });
    assert.deepEqual(envoyes[2].corps, { article_fournisseur_id: 'a2', action: 'reprendre_suggestion' });
    assert.deepEqual(envoyes[4].corps, { article_reference_id: 'r1', nom: 'Planche 27', action: 'renommer_reference' });

    assert.deepEqual(envoyes[5].corps, { nom: 'Planche 28', unite_reference: 'u', action: 'creer_article_reference' });
    assert.equal(new Set(envoyes.map((e) => e.auth)).size, 7, 'un ticket neuf par appel');
    assert.deepEqual(tickets, ['actions', 'actions', 'actions', 'actions', 'actions', 'actions', 'suggestions']);
  });
});

describe('V5 A18 : derrière une porte (base Cloud SQL), créer et renommer un article de référence passent par la porte ; chez Supabase, par le webhook', () => {
  const m = import('../js/modules/achatsarticles/logique.js');
  test('V5 / A1-11 base non Supabase : creer_article_reference et renommer_reference par la porte (la référence s’y appelle `id`) ; depuis la PR A1, les rapprochements aussi (zéro webhook)', async () => {
    const porte = []; const webhook = [];
    const actions = creerActions({ lireConnexion: connexion, demanderTicket: async () => 'ticket', action: async (nom, corps) => { porte.push({ nom, corps }); return { ok: true, article_reference_id: 'r9' }; },
      fetchImpl: async (url, init) => { webhook.push(JSON.parse(init.body).action); return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ ok: true }) }; } });
    const L = await m;
    await actions.appelerActionMetier('creer_article_reference', L.corpsCreationReference('Planche  28', ' u '));
    await actions.appelerActionMetier('renommer_reference', L.corpsRenommage('r1', '  Planche   27 '));
    await actions.appelerActionMetier('valider_rapprochement', L.corpsValidation('a1', 'r1', 1));
    assert.deepEqual(porte, [{ nom: 'creer_article_reference', corps: { nom: 'Planche 28', unite_reference: 'u' } }, { nom: 'renommer_reference', corps: { id: 'r1', nom: 'Planche 27' } },
      { nom: 'valider_rapprochement', corps: { article_fournisseur_id: 'a1', article_reference_id: 'r1', coefficient: 1 } }]);
    assert.deepEqual(webhook, []);
  });
  test('V10 base Supabase (adresse .supabase.co inventée) : les deux actions partent au webhook, corps inchangés', async () => {
    const porte = []; const webhook = [];
    const supa = () => ({ ...connexion(), adresseBase: ['https', '://abcdefghijklmnop.supabase.co'].join('') });
    const actions = creerActions({ lireConnexion: supa, demanderTicket: async () => 'ticket', action: async (nom) => { porte.push(nom); return { ok: true }; },
      fetchImpl: async (url, init) => { webhook.push(JSON.parse(init.body)); return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ ok: true, article_reference_id: 'r9' }) }; } });
    const L = await m;
    await actions.appelerActionMetier('creer_article_reference', L.corpsCreationReference('Planche 28', 'u'));
    await actions.appelerActionMetier('renommer_reference', L.corpsRenommage('r1', 'Planche 27'));
    assert.deepEqual(porte, []);
    assert.deepEqual(webhook, [{ nom: 'Planche 28', unite_reference: 'u', action: 'creer_article_reference' }, { article_reference_id: 'r1', nom: 'Planche 27', action: 'renommer_reference' }]);
  });
});

describe('E12 114 (spec 10, E) : un article dont toutes les lignes sont sur des factures rejetées n’est pas listé (lecture de secours)', () => {
  test('E12 la vue v_articles_rejetes_seulement est lue ; ses articles sortent de la liste ; fiches et exports (garderHorsArticles) les gardent ; rien d’autre ne change', async () => {
    const t = FAUSSES();
    t.v_articles_rejetes_seulement = [{ article_fournisseur_id: 'a2' }, { article_fournisseur_id: 'a1' }];
    const { f, c } = clientDe(t);
    const d = await lireDonnees(c);
    assert.ok(f.appels.some((u) => u.pathname.endsWith('/v_articles_rejetes_seulement') && u.searchParams.get('select') === 'article_fournisseur_id'), 'colonnes nommées, jamais d’étoile');
    assert.deepEqual(d.articles.map((a) => a.id), ['a1', 'a3'], 'a2 est caché ; a1, déjà rapproché (une personne l’a traité), reste listé, comme pour les frais (090)');
    const tous = await lireDonnees(clientDe(t).c, { garderHorsArticles: true });
    assert.deepEqual(tous.articles.map((a) => a.id), ['a1', 'a2', 'a3'], 'les fiches et les exports gardent tout');
    assert.equal(d.horsArticles, 0, 'le compte des frais et charges ne change pas');
  });
  test('E12 le chiffre « IA N » du menu (écran et serveur : compterSuggestionsDe) reste égal au filtre de la liste : un article suggéré n’est jamais caché', async () => {
    const t = FAUSSES();
    t.rapprochements_articles = [...t.rapprochements_articles, { article_fournisseur_id: 'a3', article_reference_id: 'r1', coefficient: '1', valide_le: null, valide_par: null, suggere_par_ia: true }];
    t.v_articles_rejetes_seulement = [{ article_fournisseur_id: 'a2' }, { article_fournisseur_id: 'a3' }];
    const d = await lireDonnees(clientDe(t).c);
    assert.deepEqual(d.articles.map((a) => a.id), ['a1', 'a3'], 'a2 caché ; a3, suggéré, reste listé');
    const menu = await compterSuggestionsDe({ lire: async (table) => ({ lignes: t[table], tronque: false }) });
    assert.equal(menu, nombreSuggestions(d.articles, d.rapprochements), 'même nombre au menu et dans la liste');
    assert.equal(menu, 1);
  });
  test('E12 vue absente (base sans 114) ou vide : tous les articles sont listés, sans erreur', async () => {
    const d = await lireDonnees(clientDe(FAUSSES()).c);
    assert.deepEqual(d.articles.map((a) => a.id), ['a1', 'a2', 'a3']);
    const t = FAUSSES();
    t.v_articles_rejetes_seulement = [];
    assert.deepEqual((await lireDonnees(clientDe(t).c)).articles.map((a) => a.id), ['a1', 'a2', 'a3']);
  });
});
