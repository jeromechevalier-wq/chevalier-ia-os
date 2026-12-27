// A39b (29/11/2026) : filtres enregistrés des vues table, règle 5 de « Sortes de vues » (docs/consignes-ui.md).
// Liste « Filtre : <nom> ▾ », menu « ⋯ » (Modifier les critères, Renommer, Supprimer), bouton « Enregistrer ce filtre » de la fenêtre Filtres,
// filtres à la personne seule, anciens filtres lisibles sans migration. Le parcours à l'écran est dans tests/e2e/filtres-enregistres.spec.js.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as F from '../js/modules/crm/filtres-enregistres-logique.js';
import * as L from '../js/modules/crm/logique.js';
import * as P from '../js/modules/projets/logique.js';

const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), 'utf8');
const MOI = 'moi@exemple.fr';
const ANCIENS = [
  { id: 'chaudes_1', nom: 'Chaudes', liste: 'affaires', criteres: { priorites: ['chaud'] }, ordre: 1 },
  { id: 'sans_liste', nom: 'Sans liste', criteres: { enRetard: true }, ordre: 2 }, // tout premier format : pas de `liste` = affaires
  { id: 'manosque', nom: 'Anciens de Manosque', liste: 'personnes', criteres: { villes: ['Manosque'] }, ordre: 3 },
  { id: 'revues', nom: 'Revues', liste: 'projets', criteres: { statuts: ['termine'] }, ordre: 4 },
];

