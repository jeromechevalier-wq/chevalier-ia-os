// PR R-D (16/12/2026) : les règles de lecture propres à chaque fournisseur, montrées en LECTURE SEULE dans Réglages › Lecture IA › « Règles de lecture ».
// Version simple voulue par le propriétaire : chaque fichier de functions/src/base/lecture-factures/fournisseurs/ décrit ses règles (champ `regles`),
// scripts/fabriquer-regles-lecture.js en fait js/os/regles-lecture-donnees.js, l'onglet charge ce fichier. Données de test INVENTÉES (« Fournisseur Exemple »), aucun prénom.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { REGLES_FOURNISSEURS, decrireReglesFournisseurs, regleDuFournisseur } from '../functions/src/base/lecture-factures/fournisseurs/index.js';
import { contenuReglesLecture, SORTIE } from '../scripts/fabriquer-regles-lecture.js';
import { dateLisible, nombreLignes, fournisseursDuFichier, TEXTES_REGLES } from '../js/os/lecture-ia-regles.js';
import { ONGLETS, ongletActif } from '../js/os/lecture-ia-ecran.js';

const DOSSIER = new URL('../functions/src/base/lecture-factures/fournisseurs/', import.meta.url);
// Mots et notions supprimés (specs/DECISIONS-TRANSVERSES.md §1) : jamais dans une phrase montrée à l'écran.
const MOTS_SUPPRIMES = /\b(frais|charges?|mat[ée]riaux|valider|valid[ée]e?s?|accept[ée]e?s?|accepter|archiv\w*|kanban|crm)\b|taux d.erreur/i;
// Le jour de PARIS (une règle écrite à 0 h 30 porte la date de Paris, alors qu'en UTC on est encore la veille).
const AUJOURD_HUI = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

test('RD-1 chaque fournisseur branché décrit ses règles : code unique, phrase de 1 à 160 caractères sans mot supprimé, date valable ou null', () => {
  assert.ok(REGLES_FOURNISSEURS.length >= 1);
  for (const r of REGLES_FOURNISSEURS) {
    assert.ok(Array.isArray(r.regles) && r.regles.length > 0, `${r.id} : champ regles vide`);
    assert.ok(Object.isFrozen(r.regles), `${r.id} : regles gelé`);
    const codes = r.regles.map((x) => x.code);
    assert.equal(new Set(codes).size, codes.length, `${r.id} : code en double`);
    for (const x of r.regles) {
      assert.match(x.code, /^[a-z][a-z0-9_]*$/, `${r.id} : code ${x.code}`);
      assert.ok(typeof x.nom === 'string' && x.nom.length >= 1 && x.nom.length <= 40, `${r.id}.${x.code} : nom court`);
      assert.ok(typeof x.quoi === 'string' && x.quoi.length >= 1 && x.quoi.length <= 160, `${r.id}.${x.code} : phrase de 1 à 160 caractères (${x.quoi.length})`);
      assert.doesNotMatch(`${x.nom} ${x.quoi}`, MOTS_SUPPRIMES, `${r.id}.${x.code} : mot supprimé`);
      if (x.depuis !== null) {
        assert.match(x.depuis, /^\d{4}-\d{2}-\d{2}$/, `${r.id}.${x.code} : date AAAA-MM-JJ`);
        assert.ok(!Number.isNaN(Date.parse(`${x.depuis}T00:00:00Z`)), `${r.id}.${x.code} : date réelle`);
        assert.ok(x.depuis >= '2026-01-01' && x.depuis <= AUJOURD_HUI, `${r.id}.${x.code} : date ni avant 2026 ni dans le futur`);
      }
    }
  }
});

