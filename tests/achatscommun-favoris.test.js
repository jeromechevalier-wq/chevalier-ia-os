// Favoris communs aux Achats (23/12/2026) : la règle « favoris en haut », la lecture partagée et silencieuse, le filtre « Mes favoris », l'adresse. Aucun réseau, données inventées.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../js/modules/achatscommun/favoris.js';
import * as P from '../js/modules/achatscommun/favoris-partages.js';
import * as Fo from '../js/modules/achatsfournisseurs/logique.js';
import * as FoA from '../js/modules/achatsfournisseurs/adresse-etat.js';
import * as Ch from '../js/modules/achatschantiers/logique.js';
import * as Ar from '../js/modules/achatsarticles/logique.js';
import * as ArA from '../js/modules/achatsarticles/adresse-etat.js';
import { filtresDeVue } from '../js/modules/achatsarticles/vue-negociations.js';

const faux = ({ favoris = [], fournisseurs = [], bascule = () => true, base = 'base-1' } = {}) => {
  const appels = [];
  return { appels, cleBase: () => base,
    appeler: async (f, a) => { appels.push(f); if (f === 'lister_favoris_os') { if (favoris instanceof Error) throw favoris; return favoris; } return bascule(a); },
    lire: async (t, o) => { appels.push(t); const s = o.filtres[0][2]; return { lignes: fournisseurs.filter((x) => s.includes(x.siren)) }; } };
};
beforeEach(() => P.preparerFavorisPourTests());

