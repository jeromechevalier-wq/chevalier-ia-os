// PR P8 (vues, listes et onglets) : logique PURE des préférences d'une liste (colonnes choisies, vues enregistrées) et verrous statiques du bouton « Colonnes » et de
// « Enregistrer comme nouvelle vue ». Un test par critère (le nom commence par son numéro P8.1 à P8.7). Les écrans sont prouvés par tests/e2e/*-colonnes.spec.js ;
// la table, les fonctions et la porte par tests/preferences-porte.test.js, tests/base-porte.test.js et outils/base/tests/61_preferences_personnes.sql.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  GENRE_COLONNES, GENRE_VUE, CLE_COLONNES, PREFIXE_VUE_PERSO, TAILLE_MAX_CONTENU, BULLE_COLONNES_ILLISIBLES, TEXTES_PREFERENCES,
  colonnesVisibles, contenuColonnes, contenuVue, contenuTropGros, deplacerLigne, apresChoixDeVue, colonnesDeVueFournie, defautDeLaVue, estIdDeVuePerso, etatDeVue, idDeVuePerso, idsParDefaut,
  lignesFenetreColonnes, nomPropre, preferencesDeReponse, verifierNomVue, tailleEnBase, texteTriCache, DETAIL_CONTENU_TROP_GROS,
} from '../js/modules/achatscommun/preferences-listes.js';
import { etatInitial as etatFactures, etatValide as etatFacturesValide } from '../js/modules/achatsfactures/etat-vues.js';
import { etatInitial as etatNegociations, etatValide as etatNegociationsValide } from '../js/modules/tableauachats/etat-negociations.js';
import { etatInitial as etatHausses, etatValide as etatHaussesValide } from '../js/modules/tableauachats/etat-hausses.js';

const RACINE = fileURLToPath(new URL('..', import.meta.url));
const lire = (chemin) => readFileSync(`${RACINE}${chemin}`, 'utf8');
const sansComm = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
const COLONNES = [{ id: 'nom', libelle: 'Nom' }, { id: 'date', libelle: 'Date' }, { id: 'montant', libelle: 'Montant' }, { id: 'statut', libelle: 'Statut' }];

test('P8.1 les colonnes à afficher : sans choix = toutes ; la première toujours là et en tête ; un identifiant disparu est ignoré ; une colonne nouvelle est montrée ; jamais une liste vide', () => {
  assert.deepEqual(idsParDefaut(COLONNES), ['nom', 'date', 'montant', 'statut']);
  for (const rien of [null, undefined, {}, { colonnes: 'date' }, 'date', 12]) assert.deepEqual(colonnesVisibles(COLONNES, rien), ['nom', 'date', 'montant', 'statut']);
  assert.deepEqual(colonnesVisibles(COLONNES, { colonnes: ['statut', 'date'] }), ['nom', 'statut', 'date'], 'la première revient en tête même si elle manque');
  assert.deepEqual(colonnesVisibles(COLONNES, { colonnes: ['date', 'nom', 'date', 'disparue', 7, 'montant'] }), ['nom', 'date', 'montant'], 'doublon, inconnu et non-texte ignorés');
  assert.deepEqual(colonnesVisibles(COLONNES, { colonnes: [] }), ['nom'], 'au moins une colonne');
  // « statut » n'existait pas le jour du choix (absente de `connues`) : elle est montrée, à sa place de départ ; « montant », connue et décochée, reste cachée
  assert.deepEqual(colonnesVisibles(COLONNES, { colonnes: ['nom', 'date'], connues: ['nom', 'date', 'montant'] }), ['nom', 'date', 'statut']);
  assert.deepEqual(colonnesVisibles(COLONNES, { colonnes: ['nom', 'statut'], connues: ['nom', 'montant', 'statut'] }), ['nom', 'date', 'statut']);
  assert.deepEqual(colonnesVisibles(COLONNES, { colonnes: ['nom', 'date'], connues: null }), ['nom', 'date'], 'sans `connues` : seulement les colonnes choisies');
  assert.deepEqual(colonnesVisibles([], { colonnes: ['x'] }), []);
  assert.deepEqual(contenuColonnes(COLONNES, ['montant', 'zzz']), { colonnes: ['nom', 'montant'], connues: ['nom', 'date', 'montant', 'statut'] });
});

