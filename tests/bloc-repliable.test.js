// Bloc repliable (gabarit commun, dessins validés par Jérôme le 05/12/2026) : la mémoire ouvert / fermé par type d'écran (pure, avec un faux stockage), et les verrous de source :
// le composant de js/os/ ne contient AUCUN mot de métier (réutilisable par tous les modules), la fiche fournisseur l'utilise pour ses deux blocs, la CSS n'écrit aucune taille ni couleur en dur.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CLE_MEMOIRE_BLOCS, lireMemoireBlocs, etatRetenu, retenirEtat } from '../js/os/bloc-repliable.js';

const lire = (chemin) => readFileSync(fileURLToPath(new URL(`../${chemin}`, import.meta.url)), 'utf8');
const fauxStockage = (depart = {}) => { const m = new Map(Object.entries(depart)); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, _m: m }; };

describe('bloc repliable : la mémoire par type d’écran', () => {
  test('B3 rien de retenu : null (l’état de départ du bloc s’applique)', () => {
    assert.equal(etatRetenu('fiche-fournisseur', 'surcout', fauxStockage()), null);
    assert.deepEqual(lireMemoireBlocs(fauxStockage()), {});
  });
  test('B3 retenir ouvert puis replié, par écran ET par bloc : un autre écran ou un autre bloc n’est pas touché', () => {
    const s = fauxStockage();
    assert.equal(retenirEtat('fiche-fournisseur', 'negociation', true, s), true);
    assert.equal(retenirEtat('fiche-fournisseur', 'surcout', false, s), true);
    assert.equal(retenirEtat('liste-factures', 'negociation', true, s), true);
    assert.equal(etatRetenu('fiche-fournisseur', 'negociation', s), true);
    assert.equal(etatRetenu('fiche-fournisseur', 'surcout', s), false);
    assert.equal(etatRetenu('autre-ecran', 'negociation', s), null);
    retenirEtat('fiche-fournisseur', 'negociation', false, s);
    assert.equal(etatRetenu('fiche-fournisseur', 'negociation', s), false);
    assert.equal(etatRetenu('liste-factures', 'negociation', s), true);
    assert.deepEqual(JSON.parse(s._m.get(CLE_MEMOIRE_BLOCS)), { 'fiche-fournisseur': { negociation: false, surcout: false }, 'liste-factures': { negociation: true } });
  });
  test('B3 une mémoire illisible, pleine ou refusée ne casse rien : on repart de l’état de départ', () => {
    assert.deepEqual(lireMemoireBlocs(fauxStockage({ [CLE_MEMOIRE_BLOCS]: '{pas du json' })), {});
    assert.deepEqual(lireMemoireBlocs(fauxStockage({ [CLE_MEMOIRE_BLOCS]: '[1,2]' })), {});
    assert.equal(etatRetenu('e', 'c', fauxStockage({ [CLE_MEMOIRE_BLOCS]: JSON.stringify({ e: { c: 'oui' } }) })), null); // pas un booléen : ignoré
    const refuse = { getItem: () => { throw new Error('refusé'); }, setItem: () => { throw new Error('plein'); } };
    assert.equal(retenirEtat('e', 'c', true, refuse), false);
    assert.equal(etatRetenu('e', 'c', refuse), null);
  });
});

describe('bloc repliable : verrous de source', () => {
  const composant = lire('js/os/bloc-repliable.js');
  test('B6 le composant de js/os/ n’a aucun mot de métier (ni fournisseur, ni facture, ni achat) : un composant commun réutilisable', () => {
    const code = composant.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(code, /fournisseur|facture|achat|devis|chantier/i);
  });
  test('B1 la fiche commune retient ses blocs sous « fiche-fournisseur » et passe ce type d’écran à « À négocier » ET « Payé en trop »', () => {
    const fiche = lire('js/modules/achatscommun/fiche-fournisseur.js');
    assert.match(fiche, /export const ECRAN_FICHE = 'fiche-fournisseur';/);
    assert.match(fiche, /creerBlocSurcout\(\{ ecran: ECRAN_FICHE \}\)/);
    assert.match(fiche, /creerCadreNegociation\(\{[^}]*ecran: ECRAN_FICHE(, ouvertParDefaut: true)? \}\)/);
  });
  test('B1 les deux blocs sont bâtis sur le gabarit commun ; le détail du Tableau de bord (sans ecran) garde son cadre d’avant', () => {
    assert.match(lire('js/modules/achatscommun/negociation-fournisseur-vue.js'), /creerBlocRepliable\(\{ ecran, cle: 'negociation'/);
    assert.match(lire('js/modules/achatscommun/surcout-fournisseurs-vue.js'), /creerBlocRepliable\(\{ ecran, cle: 'surcout'/);
    assert.doesNotMatch(lire('js/modules/tableauachats/onglet-fournisseurs.js'), /ecran: ECRAN_FICHE/);
  });
  test('1 à 3 la feuille de style du gabarit n’écrit aucune taille ni couleur en dur (jetons seulement) et l’espace entre blocs est un jeton de 30 px', () => {
    const os = lire('css/os.css');
    const debut = os.indexOf('/* ---- Blocs repliables');
    assert.ok(debut > 0);
    const bloc = os.slice(debut);
    assert.doesNotMatch(bloc.replace(/\/\*[\s\S]*?\*\//g, ''), /#[0-9a-fA-F]{3,8}\b|(font-size|padding|margin|gap)\s*:[^;]*\d+px/);
    assert.match(lire('css/tokens.css'), /--espace-blocs: 30px;/);
    assert.match(bloc, /margin-block-start: var\(--espace-blocs\)/);
  });
  test('5 la pastille de statut de l’en-tête de la facture prend la taille des autres pastilles (jetons --fs-petit et --esp-4)', () => {
    assert.match(lire('css/achatsfactures.css'), /\.page-examiner \.compteur-liste \.badge \{ padding: 2px var\(--esp-4\); font-size: var\(--fs-petit\); \}/);
  });
});
