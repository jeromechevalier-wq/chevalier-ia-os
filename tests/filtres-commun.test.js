// J1 (22/10/2026) : filtre de l'historique d'une fiche à cases à cocher, logique « OU » ; l'ancien appel par une chaîne reste valable (serveur MCP).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../js/modules/crm/logique.js';
import { readFileSync } from 'node:fs';
import { SEUIL_LISTE_A_CASES, enListeDeroulante, resumeChoix, motTout } from '../js/os/liste-a-cases.js';
import { TYPES_GROUPES_COLONNE, bornesInversees, TEXTE_BORNES_INVERSEES } from '../js/os/filtres-colonnes.js';

// A39 (29/11/2026) : types de groupes d'une « vue table », AJOUTÉS au composant commun sans changer les groupes existants du CRM.
describe('A39 fenêtre « Filtres » commune : types contient, montant, date, oui/non', () => {
  const code = readFileSync(new URL('../js/modules/crm/filtres.js', import.meta.url), 'utf8');
  test('A39-1 le composant commun sait dessiner les quatre nouveaux types', () => {
    assert.deepEqual([...TYPES_GROUPES_COLONNE], ['contient', 'montant', 'date', 'ouinon']);
    assert.match(code, /ctl\.type === 'contient'/);
    assert.match(code, /ctl\.type === 'montant' \|\| ctl\.type === 'date'/);
    assert.match(code, /ctl\.type === 'ouinon'/);
    assert.match(code, /auMontage: groupe \? \(\) => amenerGroupe\(corps, groupe\)/);
  });
  test('A39-11 bornes inversées : un petit texte le dit (« De » plus grand que « À », « Du » après « Au »)', () => {
    assert.equal(TEXTE_BORNES_INVERSEES.montant, '« De » doit être plus petit que « À »');
    assert.equal(bornesInversees('montant', '200', '100'), true);
    assert.equal(bornesInversees('montant', '100,50', '100,5'), false); // égales : pas inversées
    assert.equal(bornesInversees('montant', '1 000', '999'), true);
    assert.equal(bornesInversees('montant', '200', ''), false); // une seule borne : rien à dire
    assert.equal(bornesInversees('montant', 'abc', '1'), false);
    assert.equal(bornesInversees('date', '2026-11-30', '2026-11-01'), true);
    assert.equal(bornesInversees('date', '2026-11-01', '2026-11-01'), false);
    assert.equal(bornesInversees('date', '', '2026-11-01'), false);
    const code = readFileSync(new URL('../js/os/filtres-colonnes.js', import.meta.url), 'utf8');
    assert.match(code, /avertissement\.hidden = !bornesInversees\(type, valeurs\.de, valeurs\.a\)/);
  });
  test('A39-1 aucune liste du CRM (Personnes, Organisations, Affaires) ne s’en sert : leurs fenêtres ne changent pas', () => {
    const controles = code.slice(code.indexOf('function controles(liste)'), code.indexOf('Fenêtre « Filtres » COMMUNE'));
    assert.doesNotMatch(controles, /'contient'|'montant'|'date'|'ouinon'/);
    for (const branche of ["ctl.type === 'cases'", "ctl.type === 'oui'", "ctl.type === 'choix'", "ctl.type === 'organisations'"]) assert.ok(code.includes(branche), branche);
  });
});