test('RD-2 verrou « rien d’invisible » : tout fichier du dossier est branché et décrit ; un fournisseur sans `regles` fait échouer la description', async () => {
  const fichiers = readdirSync(DOSSIER).filter((f) => f.endsWith('.js') && f !== 'index.js');
  const branches = new Set(REGLES_FOURNISSEURS);
  for (const f of fichiers) {
    const m = await import(new URL(f, DOSSIER));
    assert.ok(branches.has(m.default), `${f} n'est pas branché dans REGLES_FOURNISSEURS (fournisseurs/index.js)`);
    assert.ok(Array.isArray(m.default.regles) && m.default.regles.length, `${f} n'a pas de champ regles`);
  }
  assert.equal(fichiers.length, REGLES_FOURNISSEURS.length, 'un fournisseur branché sans fichier, ou l’inverse');
  const sans = { id: 'exemple', nom: 'Fournisseur Exemple', sirens: ['123456789'], motsNom: [], entetes: [], consigne: '' };
  assert.throws(() => decrireReglesFournisseurs([sans]), /Fournisseur Exemple|exemple.*sans description/);
  assert.throws(() => decrireReglesFournisseurs([{ ...sans, regles: [] }]), /sans description/);
});

test('RD-3 decrireReglesFournisseurs : SIREN groupé par 3, en-tête dit sans expression régulière, lecture par code, consigne sans titre, plus ancienne date, tri par nom', () => {
  const exemple = {
    id: 'exemple', nom: 'Fournisseur Exemple', sirens: ['123456789'], motsNom: ['exemple'], entetes: [/EXEMPLE[ |]+SAS/], lire: () => ({ documents: [] }),
    consigne: ['Consigne propre à ce fournisseur (Fournisseur Exemple) :', '- Lis toutes les pages.', '- Les relevés ne sont pas une facture.'].join('\n'),
    regles: [{ code: 'b', nom: 'B', quoi: 'Une règle.', depuis: '2026-12-13', ref: 'PR 2' }, { code: 'a', nom: 'A', quoi: 'Une autre règle.', depuis: '2026-12-07' }, { code: 'c', nom: 'C', quoi: 'Sans date.', depuis: null }],
  };
  const autre = { id: 'autre', nom: 'Autre exemple', sirens: [], motsNom: [], entetes: [], consigne: '', regles: [{ code: 'x', nom: 'X', quoi: 'Règle sans date.', depuis: 'pas une date' }] };
  const d = decrireReglesFournisseurs([exemple, autre]);
  assert.deepEqual(d.map((f) => f.nom), ['Autre exemple', 'Fournisseur Exemple']);
  const [a, e] = d;
  assert.deepEqual(e.reconnu_par, ['SIREN 123 456 789', 'un en-tête propre à ses factures', 'son nom dans une facture électronique (Factur-X)']);
  assert.doesNotMatch(JSON.stringify(d), /\[ \|\]|\\\\|EXEMPLE\[/, 'jamais une expression régulière brute');
  assert.equal(e.lecture_par_code, true);
  assert.equal(a.lecture_par_code, false);
  assert.deepEqual(e.consigne_ia, ['Lis toutes les pages.', 'Les relevés ne sont pas une facture.']);
  assert.deepEqual(a.consigne_ia, []);
  assert.equal(e.depuis, '2026-12-07');
  assert.equal(a.depuis, null);
  assert.equal(a.regles[0].depuis, null, 'une date mal écrite devient null (jamais inventée)');
  assert.deepEqual(e.regles[1], { code: 'a', nom: 'A', quoi: 'Une autre règle.', depuis: '2026-12-07', ref: null });
  assert.deepEqual(a.reconnu_par, []);
});

test('RD-3 les vrais fichiers : chaque fournisseur a au moins un moyen d’être reconnu et sa lecture par code', () => {
  for (const r of REGLES_FOURNISSEURS) assert.match(String(r.consigne).split('\n')[0], /^Consigne propre/, `${r.id} : la première ligne retirée est le titre de la consigne`);
  for (const f of decrireReglesFournisseurs()) {
    assert.ok(f.reconnu_par.length >= 1, f.id);
    assert.ok(f.reconnu_par.every((p) => /^SIREN \d{3} \d{3} \d{3}$|^n° de TVA (?!FR)[A-Z]{2}[0-9A-Z]{8,12}$|^un en-tête|^son nom|^son numéro SIREN|^son IBAN, égal à celui de ses factures déjà vérifiées, ET une phrase/.test(p)), f.id);
    assert.ok(f.consigne_ia.length >= 1, f.id);
    assert.ok(f.consigne_ia.every((l) => !l.startsWith('-') && !/^Consigne propre/.test(l)), f.id);
  }
});

test('RD-4 la description ne change pas la reconnaissance des fournisseurs (même règle rendue qu’avant pour un SIREN inventé et pour chaque SIREN déclaré)', () => {
  assert.equal(regleDuFournisseur({ siren: '123456789' }), null);
  // Une règle reconnue seulement par « IBAN de la base ET phrase » (décision du 22/12/2026) n'est jamais reconnue par son SIREN seul.
  for (const r of REGLES_FOURNISSEURS) for (const s of r.sirens) assert.equal(regleDuFournisseur({ siren: s }), r.reconnuParIbanEtPhrase ? null : r);
});

test('RD-5 js/os/regles-lecture-donnees.js est à jour (sinon : node scripts/fabriquer-regles-lecture.js) et se relit comme l’onglet le lit', async () => {
  const sur = readFileSync(new URL(`../${SORTIE}`, import.meta.url), 'utf8');
  assert.equal(sur, contenuReglesLecture(), `${SORTIE} n'est pas à jour : lance node scripts/fabriquer-regles-lecture.js`);
  const m = await import(new URL(`../${SORTIE}`, import.meta.url));
  assert.deepEqual(fournisseursDuFichier(m.default), decrireReglesFournisseurs());
  assert.doesNotMatch(sur.replace(/^\/\/.*$/gm, ''), /\bimport\b|\bfunction\b|=>/, 'des données seulement, aucun code');
  assert.throws(() => fournisseursDuFichier({}), /forme inattendue/);
  assert.throws(() => fournisseursDuFichier(null), /forme inattendue/);
});

test('RD-7 onglets : « Taux de réussite » puis « Règles de lecture » ; l’adresse choisit l’onglet, une adresse inconnue ouvre le premier', () => {
  assert.deepEqual(ONGLETS.map((o) => [o.route, o.libelle]), [['reglages/lecture-ia', 'Taux de réussite'], ['reglages/lecture-ia/regles', 'Règles de lecture']]);
  assert.equal(ongletActif(['reglages', 'lecture-ia', 'regles']).id, 'regles');
  assert.equal(ongletActif(['reglages', 'lecture-ia']).id, 'taux');
  assert.equal(ongletActif(['reglages', 'lecture-ia', 'inconnu']).id, 'taux');
  assert.equal(ongletActif(['reglages', 'lecture-ia', 'taux']).id, 'taux');
  assert.equal(ongletActif(undefined).id, 'taux');
});

test('RD-9 dates et nombres lisibles ; textes exacts du cas vide, du cas d’erreur et des bulles', () => {
  assert.equal(dateLisible('2026-12-07'), '07/12/2026');
  assert.equal(dateLisible(null), null);
  assert.equal(dateLisible('07/12/2026'), null);
  assert.equal(nombreLignes(1), '1 ligne');
  assert.equal(nombreLignes(4), '4 lignes');
  assert.equal(TEXTES_REGLES.vide, 'Aucune règle de lecture écrite pour l’instant : la lecture est la même pour tous les fournisseurs.');
  assert.equal(TEXTES_REGLES.echec, 'Les règles de lecture n’ont pas pu être lues.');
  assert.equal(TEXTES_REGLES.date_inconnue, 'Date d’entrée dans le code non retrouvée dans l’historique.');
  assert.equal(TEXTES_REGLES.sans_consigne, 'Aucune consigne propre à ce fournisseur : l’IA lit ses factures comme celles de tout le monde.');
});

test('RD-11 l’onglet : lecture seule (aucune action de la base), aucune couleur en dur, aucun mot supprimé', () => {
  const ecran = readFileSync(new URL('../js/os/lecture-ia-regles.js', import.meta.url), 'utf8');
  assert.doesNotMatch(ecran, /#[0-9a-f]{3,6}\b/i);
  assert.doesNotMatch(ecran, /clientBase|actionsBase|\.action\(|acces-base/);
  for (const t of Object.values(TEXTES_REGLES)) assert.doesNotMatch(t, MOTS_SUPPRIMES, t);
  const css = readFileSync(new URL('../css/os.css', import.meta.url), 'utf8');
  const bloc = css.slice(css.indexOf('/* Lecture IA › « Règles de lecture »'));
  assert.doesNotMatch(bloc.slice(0, bloc.indexOf('\n\n') > 0 ? bloc.indexOf('\n\n') : 2000), /color:\s*#/);
});