test('FAV1 favorisEnTete : favoris en haut dans l’ordre reçu, un seul trait, sous le dernier favori', () => {
  const l = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
  const r = F.favorisEnTete(l, (x) => x.id === 'b' || x.id === 'd');
  assert.deepEqual(r.map((x) => x.id), ['b', 'd', 'a', 'c']);
  assert.deepEqual(r.map((x) => Boolean(x.finFavoris)), [false, true, false, false]);
  assert.equal(F.favorisEnTete(l, () => false), l, 'aucun favori : la liste reçue, telle quelle');
  assert.equal(F.favorisEnTete(l, () => true).some((x) => x.finFavoris), false, 'tous favoris : pas de trait');
  assert.deepEqual(F.favorisEnTete([], () => true), []);
  // Une liste déjà rangée puis filtrée : le trait se replace.
  assert.deepEqual(F.favorisEnTete(r.filter((x) => x.id !== 'd'), (x) => x.favori === true).map((x) => Boolean(x.finFavoris)), [true, false, false]);
});
test('FAV2 lecture partagée : une seule demande pour tous les écrans, les quatre genres, les noms des fournisseurs favoris', async () => {
  const c = faux({ favoris: [{ genre: 'chantier', cle: 'c1' }, { genre: 'entreprise', cle: '111111111' }, { genre: 'article', cle: 'a1' }, { genre: 'article_interne', cle: 'r1' }, { genre: 'agence', cle: 'x' }],
    fournisseurs: [{ siren: '111111111', nom: 'Négoce Étoilé' }, { siren: '222222222', nom: 'Autre' }] });
  P.preparerFavorisPourTests(c);
  assert.equal(P.favorisConnus(), false);
  const [a, b] = await Promise.all([P.chargerFavoris(), P.chargerFavoris()]);
  await P.chargerFavoris();
  assert.deepEqual([a, b], [true, true]);
  assert.deepEqual(c.appels, ['lister_favoris_os', 'fournisseurs']);
  assert.ok(P.estFavori('chantier', 'c1') && P.estFavori('article', 'a1') && P.estFavori('article_interne', 'r1'));
  assert.equal(P.estFavori('agence', 'x'), false);
  assert.equal(P.estFavori('entreprise', null), false);
  assert.equal(P.estFournisseurFavori('negoce etoile'), true);
  assert.equal(P.estFournisseurFavori('Autre'), false);
  const est = P.nomsFavoris('chantier', [{ nom: 'Villa', cle: 'c1' }, { nom: 'Hangar', cle: 'c2' }]);
  assert.deepEqual([est('villa'), est('Hangar'), est('Sans chantier')], [true, false, false]);
});
test('FAV3 aucun fournisseur favori : pas de seconde lecture ; lecture en échec : jamais d’erreur, aucune étoile, le filtre montre tout et le dit', async () => {
  const c = faux({ favoris: [] }); P.preparerFavorisPourTests(c);
  assert.equal(await P.chargerFavoris(), true); assert.deepEqual(c.appels, ['lister_favoris_os']);
  assert.deepEqual(P.garderFavoris([1, 2], { favoris: 'oui' }, () => false), [], 'lus et aucun favori : liste vide');
  P.preparerFavorisPourTests(faux({ favoris: new Error('panne') }));
  assert.equal(await P.chargerFavoris(), false);
  assert.deepEqual(P.garderFavoris([1, 2], { favoris: 'oui' }, () => false), [1, 2]);
  assert.match(P.libellePastille({ cle: 'favoris', libelle: 'Mes favoris' }), /pas lus/);
  assert.equal(P.libellePastille({ cle: 'iban', libelle: 'IBAN' }), 'IBAN');
});
test('FAV3 bis après un échec, un redessin ne redemande pas tout de suite', async () => {
  const c = faux({ favoris: new Error('panne') }); P.preparerFavorisPourTests(c);
  await P.chargerFavoris(); await P.chargerFavoris(); await P.chargerFavoris();
  assert.deepEqual(c.appels, ['lister_favoris_os']);
});
test('FAV4 une autre base : les étoiles d’avant sont oubliées, même si sa lecture échoue', async () => {
  P.preparerFavorisPourTests(faux({ favoris: [{ genre: 'chantier', cle: 'c1' }] })); await P.chargerFavoris();
  assert.equal(P.estFavori('chantier', 'c1'), true);
  const autre = faux({ favoris: new Error('panne'), base: 'base-2' });
  P.changerClientPourTests(autre); await P.chargerFavoris();
  assert.equal(P.estFavori('chantier', 'c1'), false); assert.equal(P.favorisConnus(), false);
});
test('FAV5 un clic fait dans Factures ou Chantiers est connu des autres listes ; base sans 174 : le message dit pourquoi, l’étoile revient', async () => {
  P.preparerFavorisPourTests(faux()); await P.chargerFavoris();
  assert.equal(P.noterFavori('chantier', 'c9', true), true); assert.equal(P.estFavori('chantier', 'c9'), true);
  P.noterFavori('chantier', 'c9', false); assert.equal(P.estFavori('chantier', 'c9'), false);
  const m = F.creerMagasinFavoris(async () => { throw Object.assign(new Error('refus'), { detail: 'favori_genre_inconnu' }); });
  await m.basculer('article', 'a1');
  assert.equal(m.est('article', 'a1'), false); assert.equal(m.lireErreur().message, F.MESSAGE_FAVORI_PAS_INSTALLE);
  assert.equal(F.messageFavori(new Error('x')), F.MESSAGE_ERREUR_FAVORI);
});
test('FAV6 options d’un filtre à cases : favoris, trait, autres', async () => {
  assert.deepEqual(P.optionsFavoris(['A', 'B', 'C'], (n) => n === 'B').map((o) => o.valeur ?? '---'), ['B', '---', 'A', 'C']);
  assert.deepEqual(P.optionsFavoris([], () => true), []);
});
test('FAV7 « Mes favoris » : compté, en pastille, retiré, dans l’adresse et dans « Mes vues » ; sans le critère, rien ne change', () => {
  const p = { cle: 'favoris', valeur: 'oui', libelle: 'Mes favoris' };
  for (const [vides, nombre, pastilles, retirer] of [[Fo.CRITERES_FOURNISSEURS_VIDES, Fo.nombreFiltresFournisseurs, Fo.pastillesFournisseurs, Fo.retirerCritereFournisseur],
    [Ch.CRITERES_CHANTIERS_VIDES, Ch.nombreFiltresChantiers, Ch.pastillesChantiers, Ch.retirerCritereChantier], [Ar.CRITERES_ARTICLES_VIDES, Ar.nombreFiltresArticles, Ar.pastillesArticles, Ar.retirerPastille]]) {
    assert.equal(nombre(vides), 0); assert.deepEqual(pastilles(vides), []);
    const c = { ...vides, favoris: 'oui' };
    assert.equal(nombre(c), 1); assert.deepEqual(pastilles(c), [p]); assert.equal(retirer(c, p).favoris, '');
  }
  const f = { criteres: { ...Fo.CRITERES_FOURNISSEURS_VIDES, favoris: 'oui' } };
  assert.match(FoA.requeteDeEtat(f, false), /favoris=oui/); assert.equal(FoA.etatDeRequete('favoris=oui', false).etat.criteres.favoris, 'oui'); assert.equal(FoA.etatDeRequete('favoris=bidon', false).etat.criteres.favoris, '');
  assert.match(ArA.requeteDeEtat({ ...Ar.CRITERES_ARTICLES_VIDES, favoris: 'oui' }, null), /favoris=oui/); assert.equal(ArA.etatDeRequete('favoris=oui').criteres.favoris, 'oui');
  assert.equal(filtresDeVue({ ...Ar.CRITERES_ARTICLES_VIDES, favoris: 'oui' }).favoris, 'oui');
});
test('FAV8 lire les favoris ne sépare pas deux lectures identiques en vol (une seule part) ; mettre une étoile, si', async () => {
  const { creerClient } = await import('../js/os/supabase.js');
  const essai = async (fonction) => {
    const lectures = []; let liberer;
    const attente = new Promise((r) => { liberer = r; });
    const fetchImpl = async (url) => {
      if (String(url).includes('/rpc/')) return new Response('[]', { status: 200 });
      lectures.push(url); await attente;
      return new Response('[]', { status: 200, headers: { 'Content-Range': '*/0' } });
    };
    const c = creerClient({ lireConnexion: () => ({ adresseBase: ['https', '//base.exemple.test'].join(':'), clePublique: 'cle-publique-fictive', espace: 'espace-essai' }), obtenirBadge: async () => ({ jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-essai' } }), fetchImpl });
    const lire = () => c.lire('chantiers', { colonnes: ['id'], tri: ['id'] });
    const un = lire(); await new Promise((r) => setTimeout(r, 5));
    await c.appeler(fonction, {});
    const deux = lire(); await new Promise((r) => setTimeout(r, 5));
    liberer(); await Promise.all([un, deux]);
    return lectures.length;
  };
  assert.equal(await essai('lister_favoris_os'), 1);
  assert.equal(await essai('basculer_favori_os'), 2);
});
