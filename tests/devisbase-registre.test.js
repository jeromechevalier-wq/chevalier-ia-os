// Devis 0.2.0, PR 3a (28/11/2026) : déclaration du module `devisbase` dans le registre (C1), jamais monté sans le champ `modules` d'une maison (C2),
// jamais allumé avec Devis 0.1.0 (C3), allumé dans une maison qui le liste (C4), portail devis, et messages de l'écran égaux à ceux du serveur (C9).
// Importe functions/src/devisbase-appel.js (copie du registre faite par `npm run preparer`) : ce fichier tourne dans `test:fonctions`.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { MODULES_DECLARES, IDS_MODULES, moduleDeclare, verifierActivation, modulesActifsDuClient } from '../js/os/registre.js';
import { MODULES, MODULES_CLIENT } from '../js/os/modules.js';
import { modulesDeLaMaison } from '../js/os/maison-modules.js';
import { modulesDuPortail } from '../js/os/portail.js';
import { devisBaseAllume, MESSAGE_ETEINT } from '../functions/src/devisbase-appel.js';
import { MESSAGE_PAS_BRANCHEE, MESSAGE_PAS_INSTALLE, ACTIONS_DEVISBASE, prixDeVente, MESSAGES_CONFLIT } from '../functions/src/base/devis-base.js';
import { readFileSync } from 'node:fs';
import * as L from '../js/modules/devisbase/logique.js';
import * as F from '../js/modules/devisbase/fiche-logique.js';

const ACHATS = ['achatsfactures', 'tableauachats', 'achatschantiers', 'achatsfournisseurs', 'achatsarticles'];
const ERREUR_DEUX = 'Le module « Devis 0.2.0 » ne s\'allume pas avec « Devis » : un seul des deux.';

describe('C1 déclaration', () => {
  test('C1 devisbase est déclaré juste après devis, avec les champs du brief', () => {
    const ids = MODULES_DECLARES.map((m) => m.id);
    assert.equal(ids.indexOf('devisbase'), ids.indexOf('devis') + 1);
    const d = moduleDeclare('devisbase');
    assert.equal(d.nom, 'Devis 0.2.0');
    assert.equal(d.libelleMenu, 'Devis 0.2.0');
    assert.equal(d.prefixe, 'devisbase');
    assert.equal(d.seulJerome, true);
    assert.equal(d.surReglage, true);
    assert.deepEqual([...d.incompatibles], ['devis']);
    assert.equal(d.entreeMenu, 'devisbase/catalogue');
    assert.deepEqual(d.ecrans.map((e) => e.route), ['devisbase/catalogue']);
    assert.deepEqual([...d.collections], []);
    assert.deepEqual([...d.outilsMcp], []);
    assert.deepEqual([...d.dependances], []);
    assert.equal(d.socle, undefined, 'pas de socle en 3a');
    assert.deepEqual(d.reglages.sections.map((s) => [s.id, s.libelle]), [['reglages-familles-devisbase', 'Familles d’articles'], ['reglages-export-devisbase', 'Sauvegarde du catalogue']]); // PR 3b-1 : + Familles d'articles, avant la sauvegarde
    assert.equal(moduleDeclare('devis').incompatibles, undefined, 'la déclaration de Devis 0.1.0 ne change pas');
  });
  test('C1 jamais sur la plateforme des clients', () => {
    assert.ok(!IDS_MODULES.includes('devisbase'));
    assert.ok(!MODULES_CLIENT.some((m) => m.id === 'devisbase'));
    const v = verifierActivation(['devisbase']);
    assert.deepEqual(v.actifs, []);
    assert.equal(v.ok, false);
    assert.deepEqual(modulesActifsDuClient({ modules: { devisbase: true } }).actifs, []);
  });
  test('C1 dans une maison : accepté seul', () => {
    assert.deepEqual(verifierActivation(['devisbase'], { maison: true }), { ok: true, actifs: ['devisbase'], erreurs: [] });
  });
  test('C1 chaque identifiant de `incompatibles` existe et est déclaré AVANT le module', () => {
    const ids = MODULES_DECLARES.map((m) => m.id);
    for (const m of MODULES_DECLARES) {
      for (const i of m.incompatibles ?? []) {
        assert.ok(ids.includes(i), `${m.id} : incompatible inconnu ${i}`);
        assert.ok(ids.indexOf(i) < ids.indexOf(m.id), `${m.id} : ${i} doit être déclaré avant`);
      }
    }
  });
});

describe('C2 jamais sans réglage', () => {
  test('C2 sans champ `modules` (CRM de Jérôme) : devisbase jamais monté, même pour le titulaire ; Devis, Console et Achats inchangés', () => {
    const titulaire = modulesDeLaMaison(MODULES, { titulaire: true }).modules.map((m) => m.id);
    assert.ok(!titulaire.includes('devisbase'));
    for (const id of ['devis', 'console', ...ACHATS]) assert.ok(titulaire.includes(id), id);
    const autre = modulesDeLaMaison(MODULES, { titulaire: false }).modules.map((m) => m.id);
    assert.ok(!autre.includes('devisbase'));
    assert.ok(autre.includes('devis'));
    assert.ok(MODULES.find((m) => m.id === 'devisbase').surReglage, 'versModule passe le champ');
  });
  test('C2 serveur : champ absent → refus', () => {
    assert.equal(devisBaseAllume({ etat: 'absent' }), false);
  });
});