test('P8.2 la fenêtre « Colonnes » : les colonnes affichées d\'abord (dans leur ordre), les cachées ensuite ; une flèche déplace d\'un cran, jamais au-dessus de la première', () => {
  const lignes = lignesFenetreColonnes(COLONNES, ['nom', 'statut', 'date']);
  assert.deepEqual(lignes.map((l) => [l.id, l.libelle, l.visible, l.fixe]), [['nom', 'Nom', true, true], ['statut', 'Statut', true, false], ['date', 'Date', true, false], ['montant', 'Montant', false, false]]);
  const ids = (l) => l.map((x) => x.id);
  assert.deepEqual(ids(deplacerLigne(lignes, 'date', -1)), ['nom', 'date', 'statut', 'montant']);
  assert.deepEqual(ids(deplacerLigne(lignes, 'statut', 1)), ['nom', 'date', 'statut', 'montant']);
  assert.deepEqual(ids(deplacerLigne(lignes, 'statut', -1)), ids(lignes), 'jamais au-dessus de la première');
  assert.deepEqual(ids(deplacerLigne(lignes, 'nom', 1)), ids(lignes), 'la première ne bouge pas');
  assert.deepEqual(ids(deplacerLigne(lignes, 'montant', 1)), ids(lignes), 'la dernière ne descend pas');
  assert.deepEqual(ids(deplacerLigne(lignes, 'inconnue', 1)), ids(lignes));
  assert.deepEqual(ids(lignes), ['nom', 'statut', 'date', 'montant'], 'la liste reçue n\'est pas modifiée');
  assert.notEqual(deplacerLigne(lignes, 'nom', 1)[0], lignes[0], 'toujours une copie');
});

test('P8.3 les préférences lues : colonnes et vues du bon type de liste ; lignes mal formées ignorées ; une vue qui cite un critère disparu reste, grisée ; réponse illisible = préférences vides', () => {
  const etat = etatFactures('toutes');
  const reponse = [
    { genre: GENRE_COLONNES, type_liste: 'facture', cle: CLE_COLONNES, contenu: { colonnes: ['fournisseur', 3, 'date'], connues: ['fournisseur', 'date'] } },
    { genre: GENRE_COLONNES, type_liste: 'negociation', cle: CLE_COLONNES, contenu: { colonnes: ['article'] } },
    { genre: GENRE_VUE, type_liste: 'facture', cle: 'Mes urgences', contenu: { etat, colonnes: ['fournisseur', 'date'], connues: ['fournisseur', 'date'] } },
    { genre: GENRE_VUE, type_liste: 'facture', cle: 'Vue d\'avant', contenu: { etat: { ...etat, vue: 'disparue' } } },
    { genre: GENRE_VUE, type_liste: 'facture', cle: 'Sans état', contenu: { colonnes: [] } },
    { genre: 'autre', type_liste: 'facture', cle: 'x', contenu: {} },
    { genre: GENRE_VUE, type_liste: 'facture', cle: '   ', contenu: { etat } },
    { genre: GENRE_VUE, type_liste: 'facture', cle: 'Liste', contenu: [] },
    null, 'texte', { genre: GENRE_VUE },
  ];
  const lu = preferencesDeReponse(reponse, { typeListe: 'facture', etatValide: etatFacturesValide });
  assert.deepEqual(lu.colonnes, { colonnes: ['fournisseur', 'date'], connues: ['fournisseur', 'date'] });
  assert.deepEqual(lu.vues.map((v) => [v.id, v.nom, v.lisible]), [['perso:Mes urgences', 'Mes urgences', true], ['perso:Vue d\'avant', 'Vue d\'avant', false], ['perso:Sans état', 'Sans état', false]]);
  assert.deepEqual(lu.vues[0].etat, etat);
  assert.notEqual(lu.vues[0].etat, etat, 'l\'état est copié');
  assert.equal(lu.vues[1].etat, null);
  assert.equal(lu.vues[1].choix, null);
  assert.deepEqual(lu.vues[0].choix, { colonnes: ['fournisseur', 'date'], connues: ['fournisseur', 'date'] });
  for (const rien of [null, undefined, {}, 'x', 5]) assert.deepEqual(preferencesDeReponse(rien, { typeListe: 'facture' }), { colonnes: null, vues: [] });
  // une fonction de validité qui lève ne casse rien : la vue est grisée
  const leve = preferencesDeReponse([reponse[2]], { typeListe: 'facture', etatValide: () => { throw new Error('boum'); } });
  assert.equal(leve.vues[0].lisible, false);
  assert.equal(estIdDeVuePerso(idDeVuePerso('x')), true);
  assert.equal(idDeVuePerso('x'), `${PREFIXE_VUE_PERSO}x`);
  for (const non of ['a-controler', '', null, 7]) assert.equal(estIdDeVuePerso(non), false);
});

