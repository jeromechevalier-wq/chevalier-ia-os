// PERF1 · P1 (15/12/2026) : « revenir à un onglet = affichage immédiat ». La mémoire des instantanés des écrans des Achats (js/modules/achatscommun/instantanes.js)
// et le signal des écritures de js/os/supabase.js qui la vide. Faux réseau en mémoire, aucun appel réel ; adresses inventées (domaine réservé « .invalid »).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { creerMemoire, cleInstantane, texteRelectureImpossible, memesDonnees, INSTANTANES_MAX } from '../js/modules/achatscommun/instantanes.js';
import { creerClient, surEcritureFaite, estEcriture, pendantUneEcriture } from '../js/os/supabase.js';

const racine = new URL('..', import.meta.url);
const lire = (chemin) => readFileSync(new URL(chemin, racine), 'utf8');

/** Un faux abonnement au signal des écritures : `ecrire()` joue une écriture. */
function fauxSignal() {
  const ecouteurs = new Set();
  return { abonner: (f) => { ecouteurs.add(f); return () => ecouteurs.delete(f); }, ecrire: () => { for (const f of ecouteurs) f(); }, taille: () => ecouteurs.size };
}

describe('P1 mémoire des instantanés', () => {
  test('P1.0 garde et rend le dernier état lu, avec son heure ; une clé absente (base non réglée) ne garde rien', () => {
    const s = fauxSignal();
    const m = creerMemoire({ abonner: s.abonner, maintenant: () => 1000 });
    m.garder('base#articles', { lignes: [1, 2] });
    assert.deepEqual(m.retrouver('base#articles'), { valeur: { lignes: [1, 2] }, quand: 1000 });
    m.garder(null, { lignes: [3] });
    assert.equal(m.taille(), 1);
    assert.equal(m.retrouver(null), null);
    assert.equal(m.retrouver('base#autre'), null);
  });

  test('P1.3 une écriture vide l’instantané du module (et de tous les modules abonnés)', () => {
    const s = fauxSignal();
    const a = creerMemoire({ abonner: s.abonner });
    const b = creerMemoire({ abonner: s.abonner });
    a.garder('base#articles', { x: 1 });
    b.garder('base#factures', { y: 1 });
    s.ecrire();
    assert.equal(a.retrouver('base#articles'), null);
    assert.equal(b.retrouver('base#factures'), null);
  });

  test('P1.3 le vrai signal : une action de la porte (POST /action) vide la mémoire ; une lecture, une recherche ou une demande d’état ne la vide pas', async () => {
    const m = creerMemoire();
    const client = creerClient({
      lireConnexion: () => ({ adresseBase: 'https://base.exemple.invalid', clePublique: 'cle-fictive', espace: 'essai' }),
      obtenirBadge: async () => ({ jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'essai' } }),
      fetchImpl: async (url) => {
        const u = new URL(url);
        const corps = u.pathname.startsWith('/action/') ? { ok: true } : [];
        return new Response(JSON.stringify(corps), { status: 200, headers: { 'Content-Type': 'application/json', 'Content-Range': '0-0/0' } });
      },
    });
    m.garder('base#articles', { x: 1 });
    await client.lire('articles_fournisseur', { colonnes: ['id'], tri: ['id'] });
    await client.appeler('lister_favoris_os', {});
    await client.action('rechercher_achats', { saisie: 'ciment' });
    await client.action('suggestions_articles', { etape: 'etat' });
    assert.notEqual(m.retrouver('base#articles'), null, 'les lectures ne vident rien');
    await client.action('archiver_facture', { id: 'f1' });
    assert.equal(m.retrouver('base#articles'), null, 'une écriture vide la mémoire');
  });

  test('P1.3 un geste vers n8n enveloppé par pendantUneEcriture vide la mémoire, même s’il échoue', async () => {
    const m = creerMemoire();
    m.garder('base#factures', { x: 1 });
    await assert.rejects(pendantUneEcriture(async () => { throw new Error('panne'); })());
    assert.equal(m.retrouver('base#factures'), null);
  });

  test('P1.3 classement des POST : lectures connues (liste fermée) d’un côté, tout le reste compte comme une écriture', () => {
    for (const [chemin, corps] of [['/rest/v1/rpc/lister_favoris_os', {}], ['/rest/v1/rpc/liste_unites', {}], ['/rest/v1/rpc/unite_reference_impact', { p_id: 'r1' }], ['/rest/v1/rpc/demander_ticket_n8n', {}], ['/rest/v1/rpc/enregistrer_preference_personne', {}],
      ['/storage/v1/object/sign/factures/a.pdf', {}], ['/action/rechercher_achats', {}], ['/action/achats_lancer_lecture_courrier', { etat: true }], ['/action/suggestions_articles', { etape: 'etat' }]]) {
      assert.equal(estEcriture(chemin, corps), false, chemin);
    }
    for (const [chemin, corps] of [['/action/archiver_facture', { id: 'f1' }], ['/action/suggestions_articles', { etape: 'lancer' }], ['/rest/v1/rpc/basculer_favori_os', {}], ['/action/courrier_trier', {}], ['/action/tresorerie_lire_tableau', {}], ['/action/achats_lancer_lecture_courrier', {}], ['/action/x_lire_y', {}], ['/rest/v1/rpc/lister_tout_et_ecrire', {}]]) {
      assert.equal(estEcriture(chemin, corps), true, chemin);
    }
  });

  test('P1.3 époque : une lecture partie avant une écriture n’est pas rangée ; l’heure gardée est celle de la lecture', () => {
    const s = fauxSignal();
    const m = creerMemoire({ abonner: s.abonner, maintenant: () => 5000 });
    const avant = m.epoque();
    s.ecrire();
    assert.equal(m.garder('base#articles', { x: 1 }, { epoque: avant }), false);
    assert.equal(m.retrouver('base#articles'), null, 'lecture lente partie avant l’écriture : rien de rangé');
    const apres = m.epoque();
    assert.equal(m.garder('base#articles', { x: 2 }, { epoque: apres, lueA: 1234 }), true);
    assert.deepEqual(m.retrouver('base#articles'), { valeur: { x: 2 }, quand: 1234 });
    assert.equal(m.garder('base#articles', { x: 3 }), true, 'sans époque : rangé');
    assert.equal(m.retrouver('base#articles').quand, 5000);
  });

  test('P1.0 au plus INSTANTANES_MAX instantanés par module : les plus anciens sont oubliés', () => {
    const m = creerMemoire({ abonner: () => () => {} });
    for (let i = 0; i <= INSTANTANES_MAX; i += 1) m.garder(`base#p${i}`, { i });
    assert.equal(m.taille(), INSTANTANES_MAX);
    assert.equal(m.retrouver('base#p0'), null);
    assert.notEqual(m.retrouver(`base#p${INSTANTANES_MAX}`), null);
  });

  test('P1.0 clé = base visée + page ; sans base réglée : null', () => {
    assert.equal(cleInstantane({ cleBase: () => 'https://b.invalid|essai' }, 'articles-liste'), 'https://b.invalid|essai#articles-liste');
    assert.equal(cleInstantane({ cleBase: () => null }, 'articles-liste'), null);
    assert.equal(cleInstantane({ cleBase: () => { throw new Error('non réglée'); } }, 'x'), null);
  });

  test('P1.2 la phrase de la relecture ratée dit l’heure des données', () => {
    const quand = new Date(2026, 11, 15, 9, 5).getTime();
    assert.equal(texteRelectureImpossible(quand), 'Données de 09:05, relecture impossible.');
    assert.match(texteRelectureImpossible(Number.NaN), /Relecture impossible/);
  });

  test('P1.0 mêmes données : contenu comparé (Map et Set compris)', () => {
    assert.equal(memesDonnees({ a: [1, 2], m: new Map([['x', 1]]) }, { a: [1, 2], m: new Map([['x', 1]]) }), true);
    assert.equal(memesDonnees({ m: new Map([['x', 1]]) }, { m: new Map([['x', 2]]) }), false);
    assert.equal(memesDonnees(new Set(['a']), new Set(['b'])), false);
  });

  test('P1.0 chaque module a SA mémoire, vidée à l’arrêt du module ; le dossier commun ne garde aucune donnée', () => {
    for (const [mod, nom] of [['achatsarticles', 'memoireArticles'], ['achatsfactures', 'memoireFactures'], ['achatschantiers', 'memoireChantiers'], ['achatsfournisseurs', 'memoireFournisseurs'], ['tableauachats', 'memoireTableau']]) {
      assert.match(lire(`js/modules/${mod}/memoire.js`), new RegExp(`export const ${nom} = creerMemoire\\(\\)`), mod);
      // PERF1 · P5 : les Factures oublient aussi la réserve, les enregistreurs et les chargements de la page d'une facture (oublierPageRapide), au même arrêt.
      const fin = mod === 'achatsfactures' ? ' oublierPageRapide\\(\\); oublierOrdre\\(\\); oublierCriteresHistorique\\(\\); oublierMemoirePdf\\(\\); oublierComparaisons\\(\\);' : mod === 'tableauachats' ? ' oublierTableauDeBord\\(\\);' : ''; // 23/12/2026 : le tableau de bord en une page oublie aussi sa lecture gardée
      assert.match(lire(`js/modules/${mod}/ecrans.js`), new RegExp(`export function arreterEcrans\\(\\) \\{ quitter\\(\\); ${nom}\\.vider\\(\\);${fin} \\}`), mod);
    }
    assert.doesNotMatch(lire('js/modules/achatscommun/instantanes.js'), /^(export )?(const|let) [a-z]+ = creerMemoire/m);
    assert.match(lire('js/modules/achatsarticles/memoire.js'), /surArticlesModifies\(\(\) => \{ memoireArticles\.vider\(\); \}\)/);
  });

  test('P1.0 le signal des écritures : se désabonner arrête les appels', async () => {
    let n = 0;
    const arret = surEcritureFaite(() => { n += 1; });
    await pendantUneEcriture(async () => 1)();
    arret();
    await pendantUneEcriture(async () => 1)();
    assert.equal(n, 1);
  });
});

