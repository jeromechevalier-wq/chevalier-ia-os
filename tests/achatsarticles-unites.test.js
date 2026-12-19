// C2 (15/12/2026) : l'unité d'un article interne se CHOISIT dans la liste de la base (liste_unites, « planche » ajoutée par 095). Règles pures (rangées avec la table dans achatscommun/unite-achat.js : aucun fichier de plus au démarrage),
// choix de l'écran Articles (association.js), table unique des mots (js/os/unites-libelles.js) et verrous de code (une seule liste, une seule table). Données inventées.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  optionsMenuUnite, groupesMenuUnite, FAMILLES_UNITES, LIBELLES_COMPLETS_UNITES, erreurUnite, codeDansListe, normaliserUnite, unitesLues, MESSAGE_CHOISIS_UNITE, MESSAGE_UNITE_INCONNUE, MESSAGE_LISTE_UNITES_ILLISIBLE, TEXTE_CHOISIS_UNE_UNITE,
} from '../js/modules/achatscommun/unite-achat.js';
import { creerChargeurUnites } from '../js/modules/achatscommun/menu-unite.js';
import { champUniteCreation, uniteDeCreation } from '../js/modules/achatsarticles/association.js';
import { verifierNouvelleReference } from '../js/modules/achatsarticles/logique.js';
import { libelleUniteAchat, libelleUniteMenu, LIBELLES_UNITE_DEVIS } from '../js/os/unites-libelles.js';
import * as F from '../js/modules/devisbase/fiche-logique.js';
import { MESSAGE_UNITE_INCONNUE as MESSAGE_SERVEUR } from '../functions/src/base/porte-requetes.js';

const RACINE = new URL('..', import.meta.url).pathname;
const lire = (p) => readFileSync(join(RACINE, p), 'utf8');
// La liste telle que la base la rend après 095 (copie de test seulement : le code de l'écran ne l'écrit jamais).
const LISTE = ['u', 'm', 'ml', 'm2', 'm3', 'cm', 'mm', 'km', 'kg', 'g', 't', 'l', 'cl', 'sac', 'rouleau', 'boite', 'palette', 'lot', 'forfait', 'h', 'jour', 'ens', 'paquet',
  'carton', 'plaque', 'planche', 'barre', 'botte', 'seau', 'bidon', 'cartouche', 'pot', 'tube', 'paire', 'kit'];
const article = (id, unite) => ({ article: { id, unite, designation: `Article ${id}` } });