test('P8.4 le nom d\'une vue : vide, trop long, caractère interdit, nom d\'une vue fournie ou d\'une de mes vues (sans tenir compte des majuscules) = refusé avec son message', () => {
  const noms = { nomsFournis: ['À contrôler', 'Toutes les factures'], nomsPerso: ['Mes urgences'] };
  assert.equal(verifierNomVue('Mes locations', noms), null);
  assert.equal(verifierNomVue('', noms), TEXTES_PREFERENCES.nomVide);
  assert.equal(verifierNomVue('   ', noms), TEXTES_PREFERENCES.nomVide);
  assert.equal(verifierNomVue(null, noms), TEXTES_PREFERENCES.nomVide);
  assert.equal(verifierNomVue('x'.repeat(65), noms), TEXTES_PREFERENCES.nomTropLong);
  assert.equal(verifierNomVue('x'.repeat(64), noms), null);
  assert.equal(verifierNomVue('  à CONTRÔLER ', noms), TEXTES_PREFERENCES.nomFourni);
  assert.equal(verifierNomVue('mes  urgences', noms), TEXTES_PREFERENCES.nomDejaPris);
  assert.equal(verifierNomVue('Sans liste'), null);
  assert.equal(nomPropre('  Mes   vues\tà moi '), 'Mes vues à moi', 'espaces et tabulations réduits : jamais un caractère de contrôle dans la clé');
});

