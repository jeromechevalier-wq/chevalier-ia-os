// 11/12/2026 : (1) avertissement « quantité × prix ≠ total de la ligne » après une correction au crayon ; (2) « Destinataire » : le nom est comparé
// sans forme juridique en tête ou en fin, sans espaces ni ponctuation. Données inventées.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { avertissements, ecartDeLigne } from '../js/modules/achatsfactures/corrections-logique.js';
import { controleDestinataire, nomEssentiel } from '../js/modules/achatsfactures/controles.js';
import { memeNom } from '../functions/src/base/lecture-factures/moteur.js';

const L = (o) => ({ id: `l${o.position}`, position: 1, quantite: 1, prix_unitaire_ht: 100, remise_pct: null, montant_ht: 100, champs_corriges: ['ligne_prix_unitaire_ht'], ...o });
const corrigee = { nb_corrections_en_vigueur: 1 };
const sansCorrection = { nb_corrections_en_vigueur: 0 };
const texteDe = (liste) => liste.filter((a) => a.code.startsWith('ligne_qte_prix_ecart')).map((a) => a.texte.replace(/\s/g, ' '));

describe('1 : quantité × prix unitaire ≠ total de la ligne', () => {
  test('1a : l’écart est dit, avec la phrase attendue', () => {
    const e = ecartDeLigne(L({ position: 1, prix_unitaire_ht: 121, montant_ht: 120 }));
    assert.equal(e.texte.replace(/\s/g, ' '), 'Ligne 1 : 1 × 121,00 € font 121,00 €, mais le total de la ligne est 120,00 €.');
  });
  test('1b : avec une remise, la phrase la dit', () => {
    const e = ecartDeLigne(L({ position: 2, quantite: 2, prix_unitaire_ht: 100, remise_pct: 10, montant_ht: 150 }));
    assert.equal(e.texte.replace(/\s/g, ' '), 'Ligne 2 : 2 × 100,00 € moins 10 % de remise font 180,00 €, mais le total de la ligne est 150,00 €.');
  });
  test('1c : pas de fausse alerte : prix net (après remise) ou prix brut avec la remise, tolérance de 2 centimes, signes', () => {
    assert.equal(ecartDeLigne(L({ quantite: 2, prix_unitaire_ht: 90, remise_pct: 10, montant_ht: 180 })), null); // prix rangé = prix net
    assert.equal(ecartDeLigne(L({ quantite: 2, prix_unitaire_ht: 100, remise_pct: 10, montant_ht: 180 })), null); // prix brut + remise
    assert.equal(ecartDeLigne(L({ quantite: 3, prix_unitaire_ht: 33.33, montant_ht: 100 })), null); // 99,99 : 1 centime
    assert.equal(ecartDeLigne(L({ quantite: 1, prix_unitaire_ht: 100, montant_ht: 100.02 })), null);
    assert.ok(ecartDeLigne(L({ quantite: 1, prix_unitaire_ht: 100, montant_ht: 100.03 })));
    assert.equal(ecartDeLigne(L({ quantite: -1, prix_unitaire_ht: 100, montant_ht: -100 })), null);
    assert.equal(ecartDeLigne(L({ quantite: 1, prix_unitaire_ht: 100, montant_ht: -100 })), null);
  });
  test('1c2 : tolérance = max(0,02 €, |quantité| × 0,005 €) : un prix imprimé arrondi n’est pas une erreur', () => {
    assert.equal(ecartDeLigne(L({ quantite: 1250, prix_unitaire_ht: 0.37, montant_ht: 460.25 })), null); // écart 2,25 € ≤ 6,25 €
    assert.equal(ecartDeLigne(L({ quantite: -1250, prix_unitaire_ht: 0.37, montant_ht: -460.25 })), null);
    assert.ok(ecartDeLigne(L({ quantite: 1250, prix_unitaire_ht: 0.37, montant_ht: 455 }))); // écart 7,50 € > 6,25 €
    assert.ok(ecartDeLigne(L({ quantite: 2, prix_unitaire_ht: 100, montant_ht: 199.97 }))); // 2 unités : la tolérance reste 0,02 €
  });
  test('1d : rien si une valeur manque, ni pour une ligne ignorée', () => {
    for (const o of [{ quantite: null }, { prix_unitaire_ht: null }, { montant_ht: null }, { quantite: '' }, { ligne_vide: true, montant_ht: 5 }]) {
      assert.equal(ecartDeLigne(L({ montant_ht: 50, ...o })), null, JSON.stringify(o));
    }
  });
  test('1e : seulement si la facture a été corrigée, et sur les lignes touchées à la main ; jamais bloquant (un avertissement parmi les autres), dans l’ordre des lignes', () => {
    const lignes = [L({ position: 3, prix_unitaire_ht: 10, montant_ht: 20 }), L({ position: 1, prix_unitaire_ht: 121, montant_ht: 120 }), L({ position: 2 })];
    const f = { montant_ht: 100, montant_tva: 20, montant_ttc: 120 };
    assert.deepEqual(texteDe(avertissements({ f, fiche: sansCorrection, lignes })), []);
    const t = texteDe(avertissements({ f, fiche: corrigee, lignes }));
    assert.equal(t.length, 2);
    assert.match(t[0], /^Ligne 1 :/);
    assert.match(t[1], /^Ligne 3 : 1 × 10,00 € font 10,00 €, mais le total de la ligne est 20,00 €\.$/);
    // Une correction tout juste faite (codes de la réponse) compte aussi comme « corrigée ».
    assert.equal(texteDe(avertissements({ f, fiche: sansCorrection, codes: ['hausses_et_suivi_recalcules'], lignes })).length, 2);
    // Seulement les lignes corrigées ou ajoutées à la main : une ligne lue telle quelle n'est jamais signalée.
    const lues = [L({ position: 1, prix_unitaire_ht: 121, montant_ht: 120, champs_corriges: [] }), L({ position: 2, prix_unitaire_ht: 10, montant_ht: 20, champs_corriges: null }),
      L({ position: 3, prix_unitaire_ht: 10, montant_ht: 20, champs_corriges: [], ajoutee_a_la_main: true })];
    const t2 = texteDe(avertissements({ f, fiche: corrigee, lignes: lues }));
    assert.equal(t2.length, 1);
    assert.match(t2[0], /^Ligne 3 :/);
    // Sans lignes : rien ne casse.
    assert.deepEqual(texteDe(avertissements({ f, fiche: corrigee })), []);
  });
});

