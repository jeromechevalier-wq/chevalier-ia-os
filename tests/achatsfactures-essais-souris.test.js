// Bugs relevés aux essais à la souris du 25/12/2026 (un test par bug ; le 1 et le 3 sont dans e2e/achatsfactures-essais-souris.spec.js). Données inventées.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bulleChantier, BULLE_CHANTIERS_PAR_BON, BULLES_CASES } from '../js/modules/achatsfactures/vues.js';
import { quantiteUnite } from '../js/modules/achatscommun/contestations.js';
import { sansLieuRepete } from '../js/modules/regles/etoile-lien.js';

test('bug 2 : des chantiers choisis bon par bon : la case « Chantier » de la liste ne dit plus « aucun chantier »', () => {
  for (const statut of ['a_valider', 'acceptee']) assert.equal(bulleChantier({ statut, avancement: { chantiers: { pct: 48 } } }), BULLE_CHANTIERS_PAR_BON);
  assert.equal(bulleChantier({ statut: 'a_valider', avancement: { chantiers: { pct: 0 } } }), BULLES_CASES.chantier);
});

test('bug 4 : « rouleaux », « seaux » ; les autres pluriels ne changent pas', () => {
  assert.equal(quantiteUnite(12, 'rouleau'), '12 rouleaux');
  assert.equal(quantiteUnite(2, 'seau'), '2 seaux');
  assert.equal(quantiteUnite(1, 'rouleau'), '1 rouleau');
  assert.equal(quantiteUnite(3, 'sac'), '3 sacs');
});

test('bug 5 : le code postal et la ville ne sont écrits qu’une fois dans le texte lu du dépôt', () => {
  assert.equal(sansLieuRepete('1 RUE DES ESSAIS CS1 04999 VILLE EXEMPLE 04999 VILLE EXEMPLE'), '1 RUE DES ESSAIS CS1 04999 VILLE EXEMPLE');
  assert.equal(sansLieuRepete('1 rue des essais 04999 VILLE'), '1 rue des essais 04999 VILLE');
  assert.equal(sansLieuRepete('SIRET 12345678200002'), 'SIRET 12345678200002');
  assert.equal(sansLieuRepete(null), null);
});

test('bug 6 : bons pas reçus, facture rejetée, refus d’ajout et solde qui manque : en jaune (--attention), jamais en rouge (--retard)', () => {
  const lignes = (fichier, motif) => readFileSync(new URL(`../${fichier}`, import.meta.url), 'utf8').split('\n').filter((l) => motif.test(l));
  for (const [fichier, motif, nombre] of [['css/achatsfactures.css', /^\.(bl-groupe-attendus|bl-manque|bandeau-rejet)\b/, 5], ['css/os.css', /input\[type="file"\]\) \.erreur/, 1], ['css/tresorerie.css', /tresorerie-(tuile(-mot)?-manque|detail-retard)/, 5]]) {
    const trouvees = lignes(fichier, motif);
    assert.ok(trouvees.length >= nombre, `${fichier} : ${trouvees.length} règles`);
    for (const l of trouvees) assert.doesNotMatch(l, /--retard|--feuille-rouge/, l);
  }
  assert.equal(lignes('js/modules/tresorerie/logique-prevision.js', /rouge en dessous/).length, 0);
});