test('P8.5 ce qu\'une vue enregistrée garde, pour les trois listes : filtres ajoutés, tri et colonnes ; jamais la recherche, la page, la ligne ouverte ni les courbes masquées ; l\'état rangé reste valable', () => {
  const f = { ...etatFactures('a-controler'), recherche: 'point', tri: { critere: 'montant', sens: 'asc' } };
  f.filtresAjoutes.fournisseurs = ['Loxbel Location'];
  const rangeF = etatDeVue(f);
  assert.equal(rangeF.recherche, '');
  assert.deepEqual(rangeF.filtresAjoutes.fournisseurs, ['Loxbel Location']);
  assert.deepEqual(rangeF.tri, { critere: 'montant', sens: 'asc' });
  assert.equal(etatFacturesValide(rangeF), true);
  assert.equal(f.recherche, 'point', 'l\'état reçu n\'est pas modifié');
  const n = { ...etatNegociations('en-cours'), recherche: 'acier', ligneOuverte: 'd1' };
  n.filtresAjoutes.etats = ['a_negocier'];
  const rangeN = etatDeVue(n);
  assert.deepEqual([rangeN.recherche, rangeN.ligneOuverte, rangeN.page], ['', null, null]);
  assert.equal(etatNegociationsValide(rangeN), true);
  const h = { ...etatHausses('a-traiter'), recherche: 'rond', page: 3, ligneOuverte: 'ref:x', masques: { 'ref:x': ['a'] } };
  h.filtresAjoutes.hausses = true;
  const rangeH = etatDeVue(h, { pageDeDepart: 0 });
  assert.deepEqual([rangeH.recherche, rangeH.page, rangeH.ligneOuverte, rangeH.masques], ['', 0, null, {}]);
  assert.equal(rangeH.filtresAjoutes.hausses, true);
  assert.equal(etatHaussesValide(rangeH), true);
  const contenu = contenuVue({ etat: f, colonnes: COLONNES, ids: ['nom', 'montant'] });
  assert.deepEqual(Object.keys(contenu), ['etat', 'colonnes', 'connues']);
  assert.deepEqual(contenu.colonnes, ['nom', 'montant']);
  assert.equal(contenuTropGros(contenu), false);
  // la base refuse plus de 4 000 caractères : l'écran le dit avant d'écrire
  const gros = contenuVue({ etat: { ...f, filtresAjoutes: { ...f.filtresAjoutes, fournisseurs: Array.from({ length: 200 }, (_, i) => `Fournisseur numéro ${i}`) } }, colonnes: COLONNES, ids: ['nom'] });
  assert.equal(contenuTropGros(gros), true);
  assert.ok(TAILLE_MAX_CONTENU < 4000);
});

