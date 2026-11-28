// Liste unique des espaces (28/11/2026) : la création d'un client de l'immeuble (scripts/plateforme/nouveau-client.js) vérifie et réserve son identifiant
// dans le registre des espaces du CRM. Critères E10, E15, E16 (un test chacun, le nom commence par son numéro).
// ÉMULATEUR Firestore seulement (série « outil-client ») ; le registre est un FAUX registre injecté par ctx : jamais d'appel à gcloud, jamais la vraie base.
// Dépôt public : identifiants inventés seulement.
import assert from 'node:assert/strict';
import { test, describe, before, beforeEach } from 'node:test';
import { executerNouveauClient } from '../scripts/plateforme/nouveau-client.js';
import { cible, ouvrir } from '../scripts/plateforme/commun.js';

const PROJET = 'demo-chevalier-ia-os';
const BUCKET = `${PROJET}.appspot.com`;
const ALICE = 'alice@exemple.test';
const PROJET_CRM = 'crm-exemple';
let admin;

/** Faux registre : chaque appel est noté dans `journal` (pour vérifier l'ordre) ; `echecs` fait échouer la n-ième écriture. */
function fauxRegistre({ espaces = [], lie = PROJET, sansListe = false } = {}) {
  const r = { brut: sansListe ? { batiments: [] } : { espaces: structuredClone(espaces) }, updateTime: 't0', lie, journal: [], echecs: new Set(), ecritures: 0 };
  r.acces = {
    lireProjetLie: async (projet) => { r.journal.push(['lireProjetLie', projet]); return r.lie; },
    lireRegistre: async (projet) => { r.journal.push(['lireRegistre', projet]); return { brut: structuredClone(r.brut), updateTime: r.updateTime }; },
    ecrireRegistre: async (projet, { espaces: liste, updateTime }) => {
      r.ecritures += 1;
      r.journal.push(['ecrireRegistre', updateTime, liste.map((e) => `${e.id}:${e.etat}`).join(',')]);
      if (r.echecs.has(r.ecritures)) throw new Error('écriture du registre impossible (essai)');
      if (updateTime !== r.updateTime) throw new Error('la fiche a changé entre-temps : relance');
      r.brut = { ...r.brut, espaces: structuredClone(liste) };
      r.updateTime = `t${r.ecritures}`;
    },
  };
  return r;
}

async function lancer(argv, acces = {}) {
  const lignes = [];
  const ctx = { out: (l = '') => lignes.push(l), env: process.env, ...acces };
  const code = await executerNouveauClient([...argv, '--bucket', BUCKET], ctx);
  return { code, texte: lignes.join('\n') };
}
const CREER = (id, ...plus) => [id, '--nom', 'Client inventé', '--membre', `${ALICE}:editeur`, '--modules', 'affaires', ...plus];
const AVEC_CRM = ['--projet-crm', PROJET_CRM];

async function photo() {
  const docs = [];
  for (const col of ['clients', 'marques']) {
    for (const r of await admin.db.collection(col).listDocuments()) {
      const marcher = async (d) => {
        const s = await d.get();
        if (s.exists) docs.push([d.path, JSON.stringify(s.data())]);
        for (const c of await d.listCollections()) for (const x of await c.listDocuments()) await marcher(x);
      };
      await marcher(r);
    }
  }
  return JSON.stringify(docs.sort());
}
const existe = async (id) => (await admin.db.doc(`clients/${id}`).get()).exists;

before(() => {
  assert.ok(process.env.FIRESTORE_EMULATOR_HOST, "FIRESTORE_EMULATOR_HOST absent : ces tests ne se lancent que sur l'émulateur");
  assert.equal(cible({}, process.env).emulateur, true);
  admin = ouvrir(cible({ bucket: BUCKET }, process.env));
});
beforeEach(async () => {
  for (const col of ['clients', 'marques']) for (const d of await admin.db.collection(col).listDocuments()) await admin.db.recursiveDelete(d);
});

