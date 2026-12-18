// Module Trésorerie, PR C (16/12/2026, dessin validé « écran complet » et « ronds ») : la barre des listes de l'Échéancier. Logique pure : les 8 vues, leur nom, leur montant et leur rond
// (rendus par le serveur), la phrase sous le titre, la recherche, les vues enregistrées, le sens de « + Ajouter ▾ », le nom du fichier Excel et les imports du module. Aucun réseau, aucune horloge.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  VUES_TABLEAU, VUE_DEPART, BULLE_SOUS_7_JOURS, BULLE_SANS_DATE, BULLE_MONTANT_VUE, entreesVues, etatVueValide, filtrerRecherche, ligneCorrespond, moisMinuscule, nomVue, sousTitre, vueTableau,
} from '../js/modules/tresorerie/logique.js';
import { avoirSelonSens, sensPropose, TEXTES_FENETRES } from '../js/modules/tresorerie/logique-fenetres.js';
import { nomFichierExcel } from '../js/modules/tresorerie/logique-excel.js';
import { nomFichierExcel as nomFichierServeur } from '../functions/src/base/tresorerie-excel.js';

const RACINE = fileURLToPath(new URL('../', import.meta.url));
const NBSP = /[\s  ]/g;
const sansEspaces = (t) => String(t).replace(NBSP, ' ');