describe('C2.8 le menu : la liste de la base, les mots de la table unique, le code envoyé', () => {
  test('C2.8 optionsMenuUnite (vue à plat) = la liste lue (planche comprise), dans son ordre ; mots « unité », « m² », « ml », « L », « boîte » ; la valeur reste le code', () => {
    const { options, choisie } = optionsMenuUnite({ depart: 'm2', unites: LISTE });
    assert.deepEqual(options.map((o) => o.valeur), LISTE);
    assert.equal(choisie, 'm2');
    const mot = Object.fromEntries(options.map((o) => [o.valeur, o.libelle]));
    assert.deepEqual([mot.u, mot.m2, mot.m3, mot.ml, mot.m, mot.l, mot.boite, mot.planche, mot.sac], ['unité', 'm²', 'm³', 'ml', 'm', 'L', 'boîte', 'planche', 'sac']);
  });
  test('U1 U2 U3 la liste rangée par familles : 6 titres dans l’ordre, les 35 codes une fois chacun, noms complets', () => {
    const { groupes, placeholder, choisie } = groupesMenuUnite({ unites: LISTE });
    assert.deepEqual(groupes.map((g) => g.titre), ['Poids', 'Longueur', 'Surface', 'Volume', 'Emballages et comptage', 'Temps']);
    assert.deepEqual(groupes[0].options.map((o) => o.libelle), ['gramme (g)', 'kilogramme (kg)', 'tonne (t)']);
    assert.deepEqual(groupes[1].options.map((o) => o.valeur), ['mm', 'cm', 'm', 'ml', 'km']);
    assert.equal(groupes[4].options[0].valeur, 'u', '« unité » est la première des emballages et du comptage');
    const codes = groupes.flatMap((g) => g.options.map((o) => o.valeur));
    assert.equal(LISTE.length, 35);
    assert.deepEqual([...codes].sort(), [...LISTE].sort(), 'les 35 codes de la base, une fois chacun, aucun en trop');
    assert.equal(new Set(codes).size, codes.length);
    const mot = Object.fromEntries(groupes.flatMap((g) => g.options.map((o) => [o.valeur, o.libelle])));
    assert.deepEqual([mot.t, mot.kg, mot.m2, mot.m3, mot.l, mot.ml, mot.boite, mot.planche, mot.u, mot.ens, mot.h], ['tonne (t)', 'kilogramme (kg)', 'mètre carré (m²)', 'mètre cube (m³)', 'litre (L)', 'mètre linéaire (ml)', 'boîte', 'planche', 'unité', 'ensemble (ens)', 'heure (h)']);
    assert.deepEqual(placeholder, { valeur: '', libelle: TEXTE_CHOISIS_UNE_UNITE, grisee: true }, 'U6 : « Choisis une unité » grisée, hors groupe');
    assert.equal(choisie, '');
  });
  test('U3 la table des familles : chaque code dans UNE famille, un nom complet pour chacun, aucun code renommé', () => {
    const tous = FAMILLES_UNITES.flatMap((f) => f.codes);
    assert.deepEqual([...tous].sort(), [...LISTE].sort());
    assert.deepEqual(Object.keys(LIBELLES_COMPLETS_UNITES).sort(), [...LISTE].sort());
  });
  test('U1 un départ « PCE » choisit u (pas de « Choisis une unité ») ; une valeur choisie rend placeholder null', () => {
    const r = groupesMenuUnite({ depart: 'PCE', unites: LISTE });
    assert.equal(r.choisie, 'u');
    assert.equal(r.placeholder, null);
  });
  test('U4 un code de la base inconnu de la table est rangé sous « Divers », en fin, avec son mot court', () => {
    const r = groupesMenuUnite({ unites: [...LISTE, 'zorglub', 'ea2'] });
    const dernier = r.groupes.at(-1);
    assert.equal(dernier.titre, 'Divers');
    assert.deepEqual(dernier.options, [{ valeur: 'zorglub', libelle: 'zorglub' }, { valeur: 'ea2', libelle: 'ea2' }]);
    assert.equal(r.groupes.flatMap((g) => g.options).length, LISTE.length + 2);
  });
  test('U5 une valeur enregistrée hors liste (« MTR ») : groupe « Valeur actuelle » en tête, choisie, texte tel quel', () => {
    const r = groupesMenuUnite({ valeur: 'MTR', unites: LISTE });
    assert.deepEqual(r.groupes[0], { titre: 'Valeur actuelle', options: [{ valeur: 'MTR', libelle: 'MTR' }] });
    assert.equal(r.choisie, 'MTR');
    assert.equal(r.placeholder, null);
    assert.equal(groupesMenuUnite({ valeur: 'Sacs', unites: LISTE }).groupes[0].titre, 'Poids', 'une valeur qui tombe dans la liste n’ajoute aucun groupe');
  });
  test('U1 famille vide : son titre n’est pas rendu ; liste réduite : seulement les familles présentes', () => {
    const r = groupesMenuUnite({ unites: ['kg', 'h'] });
    assert.deepEqual(r.groupes.map((g) => g.titre), ['Poids', 'Temps']);
    assert.deepEqual(groupesMenuUnite({ unites: [] }).groupes, []);
  });
  test('U8 U9 les trois écrans passent par menuUniteAchat (aucune liste ni datalist propre) ; les mots courts ne changent pas', () => {
    const volet = lire('js/modules/achatsfactures/volet.js');
    const fiche = lire('js/modules/achatsarticles/fiche-article.js');
    assert.match(volet, /menuUniteAchat\(\{ unites, attributs: attributsUnite \}\)/);
    assert.match(fiche, /menuUniteAchat\(\{ valeur:/);
    for (const f of ['js/modules/achatsfactures/volet.js', 'js/modules/achatsarticles/fiche-article.js', 'js/modules/achatsarticles/ecran-association.js']) {
      assert.doesNotMatch(lire(f), /datalist|<option|h\('option'|optionsMenuUnite|groupesMenuUnite/, f);
    }
    assert.match(lire('js/modules/achatscommun/menu-unite.js'), /h\('optgroup'/);
    assert.deepEqual([libelleUniteMenu('t'), libelleUniteMenu('kg'), libelleUniteMenu('m2'), libelleUniteMenu('ml')], ['t', 'kg', 'm²', 'ml']);
  });
  test('C2.8 l’écran Articles n’a plus de champ texte ni de suggestions pour l’unité : le menu commun', () => {
    const e = lire('js/modules/achatsarticles/ecran-association.js');
    assert.doesNotMatch(e, /datalist/);
    assert.doesNotMatch(e, /UNITES_PROPOSEES/);
    assert.match(e, /menuUniteAchat\(\{ depart: unite, unites: unitesListe/);
    const m = lire('js/modules/achatscommun/menu-unite.js');
    assert.match(m, /h\('select', \{ class: 'champ'/);
  });
  test('C2.8 chargeur : un seul appel par ouverture d’écran ; liste vide ou panne → { erreur } et nouvel essai au suivant', async () => {
    let n = 0;
    const c = creerChargeurUnites(async () => { n += 1; return LISTE; });
    assert.deepEqual(await c(), { unites: LISTE });
    assert.deepEqual(await c(), { unites: LISTE });
    assert.equal(n, 1);
    assert.deepEqual(c.deja(), { unites: LISTE });
    let essais = 0;
    const panne = creerChargeurUnites(async () => { essais += 1; if (essais === 1) throw Object.assign(new Error('x'), { code: 'reseau' }); return LISTE; });
    const avertir = console.warn; console.warn = () => {};
    try { assert.deepEqual(await panne(), { erreur: true }); } finally { console.warn = avertir; }
    assert.equal(panne.deja(), null);
    assert.deepEqual(await panne(), { unites: LISTE }, 'un échec se retente');
    assert.deepEqual(await creerChargeurUnites(async () => [])(), { erreur: true }, 'liste vide = repli');
    assert.equal(unitesLues(['u', '', null, 'u', 'kg']).join(','), 'u,kg');
  });
});

describe('C2.9 le choix de départ et le contrôle à l’enregistrement', () => {
  test('C2.9 départ « PCE » → u ; « Sacs » → sac ; « MTR » → « Choisis une unité » (option grisée, valeur vide)', () => {
    assert.equal(optionsMenuUnite({ depart: 'PCE', unites: LISTE }).choisie, 'u');
    assert.equal(optionsMenuUnite({ depart: 'Sacs', unites: LISTE }).choisie, 'sac');
    const mtr = optionsMenuUnite({ depart: 'MTR', unites: LISTE });
    assert.equal(mtr.choisie, '');
    assert.deepEqual(mtr.options[0], { valeur: '', libelle: TEXTE_CHOISIS_UNE_UNITE, grisee: true });
    assert.ok(!mtr.options.some((o) => o.valeur === 'MTR'), 'une unité lue hors liste n’est pas proposée');
    assert.equal(optionsMenuUnite({ depart: 'u', unites: LISTE }).options[0].valeur, 'u', 'rien de grisé quand une unité est choisie');
  });
  test('C2.9 rien de choisi ou hors liste → « Choisis l’unité dans la liste. » ; un code de la liste passe ; repli : contrôles d’avant', () => {
    assert.equal(MESSAGE_CHOISIS_UNITE, 'Choisis l’unité dans la liste.');
    const refs = [{ id: 'r1', nom: 'Colle à bois', unite_reference: 'u', actif: true }];
    assert.deepEqual(verifierNouvelleReference('Planche de coffrage 27x200', '', refs, LISTE), { erreur: MESSAGE_CHOISIS_UNITE });
    assert.deepEqual(verifierNouvelleReference('Planche de coffrage 27x200', 'MTR', refs, LISTE), { erreur: MESSAGE_CHOISIS_UNITE });
    assert.deepEqual(verifierNouvelleReference('Planche de coffrage 27x200', 'planche', refs, LISTE), { ok: { nom: 'Planche de coffrage 27x200', unite_reference: 'planche' } });
    assert.deepEqual(verifierNouvelleReference('Planche de coffrage 27x200', '', refs, null), { erreur: 'Indique l’unité de référence (par exemple sac, kg, m2 ou u).' });
    assert.deepEqual(verifierNouvelleReference('Planche de coffrage 27x200', 'x'.repeat(31), refs, null), { erreur: 'L’unité est trop longue (30 caractères au maximum).' });
    assert.ok(verifierNouvelleReference('Planche de coffrage 27x200', 'MTR', refs, null).ok, 'repli : la base en juge');
    assert.equal(erreurUnite('kg', LISTE), null);
  });
});

describe('C2.10 l’unité commune', () => {
  test('C2.10 plusieurs articles en « PCE » → pas de champ, « u » part ; un seul article en « MTR » → le menu, sans choix ; liste illisible → le champ texte', () => {
    const pce = uniteDeCreation([article('a1', 'PCE'), article('a2', 'pce')]);
    assert.deepEqual(champUniteCreation(pce, LISTE), { menu: false, valeur: 'u' });
    const mtr = uniteDeCreation([article('a1', 'MTR')]);
    assert.equal(mtr.commune, true);
    assert.deepEqual(champUniteCreation(mtr, LISTE), { menu: true, valeur: '' });
    assert.deepEqual(champUniteCreation(uniteDeCreation([article('a1', 'Sacs'), article('a2', 'kg')]), LISTE), { menu: true, valeur: 'sac' });
    assert.deepEqual(champUniteCreation(pce, null), { menu: 'repli', valeur: 'PCE' });
    assert.deepEqual(champUniteCreation(pce, undefined), { menu: false, valeur: '' }, 'liste en cours de lecture : rien ne part');
  });
});

describe('C2.12 et C2.13 les messages', () => {
  test('C2.12 refus de la base : la phrase de l’écran est celle du serveur', () => {
    assert.equal(MESSAGE_UNITE_INCONNUE, 'Unité inconnue : choisis-la dans la liste.');
    assert.equal(MESSAGE_UNITE_INCONNUE, MESSAGE_SERVEUR);
  });
  test('C2.13 liste illisible : la ligne d’info exacte', () => {
    assert.equal(MESSAGE_LISTE_UNITES_ILLISIBLE, 'La liste des unités n’a pas pu être lue : écris l’unité (par exemple sac, kg, m2 ou u).');
  });
});

describe('C2.14 une seule liste (la base), une seule table de mots', () => {
  const fichiers = (dossier) => readdirSync(join(RACINE, dossier)).flatMap((f) => {
    const p = join(dossier, f);
    return statSync(join(RACINE, p)).isDirectory() ? fichiers(p) : p.endsWith('.js') ? [p] : [];
  });
  test('C2.14 aucune liste d’unités d’achat écrite à la main dans js/ ni functions/src (seul Devis 0.1, js/modules/devis/, garde la sienne)', () => {
    // C3-2b : seule exception, le GENRE des mots (« Prix à la plaque », « Prix au sac ») de libellePrixAu dans unite-achat.js : ce n'est pas une liste d'unités proposées
    // (le menu vient toujours de la base) ; une unité absente de ces listes s'écrit « Prix par <mot> ».
    // UNITES (19/12/2026) : seconde exception, la table de PRÉSENTATION du menu (familles et noms complets) : elle range et nomme les codes de la base, elle ne les propose pas.
    const sansGenres = (p) => (p === 'js/modules/achatscommun/unite-achat.js'
      ? lire(p).replace(/const (FEMININS|MASCULINS) = new Set\([^)]*\);/g, '').replace(/export const FAMILLES_UNITES = [\s\S]*?\n\]\);/, '').replace(/export const LIBELLES_COMPLETS_UNITES = [\s\S]*?\n\}\);/, '')
      : lire(p));
    const fautifs = [...fichiers('js'), ...fichiers('functions/src')].filter((p) => !p.startsWith('js/modules/devis/'))
      .filter((p) => /['"]plaque['"]/.test(sansGenres(p)) && /['"]cartouche['"]/.test(sansGenres(p)));
    assert.deepEqual(fautifs, []);
    assert.doesNotMatch(lire('js/modules/achatsarticles/logique.js'), /UNITES_PROPOSEES/);
  });
  test('C2.14 la table unique : boite → « boîte » partout ; Devis 0.2 garde m² et m³ (et u tel quel) ; le menu écrit « ml »', () => {
    assert.equal(libelleUniteAchat('boite'), 'boîte');
    assert.equal(libelleUniteAchat('Boîte'), 'boîte');
    assert.equal(F.libelleUnite('boite'), 'boîte');
    assert.equal(F.libelleUnite('m2'), 'm²');
    assert.equal(F.libelleUnite('m3'), 'm³');
    assert.equal(F.libelleUnite('u'), 'u');
    assert.equal(F.LIBELLES_UNITE, LIBELLES_UNITE_DEVIS);
    assert.equal(libelleUniteMenu('ml'), 'ml');
    assert.equal(libelleUniteAchat('ml'), 'm', 'hors du menu, ML lu sur une facture reste « m » (inchangé)');
    // La table vit dans unite-achat.js (déjà chargé au démarrage, aucun fichier de plus) ; Devis 0.2 la lit par le socle (js/os/unites-libelles.js), jamais directement.
    assert.match(lire('js/modules/achatscommun/unite-achat.js'), /const TABLE = Object\.freeze/);
    assert.equal((lire('js/os/unites-libelles.js').match(/Object\.freeze\(\{/g) || []).length, 1, 'le socle ne recopie pas la table (seulement les 3 mots de Devis)');
    assert.match(lire('js/modules/devisbase/fiche-logique.js'), /from '\.\.\/\.\.\/os\/unites-libelles\.js'/);
    assert.doesNotMatch(lire('js/modules/devisbase/fiche-logique.js'), /achatscommun/, 'Devis 0.2 n’importe pas un fichier des Achats directement');
    assert.doesNotMatch(lire('js/modules/achatscommun/unite-achat.js'), /^import (?!\{ formater \} from '\.\/formats-prix\.js')/m, 'fichier pur : seulement formats-prix.js');
  });
  test('C2.14 une seule normalisation des unités dans le code de l’écran (celle de la base)', () => {
    assert.equal(normaliserUnite('Pièces'), 'u');
    assert.equal(normaliserUnite('m²'), 'm2');
    assert.equal(normaliserUnite('planches'), 'planches');
    assert.match(lire('js/modules/achatsarticles/logique.js'), /export \{ normaliserUnite \}/);
  });
});

describe('C2.15 une valeur déjà enregistrée hors liste n’est jamais perdue (pour C3)', () => {
  test('C2.15 valeur « Sacs » → sac choisi ; valeur « MTR » → option finale « MTR » choisie', () => {
    assert.equal(optionsMenuUnite({ valeur: 'Sacs', unites: LISTE }).choisie, 'sac');
    const m = optionsMenuUnite({ valeur: 'MTR', unites: LISTE });
    assert.equal(m.choisie, 'MTR');
    assert.deepEqual(m.options.at(-1), { valeur: 'MTR', libelle: 'MTR' });
    assert.equal(m.options.length, LISTE.length + 1);
    assert.equal(codeDansListe('PLANCHE', LISTE), 'planche');
  });
});
