// L'aide de l'appli (js/aide/) : les articles, leurs images et ce que chacun voit. Aucun émulateur.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ARTICLES, SECTIONS, IMAGES, articlesVisibles, suppressionPresente, saisieMainPresente } from '../js/aide/articles.js';

const DOSSIER = fileURLToPath(new URL('../assets/aide/', import.meta.url));
const utilisees = () => ARTICLES.flatMap((a) => a.parties.flatMap((p) => p.etapes.map(([, image]) => image).filter(Boolean)));

test('aide : chaque image citée existe, chaque image du dossier sert, et elles restent légères', () => {
  const fichiers = readdirSync(DOSSIER).map((f) => f.replace(/\.webp$/, '')).sort();
  assert.deepEqual([...new Set(utilisees())].sort(), fichiers);
  assert.deepEqual(Object.keys(IMAGES).sort(), fichiers);
  const tailles = fichiers.map((f) => statSync(`${DOSSIER}${f}.webp`).size);
  assert.ok(Math.max(...tailles) <= 60_000, 'une image dépasse 60 Ko');
  assert.ok(tailles.reduce((a, b) => a + b, 0) <= 850_000, 'toutes les images dépassent 850 Ko');
});

test('aide : identifiants uniques, sections connues, articles liés existants, aucun article vide', () => {
  const ids = ARTICLES.map((a) => a.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const a of ARTICLES) {
    assert.ok(SECTIONS.some((s) => s.id === a.section), a.id);
    assert.ok(!SECTIONS.some((s) => s.id === a.id), `${a.id} : même nom qu’une section`);
    for (const lie of a.lies) assert.ok(ids.includes(lie), `${a.id} -> ${lie}`);
    assert.ok(a.parties.length && a.parties.every((p) => p.etapes.length), a.id);
  }
});

test('aide : on ne voit que les articles de ses modules ; « Supprimer » seulement si la fonction est là', () => {
  assert.deepEqual([...new Set(articlesVisibles(['tresorerie']).map((a) => a.section))], ['tresorerie']);
  assert.equal(articlesVisibles(['devis']).length, 0);
  assert.equal(suppressionPresente({}), false);
  assert.equal(suppressionPresente({ supprimer_facture: 'supprimer_facture' }), true);
  const la = articlesVisibles(['achatsfactures']).some((a) => a.id === 'supprimer-une-piece');
  assert.equal(la, suppressionPresente());
  assert.equal(la, true, 'la fonction est là : son article s’affiche');
});

test('aide : la saisie à la main seulement si la fonction est là ; le Courrier seulement avec son module', () => {
  assert.equal(saisieMainPresente({}), false);
  assert.equal(saisieMainPresente({ saisir_facture_main: 'saisir_facture_main' }), true);
  const sans = articlesVisibles(['achatsfactures']);
  assert.equal(sans.some((a) => a.id === 'saisir-une-facture'), saisieMainPresente());
  const phrases = (liste, id) => liste.find((a) => a.id === id).parties.flatMap((p) => p.etapes.map(([phrase]) => phrase)).join(' ');
  assert.ok(phrases(sans, 'ajouter-une-facture').includes('Glisse tes factures ici'));
  if (saisieMainPresente()) assert.ok(phrases(sans, 'saisir-une-facture').includes('la saisir à la main'));
  const bons = (liste) => liste.find((a) => a.id === 'bons-de-livraison');
  assert.ok(!`${bons(sans).intro} ${phrases(sans, 'bons-de-livraison')}`.includes('Courrier'));
  assert.ok(`${bons(articlesVisibles(['achatsfactures', 'courrier'])).intro}`.includes('Courrier'));
});

test('aide : Fournisseurs, Articles et Tableau de bord suivent leur module ; la section de l’échéancier s’appelle « Comptabilité »', () => {
  const ids = (m) => articlesVisibles(m).map((a) => a.id);
  assert.deepEqual(ids(['tableauachats']), ['lire-le-tableau-de-bord']);
  assert.deepEqual(ids(['achatsfournisseurs']), ['retrouver-un-fournisseur', 'lire-la-fiche-fournisseur', 'envoyer-un-email-au-fournisseur', 'brancher-la-boite-denvoi']);
  assert.deepEqual(ids(['achatsarticles']), ['suivre-le-prix-dun-article', 'rapprocher-des-articles']);
  assert.equal(SECTIONS.find((s) => s.id === 'tresorerie').titre, 'Comptabilité');
});