// ---------------------------------------------------------------- PERF1 · P5 (16/12/2026) : l'instantané de la page d'une facture (js/modules/achatsfactures/page-rapide.js).
describe('PERF1 · P5 · l’instantané de la page d’une facture', async () => {
  const pr = await import('../js/modules/achatsfactures/page-rapide.js');
  const pause = () => new Promise((ok) => { setImmediate(ok); });
  const LIRE = { colonnes: ['id', 'statut'], filtres: [['id', 'eq', 'f1']], tri: ['id'] };
  const fauxClient = () => {
    const lectures = [];
    return { lectures, cleBase: () => 'base-essai', estSupabase: () => false, action: async () => { throw Object.assign(new Error('inconnue'), { statut: 404 }); },
      async lire(t, o) { lectures.push(t); return { lignes: [{ id: 'f1', statut: 'a_valider' }], tronque: false, message: '' }; } };
  };
  test('P5 la page lue est gardée sous « facture/<id> » (lectures notées), redéposée au retour : servie sans réseau ; une écriture pendant la lecture : rien n’est gardé', async () => {
    const memoire = creerMemoire();
    pr.oublierPageRapide();
    pr.reglerPageRapide({ memoire, permis: () => true });
    const c = fauxClient();
    assert.equal(pr.cleFacture(c, 'f1'), cleInstantane(c, 'facture/f1'));
    const page = pr.creerPageRapide('f1', { clientBase: () => c });
    assert.equal(page.retourImmediat(), false, 'rien de gardé : pas de retour immédiat');
    await page.avantLecture();
    await page.client(c).lire('factures', { ...LIRE });
    page.ranger();
    assert.equal(memoire.retrouver(pr.cleFacture(c, 'f1')).valeur.lectures.length, 1);
    page.arreter();
    // Retour : l'instantané est redéposé, la page le lit sans réseau.
    const retour = pr.creerPageRapide('f1', { clientBase: () => c });
    assert.equal(retour.retourImmediat(), true);
    await retour.avantLecture();
    const n = c.lectures.length;
    await retour.client(c).lire('factures', { ...LIRE });
    assert.equal(c.lectures.length, n);
    retour.arreter();
    // Une écriture pendant la lecture : la mémoire est vidée et rien n'est rangé ensuite.
    memoire.vider();
    const autre = pr.creerPageRapide('f1', { clientBase: () => c });
    await autre.avantLecture();
    await autre.client(c).lire('factures', { ...LIRE });
    await pendantUneEcriture(async () => 1)();
    autre.ranger();
    assert.equal(memoire.retrouver(pr.cleFacture(c, 'f1')), null);
    autre.arreter();
    await pause();
  });
});