describe('C2 les 9 vues de la liste « <vue> ▾ »', () => {
  test('C2 ordre et noms du dessin ; les deux vues du mois suivent le mois affiché', () => {
    assert.deepEqual(VUES_TABLEAU.map((v) => nomVue(v.id, '2026-12')), [
      'Tout', 'À encaisser en retard', 'À payer en retard', 'À payer sous 7 jours', 'À encaisser sous 7 jours', 'Lettres de change à 30 jours', 'À payer en décembre 26', 'À encaisser en décembre 26', 'Sans date',
    ]);
    assert.equal(nomVue('a_payer', null), 'À payer ce mois-ci');
    assert.equal(moisMinuscule('2027-01'), 'janvier 27');
    assert.equal(VUE_DEPART, 'tout');
    assert.equal(vueTableau('urgent'), null, 'Urgent est retiré');
    assert.equal(vueTableau('cotisations'), null, 'Cotisations est retiré');
    assert.equal(vueTableau('tva'), null, 'TVA est retiré');
    assert.equal(vueTableau('delegation').libelle, 'Délégation (payée par les clients)', 'Délégation reste, par le total cliquable de la barre d\'état');
  });
  test('C3 les 6 vues « tous les mois » cachent les onglets ; Tout et les deux vues du mois les gardent', () => {
    assert.deepEqual(VUES_TABLEAU.filter((v) => v.tousMois).map((v) => v.id), ['a_encaisser_en_retard', 'en_retard', 'a_payer_7j', 'a_encaisser_7j', 'lettres_30j', 'sans_date']);
  });
  test('C2 montant et rond rendus par le serveur ; Tout dit « complet » ; ⓘ sur les deux vues « sous 7 jours »', () => {
    const vues = {
      tout: { nb: 12, total: null, rond: null }, a_encaisser_en_retard: { nb: 2, total: 30000, rond: 'rouge' }, en_retard: { nb: 3, total: 10000, rond: 'rouge' },
      a_payer_7j: { nb: 1, total: 5000, rond: 'orange' }, a_encaisser_7j: { nb: 0, total: 0, rond: null }, lettres_30j: { nb: 2, total: 7000, rond: null }, a_payer: { nb: 4, total: 40000, rond: 'gris' },
      a_recevoir: { nb: 2, total: 20000, rond: null }, sans_date: { nb: 1, total: 10000, rond: 'gris' },
    };
    const e = entreesVues(vues, '2026-12');
    assert.equal(e[0].montant, 'complet');
    assert.equal(e[0].rond, null);
    assert.equal(sansEspaces(e[2].montant), '100,00 €');
    assert.deepEqual(e[2].rond, { couleur: 'rouge', nombre: 3, texte: '3 à traiter' });
    assert.equal(e[3].rond.couleur, 'orange');
    assert.equal(e[4].rond, null, 'aucun rond à 0');
    assert.equal(e[3].info, BULLE_SOUS_7_JOURS);
    assert.equal(e[4].info, BULLE_SOUS_7_JOURS);
    assert.equal(e[2].info, null);
  });
  test('C2 serveur sans `vues` (B pas installé) : montant inconnu (« – ⓘ »), jamais un faux 0, et aucun rond', () => {
    const e = entreesVues(undefined, '2026-12');
    assert.equal(e[0].montant, 'complet');
    for (const x of e.slice(1)) {
      assert.equal(x.montant, null, x.id);
      assert.equal(x.rond, null, x.id);
      assert.match(x.info, new RegExp(BULLE_MONTANT_VUE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    }
    assert.equal(entreesVues({ en_retard: { nb: 2, total: 'x', rond: 'violet' } }, null)[2].rond, null, 'couleur inconnue : pas de rond');
  });
});

describe('C4 la phrase sous le titre (décision du 16/12 : le même nombre que le rond, des FACTURES)', () => {
  const vues = { tout: { nb: 3, nb_lignes: 4, total: null }, en_retard: { nb: 2, nb_lignes: 5, total: 1230000 }, sans_date: { nb: 1, nb_lignes: 2, total: 10000 }, a_payer: { nb: 3, nb_lignes: 3, total: 30000 } };
  const lignes = [{ ligne_id: 'a', montant: -10000, boutons: ['a_payer'] }, { ligne_id: 'b', montant: -20000, boutons: ['a_payer'] }, { ligne_id: 'b', montant: -5000, boutons: ['a_payer'] }];
  test('C4 sans recherche ni filtre : le nombre (`nb`) et le montant du serveur, au centime près (les mêmes que dans la liste)', () => {
    const s = sousTitre({ vue: 'en_retard', vues, base: [{}, {}], affichees: [{}, {}] });
    assert.equal(s.debut, 'tous les mois · 2 factures');
    assert.equal(sansEspaces(s.montant), '12 300,00 €');
    assert.equal(sansEspaces(sousTitre({ vue: 'en_retard', vues }).montant), sansEspaces(entreesVues(vues, null)[2].montant));
  });
  test('C4 Tout : le nombre seul, sans montant', () => {
    const s = sousTitre({ vue: 'tout', vues, base: lignes, affichees: lignes });
    assert.equal(s.debut, '3 factures');
    assert.equal(s.montant, undefined);
  });
  test('C4 Sans date : « 1 facture · dont à payer 100,00 € » (le total ne compte que la part à payer)', () => {
    const s = sousTitre({ vue: 'sans_date', vues, base: [{}], affichees: [{}] });
    assert.equal(s.debut, 'tous les mois · 1 facture');
    assert.equal(s.avant, 'dont à payer ');
    assert.equal(sansEspaces(s.montant), '100,00 €');
  });
  test('C4 avec une recherche ou un filtre : « 1 facture sur 2 » (une facture en deux parts compte une fois) et la somme des lignes affichées', () => {
    const s = sousTitre({ vue: 'a_payer', vues, base: lignes, affichees: [lignes[0]], filtre: true });
    assert.equal(s.debut, '1 facture sur 2');
    assert.equal(sansEspaces(s.montant), '100,00 €');
  });
  test('C15 vue vide : « 0 facture · 0,00 € »', () => {
    const s = sousTitre({ vue: 'a_payer', vues: { a_payer: { nb: 0, nb_lignes: 0, total: 0 } }, base: [], affichees: [] });
    assert.equal(s.debut, '0 facture');
    assert.equal(sansEspaces(s.montant), '0,00 €');
  });
  test('C4 montant de la vue inconnu : null (l\'écran écrit « – ⓘ »)', () => {
    assert.equal(sousTitre({ vue: 'en_retard', vues: null, base: [], affichees: [] }).montant, null);
  });
});

describe('C5 la recherche « Rechercher une ligne »', () => {
  const l = { nom: 'Société A', numero: 'F-2026-118', montant: -10000, date_piece: '2026-09-30', echeance: '2026-10-30' };
  test('C5 société, n°, montant (même valeur, sans signe), dates de facture et d\'échéance', () => {
    assert.ok(ligneCorrespond(l, 'societe a'));
    assert.ok(ligneCorrespond(l, '118'));
    assert.ok(ligneCorrespond(l, '100'));
    assert.ok(ligneCorrespond(l, '100,00'));
    assert.ok(ligneCorrespond(l, '100,00 €'));
    assert.ok(ligneCorrespond(l, '30/09'));
    assert.ok(ligneCorrespond(l, '30/10/26'));
    assert.ok(!ligneCorrespond(l, '101'));
    assert.ok(!ligneCorrespond(l, 'Société B'));
    assert.ok(ligneCorrespond(l, '  '));
    assert.equal(filtrerRecherche([l, { ...l, nom: 'Société B', numero: 'X', montant: 5 }], 'société a').length, 1);
  });
});

describe('C12 « Mes vues » : ce qu\'une vue enregistrée garde', () => {
  test('C12 une vue connue, des filtres de colonnes connues, un tri sur une colonne connue', () => {
    assert.ok(etatVueValide({ vue: 'en_retard', colonnes: {}, tri: null }));
    assert.ok(etatVueValide({ vue: 'tout' }));
    assert.ok(!etatVueValide({ vue: 'urgent' }), 'une vue retirée ne s\'ouvre pas');
    assert.ok(!etatVueValide({ vue: 'tout', colonnes: { inconnue: {} } }));
    assert.ok(!etatVueValide({ vue: 'tout', tri: { colonne: 'inconnue', sens: 'asc' } }));
    assert.ok(!etatVueValide(null));
  });
});

describe('C9 « + Ajouter ▾ » : le sens choisi décide de l\'avoir (4 cas)', () => {
  test('C9 décaissement à un fournisseur / client, encaissement d\'un fournisseur / client', () => {
    assert.deepEqual(avoirSelonSens('sortie', 'fournisseur').avoir, false);
    assert.deepEqual(avoirSelonSens('sortie', 'client').avoir, true);
    assert.deepEqual(avoirSelonSens('entree', 'fournisseur').avoir, true);
    assert.deepEqual(avoirSelonSens('entree', 'client').avoir, false);
    for (const [s, c] of [['sortie', 'fournisseur'], ['sortie', 'client'], ['entree', 'fournisseur'], ['entree', 'client']]) assert.ok(avoirSelonSens(s, c).phrase.endsWith('.'));
    assert.equal(sensPropose('sortie'), 'fournisseur');
    assert.equal(sensPropose('entree'), 'client');
    assert.equal(TEXTES_FENETRES.titreDecaissement, 'Ajouter un décaissement');
    assert.equal(TEXTES_FENETRES.titreEncaissement, 'Ajouter un encaissement');
  });
  test('C9 ni « sans facture », ni virement dans la fenêtre', () => {
    const code = readFileSync(join(RACINE, 'js/modules/tresorerie/fenetres.js'), 'utf8');
    assert.doesNotMatch(code, /sans facture|J’ai la facture|J'ai la facture|virement/i);
  });
});

describe('C7 le bouton d\'export porte le nom du fichier téléchargé', () => {
  test('C7 même nom que le fichier fabriqué par le serveur', () => {
    assert.equal(nomFichierExcel('2026-12-16'), nomFichierServeur('2026-12-16'));
    assert.equal(nomFichierExcel('2026-12-16'), '2026-12-16 tresorerie.xlsx');
  });
});

describe('C13 la Trésorerie marche sans les Achats', () => {
  // Tous les fichiers atteints depuis js/modules/tresorerie/ (imports relatifs, de proche en proche).
  function graphe() {
    const vus = new Set();
    const pile = readdirSync(join(RACINE, 'js/modules/tresorerie')).filter((f) => f.endsWith('.js')).map((f) => join(RACINE, 'js/modules/tresorerie', f));
    while (pile.length) {
      const f = pile.pop();
      if (vus.has(f) || !existsSync(f)) continue;
      vus.add(f);
      const code = readFileSync(f, 'utf8');
      for (const m of code.matchAll(/(?:from|import)\s*\(?\s*'(\.{1,2}\/[^']+)'/g)) pile.push(resolve(dirname(f), m[1]));
    }
    return [...vus].map((f) => relative(RACINE, f));
  }
  test('C13 aucun fichier des Achats ni du CRM (sauf la barre commune des listes) n\'est importé', () => {
    const fichiers = graphe();
    assert.ok(fichiers.includes('js/modules/crm/barre-liste.js'), 'la barre commune est bien utilisée');
    for (const f of fichiers) {
      assert.doesNotMatch(f, /js\/modules\/(achatsfactures|achatsfournisseurs|achatschantiers|achatsarticles|tableauachats)\//, f);
      if (f.startsWith('js/modules/crm/')) assert.equal(f, 'js/modules/crm/barre-liste.js', f);
    }
  });
});

describe('C2b « Sans date » : le nombre et le montant n\'ont pas le même périmètre, la bulle ⓘ le dit (18/12/2026)', () => {
  test('C2b la vue Sans date porte la bulle ; « À encaisser en retard » a son nouveau nom', () => {
    const e = entreesVues({ sans_date: { nb: 3, nb_lignes: 3, total: 5000, rond: 'gris' } }, '2026-12');
    assert.equal(e.find((x) => x.id === 'sans_date').info, BULLE_SANS_DATE);
    assert.match(BULLE_SANS_DATE, /toutes les factures sans date/);
    assert.equal(vueTableau('a_encaisser_en_retard').libelle, 'À encaisser en retard');
    assert.equal(vueTableau('clients_en_retard').id, 'a_encaisser_en_retard', 'alias de lecture : une vue enregistrée avec l\'ancien identifiant');
    assert.ok(etatVueValide({ vue: 'clients_en_retard' }));
    assert.equal(vueTableau('constructor'), null);
    assert.match(BULLE_SANS_DATE, /délégation/);
    const s = sousTitre({ vue: 'lettres_30j', vues: { lettres_30j: { nb: 3, total: 42000 } }, base: [{ ligne_id: 'a' }, { ligne_id: 'b' }, { ligne_id: 'c' }] });
    assert.equal(s.avant, 'dont à payer ');
    assert.match(s.montant.replace(/\s/g, ' '), /420,00/);
    assert.match(s.debut, /tous les mois · 3 factures/);
    assert.match(entreesVues({}, '2026-12').find((x) => x.id === 'lettres_30j').info, /ne compte que celles à payer/);
  });
});