describe('E10 création : vérification et réservation dans le registre des espaces', () => {
  test('E10 identifiant hors motif, os et immeuble refusés avant toute lecture ; sans --projet-crm refusé ; registre sans liste refusé', async () => {
    const avant = await photo();
    for (const [id, motif] of [['atelier-dupont', /pas permis pour un nouvel espace/], ['ab', /pas permis/], ['a'.repeat(17), /pas permis/], ['abc_d', /pas permis/], ['os', /réservé/], ['immeuble', /réservé/]]) {
      const reg = fauxRegistre();
      const r = await lancer([...CREER(id, '--ecrire'), ...AVEC_CRM], reg.acces);
      assert.equal(r.code, 1, id);
      assert.match(r.texte, motif, id);
      assert.deepEqual(reg.journal, [], `${id} : rien n'est lu`);
    }
    const reg = fauxRegistre();
    const sans = await lancer(CREER('maisonexemple', '--ecrire'), reg.acces);
    assert.equal(sans.code, 1);
    assert.match(sans.texte, /Indiquez --projet-crm/);
    assert.deepEqual(reg.journal, []);
    const ancien = fauxRegistre({ sansListe: true });
    const r = await lancer([...CREER('maisonexemple', '--ecrire'), ...AVEC_CRM], ancien.acces);
    assert.equal(r.code, 1);
    assert.match(r.texte, /pas encore la liste des espaces/);
    assert.equal(ancien.ecritures, 0);
    assert.equal(await photo(), avant);
  });

  test('E10 avec --ecrire : réservation (précondition) AVANT la création, puis passage en service ; la simulation n\'écrit rien dans le registre', async () => {
    const reg = fauxRegistre({ espaces: [{ id: 'os', genre: 'os', nom: 'CRM', etat: 'en_service' }] });
    const sim = await lancer([...CREER('maisonexemple'), ...AVEC_CRM], reg.acces);
    assert.equal(sim.code, 0, sim.texte);
    assert.match(sim.texte, /REGISTRE +identifiant réservé/);
    assert.equal(reg.ecritures, 0);
    // Ordre : la réservation voit un client absent ; la création a lieu ; puis la seconde écriture.
    let clientAuMomentDeLaReservation = null;
    const ecrire = reg.acces.ecrireRegistre;
    reg.acces.ecrireRegistre = async (p, x) => { if (clientAuMomentDeLaReservation === null) clientAuMomentDeLaReservation = await existe('maisonexemple'); return ecrire(p, x); };
    const r = await lancer([...CREER('maisonexemple', '--ecrire'), ...AVEC_CRM], reg.acces);
    assert.equal(r.code, 0, r.texte);
    assert.equal(clientAuMomentDeLaReservation, false, 'la réservation précède la création du client');
    const ecritures = reg.journal.filter((j) => j[0] === 'ecrireRegistre');
    assert.deepEqual(ecritures, [['ecrireRegistre', 't0', 'os:en_service,maisonexemple:en_construction'], ['ecrireRegistre', 't1', 'os:en_service,maisonexemple:en_service']]);
    assert.ok(r.texte.indexOf('identifiant réservé') < r.texte.indexOf('créé clients/maisonexemple'));
    assert.ok(r.texte.indexOf('créé clients/maisonexemple') < r.texte.indexOf('passée en service'));
    assert.ok(await existe('maisonexemple'));
    const entree = reg.brut.espaces[1];
    assert.equal(entree.genre, 'appartement');
    assert.equal(entree.batiment, 'immeuble');
    assert.equal(entree.nom_sans_tirets, 'maisonexemple');
    assert.match(entree.cree_le, /^\d{4}-\d{2}-\d{2}$/);
    // Le registre a toujours le projet du CRM, jamais celui de l'immeuble.
    assert.ok(reg.journal.every((j) => j[0] === 'ecrireRegistre' || j[1] === PROJET_CRM));
  });

  test('E10 déjà dans le registre (en service, retiré, à venir, ou même nom sans tirets sous un autre identifiant) → refus « existe déjà », rien d\'écrit', async () => {
    const cas = [
      { id: 'atelierdupont', genre: 'appartement', nom: 'X', etat: 'en_service' },
      { id: 'atelierdupont', genre: 'appartement', nom: 'X', etat: 'retire', retire_le: '2026-10-01' },
      { id: 'atelierdupont', genre: 'appartement', nom: 'X', etat: 'a_venir' },
      { id: 'atelier-dupont', genre: 'appartement', nom: 'X', etat: 'retire', retire_le: '2026-10-01' },
      { id: 'atelierdupont', genre: 'maison', nom: 'X', etat: 'en_construction', batiment: 'atelierdupont' },
    ];
    for (const e of cas) {
      const reg = fauxRegistre({ espaces: [e] });
      const r = await lancer([...CREER('atelierdupont', '--ecrire'), ...AVEC_CRM], reg.acces);
      assert.equal(r.code, 1, JSON.stringify(e));
      assert.match(r.texte, /existe déjà/);
      assert.match(r.texte, /Rien n'a été écrit/);
      assert.ok(!r.texte.includes('atelier-dupont'), 'aucun autre identifiant que celui tapé');
      assert.equal(reg.ecritures, 0);
      assert.equal(await existe('atelierdupont'), false);
    }
  });

  test('E10 création échouée → entrée laissée en construction ; relance : création sans nouvelle réservation, puis en service', async () => {
    const reg = fauxRegistre();
    // Échec de la création simulé par une base dont le lot Firestore échoue.
    const vrai = ouvrir(cible({ bucket: BUCKET }, process.env));
    const baseCassee = { db: new Proxy(vrai.db, { get: (t, k) => (k === 'batch' ? () => ({ set() {}, delete() {}, commit: async () => { throw new Error('écriture impossible (essai)'); } }) : (typeof t[k] === 'function' ? t[k].bind(t) : t[k])) }), bucket: vrai.bucket };
    const lignes = [];
    const ctx = { out: (l = '') => lignes.push(l), env: process.env, ...reg.acces };
    // ouvrir() est appelé par l'outil : on remplace ctx.base juste après, au premier accès au registre (avant toute lecture de la base).
    const lire = reg.acces.lireProjetLie;
    ctx.lireProjetLie = async (p) => { ctx.base = baseCassee; return lire(p); };
    const code = await executerNouveauClient([...CREER('maisonexemple', '--ecrire'), ...AVEC_CRM, '--bucket', BUCKET], ctx);
    const texte = lignes.join('\n');
    assert.equal(code, 1, texte);
    assert.match(texte, /reste « en construction »/);
    assert.match(texte, /Relancez après correction/);
    assert.deepEqual(reg.brut.espaces.map((e) => [e.id, e.etat]), [['maisonexemple', 'en_construction']]);
    assert.equal(await existe('maisonexemple'), false);
    // Relance : pas de seconde réservation (l'entrée existe), création, puis en service.
    const avant = reg.ecritures;
    const r = await lancer([...CREER('maisonexemple', '--ecrire'), ...AVEC_CRM], reg.acces);
    assert.equal(r.code, 0, r.texte);
    assert.equal(reg.ecritures - avant, 1, 'une seule écriture : le passage en service');
    assert.deepEqual(reg.brut.espaces.map((e) => [e.id, e.etat]), [['maisonexemple', 'en_service']]);
    assert.ok(await existe('maisonexemple'));
  });

  test('E10 --hors-ligne ne lit pas le registre et le dit ; --mettre-a-jour et les commandes annexes ne le lisent pas et marchent sans --projet-crm', async () => {
    const reg = fauxRegistre();
    const hors = await lancer([...CREER('maisonexemple'), '--hors-ligne'], reg.acces);
    assert.equal(hors.code, 0, hors.texte);
    assert.match(hors.texte, /registre des espaces n'est pas vérifié/);
    assert.equal((await lancer([...CREER('maisonexemple'), '--hors-ligne', ...AVEC_CRM], reg.acces)).code, 0, '--projet-crm toléré et ignoré');
    // Un ancien client (créé avant la règle, identifiant à tiret) se gère sans registre.
    await admin.db.doc('clients/ancien-client').set({ nom: 'Ancien', modules: { affaires: true } });
    await admin.db.doc('marques/ancien-client').set({ nom: 'Ancien', actif: true });
    for (const argv of [
      ['ancien-client', '--mettre-a-jour', '--couleur', '#112233', '--ecrire'],
      ['ancien-client', '--mettre-a-jour', '--couleur', '#223344', '--ecrire', ...AVEC_CRM],
      ['afficher', 'ancien-client'],
      ['activer-module', 'ancien-client', 'projets', '--ecrire'],
      ['activer-module', 'ancien-client', 'mcp', '--ecrire', ...AVEC_CRM],
    ]) {
      const r = await lancer(argv, {}); // aucun accès au registre fourni : s'il était lu, l'outil échouerait (« non fourni »)
      assert.equal(r.code, 0, `${argv.join(' ')}\n${r.texte}`);
    }
    assert.deepEqual(reg.journal, []);
    // Un oubli d'injection échoue clairement, sans appeler gcloud.
    const oubli = await lancer([...CREER('maisonexemple', '--ecrire'), ...AVEC_CRM], {});
    assert.equal(oubli.code, 1);
    assert.match(oubli.texte, /lireProjetLie non fourni/);
  });
});

describe('E15 fin de reprise', () => {
  test('E15 entrée en construction et client déjà présent (seconde écriture échouée) : la relance n\'écrit rien dans l\'immeuble, seulement le passage en service', async () => {
    const reg = fauxRegistre();
    reg.echecs.add(2); // la seconde écriture du registre (passage en service) échoue au premier lancement
    const premier = await lancer([...CREER('maisonexemple', '--ecrire'), ...AVEC_CRM], reg.acces);
    assert.equal(premier.code, 1, premier.texte);
    assert.match(premier.texte, /Relancez après correction : l'outil reprend sans rien dupliquer/);
    assert.ok(await existe('maisonexemple'));
    assert.equal(reg.brut.espaces[0].etat, 'en_construction');
    const avant = await photo();
    const sim = await lancer([...CREER('maisonexemple'), ...AVEC_CRM], reg.acces);
    assert.equal(sim.code, 0, sim.texte);
    assert.match(sim.texte, /l'entrée du registre serait passée en service/);
    const relance = await lancer([...CREER('maisonexemple', '--ecrire'), ...AVEC_CRM], reg.acces);
    assert.equal(relance.code, 0, relance.texte);
    assert.doesNotMatch(relance.texte, /existe déjà/);
    assert.equal(await photo(), avant, 'rien n\'est écrit dans l\'immeuble');
    assert.equal(reg.brut.espaces[0].etat, 'en_service');
  });
});

describe('E16 le registre doit être celui du CRM de la base visée', () => {
  test('E16 projet lié différent de la base visée → refus, rien lu dans le registre ni écrit, aucun projet affiché ; vide → « pas le CRM »', async () => {
    const reg = fauxRegistre({ lie: 'projet-immeuble-autre' });
    const avant = await photo();
    const r = await lancer([...CREER('maisonexemple', '--ecrire'), ...AVEC_CRM], reg.acces);
    assert.equal(r.code, 1);
    assert.match(r.texte, /ne correspond pas à la base visée/);
    assert.deepEqual(reg.journal.map((j) => j[0]), ['lireProjetLie']);
    assert.ok(!r.texte.includes('projet-immeuble-autre') && !r.texte.includes(PROJET_CRM));
    const refus = r.texte.split('\n').find((l) => l.includes('ne correspond pas'));
    assert.ok(!refus.includes(PROJET), 'la ligne de refus ne cite pas la base visée');
    const vide = fauxRegistre({ lie: '' });
    const r2 = await lancer([...CREER('maisonexemple', '--ecrire'), ...AVEC_CRM], vide.acces);
    assert.equal(r2.code, 1);
    assert.match(r2.texte, /pas le CRM de Jérôme/);
    assert.deepEqual(vide.journal.map((j) => j[0]), ['lireProjetLie']);
    assert.equal(await photo(), avant);
  });
});