// A38 (29/11/2026) : règle de Jérôme pour la fenêtre « Filtres » commune.
describe('A38 fenêtre « Filtres » : pas de boîte qui défile, liste à cases au-delà de 3 valeurs', () => {
  test('A38-2 3 valeurs ou moins : cases en ligne ; A38-3 plus de 3 : liste déroulante à cases', () => {
    assert.equal(SEUIL_LISTE_A_CASES, 3);
    assert.equal(enListeDeroulante(3), false);
    assert.equal(enListeDeroulante(4), true);
    assert.equal(resumeChoix([]), 'Tous');
    assert.equal(resumeChoix(['Béton X']), 'Béton X');
    assert.equal(resumeChoix(['a', 'b', 'c']), '3 choisis');
  });
  test('1 (A19) « Tous / Toutes » et « N choisis / choisies » s’accordent avec le titre du groupe ; libelleTout explicite prioritaire', () => {
    for (const t of ['Fournisseur', 'Chantier', 'État', 'Statut', 'Type de source', 'Pilier des pistes', 'Format des pistes', 'Secteur']) {
      assert.equal(motTout(t), 'Tous', t);
      assert.equal(resumeChoix(['a', 'b'], t), '2 choisis', t);
    }
    for (const t of ['Famille', 'Catégorie', 'Étape', 'Source', 'Étiquettes', 'Priorité', 'Phase', 'Ville', 'Offre', 'Origine', 'Automatisation']) {
      assert.equal(motTout(t), 'Toutes', t);
      assert.equal(resumeChoix(['a', 'b'], t), '2 choisies', t);
    }
    assert.equal(resumeChoix([], 'État', 'Tous les états'), 'Tous les états');
  });
  test('A38-1 le composant commun branche la liste à cases (hors arbre) et peut s’ouvrir sur un groupe précis', () => {
    const code = readFileSync(new URL('../js/modules/crm/filtres.js', import.meta.url), 'utf8');
    assert.match(code, /!ctl\.arbre && enListeDeroulante\(ctl\.options\.length\)/);
    assert.match(code, /groupe = null \}\)/);
    const css = readFileSync(new URL('../css/os.css', import.meta.url), 'utf8');
    const bloc = css.slice(css.indexOf('.liste-a-cases {'), css.indexOf('@media', css.indexOf('.liste-a-cases {')));
    assert.doesNotMatch(bloc, /max-height|overflow-y|overflow: auto/); // la liste ouverte s'affiche en entier : seule la fenêtre défile
    for (const f of ['achatsfactures.css', 'achatsarticles.css', 'pilotage.css']) {
      assert.doesNotMatch(readFileSync(new URL(`../css/${f}`, import.meta.url), 'utf8'), /\.(filtre-liste|pilotage-cases) \{[^}]*max-height/);
    }
  });
});

const donnees = {
  activites: [{ id: 'a', fait: true, dateFait: new Date('2026-10-12T10:00:00Z'), type: 'appel', titre: 'Appel' }],
  notes: [{ id: 'n', texte: 'Une note', creeLe: new Date('2026-10-14T10:00:00Z') }],
  evenements: [
    { id: 'd', type: 'document', texte: 'Document joint : Devis', date: new Date('2026-10-13T10:00:00Z') },
    { id: 'e', type: 'email_envoye', texte: 'Email', date: new Date('2026-10-15T10:00:00Z') },
  ],
};
const ids = (filtre) => L.entreesHistorique(donnees, filtre).map((e) => e.element.id);

describe('J1 filtre de l’historique à cases à cocher', () => {
  test('J1 rien de coché ([], « tous », absent) = tout l’historique', () => {
    assert.deepEqual(ids([]), ['e', 'n', 'd', 'a']);
    assert.deepEqual(ids('tous'), ['e', 'n', 'd', 'a']);
    assert.deepEqual(ids(undefined), ['e', 'n', 'd', 'a']);
  });
  test('J1 plusieurs types cochés : au moins un type (logique OU)', () => {
    assert.deepEqual(ids(['notes', 'documents']), ['n', 'd']);
    assert.deepEqual(ids(['activites', 'evenements']), ['e', 'a']);
    assert.deepEqual(ids(['notes']), ['n']);
  });
  test('J1 une chaîne seule marche toujours (compatibilité du serveur MCP)', () => {
    assert.deepEqual(ids('notes'), ['n']);
    assert.deepEqual(ids('documents'), ['d']);
  });
  test('J1 un type inconnu seul ne cache rien ; un type inconnu parmi d’autres est ignoré', () => {
    assert.deepEqual(ids(['n’importe quoi']), ['e', 'n', 'd', 'a']);
    assert.deepEqual(ids(['n’importe quoi', 'notes']), ['n']);
  });
  test('J1 les types proposés dans la fenêtre n’ont plus « Tous »', () => {
    assert.deepEqual(L.TYPES_FILTRE_HISTORIQUE.map((f) => f.id), ['activites', 'notes', 'documents', 'affaires', 'evenements']);
    assert.deepEqual(L.typesHistoriqueValides(['notes', 'tous', 'x', 'activites']), ['activites', 'notes']);
  });
});
