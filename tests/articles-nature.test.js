// Suggestions de l'IA par le serveur (brief SIA du 13/12/2026), tri préalable T2 : les lignes qui ne sont PAS des articles (frais, charges), par le code seul.
// Au moindre doute, la ligne reste un article. Chaque test commence par le numéro du critère.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { classerNature, trierNature, MOTS_FRAIS, MOTS_CHARGE, MOTS_AMBIGUS_INTERDITS, RAISON_VEND_PERIMEE } from '../functions/src/base/articles-nature.js';

const nature = (designation, plus = {}) => classerNature({ designation, nb_lignes: 3, nb_lignes_sans_quantite_ni_prix: 0, ...plus })?.nature ?? null;

describe('S25 les cas clairs sont classés', () => {
  test('S25 règle (a) retirée (110) : un fournisseur de services ne classe plus par le code : null ; la vue v_articles_nature regarde le réglage elle-même', () => {
    assert.equal(nature('Ciment gris 25 kg', { vend: 'services' }), null);
    assert.equal(nature('Ciment gris 25 kg', { vend: 'materiaux' }), null);
    assert.equal(nature('Ciment gris 25 kg', { vend: 'les_deux' }), null);
    assert.equal(nature('Ciment gris 25 kg', { vend: null }), null);
    assert.equal(nature('Frais de port', { vend: 'services' }), 'frais', 'les autres règles marchent comme avant, quel que soit le réglage');
    assert.deepEqual(trierNature([{ article_fournisseur_id: 'a1', designation: 'Ciment gris', vend: 'services', nb_lignes: 1, nb_lignes_sans_quantite_ni_prix: 0 }]), []);
  });
  test('C3 la raison périmée de l\'ancienne règle (a) est écrite à l\'identique dans la migration 110 (proposition reconnue comme périmée)', () => {
    assert.equal(RAISON_VEND_PERIMEE, 'fournisseur de services seulement');
    const sql = readFileSync(new URL('../outils/base/migrations/110_vend_fournisseur.sql', import.meta.url), 'utf8');
    assert.ok(sql.includes(`a.nature_raison = '${RAISON_VEND_PERIMEE}'`), 'la vue de 110 reconnaît la proposition périmée par ce texte exact');
  });
  test('S25 règle (b) : toutes les lignes sans quantité ni prix unitaire donnent un frais ; une seule ligne avec un prix suffit à garder l\'article', () => {
    assert.equal(nature('Ajustement divers', { nb_lignes: 2, nb_lignes_sans_quantite_ni_prix: 2 }), 'frais');
    assert.equal(nature('Ajustement divers', { nb_lignes: 2, nb_lignes_sans_quantite_ni_prix: 1 }), null);
    assert.equal(nature('Ajustement divers', { nb_lignes: 0, nb_lignes_sans_quantite_ni_prix: 0 }), null, 'aucune ligne : on ne conclut pas');
  });
  test('S25 règle (c) : un mot de frais ENTIER dans une désignation courte', () => {
    for (const d of ['Frais de port', 'TRANSPORT', 'Livraison chantier', 'Transport camion', 'Eco contribution', 'Remise exceptionnelle', 'Consigne palette retournable', 'Eco-participation DEEE', 'Taxe gazole']) assert.equal(nature(d), 'frais', d);
  });
  test('S25 règle (d) : un mot de charge entier', () => {
    for (const d of ['Loyer décembre', 'Location nacelle 1 jour', 'Abonnement téléphone', 'Cotisation annuelle', 'Honoraires architecte']) assert.equal(nature(d), 'charge', d);
  });
  test('S25 la raison est courte et dit pourquoi', () => {
    const r = classerNature({ designation: 'Frais de port', nb_lignes: 1, nb_lignes_sans_quantite_ni_prix: 0 });
    assert.ok(r.raison.length > 0 && r.raison.length <= 160);
    assert.match(r.raison, /frais/);
  });
});

describe('S27 les faux amis ne sont JAMAIS des frais', () => {
  test('S27 PORTE, PORTAIL, SUPPORT, TRANSPORTEUR A ROULEAUX, TAXEUR restent des articles', () => {
    for (const d of ['PORTE', 'PORTAIL', 'SUPPORT', 'TRANSPORTEUR A ROULEAUX', 'TAXEUR', 'Porte intérieure 83 cm', 'Support de gouttière', 'Portail coulissant', 'Transporteur à rouleaux 3 m']) assert.equal(nature(d), null, d);
  });
  test('S27 les mots ambigus (forfait, gasoil, palette, pose, déplacement, heure) ne classent jamais, et ne sont dans aucune liste', () => {
    for (const d of ['Forfait pose', 'Gasoil', 'Palette de briques', 'Pose carrelage', 'Déplacement', 'Heure de main d\'oeuvre']) assert.equal(nature(d), null, d);
    for (const m of MOTS_AMBIGUS_INTERDITS) { assert.ok(!MOTS_FRAIS.includes(m), m); assert.ok(!MOTS_CHARGE.includes(m), m); }
  });
  test('S27 un mot de frais dans une longue description de produit ne compte pas', () => {
    assert.equal(nature('Cartouche mastic acrylique blanc 310 ml pour joint de transport'), null);
  });
  test('S27 sans désignation : un article', () => {
    assert.equal(nature(''), null);
    assert.equal(nature(null), null);
    assert.equal(classerNature(), null);
  });
});

describe('B1 un mot de frais ne classe que s\'il est le PREMIER mot (brief §14, T2)', () => {
  test('B1 les faux amis de la relecture restent des articles', () => {
    for (const d of ['Chariot de transport', 'Sangle de transport 5 m', 'Caisse de transport outils', 'Film emballage 500 mm', 'Ruban adhésif emballage 50 mm', 'Béton frais C25', 'Mortier frais sac 25 kg',
      'Câble port USB 2 m', 'Bac de livraison 60 l', 'Harnais assurance antichute', 'Corde assurance 10 mm']) assert.equal(nature(d), null, d);
  });
  test('B1 les listes ne contiennent pas les mots écartés du brief', () => {
    for (const m of ['emballage', 'emballages', 'assurance', 'redevance', 'mutuelle', 'amende']) { assert.ok(!MOTS_FRAIS.includes(m) && !MOTS_CHARGE.includes(m), m); }
    for (const m of ['remise', 'rabais', 'ristourne', 'acompte', 'franco', 'camionnage', 'indexation', 'debours']) assert.ok(MOTS_FRAIS.includes(m), m);
    for (const m of ['location', 'formation']) assert.ok(MOTS_CHARGE.includes(m), m);
  });
});

describe('S25 trierNature', () => {
  test('S25 rend une proposition par ligne classée, avec l\'identifiant, la nature et la raison (160 caractères au plus)', () => {
    const r = trierNature([
      { article_fournisseur_id: 'a1', designation: 'Frais de port', vend: null, nb_lignes: 1, nb_lignes_sans_quantite_ni_prix: 0 },
      { article_fournisseur_id: 'a2', designation: 'Ciment gris', vend: null, nb_lignes: 1, nb_lignes_sans_quantite_ni_prix: 0 },
      { article_fournisseur_id: 'a3', designation: 'Loyer', vend: null, nb_lignes: 1, nb_lignes_sans_quantite_ni_prix: 0 },
    ]);
    assert.deepEqual(r.map((p) => [p.article_fournisseur_id, p.nature]), [['a1', 'frais'], ['a3', 'charge']]);
    assert.ok(r.every((p) => p.raison.length <= 160));
    assert.deepEqual(trierNature(null), []);
  });
});