const IDENT = { nom: 'Nom04', noms: ['SCOP Nom04'], siren: '123456782', siret: null, adresseMots: [] };
const dest = (d) => controleDestinataire({ destinataire: { nom: null, siret: null, siren: null, adresse: null, ...d } }, IDENT);

describe('2 : « Destinataire » : forme juridique, espaces et ponctuation ignorés', () => {
  test('2a : « Scop/Nom04 » = « NOM 04 » = « SCOP Nom04 » = « S.C.O.P. Nom04 »', () => {
    for (const n of ['Scop/Nom04', 'NOM 04', 'SCOP Nom04', 'Nom04 SCOP', 'S.C.O.P. Nom04', 'nom-04 sarl', 'SAS NOM 04']) assert.equal(nomEssentiel(n), 'nom04', n);
  });
  test('2b : un nom reconnu, sans numéro, est vert « Nom concordant » (B7, 22/12/2026)', () => {
    const c = dest({ nom: 'Scop/Nom04' });
    assert.equal(c.etat, 'ok');
    assert.equal(c.phrase, 'Nom concordant');
    assert.equal(dest({ nom: 'NOM 04' }).etat, 'ok');
  });
  test('2c : un nom vraiment différent reste une anomalie ; jamais par morceau', () => {
    assert.equal(dest({ nom: 'Nom04 Services' }).etat, 'anomalie');
    assert.equal(dest({ nom: 'Autre Entreprise' }).phrase, 'Adressée à « Autre Entreprise »');
    assert.equal(dest({ nom: 'SCOP' }).etat, 'anomalie'); // une forme seule ne reconnaît personne
    assert.equal(nomEssentiel('Nom04 Services'), 'nom04services');
  });
  test('2d : un SIREN différent reste une anomalie quel que soit le nom', () => {
    const c = dest({ nom: 'SCOP Nom04', siren: '500000021' });
    assert.equal(c.etat, 'anomalie');
    assert.match(c.phrase, /^Autre numéro : 500000021/);
  });
  test('2e : la lecture (serveur) suit la même règle', () => {
    assert.ok(memeNom('Scop/Nom04', 'NOM 04'));
    assert.ok(memeNom('SCOP Nom04', 'Nom04'));
    assert.ok(!memeNom('Nom04 Services', 'Nom04'));
    assert.ok(!memeNom('SCOP Nom04', 'SARL Nom04', true)); // exact : deux formes différentes restent différentes
    assert.ok(memeNom('SCOP Nom04', 'Scop/Nom04', true));
  });
});