describe('A39b filtres enregistrés', () => {
  test('A39b-1 liste « Filtre : <nom> ▾ » : le texte dit le filtre reconnu, « aucun » ou « non enregistré »', () => {
    const completer = (c) => L.criteresComplets('affaires', c);
    const visibles = F.filtresVisibles(ANCIENS, 'affaires', MOI);
    const enCours = F.filtreEnCours(visibles, { priorites: ['chaud'] }, completer);
    assert.equal(enCours?.id, 'chaudes_1');
    assert.equal(F.libelleChoix(enCours, true), 'Filtre : Chaudes');
    assert.equal(F.libelleChoix(null, false), 'Filtre : aucun');
    assert.equal(F.libelleChoix(null, true), 'Filtre : non enregistré');
    assert.equal(F.filtreEnCours(visibles, { priorites: ['chaud', 'froid'] }, completer), null);
    // l'ordre des cases cochées ne compte pas
    assert.ok(F.memesCriteres({ etapes: ['a', 'b'] }, { etapes: ['b', 'a'] }));
    // le composant remplace le signet sans texte, sur toutes les listes qui l'avaient, et se pose à côté de « Trier par »
    const filtres = lire('js/modules/crm/filtres.js');
    assert.doesNotMatch(filtres, /'aria-label': 'Filtres enregistrés'/);
    assert.match(filtres, /choixFiltre: choix\.element/);
    assert.doesNotMatch(lire('js/modules/projets/projets.js'), /signet:/);
    for (const ecran of ['affaires', 'personnes', 'organisations']) assert.match(lire(`js/modules/crm/${ecran}.js`), /groupeChoixEtTri\(filtres\.choixFiltre, choixTri\.element\)/, ecran);
    const composant = lire('js/modules/crm/filtres-enregistres.js');
    assert.match(composant, /'Aucun filtre'/);
    assert.match(composant, /'Enregistrer le filtre actuel…'/);
    assert.ok(composant.indexOf("'Aucun filtre'") < composant.indexOf('...lignes') && composant.indexOf('...lignes') < composant.indexOf("'Enregistrer le filtre actuel…'"), 'ordre : Aucun filtre, les filtres, puis Enregistrer');
  });

  test('A39b-2 enregistrer : nom obligatoire, nom déjà pris refusé (sans casse ni accents), le nouveau filtre porte son propriétaire', () => {
    const visibles = F.filtresVisibles(ANCIENS, 'affaires', MOI);
    assert.equal(F.erreurNom('  ', visibles), 'Le nom du filtre est obligatoire.');
    assert.equal(F.erreurNom('chaudes', visibles), 'Un filtre porte déjà ce nom.');
    assert.equal(F.erreurNom('Revues', visibles), null); // « Revues » est un filtre de Projets : libre pour les Affaires
    const f = F.nouveauFiltre({ nom: ' Mes  chaudes ', liste: 'affaires', criteres: { priorites: ['chaud'] }, filtres: ANCIENS, email: MOI, suffixe: 'ab12' });
    assert.deepEqual(f, { id: 'mes_chaudes_ab12', nom: 'Mes chaudes', liste: 'affaires', criteres: { priorites: ['chaud'] }, ordre: 5, proprietaire: MOI });
    // même format qu'avant (id, nom, liste, criteres, ordre) ; `proprietaire` seulement si l'adresse est connue
    assert.equal('proprietaire' in F.nouveauFiltre({ nom: 'x', liste: 'affaires', criteres: {}, email: '' }), false);
  });

  test('A39b-3 modifier les critères : seul le filtre visé change, la fenêtre Filtres porte « Mettre à jour ce filtre »', () => {
    const apres = F.majCriteresFiltre(ANCIENS, 'chaudes_1', { priorites: ['tiede'] });
    assert.deepEqual(apres[0].criteres, { priorites: ['tiede'] });
    assert.deepEqual(apres.slice(1), ANCIENS.slice(1));
    const composant = lire('js/modules/crm/filtres-enregistres.js');
    assert.match(composant, /'Modifier les critères'/);
    assert.match(composant, /libelle: 'Mettre à jour ce filtre'/);
  });

  test('A39b-4 renommer : le nom change, l’ordre et les critères restent ; un nom pris par un autre filtre est refusé, le sien non', () => {
    const visibles = F.filtresVisibles(ANCIENS, 'affaires', MOI);
    assert.equal(F.erreurNom('Chaudes', visibles, 'chaudes_1'), null);
    assert.equal(F.erreurNom('sans LISTE', visibles, 'chaudes_1'), 'Un filtre porte déjà ce nom.');
    const apres = F.renommerFiltre(ANCIENS, 'chaudes_1', 'Très chaudes');
    assert.deepEqual(apres[0], { ...ANCIENS[0], nom: 'Très chaudes' });
    assert.match(lire('js/modules/crm/filtres-enregistres.js'), /'Renommer'/);
  });

  test('A39b-5 supprimer avec confirmation : le message dit ce qui se passe puis « Tu confirmes ? », le bouton nomme le geste, aucun message ne parle d’« Annuler »', () => {
    const message = F.messageSuppression('Chaudes');
    assert.match(message, /« Chaudes »/);
    assert.match(message, /Tu confirmes\u00a0\?$/);
    assert.doesNotMatch(message, /Annuler/);
    assert.deepEqual(F.supprimerFiltre(ANCIENS, 'chaudes_1').map((f) => f.id), ['sans_liste', 'manosque', 'revues']);
    for (const fichier of ['js/modules/crm/filtres-enregistres.js', 'js/modules/crm/reglages.js']) {
      const code = lire(fichier);
      assert.match(code, /F\.messageSuppression\(f\.nom\), libelleOk: 'Supprimer le filtre'/, fichier);
    }
  });

  test('A39b-6 « Enregistrer ce filtre » dans la fenêtre Filtres : en contour, entre « Tout effacer » et « Appliquer », grisé avec sa raison sans critère', () => {
    const code = lire('js/modules/crm/filtres.js');
    const i = code.indexOf("{ libelle: 'Tout effacer', valeur: 'effacer' }");
    const j = code.indexOf('...boutonsEnregistrer(', i);
    const k = code.indexOf("{ libelle: 'Appliquer', valeur: 'appliquer', style: 'principal' }", j);
    assert.ok(i > 0 && j > i && k > j, 'ordre des boutons');
    assert.match(code, /valeur: 'enregistrer', avantFermeture/); // pas de style : bouton contour (bouton-secondaire)
    assert.match(code, /bouton\.disabled = !actif/);
    assert.match(code, /bouton\.title = RAISON_SANS_CRITERE/);
    assert.equal(F.RAISON_SANS_CRITERE, 'Choisis au moins un critère pour pouvoir enregistrer un filtre.');
    assert.match(lire('js/modules/crm/filtres-enregistres.js'), /libelle: 'Enregistrer ce filtre'/);
    // « aucun critère » = rien hors recherche (CRM et Projets)
    assert.equal(L.criteresActifs('affaires', { recherche: '' }), false);
    assert.equal(L.criteresActifs('affaires', { priorites: ['chaud'] }), true);
    assert.equal(P.filtresProjetsActifs({ recherche: 'abc' }), 0);
    assert.equal(P.filtresProjetsActifs({ statuts: ['termine'] }), 1);
  });

  test('A39b-7 un filtre déjà enregistré (sans propriétaire, sans liste, ancienne ville) reste lisible ; un filtre d’une autre personne n’est pas montré', () => {
    assert.deepEqual(F.filtresVisibles(ANCIENS, 'affaires', MOI).map((f) => f.id), ['chaudes_1', 'sans_liste']);
    assert.deepEqual(F.filtresVisibles(ANCIENS, 'personnes', MOI).map((f) => f.id), ['manosque']);
    assert.deepEqual(F.filtresVisibles(ANCIENS, 'projets', '').map((f) => f.id), ['revues']); // même sans adresse connue
    const autres = [...ANCIENS, { id: 'a_lui', nom: 'À lui', liste: 'affaires', criteres: {}, ordre: 5, proprietaire: 'collegue@exemple.fr' },
      { id: 'a_moi', nom: 'À moi', liste: 'affaires', criteres: {}, ordre: 6, proprietaire: 'MOI@exemple.fr' }];
    assert.deepEqual(F.filtresVisibles(autres, 'affaires', MOI).map((f) => f.id), ['chaudes_1', 'sans_liste', 'a_moi']);
    // les écritures gardent les filtres des autres tels quels
    assert.deepEqual(F.renommerFiltre(autres, 'a_moi', 'x').find((f) => f.id === 'a_lui'), autres.find((f) => f.id === 'a_lui'));
    // stockage inchangé : même document, même format version 2
    assert.match(lire('js/modules/crm/donnees.js'), /majParametre\('filtres', \{ items, version: 2 \}\)/);
  });
});

test('SL-6 « Annuler » remet l’élément retiré à sa place dans la liste d’aujourd’hui, sans perdre les ajouts ni créer de doublon', () => {
  const aujourdhui = [{ id: 'b' }, { id: 'neuf' }];
  assert.deepEqual(L.remettreDansListe(aujourdhui, { id: 'a' }, 0).map((x) => x.id), ['a', 'b', 'neuf']);
  assert.deepEqual(L.remettreDansListe(aujourdhui, { id: 'z' }, 9).map((x) => x.id), ['b', 'neuf', 'z']);
  assert.equal(L.remettreDansListe(aujourdhui, { id: 'b' }, 0), aujourdhui);
  assert.deepEqual(L.remettreDansListe(['Bois'], 'Métal', 0), ['Métal', 'Bois']);
});