describe('C3 jamais avec Devis 0.1.0', () => {
  test('C3 réglage [devis, devisbase] : devis gardé, devisbase refusé avec le message', () => {
    const v = verifierActivation(['devis', 'devisbase'], { maison: true });
    assert.deepEqual(v.actifs, ['devis']);
    assert.deepEqual(v.erreurs, [ERREUR_DEUX]);
    const ordreInverse = verifierActivation(['devisbase', 'devis'], { maison: true });
    assert.deepEqual(ordreInverse.actifs, ['devis'], 'l\'ordre du réglage ne change rien : l\'ancien module gagne');
    const m = modulesDeLaMaison(MODULES, { titulaire: false, brut: ['devis', 'devisbase'] });
    assert.deepEqual(m.modules.map((x) => x.id), ['devis']);
    assert.ok(m.avertissements.includes(ERREUR_DEUX));
  });
  test('C3 serveur : devisBaseAllume est faux quand les deux sont listés (registre réel)', () => {
    assert.equal(devisBaseAllume({ etat: 'present', brut: ['devis', 'devisbase'] }), false);
  });
  test('C3 portail devis : jamais devisbase', () => {
    assert.deepEqual(modulesDuPortail('portail-devis', ['devis', 'devisbase']), ['devis']);
    assert.deepEqual(modulesDuPortail('portail-devis', ['devisbase']), []);
  });
});

describe('C4 allumé dans une maison', () => {
  test('C4 réglage [5 Achats, devisbase] : un compte non titulaire a les Achats et Devis 0.2.0, arrivée sur Factures', () => {
    const m = modulesDeLaMaison(MODULES, { titulaire: false, brut: [...ACHATS, 'devisbase'] });
    assert.deepEqual(m.modules.map((x) => x.id).sort(), [...ACHATS, 'devisbase'].sort());
    assert.equal(m.accueil, 'achatsfactures/liste');
    assert.deepEqual(m.avertissements, []);
  });
  test('C4 serveur : devisBaseAllume vrai sans faux `actifs` (registre réel)', () => {
    assert.equal(devisBaseAllume({ etat: 'present', brut: ['devisbase'] }), true);
    assert.equal(devisBaseAllume({ etat: 'present', brut: [...ACHATS, 'devisbase'] }), true);
  });
});

describe('C9 messages de l\'écran = messages du serveur', () => {
  test('C9 les constantes recopiées dans logique.js sont celles du serveur', () => {
    assert.equal(L.MESSAGE_ETEINT, MESSAGE_ETEINT);
    assert.equal(L.MESSAGE_PAS_BRANCHEE, MESSAGE_PAS_BRANCHEE);
    assert.equal(L.MESSAGE_PAS_INSTALLE, MESSAGE_PAS_INSTALLE);
  });
  test('O10 le message de conflit du bloc Composants est celui du serveur (PR 3c-2 ; « Les ouvrages arrivent plus tard. » a disparu)', () => {
    assert.equal(F.MESSAGE_CONFLIT_ARTICLE, MESSAGES_CONFLIT.articles_vente.conflit);
    assert.ok(!('MESSAGE_OUVRAGE' in F));
  });
});

describe('E14 actions appelées par l\'écran = actions du service (PR 3b-1)', () => {
  test('E14 chaque action d\'ACTIONS_APPELEES (donnees.js) existe dans ACTIONS_DEVISBASE du serveur ; un seul httpsCallable', () => {
    const d = readFileSync(new URL('../js/modules/devisbase/donnees.js', import.meta.url), 'utf8');
    const bloc = /export const ACTIONS_APPELEES = Object\.freeze\(\[([\s\S]*?)\]\);/.exec(d);
    const appelees = [...bloc[1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    assert.ok(appelees.length >= 15); // PR 3b-2 : + lire_article, lister_unites, creer_article, modifier_article, activer_article ; PR 3c-2 : + les 4 actions des ouvrages
    for (const a of ['lire_ouvrage', 'ajouter_composant', 'modifier_composant', 'retirer_composant']) assert.ok(appelees.includes(a), a);
    for (const a of appelees) assert.ok(ACTIONS_DEVISBASE.includes(a), a);
    assert.equal((d.match(/httpsCallable\(/g) ?? []).length, 1);
  });
});

describe('E2 aperçu du prix de la fiche = prix rendu par le service (relecture Fable de la PR 791)', () => {
  test('E2 pour (100 ; 20), (100 ; vide), (12,35 ; 33,33), (0 ; 20) : apercuPrixVente = euros(prixDeVente(...).prixVente)', () => {
    for (const [achatTexte, margeTexte, achat, marge] of [['100', '20', 100, 20], ['100', '', 100, null], ['12,35', '33,33', 12.35, 33.33], ['0', '20', 0, 20]]) {
      const serveur = L.euros(prixDeVente({ prix_achat: achat, marge, type: 'fourniture' }).prixVente);
      assert.equal(F.apercuPrixVente(achatTexte, margeTexte, 'fourniture'), serveur, `${achatTexte} ; ${margeTexte}`);
    }
  });
});
