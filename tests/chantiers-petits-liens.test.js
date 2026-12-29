// PR « Petits liens Chantiers » (06/12/2026, décisions de Jérôme Q5, Q6, Q7) : tests logiques, sans serveur ni navigateur.
//  Q5 un chantier archivé ouvre sa fiche en lecture seule ; Q6 le lien « sans chantier » pose le filtre « Chantier non affecté » (Q7 : voir la PR, non faite).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { demanderFiltreFactures, prendreFiltreFacturesDemande, FILTRE_SANS_CHANTIER, VALEUR_SANS_CHANTIER } from '../js/modules/achatscommun/filtre-factures-demande.js';
import { etatDepartAvecDemande, etatInitial, etatValide } from '../js/modules/achatsfactures/etat-vues.js';
import { SANS_CHANTIER, CRITERES_VIDES, filtrer } from '../js/modules/achatsfactures/logique.js';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (f) => readFileSync(join(RACINE, f), 'utf8');
const sansComm = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');

describe('Q6 filtre demandé à la liste des Factures', () => {
  test('Q6 la valeur du filtre est celle de la liste (une seule orthographe)', () => {
    assert.equal(VALEUR_SANS_CHANTIER, SANS_CHANTIER);
    assert.deepEqual(FILTRE_SANS_CHANTIER.chantiers, ['Chantier non affecté']);
  });

  test('Q6 la demande est lue UNE fois, une forme invalide est ignorée', () => {
    assert.equal(prendreFiltreFacturesDemande(), null);
    demanderFiltreFactures(FILTRE_SANS_CHANTIER);
    assert.deepEqual(prendreFiltreFacturesDemande(), { chantiers: [SANS_CHANTIER] });
    assert.equal(prendreFiltreFacturesDemande(), null);
    for (const mauvais of [null, undefined, {}, { chantiers: [] }, { chantiers: [1] }, { chantiers: [''] }, { chantiers: 'x' }]) {
      demanderFiltreFactures(mauvais);
      assert.equal(prendreFiltreFacturesDemande(), null);
    }
  });

  test('Q6 l\'état de départ porte le filtre, garde le tri de l\'onglet et reste valide ; sans demande rien ne change', () => {
    const neuf = etatDepartAvecDemande(null, 'toutes', FILTRE_SANS_CHANTIER);
    assert.equal(etatValide(neuf), true);
    assert.deepEqual(neuf.filtresAjoutes.chantiers, [SANS_CHANTIER]);
    const garde = { ...etatInitial('toutes'), recherche: 'ciment', tri: { critere: 'montant', sens: 'desc' } };
    garde.filtresAjoutes.fournisseurs = ['Point Q Matériaux'];
    const copie = JSON.stringify(garde);
    const avec = etatDepartAvecDemande(garde, 'toutes', FILTRE_SANS_CHANTIER);
    assert.equal(JSON.stringify(garde), copie); // l'état reçu n'est pas modifié
    assert.deepEqual(avec.tri, { critere: 'montant', sens: 'desc' });
    assert.deepEqual(avec.filtresAjoutes.chantiers, [SANS_CHANTIER]);
    assert.deepEqual(avec.filtresAjoutes.fournisseurs, []); // la demande remplace les anciens filtres
    assert.equal(avec.recherche, '');
    assert.equal(etatDepartAvecDemande(garde, 'toutes', null), garde);
    assert.equal(etatDepartAvecDemande(null, 'toutes', { chantiers: [] }), null);
  });

  test('Q6 le filtre garde les factures sans chantier et seulement elles (exemple à 100 €)', () => {
    const f = [{ id: 'a', montant_ht: 100, chantiers: null }, { id: 'b', montant_ht: 100, chantiers: { nom: 'Villa' } }];
    const criteres = { ...CRITERES_VIDES, chantiers: [...FILTRE_SANS_CHANTIER.chantiers] };
    assert.deepEqual(filtrer(f, criteres, { pastilles: {} }).map((x) => x.id), ['a']);
  });

  test('Q6 le lien de la fiche pose la demande avant d\'ouvrir la liste, et la liste la lit', () => {
    const fiche = sansComm(lire('js/modules/achatschantiers/fiche-chantier.js'));
    assert.match(fiche, /demanderFiltreFactures\(FILTRE_SANS_CHANTIER\);\s*naviguer\(ROUTE_FACTURES\)/); // une PAGE : aucun onglet de liste (B1 du 06/12/2026)
    assert.doesNotMatch(fiche, /cleDeListe/);
    const ecrans = sansComm(lire('js/modules/achatsfactures/ecrans.js'));
    assert.match(ecrans, /const demande = prendreFiltreFacturesDemande\(\);/); // AM3 : la demande est consommée dans tous les cas (l'adresse, si elle porte des réglages, l'emporte)
    assert.match(ecrans, /const garde = etatDepartDuPoste\(poste\?\.etat \?\? null, v\.vue\);/);
    assert.match(ecrans, /etatDepartAvecDemande\(garde, v\.vue, demande\)/);
    // le module Chantiers n'importe pas le module Factures : il passe par achatscommun
    assert.doesNotMatch(fiche, /from '\.\.\/achatsfactures/);
  });
});

describe('Q5 chantier archivé', () => {
  test('Q5 la ligne d\'un archivé ouvre l\'onglet quand les onglets sont possibles, sinon rien (repli gardé)', () => {
    const ecran = sansComm(lire('js/modules/achatschantiers/ecran.js'));
    assert.match(ecran, /if \(estArchive\(c\) && !ongletsActifs\(\)\) return;/);
    assert.match(ecran, /\(estArchive\(c\) && !ongletsActifs\(\) \? \{\} :/);
  });

  test('Q5 la fiche dit « Chantier archivé » et ne propose aucun stylo', () => {
    const fiche = sansComm(lire('js/modules/achatschantiers/fiche-chantier.js'));
    const entete = sansComm(lire('js/modules/achatscommun/chantier-entete.js')); // L6 : l'en-tête est commun aux deux volets
    assert.match(entete, /MENTION_ARCHIVE = 'Chantier archivé : lecture seule/);
    assert.match(entete, /estArchive\(c\) \? h\('span', \{ dataset: \{ role: 'mention-archive' \} \}/);
    assert.match(fiche, /const modifiable = !estArchive\(c\) && !compteLecteur\(\);/);
    assert.match(entete, /if \(stylos && !lecteur && !estArchive\(c\)\) stylos\.monter\(h2, c, \{ archiver: bouton, occupe \}\);/);
  });
});
