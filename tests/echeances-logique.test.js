// Module Échéances (E1-B) : la logique pure des écrans (vues, filtres, tri, pastilles, export, adresse) et ses règles d'écran. Données inventées.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { VUES, lignesDeVue } from '../js/modules/echeances/vues-regles.js';
import { filtrer, trier, aFaire, lireDateFr, dateFr, ajouterMois, dureeTexte, lignesExport, FILTRES_VIDES, colonnesFiltrees } from '../js/modules/echeances/logique.js';
import { etatDeRequete, requeteDeEtat } from '../js/modules/echeances/adresse.js';
import { refusReserve } from '../js/os/supabase.js';

const ligne = (n, x = {}) => ({ id: `f${n}`, document: { id: `d${n}`, nom: `Document ${n}`, duree_mois: 12 }, famille: { id: 'fa', nom: 'Famille A' }, concerne: { sorte: 'entreprise', id: null, nom: null },
  date_fin: '2026-12-31', sans_fin: false, rappel_jours: 30, etat: 'a_jour', jours: 90, a_traiter: false, nb_fichiers: 0, test: false, ...x });
const DONNEES = {
  aucune_fiche: false, tronque: false,
  fiches: [ligne(1, { etat: 'expire', jours: -25, a_traiter: true, date_fin: '2026-11-30' }), ligne(2, { etat: 'bientot', jours: 12, a_traiter: true, date_fin: '2027-01-06', concerne: { sorte: 'sous_traitant', id: 's', nom: 'Sous-traitant A' } }),
    ligne(3, { etat: 'sans_fin', sans_fin: true, date_fin: null, nb_fichiers: 3 }), ligne(4, { etat: 'retiree' }), ligne(5, { etat: 'a_jour', test: true, date_fin: '2026-12-10' })],
  manquants: [{ document: { id: 'm1', nom: 'Document manquant' }, famille: { id: 'fa', nom: 'Famille A' }, concerne: { sorte: 'entreprise', id: null, nom: null } }],
};
const ids = (l) => l.map((x) => x.id);

describe('vues', () => {
  test('B1 B26 B28 chaque vue retient ses lignes (état et « à traiter » viennent du serveur)', () => {
    const v = (id) => ids(lignesDeVue(id, DONNEES, '2026-12'));
    assert.deepEqual(v('toutes'), ['f1', 'f2', 'f3', 'f5']);
    assert.deepEqual(v('a-traiter'), ['f1', 'f2']);
    assert.deepEqual(v('expirees'), ['f1']);
    assert.deepEqual(v('ce-mois-ci'), ['f5']);
    assert.deepEqual(v('manquantes'), ['manque:m1:']);
    assert.deepEqual(v('sous-traitants'), ['f2']);
    assert.deepEqual(v('entreprise'), ['f1', 'f3', 'f5']);
    assert.deepEqual(v('retirees'), ['f4']);
    assert.deepEqual(VUES.map((x) => x.id), ['toutes', 'a-traiter', 'expirees', 'ce-mois-ci', 'manquantes', 'sous-traitants', 'entreprise', 'retirees']);
  });
  test('le fichier des vues n\'a aucun import (il sera recopié côté serveur)', () => {
    assert.doesNotMatch(readFileSync(new URL('../js/modules/echeances/vues-regles.js', import.meta.url), 'utf8'), /^\s*import\b/m);
  });
});