test('P8.6 la barre commune : « Colonnes » et « Enregistrer comme nouvelle vue » en sont des éléments ; aucun écran ne les fabrique à la main ; les trois pages à vues passent par le même code', () => {
  const barre = lire('js/modules/crm/barre-liste.js');
  for (const nom of ['boutonColonnes', 'fenetreColonnes', 'fenetreNouvelleVue']) assert.match(barre, new RegExp(`export (async )?function ${nom}\\(`), nom);
  assert.match(barre, /export function boutonVue\(\{ nom, groupes = \[\], courante = null, surChoix, surEnregistrer = null, surRetirer = null \}\)/);
  assert.match(barre, /LIBELLE_ENREGISTRER_VUE = 'Enregistrer comme nouvelle vue…'/);
  assert.match(barre, /'Revenir aux colonnes par défaut'/);
  const ecran = sansComm(lire('js/modules/achatscommun/preferences-listes-ecran.js'));
  assert.match(ecran, /from '\.\.\/crm\/barre-liste\.js'/);
  for (const [chemin, type] of [['js/modules/achatsfactures/ecran.js', 'facture'], ['js/modules/tableauachats/negociations.js', 'negociation'], ['js/modules/tableauachats/onglet-prix.js', 'hausse']]) {
    const code = sansComm(lire(chemin));
    assert.match(code, new RegExp(`creerPreferencesListe\\(\\{ typeListe: '${type}'`), `${chemin} : préférences du type « ${type} »`);
    assert.match(code, /surEnregistrer: \(\) => \{ void prefs\.enregistrerNouvelle\(\); \}/, chemin);
    assert.doesNotMatch(code, /boutonColonnes\(|fenetreColonnes\(|fenetreNouvelleVue\(|preference_personne|preferences_personnes/, `${chemin} passe par preferences-listes-ecran.js`);
    assert.doesNotMatch(code, /class:\s*[`'"](?:[^`'"]*\s)?(?:bouton-colonnes|colonnes-liste|menu-vue-perso)(?=[\s`'"])/, `${chemin} fabrique le bouton « Colonnes » à la main`);
  }
  // rien ne change tant que l'interrupteur est éteint : les préférences ne sont créées que dans le mode « vues »
  assert.match(sansComm(lire('js/modules/achatsfactures/ecran.js')), /const prefs = dev \? creerPreferencesListe\(/);
  assert.match(sansComm(lire('js/modules/tableauachats/negociations.js')), /const prefs = dev \? creerPreferencesListe\(/);
  assert.match(sansComm(lire('js/modules/tableauachats/onglet-prix.js')), /if \(vues\) \{\s*if \(!vues\.prefs\) \{\s*vues\.prefs = creerPreferencesListe\(/);
});

test('P8.7 la porte existante seulement : les trois fonctions de la migration 059, aucune autre écriture, aucune adresse ; textes sans prénom ; M8 mot pour mot', () => {
  const ecran = sansComm(lire('js/modules/achatscommun/preferences-listes-ecran.js'));
  const appels = [...ecran.matchAll(/(?:\.appeler|ecrire)\('([a-z_]+)'/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(appels)].sort(), ['enregistrer_preference_personne', 'lister_preferences_personnes', 'retirer_preference_personne']);
  const porte = lire('functions/src/base/porte-base.js');
  for (const f of new Set(appels)) assert.ok(porte.includes(`'${f}'`), `${f} est une fonction de la porte`);
  assert.deepEqual([...lire('js/modules/achatscommun/preferences-listes.js').matchAll(/from '([^']+)'/g)].map((m) => m[1]), [], 'logique pure : aucun import');
  for (const chemin of ['js/modules/achatscommun/preferences-listes-ecran.js', 'js/modules/achatscommun/preferences-listes.js']) {
    const code = sansComm(lire(chemin));
    assert.doesNotMatch(code, /https?:\/\//, chemin);
    assert.doesNotMatch(code, /\bfetch\s*\(|localStorage|setDoc|firestore/i, chemin);
    assert.doesNotMatch(code, /Chevalier|Jérôme|Jerome|Charles|Hermes|Claude Code/, chemin);
    assert.doesNotMatch(code, /utilisateur|p_utilisateur|email/i, `${chemin} : la personne vient de la porte, jamais de l'écran`);
  }
  assert.equal(BULLE_COLONNES_ILLISIBLES, 'Tes colonnes n’ont pas pu être lues : voici les colonnes par défaut.');
  // aucune nouvelle migration ni nouvelle porte dans cette PR : la 059 reste la dernière à parler des préférences
  assert.match(lire('outils/base/migrations/059_preferences_personnes.sql'), /create or replace function public\.lister_preferences_personnes\(p_type_liste text\)/);
});

// ── Correctifs de la relecture de la PR 950 (un test par correctif ; les correctifs d'écran sont dans tests/e2e/*-colonnes.spec.js, P8.21 à P8.25) ──

test('P8.26 la taille est comptée comme la base l\'écrit : une espace après chaque « : » et chaque « , » de structure, pas après ceux qui sont dans un texte ; le refus de la base a son mot', () => {
  assert.equal(tailleEnBase({}), 2);
  assert.equal(tailleEnBase({ a: 1 }), '{"a": 1}'.length);
  assert.equal(tailleEnBase({ a: 1, b: [1, 2, 3] }), '{"a": 1, "b": [1, 2, 3]}'.length);
  assert.equal(tailleEnBase({ a: { b: ['x', 'y'], c: null }, d: [] }), '{"a": {"b": ["x", "y"], "c": null}, "d": []}'.length);
  assert.equal(tailleEnBase({ a: 'x: y, z' }), '{"a": "x: y, z"}'.length, 'les « : » et « , » d\'un texte ne comptent pas en plus');
  assert.equal(tailleEnBase({ a: 1, b: undefined }), '{"a": 1}'.length, 'une clé sans valeur n\'est pas écrite');
  // un contenu sous la limite en écriture serrée mais au-dessus une fois écrit par la base est refusé avant l'envoi
  const fournisseurs = Array.from({ length: 480 }, (_, i) => `F${String(i).padStart(4, '0')}`);
  const contenu = { etat: { filtresAjoutes: { fournisseurs } }, colonnes: ['nom'], connues: ['nom'] };
  assert.ok(JSON.stringify(contenu).length < TAILLE_MAX_CONTENU, 'serré : sous la limite');
  assert.ok(tailleEnBase(contenu) > 4000, 'écrit par la base : au-dessus de 4 000');
  assert.equal(contenuTropGros(contenu), true);
  assert.ok(TAILLE_MAX_CONTENU <= 4000 && TAILLE_MAX_CONTENU >= 3900);
  assert.equal(DETAIL_CONTENU_TROP_GROS, 'preference_contenu_trop_gros');
  assert.match(lire('outils/base/migrations/059_preferences_personnes.sql'), /detail = 'preference_contenu_trop_gros'/);
  assert.match(sansComm(lire('js/modules/achatscommun/preferences-listes-ecran.js')), /tropGros\(e\) \? TEXTES_PREFERENCES\.vueTropGrosse : TEXTES_PREFERENCES\.vueNonEnregistree/);
});

test('P8.27 la page rangée dans une vue : jamais un 0 pour Factures et Négociations (null), 0 pour Prix et hausses ; l\'état rangé est toujours valable pour sa liste', () => {
  const f = { ...etatFactures('toutes'), page: 3 };
  assert.equal(etatFacturesValide(f), true);
  assert.equal(etatDeVue(f).page, null);
  assert.equal(etatFacturesValide(etatDeVue(f)), true);
  assert.equal(etatFacturesValide({ ...f, page: 0 }), false, 'une page 0 n\'est pas valable pour les Factures : elle ne doit jamais être rangée');
  const n = { ...etatNegociations('toutes'), page: 2 };
  assert.equal(etatDeVue(n).page, null);
  assert.equal(etatNegociationsValide(etatDeVue(n)), true);
  const h = { ...etatHausses('tous'), page: 4 };
  assert.equal(etatDeVue(h, { pageDeDepart: 0 }).page, 0);
  assert.equal(etatHaussesValide(etatDeVue(h, { pageDeDepart: 0 })), true);
  assert.match(sansComm(lire('js/modules/tableauachats/onglet-prix.js')), /creerPreferencesListe\(\{ typeListe: 'hausse'[^\n]*pageDeDepart: 0/);
  assert.doesNotMatch(sansComm(lire('js/modules/achatsfactures/ecran.js')), /pageDeDepart/);
  assert.equal(texteTriCache('Var.'), 'Le tri porte sur une colonne cachée (« Var. ») : il continue de s’appliquer.');
});

// ── Colonnes par vue fournie (07/12/2026) ──
const SANS = { id: 'tous' };
const AVEC = { id: 'negociations', colonnes: ['nom', 'statut'] };
const ANCIEN = { colonnes: ['nom', 'date'], connues: ['nom', 'date', 'montant', 'statut'] };

test('CV1 les colonnes par défaut de chaque vue : celles qu\'elle déclare, sinon toutes ; la première reste en tête', () => {
  assert.deepEqual(defautDeLaVue(COLONNES, SANS), ['nom', 'date', 'montant', 'statut']);
  assert.deepEqual(defautDeLaVue(COLONNES, AVEC), ['nom', 'statut']);
  assert.deepEqual(defautDeLaVue(COLONNES, { id: 'x', colonnes: ['montant', 'disparue'] }), ['nom', 'montant']);
  assert.deepEqual(colonnesDeVueFournie(COLONNES, {}, SANS), ['nom', 'date', 'montant', 'statut']);
  assert.deepEqual(colonnesDeVueFournie(COLONNES, {}, AVEC), ['nom', 'statut']);
});

test('CV2 changer les colonnes d\'une vue ne change pas l\'autre ; le retour au défaut retire l\'entrée, et la ligne quand il ne reste rien', () => {
  const a = apresChoixDeVue(COLONNES, {}, SANS, ['nom', 'montant']);
  assert.deepEqual(a.contenu, { parVue: { tous: { colonnes: ['nom', 'montant'], connues: ['nom', 'date', 'montant', 'statut'] } } });
  assert.deepEqual(colonnesDeVueFournie(COLONNES, { parVue: a.parVue }, SANS), ['nom', 'montant']);
  assert.deepEqual(colonnesDeVueFournie(COLONNES, { parVue: a.parVue }, AVEC), ['nom', 'statut']);
  assert.deepEqual(colonnesDeVueFournie(COLONNES, { parVue: a.parVue }, { id: 'autre' }), ['nom', 'date', 'montant', 'statut']);
  const b = apresChoixDeVue(COLONNES, { parVue: a.parVue }, AVEC, ['nom']);
  assert.deepEqual(Object.keys(b.parVue), ['tous', 'negociations']);
  assert.deepEqual(Object.keys(a.parVue), ['tous'], 'l\'objet reçu n\'est pas modifié');
  const c = apresChoixDeVue(COLONNES, { parVue: b.parVue }, AVEC, ['nom', 'statut']);
  assert.deepEqual(Object.keys(c.parVue), ['tous']);
  assert.equal(apresChoixDeVue(COLONNES, { parVue: c.parVue }, SANS, ['nom', 'date', 'montant', 'statut']).contenu, null);
});

test('CV3 l\'ancien choix commun est conservé : il vaut pour les vues sans entrée propre et sans colonnes déclarées, et n\'est jamais réécrit', () => {
  const lu = preferencesDeReponse([{ genre: GENRE_COLONNES, type_liste: 'hausse', cle: CLE_COLONNES, contenu: ANCIEN }], { typeListe: 'hausse' });
  assert.deepEqual(lu, { colonnes: ANCIEN, brut: ANCIEN, vues: [] });
  const etat = { choixListe: lu.colonnes };
  assert.deepEqual(colonnesDeVueFournie(COLONNES, etat, SANS), ['nom', 'date']);
  assert.deepEqual(colonnesDeVueFournie(COLONNES, etat, AVEC), ['nom', 'date', 'statut'], 'on ne perd rien : l\'ancien choix, complété de la colonne déclarée qui manque');
  assert.deepEqual(colonnesDeVueFournie(COLONNES, etat, { id: 'n', colonnesAjoutees: ['statut'] }), ['nom', 'date', 'statut']);
  assert.deepEqual(colonnesDeVueFournie(COLONNES, {}, { id: 'n', colonnesAjoutees: ['statut'] }), ['nom', 'date', 'montant', 'statut']);
  const a = apresChoixDeVue(COLONNES, etat, AVEC, ['nom', 'montant']);
  assert.deepEqual([a.contenu.colonnes, a.contenu.connues], [ANCIEN.colonnes, ANCIEN.connues]);
  // revenir à « toutes les colonnes » dans une vue sans colonnes déclarées : l'entrée reste, sinon l'ancien choix reprendrait la main
  const b = apresChoixDeVue(COLONNES, etat, SANS, ['nom', 'date', 'montant', 'statut']);
  assert.deepEqual(colonnesDeVueFournie(COLONNES, { choixListe: ANCIEN, parVue: b.parVue }, SANS), ['nom', 'date', 'montant', 'statut']);
  const relu = preferencesDeReponse([{ genre: GENRE_COLONNES, type_liste: 'hausse', cle: CLE_COLONNES, contenu: b.contenu }], { typeListe: 'hausse' });
  assert.deepEqual([relu.colonnes, relu.parVue], [ANCIEN, b.parVue]);
  const abime = preferencesDeReponse([{ genre: GENRE_COLONNES, type_liste: 'hausse', cle: CLE_COLONNES, contenu: { parVue: { a: null, b: { colonnes: 'x' } } } }], { typeListe: 'hausse' });
  assert.deepEqual([abime.colonnes, abime.parVue], [null, undefined]);
});

test('CV4 la taille : un choix pour chacune des vues des trois listes, avec l\'ancien choix, reste loin de la limite de la base', () => {
  const colonnes = Array.from({ length: 10 }, (_, i) => ({ id: `colonne_numero_${i}`, libelle: String(i) }));
  const ids = [...colonnes.map((c) => c.id).slice(0, 9)];
  let etat = { choixListe: contenuColonnes(colonnes, ids), parVue: {} };
  let contenu = null;
  for (let i = 0; i < 6; i += 1) { const r = apresChoixDeVue(colonnes, etat, { id: `vue-fournie-${i}` }, ids); etat = { ...etat, parVue: r.parVue }; contenu = r.contenu; }
  assert.ok(tailleEnBase(contenu) > 2000);
  assert.equal(contenuTropGros(contenu), false);
});

test('CV5 le contenu lu est recopié : aucun champ inconnu n\'est perdu, ni à la racine ni dans les entrées des vues', () => {
  const brut = { colonnes: ['nom'], connues: ['nom'], largeurs: { nom: 200 }, parVue: { tous: { colonnes: ['nom'], connues: ['nom'], densite: 'serree' }, plustard: { ordre: 'x' } } };
  const lu = preferencesDeReponse([{ genre: GENRE_COLONNES, type_liste: 'hausse', cle: CLE_COLONNES, contenu: brut }], { typeListe: 'hausse' });
  const r = apresChoixDeVue(COLONNES, { choixListe: lu.colonnes, parVue: lu.parVue, brut: lu.brut }, SANS, ['nom', 'date']);
  assert.deepEqual(r.contenu.largeurs, { nom: 200 });
  assert.equal(r.contenu.parVue.tous.densite, 'serree');
  assert.deepEqual(r.contenu.parVue.tous.colonnes, ['nom', 'date']);
  assert.deepEqual(r.contenu.parVue.plustard, { ordre: 'x' });
  const seul = apresChoixDeVue(COLONNES, { brut: { largeurs: 1 } }, SANS, ['nom', 'date', 'montant', 'statut']);
  assert.deepEqual(seul.contenu, { largeurs: 1 }, 'un champ inconnu seul : la ligne n\'est pas retirée');
});

test('AVL-5 colonne « sur demande » : elle n’apparaît d’elle-même que dans la vue qui la déclare, jamais dans une autre ni dans « Mes vues »', async () => {
  const p = await import('../js/modules/achatscommun/preferences-listes.js');
  const colonnes = [{ id: 'nom' }, { id: 'etat' }, { id: 'avoir', surDemande: true }];
  const avant = { colonnes: ['nom', 'etat'], connues: ['nom', 'etat'] };
  const tous = { id: 'tous' }, nego = { id: 'negociations', colonnes: ['nom', 'avoir'] };
  assert.deepEqual(p.colonnesDeVueFournie(colonnes, {}, tous), ['nom', 'etat']);
  assert.deepEqual(p.colonnesDeVueFournie(colonnes, {}, nego), ['nom', 'avoir']);
  assert.deepEqual(p.colonnesDeVueFournie(colonnes, { choixListe: avant }, tous), ['nom', 'etat']);
  assert.deepEqual(p.colonnesDeVueFournie(colonnes, { parVue: { negociations: avant } }, nego), ['nom', 'etat', 'avoir']);
  assert.deepEqual(p.colonnesVisibles(colonnes, avant), ['nom', 'etat']); // une vue enregistrée garde ses colonnes
  assert.deepEqual(p.colonnesDeVueFournie(colonnes, { parVue: { negociations: p.contenuColonnes(colonnes, ['nom']) } }, nego), ['nom']); // décochée : elle reste cachée
});