describe('liste', () => {
  test('B3 le tri : date (sans fin après), urgence, fichiers ; sens inverse', () => {
    const l = lignesDeVue('toutes', DONNEES, '2026-12');
    assert.deepEqual(ids(trier(l, { critere: 'date_fin', sens: 'asc' })), ['f1', 'f5', 'f2', 'f3']);
    assert.deepEqual(ids(trier(l, { critere: 'afaire', sens: 'asc' })).slice(0, 2), ['f1', 'f2']);
    assert.equal(trier(l, { critere: 'fichiers', sens: 'desc' })[0].id, 'f3');
  });
  test('B2 B18 recherche et filtres se cumulent ; tests sans ou seulement ; colonnes filtrées', () => {
    const l = lignesDeVue('toutes', DONNEES, '2026-12');
    const f = (x, q = '') => ids(filtrer(l, { ...FILTRES_VIDES, ...x }, q));
    assert.deepEqual(f({}, 'sous-traitant'), ['f2']);
    assert.deepEqual(f({ aFaire: ['expire'] }), ['f1']);
    assert.deepEqual(f({ fichiers: 'oui' }), ['f3']);
    assert.deepEqual(f({ tests: 'seulement' }), ['f5']);
    assert.deepEqual(f({ tests: 'sans' }), ['f1', 'f2', 'f3']);
    assert.deepEqual(f({ dateDe: '2026-12-01', dateA: '2026-12-31' }), ['f5']);
    assert.deepEqual(colonnesFiltrees({ ...FILTRES_VIDES, dateDe: '2026-12-01', concerne: 'x' }), ['concerne', 'date_fin']);
  });
  test('B9 les pastilles', () => {
    assert.deepEqual(aFaire({ etat: 'expire', jours: -25 }), { genre: 'expire', texte: '⚠ Expiré depuis 25 jours' });
    assert.deepEqual(aFaire({ etat: 'bientot', jours: 12 }), { genre: 'bientot', texte: 'Dans 12 jours' });
    assert.deepEqual(aFaire({ etat: 'bientot', jours: 1 }).texte, 'Dans 1 jour');
    assert.equal(aFaire({ etat: 'sans_fin' }).texte, 'Rien');
  });
  test('B11 B20 dates jj/mm/aaaa, date proposée au renouvellement, durée', () => {
    assert.equal(lireDateFr('31/01/2027'), '2027-01-31');
    assert.equal(lireDateFr('31/02/2027'), null);
    assert.equal(lireDateFr(''), '');
    assert.equal(dateFr('2027-01-31'), '31/01/2027');
    assert.equal(ajouterMois('2026-12-31', 2), '2027-02-28');
    assert.equal(ajouterMois('2026-03-15', 24), '2028-03-15');
    assert.equal(dureeTexte(24), 'Tous les 2 ans');
    assert.equal(dureeTexte(12), 'Tous les 12 mois');
  });
  test('un horodatage du serveur (« Ajouté le », « Remplacé le ») donne le jour de Paris, pas celui d\'UTC', () => {
    assert.equal(dateFr('2027-01-31T23:30:00.000Z'), '01/02/2027');   // hiver : 00 h 30 à Paris
    assert.equal(dateFr('2027-06-30T22:30:00.000Z'), '01/07/2027');   // été : 00 h 30 à Paris
    assert.equal(dateFr('2027-01-31T12:00:00.000Z'), '31/01/2027');
    assert.equal(dateFr(null), '');
  });
  test('B14 B18 l\'export : « Remarque » quand la date manque, « Test » en dernier', () => {
    const x = lignesExport([ligne(1, { date_fin: null, test: true }), ligne(2)]);
    assert.equal(x.entetes.at(-1), 'Test');
    assert.equal(x.entetes.at(-2), 'Remarque');
    assert.deepEqual(x.lignes[0].slice(-2), ['Date de fin non renseignée', 'Oui']);
    assert.deepEqual(x.lignes[1].slice(-2), ['', 'Non']);
  });
  test('B17 la recherche, les filtres et le tri vivent dans l\'adresse', () => {
    const etat = { filtres: { ...FILTRES_VIDES, aFaire: ['expire'], famille: ['Famille A'], dateDe: '2026-12-01' }, tri: { critere: 'echeance', sens: 'desc' }, recherche: 'abc' };
    const lu = etatDeRequete(requeteDeEtat(etat));
    assert.deepEqual(lu.filtres, etat.filtres);
    assert.deepEqual(lu.tri, etat.tri);
    assert.equal(lu.recherche, 'abc');
    assert.equal(requeteDeEtat({ filtres: FILTRES_VIDES, tri: { critere: 'date_fin', sens: 'asc' }, recherche: '' }), '');
  });
});

describe('règles d\'écran', () => {
  const dossier = new URL('../js/modules/echeances/', import.meta.url);
  const fichiers = readdirSync(dossier).map((f) => [f, readFileSync(new URL(f, dossier), 'utf8')]);
  test('B0 le mot « papier » n\'est nulle part dans le module', () => {
    for (const [f, t] of [...fichiers, ['echeances.css', readFileSync(new URL('../css/echeances.css', import.meta.url), 'utf8')]]) assert.doesNotMatch(t, /papier/i, f);
  });
  test('B9 rouge : expiré et manquant ; orange : bientôt ; jamais de pastille jaune (décision du 25/12/2026)', () => {
    const css = readFileSync(new URL('../css/echeances.css', import.meta.url), 'utf8').replace(/\/\*.*?\*\//gs, '');
    const regles = /^\.ech-(pastille\.ech-expire|pastille\.ech-manque|texte-manque) \{[^}]*\}$/gm;
    assert.deepEqual(css.match(regles), ['.ech-pastille.ech-expire { background: var(--retard-fond); color: var(--retard); font-weight: var(--poids-moyen); }', '.ech-pastille.ech-manque { background: var(--retard-fond); color: var(--retard); }', '.ech-texte-manque { color: var(--retard); }']);
    assert.doesNotMatch(css.replace(regles, ''), /red\b|--retard|--corail|--danger|#f[0-9a-f]0{2}/i);
    const bientot = css.match(/^\.ech-pastille\.ech-bientot \{[^}]*\}$/m)[0];
    assert.match(bientot, /color: var\(--attention\)/);
    assert.doesNotMatch(bientot, /--jaune/);
    assert.deepEqual(aFaire({ etat: 'manquant' }), { genre: 'manque', texte: 'Manque' });
  });
  test('les refus 403 des actions « echeances_ » disent « réservé », pas « reconnecte-toi »', () => {
    for (const code of ['module_eteint', 'lecture_seule', 'personne_obligatoire']) {
      assert.equal(refusReserve('echeances_ajouter', code), true, code);
      assert.equal(refusReserve('autre_action', code), false, code);
    }
    assert.equal(refusReserve('echeances_ajouter', 'badge_perime'), false);
  });
  test('B20 aucun champ date natif ; aucune écriture hors de la porte', () => {
    for (const [f, t] of fichiers) {
      assert.doesNotMatch(t, /h\(\s*'input',\s*\{[^}]*type: ['"](date|datetime-local)['"]/, f);
      for (const l of t.split('\n').filter((x) => x.includes('groupeIntervalle({'))) assert.match(l, /texte: true/, f); // période « jj/mm/aaaa » en champs de texte
      assert.doesNotMatch(t, /actions-metier|\.lire\(\s*['"]v_|\/rest\/v1/, f);
    }
  });
});

test('les codes des types de matériel sont ceux de la base ; à l’écran, « equipement » se dit « Matériel »', async () => {
  const { TYPES_OBJETS } = await import('../js/modules/echeances/logique.js');
  assert.deepEqual(Object.keys(TYPES_OBJETS), ['vehicule', 'engin', 'equipement', 'local']);
  assert.equal(TYPES_OBJETS.equipement, 'Matériel');
});
