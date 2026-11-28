// Liste unique des espaces (registre de la Console, 28/11/2026) : nommage (functions/src/securite/nom-espace.js), lecture de la liste (listerEspaces),
// script du registre (scripts/console-registre.js). Un test par critère, le nom commence par son numéro (E1…). Aucun appel réseau : faux réseau partout.
// La création d'un client de l'immeuble (E10, E15, E16) tourne sur l'émulateur : tests/espaces-creation.test.js.
// Dépôt public : identifiants inventés seulement (atelier-dupont, maisonexemple, projet-essai-…), jamais de données réelles.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MOTIF_ESPACE, estNouvelIdValide, nomSansTirets, nomPourNommer, nomCleN8n } from '../functions/src/securite/nom-espace.js';
import { validerRegistre } from '../functions/src/console/registre.js';
import { listerEspaces, MAX_ESPACES } from '../functions/src/console/espaces.js';
import {
  principal, ecrireRegistre, refusDisparition, calculerFiche, ficheAEcrireEspaces, ajouterAppartements, lireRegistreEnLigne, TEXTE_FICHE_CHANGEE,
  ecrireFichierPrive, resumeAppartements,
} from '../scripts/console-registre.js';

const racine = fileURLToPath(new URL('../', import.meta.url));

const OS = { id: 'os', genre: 'os', nom: 'Chevalier IA OS', etat: 'en_service', batiment: 'os', cree_le: null, retire_le: null };
const IMMEUBLE = { id: 'immeuble', genre: 'immeuble', nom: 'Immeuble', etat: 'en_service', batiment: 'immeuble', cree_le: null, retire_le: null };
const APPART = (id, plus = {}) => ({ id, genre: 'appartement', nom: `Nom ${id}`, etat: 'en_service', batiment: 'immeuble', cree_le: null, retire_le: null, ...plus });
const MAISON = (id, plus = {}) => ({ id, genre: 'maison', nom: 'Maison inventée', etat: 'en_service', batiment: id, cree_le: null, retire_le: null, projets: [], lecture_projet: 'projet-essai-m1', ...plus });
const ids = (r) => r.espaces.map((e) => e.id);

describe('E1 motif d\'un nouvel espace', () => {
  test('E1 abc et 16 caractères acceptés ; 2 caractères (sauf os), 17, tiret, majuscule, chiffre en tête, _ refusés ; os seulement comme CRM', () => {
    for (const ok of ['abc', 'a'.repeat(16), 'maisonexemple', 'atelier2']) assert.ok(estNouvelIdValide(ok) && MOTIF_ESPACE.test(ok), ok);
    for (const ko of ['ab', 'a'.repeat(17), 'atelier-dupont', 'Atelier', '2atelier', 'ab_c', '', 'a b', null, 42]) assert.equal(estNouvelIdValide(ko), false, String(ko));
    assert.equal(MOTIF_ESPACE.test('os'), false);
    assert.equal(estNouvelIdValide('os'), true, 'seule exception écrite');
    const r = listerEspaces({ espaces: [{ ...APPART('os') }, OS] });
    assert.deepEqual(ids(r), ['os']);
    assert.ok(r.motifs[0].includes('« os » est réservé au CRM'));
  });
});

describe('E2 noms pour nommer', () => {
  test('E2 atelier-dupont → atelierdupont / ATELIERDUPONT / ATELIERDUPONT_N8N_API_KEY ; os → OS_N8N_API_KEY ; ab_c → abc ; invalide → null', () => {
    assert.equal(nomSansTirets('atelier-dupont'), 'atelierdupont');
    assert.equal(nomPourNommer('atelier-dupont'), 'atelierdupont');
    assert.equal(nomPourNommer('atelier-dupont', { majuscules: true }), 'ATELIERDUPONT');
    assert.equal(nomCleN8n('atelier-dupont'), 'ATELIERDUPONT_N8N_API_KEY');
    assert.equal(nomCleN8n('os'), 'OS_N8N_API_KEY');
    assert.equal(nomSansTirets('ab_c'), 'abc');
    assert.equal(nomSansTirets('maisonexemple'), 'maisonexemple');
    for (const ko of ['', '../x', 'A B', null, undefined, 'a-', '-a']) {
      assert.equal(nomSansTirets(ko), null, String(ko));
      assert.equal(nomPourNommer(ko), null, String(ko));
      assert.equal(nomCleN8n(ko), null, String(ko));
    }
  });
});

describe('E3 à E5, E8, E12, E13 : listerEspaces', () => {
  test('E3 doublon d\'identifiant : la seconde entrée est ignorée, motif sans valeur', () => {
    const r = listerEspaces({ espaces: [APPART('atelier-dupont'), APPART('atelier-dupont', { nom: 'Autre nom' })] });
    assert.deepEqual(ids(r), ['atelier-dupont']);
    assert.deepEqual(r.motifs, ['espace 2 ignoré (identifiant en double)']);
  });

  test('E4 doublon de nom sans tirets (ab-c contre abc) refusé, y compris contre une entrée retirée', () => {
    const r = listerEspaces({ espaces: [APPART('ab-c'), APPART('abc')] });
    assert.deepEqual(ids(r), ['ab-c']);
    assert.match(r.motifs[0], /^espace 2 ignoré \(nom sans tirets déjà pris/);
    const retire = listerEspaces({ espaces: [APPART('ab-c', { etat: 'retire', retire_le: '2026-10-01' }), APPART('abc')] });
    assert.deepEqual(ids(retire), ['ab-c']);
    assert.equal(retire.motifs.length, 1);
    // Une valeur écrite différente du calcul est refusée.
    const faux = listerEspaces({ espaces: [APPART('ab-c', { nom_sans_tirets: 'autre' })] });
    assert.deepEqual(faux.espaces, []);
    assert.match(faux.motifs[0], /nom sans tirets différent du calcul/);
    assert.equal(listerEspaces({ espaces: [APPART('ab-c', { nom_sans_tirets: 'abc' })] }).espaces[0].nom_sans_tirets, 'abc');
  });

  test('E5 un identifiant retiré n\'est jamais réutilisé ; retire exige retire_le ; retire_le interdit sinon', () => {
    const r = listerEspaces({ espaces: [APPART('maisonexemple', { etat: 'retire', retire_le: '2026-10-01' }), APPART('maisonexemple', { cree_le: '2026-12-01' })] });
    assert.deepEqual(r.espaces.map((e) => [e.id, e.etat]), [['maisonexemple', 'retire']]);
    assert.match(r.motifs[0], /identifiant en double/);
    const sansDate = listerEspaces({ espaces: [APPART('maisonexemple', { etat: 'retire' })] });
    assert.deepEqual(sansDate.espaces, []);
    assert.match(sansDate.motifs[0], /retiré sans date de retrait valide/);
    const dateEnTrop = listerEspaces({ espaces: [APPART('maisonexemple', { retire_le: '2026-10-01' })] });
    assert.deepEqual(dateEnTrop.espaces, []);
    // Script : un identifiant retiré en ligne qui revient avec un autre état est refusé.
    assert.match(refusDisparition({ espaces: [APPART('maisonexemple', { etat: 'retire', retire_le: '2026-10-01' })] }, [{ id: 'maisonexemple', etat: 'en_service' }]), /retiré\(s\) en ligne/);
  });

  test('E8 201 entrées : les entrées au-delà de 200 sont ignorées avec un motif', () => {
    const liste = Array.from({ length: MAX_ESPACES + 1 }, (_, i) => APPART(`client${String(i).padStart(3, '0')}`));
    const r = listerEspaces({ espaces: liste });
    assert.equal(r.espaces.length, MAX_ESPACES);
    assert.deepEqual(r.motifs, [`espace ${MAX_ESPACES + 1} ignoré (au-delà de ${MAX_ESPACES})`]);
  });

  test('E12 entrée créée le 29/11/2026 ou après avec un identifiant ancien : ignorée ; la même avec une date antérieure (ou nulle) : acceptée', () => {
    for (const date of ['2026-11-29', '2027-01-15']) {
      const r = listerEspaces({ espaces: [APPART('atelier-dupont', { cree_le: date })] });
      assert.deepEqual(r.espaces, [], date);
      assert.match(r.motifs[0], /identifiant ancien pour un espace créé après la règle/);
    }
    for (const date of ['2026-11-28', null]) assert.deepEqual(ids(listerEspaces({ espaces: [APPART('atelier-dupont', { cree_le: date })] })), ['atelier-dupont']);
    assert.deepEqual(ids(listerEspaces({ espaces: [APPART('atelierdupont', { cree_le: '2026-12-01' })] })), ['atelierdupont']);
    const mauvaiseDate = listerEspaces({ espaces: [APPART('atelierdupont', { cree_le: '2026-02-30' })] });
    assert.match(mauvaiseDate.motifs[0], /date de création invalide/);
  });

  test('E13 maison : projet de base.instance différent de lecture_projet → ignorée, motif sans valeur ; égal → gardée', () => {
    const base = { instance: 'projet-essai-m1:europe-west1:base-essai', nom: 'base_essai' };
    const ok = listerEspaces({ espaces: [MAISON('maisonexemple', { base })] });
    assert.deepEqual(ok.espaces[0].base, base);
    assert.equal(ok.espaces[0].batiment, 'maisonexemple');
    const ko = listerEspaces({ espaces: [MAISON('maisonexemple', { base: { ...base, instance: 'projet-essai-autre:europe-west1:base-essai' } })] });
    assert.deepEqual(ko.espaces, []);
    assert.deepEqual(ko.motifs, ['espace 1 ignoré (le projet de la base n\'est pas le projet à lire)']);
    // Bâtiment incohérent, genre inconnu, « immeuble » mal placé : ignorés.
    const r = listerEspaces({ espaces: [MAISON('maisonexemple', { batiment: 'immeuble' }), APPART('atelierdupont', { batiment: 'os' }), APPART('immeuble'), { ...APPART('atelierun'), genre: 'grenier' }, OS, IMMEUBLE] });
    assert.deepEqual(ids(r), ['os', 'immeuble']);
    assert.equal(r.motifs.length, 4);
  });
});

describe('E6, E14 : le script du registre', () => {
  const ARGS = ['--projet', 'projet-essai-os', '--fichier', '/chemin/prive.json', '--oui'];
  const deroule = (fichier, enLigne, extra = [], plus = {}) => {
    const ecrits = []; const affiche = []; const fichiersEcrits = [];
    const p = principal([...ARGS, ...extra], {
      lireFichier: () => JSON.stringify(fichier), ecrireFichier: (c, t) => fichiersEcrits.push(t), lireJeton: () => 'jeton-essai',
      lireLie: async () => 'projet-essai-app', lireEnLigne: async () => enLigne,
      ecrire: async (x) => { ecrits.push(x); }, listerClients: async () => [], afficher: (t) => affiche.push(t), ...plus,
    });
    return { p, ecrits, affiche, fichiersEcrits };
  };

  test('E6 un identifiant présent en ligne et absent du fichier → refus, même avec --forcer ; rien n\'est écrit', async () => {
    const enLigne = { brut: { espaces: [OS, APPART('atelier-dupont')] }, updateTime: '2026-11-28T10:00:00Z' };
    for (const extra of [[], ['--forcer']]) {
      const d = deroule({ espaces: [OS] }, enLigne, extra);
      await assert.rejects(() => d.p, /manque\(nt\) dans le fichier privé.*--forcer ne lève pas ce refus/);
      assert.equal(d.ecrits.length, 0);
    }
    // Ancienne forme en ligne : ses maisons comptent aussi.
    const ancien = deroule({ espaces: [OS] }, { brut: { batiments: [{ cle: 'maison-essai', nom: 'M', genre: 'maison', etat: 'en_service' }] }, updateTime: 'u' });
    await assert.rejects(() => ancien.p, /manque/);
    // Le même fichier complété passe, et écrit espaces + bâtiments recalculés (maisons non retirées).
    const ok = deroule({ espaces: [OS, APPART('atelier-dupont'), MAISON('maisonexemple'), MAISON('maisonretiree', { etat: 'retire', retire_le: '2026-11-01', lecture_projet: 'projet-essai-m2' })] }, enLigne);
    assert.equal(await ok.p, 'ecrit');
    assert.deepEqual(ok.ecrits[0].fiche.espaces.map((e) => e.id), ['os', 'atelier-dupont', 'maisonexemple', 'maisonretiree']);
    assert.deepEqual(ok.ecrits[0].fiche.batiments.map((b) => b.cle), ['maisonexemple']);
    assert.equal(ok.ecrits[0].updateTime, '2026-11-28T10:00:00Z');
  });

  test('E14 précondition currentDocument.updateTime envoyée (exists=false si la fiche manque) ; FAILED_PRECONDITION → « la fiche a changé entre-temps », rien d\'autre', async () => {
    const appels = [];
    const reponse = (status, corps) => async (url, init) => { appels.push({ url, init }); return { status, json: async () => corps }; };
    await ecrireRegistre({ projet: 'projet-essai-os', jeton: 'j', fiche: { espaces: [] }, updateTime: '2026-11-28T10:00:00.123456Z', requete: reponse(200, {}) });
    const u = new URL(appels[0].url);
    assert.equal(u.searchParams.get('currentDocument.updateTime'), '2026-11-28T10:00:00.123456Z');
    assert.equal(appels[0].init.method, 'PATCH');
    await ecrireRegistre({ projet: 'projet-essai-os', jeton: 'j', fiche: { espaces: [] }, champs: ['espaces'], requete: reponse(200, {}) });
    const u2 = new URL(appels[1].url);
    assert.equal(u2.searchParams.get('currentDocument.exists'), 'false');
    assert.deepEqual(u2.searchParams.getAll('updateMask.fieldPaths'), ['espaces']);
    await assert.rejects(
      () => ecrireRegistre({ projet: 'projet-essai-os', jeton: 'j', fiche: {}, updateTime: 't', requete: reponse(400, { error: { status: 'FAILED_PRECONDITION' } }) }),
      (e) => e.message === TEXTE_FICHE_CHANGEE && /la fiche a changé entre-temps/.test(e.message),
    );
    // Dans le script : l'échec arrête tout, le fichier privé n'est pas réécrit.
    const d = deroule({ espaces: [OS] }, { brut: null, updateTime: null }, ['--ajouter-appartements'], {
      ecrire: async () => { throw new Error(TEXTE_FICHE_CHANGEE); }, listerClients: async () => [{ id: 'atelier-dupont', nom: 'Nom inventé' }],
    });
    await assert.rejects(() => d.p, /la fiche a changé entre-temps/);
    assert.equal(d.fichiersEcrits.length, 0);
    // Lecture REST : updateTime et valeurs retrouvées.
    const lu = await lireRegistreEnLigne({ projet: 'p', jeton: 'j', requete: reponse(200, { updateTime: 'T1', fields: { espaces: { arrayValue: { values: [{ mapValue: { fields: { id: { stringValue: 'os' }, cree_le: { nullValue: null } } } }] } } } }) });
    assert.deepEqual(lu, { brut: { espaces: [{ id: 'os', cree_le: null }] }, updateTime: 'T1' });
    assert.deepEqual(await lireRegistreEnLigne({ projet: 'p', jeton: 'j', requete: reponse(404, {}) }), { brut: null, updateTime: null });
  });

  test('E6 --ajouter-appartements : essai à blanc = comptes seulement ; avec --oui, ajoute les clients manquants (créés avant la règle) et recopie le fichier privé', async () => {
    const clients = [{ id: 'atelier-dupont', nom: 'Nom inventé' }, { id: 'os', nom: 'x' }, { id: 'Mauvais', nom: 'y' }];
    const essai = { affiche: [] };
    const essaiBlanc = principal(['--projet', 'projet-essai-os', '--fichier', '/f.json', '--ajouter-appartements'], {
      lireFichier: () => JSON.stringify({ espaces: [OS, IMMEUBLE] }), lireJeton: () => 'j', lireLie: async () => 'projet-essai-app',
      lireEnLigne: async () => ({ brut: null, updateTime: null }), listerClients: async () => clients,
      ecrire: async () => { throw new Error('ne doit pas écrire'); }, ecrireFichier: () => { throw new Error('ne doit pas écrire'); }, afficher: (t) => essai.affiche.push(t),
    });
    assert.equal(await essaiBlanc, 'essai');
    assert.ok(essai.affiche.some((t) => /appartements ajoutés : 1 ; identifiants de clients illisibles ignorés : 1/.test(t)), essai.affiche.join('\n'));
    const r = ajouterAppartements([OS, IMMEUBLE], clients);
    assert.equal(r.ajoutes, 1);
    // Comptes sans valeur : clients lus, déjà appartements, identifiant pris par un autre genre (non ajouté mais compté), ajoutés, ignorés.
    const comptes = ajouterAppartements([OS, IMMEUBLE, APPART('atelierun'), MAISON('maisonexemple')], [
      { id: 'atelierun', nom: 'a' }, { id: 'maisonexemple', nom: 'b' }, { id: 'immeuble', nom: 'c' }, { id: 'atelier-dupont', nom: 'd' }, { id: 'Mauvais', nom: 'e' },
    ]);
    assert.deepEqual([comptes.lus, comptes.dejaAppartement, comptes.prisAutreGenre, comptes.ajoutes, comptes.ignores], [5, 1, 2, 1, 1]);
    const texte = resumeAppartements(comptes);
    assert.match(texte, /lus : 5 ; déjà notés comme appartements : 1 ; identifiant déjà pris par un espace d'un autre genre : 2 \(à regarder : non ajoutés\) ; appartements ajoutés : 1 ; identifiants de clients illisibles ignorés : 1/);
    assert.ok(!/atelier|maisonexemple|Mauvais/.test(texte), 'aucune valeur affichée');
    assert.deepEqual(r.espaces[2], { id: 'atelier-dupont', nom_sans_tirets: 'atelierdupont', genre: 'appartement', nom: 'Nom inventé', etat: 'en_service', batiment: 'immeuble', cree_le: null, retire_le: null });
    const vrai = deroule({ espaces: [OS, IMMEUBLE] }, { brut: null, updateTime: null }, ['--ajouter-appartements'], { listerClients: async () => clients.slice(0, 1) });
    assert.equal(await vrai.p, 'ecrit');
    assert.deepEqual(vrai.ecrits[0].fiche.espaces.map((e) => e.id), ['os', 'immeuble', 'atelier-dupont']);
    assert.deepEqual(JSON.parse(vrai.fichiersEcrits[0]).espaces.map((e) => e.id), ['os', 'immeuble', 'atelier-dupont']);
    // Le fichier privé recopié a les droits 600, même s'il existait déjà avec des droits plus larges.
    const dossier = mkdtempSync(join(tmpdir(), 'espaces-'));
    try {
      const chemin = join(dossier, 'prive.json');
      writeFileSync(chemin, '{}', { mode: 0o644 });
      ecrireFichierPrive(chemin, '{"espaces":[]}');
      assert.equal(statSync(chemin).mode & 0o777, 0o600);
      assert.equal(readFileSync(chemin, 'utf8'), '{"espaces":[]}');
    } finally { rmSync(dossier, { recursive: true, force: true }); }
  });
});

describe('E7 validerRegistre inchangé, transition', () => {
  test('E7 espaces + batiments donne la même sortie de validerRegistre que batiments seuls ; ancienne forme lue en maisons', () => {
    const batiments = [{ cle: 'maison-essai', nom: 'Maison inventée', genre: 'maison', etat: 'en_service', projets: [], lecture_projet: 'projet-essai-m1' }];
    assert.deepEqual(validerRegistre({ batiments, espaces: [OS, APPART('atelier-dupont')] }), validerRegistre({ batiments }));
    const r = listerEspaces({ batiments });
    assert.deepEqual(r.espaces, [{ id: 'maison-essai', nom_sans_tirets: 'maisonessai', genre: 'maison', nom: 'Maison inventée', etat: 'en_service', batiment: 'maison-essai', cree_le: null, retire_le: null, projets: [], lecture_projet: 'projet-essai-m1' }]);
    // La fiche écrite par le script garde les bâtiments dans la même forme qu'avant (lus par consoleBatiments et consoleReleve).
    const fiche = ficheAEcrireEspaces(calculerFiche({ batiments }));
    assert.deepEqual(validerRegistre(fiche).batiments, validerRegistre({ batiments }).batiments);
    assert.deepEqual(listerEspaces(null), { espaces: [], motifs: [] });
  });
});

describe('E9 une seule fonction de nommage', () => {
  test('E9 aucun autre calcul de « nom sans tirets » dans functions/src, functions-plateforme/src, scripts (seul nom-espace.js)', () => {
    const MOTIFS = [/replaceAll\(\s*['"`][-_]['"`]/, /\.replace\(\s*\/(\[[-_\\]+\]|-|_)\+?\/g/, /split\(\s*['"`]-['"`]\s*\)\s*\.join\(/];
    const fichiers = [];
    const marcher = (d) => {
      for (const n of readdirSync(join(racine, d))) {
        if (n === 'node_modules' || n.startsWith('.')) continue;
        const c = join(d, n);
        if (statSync(join(racine, c)).isDirectory()) marcher(c);
        else if (n.endsWith('.js')) fichiers.push(c);
      }
    };
    for (const d of ['functions/src', 'functions-plateforme/src', 'scripts']) marcher(d);
    assert.ok(fichiers.includes(join('functions/src/securite/nom-espace.js')));
    const fautifs = [];
    for (const f of fichiers) {
      if (f === join('functions/src/securite/nom-espace.js')) continue;
      readFileSync(join(racine, f), 'utf8').split('\n').forEach((l, i) => {
        // Seule exception connue : un identifiant aléatoire (randomUUID), qui n'est pas un espace.
        if (MOTIFS.some((m) => m.test(l)) && !/randomUUID\(\)/.test(l)) fautifs.push(`${f}:${i + 1}`);
      });
    }
    assert.deepEqual(fautifs, []);
  });
});

describe('E11 aucune valeur dans les sorties', () => {
  test('E11 motifs, résumés et refus ne contiennent ni identifiant, ni nom, ni projet, ni instance (valeurs piégées)', async () => {
    const PIEGE = 'piegezz';
    const base = { instance: `projet-${PIEGE}-a:europe-west1:inst-${PIEGE}`, nom: `base_${PIEGE}` };
    const brut = { espaces: [
      MAISON(`maison${PIEGE}`, { nom: `Nom ${PIEGE}`, lecture_projet: `projet-${PIEGE}-b`, base }), APPART(`appart${PIEGE}`, { nom: `Nom ${PIEGE}` }), APPART(`appart${PIEGE}`),
      APPART(`a-${PIEGE}`), APPART(`a${PIEGE}`), APPART(`${PIEGE}-x`, { cree_le: '2026-12-01' }), APPART(`z${PIEGE}`, { etat: `etat${PIEGE}` }),
    ] };
    const r = listerEspaces(brut, { projetCourant: `projet-${PIEGE}-os` });
    assert.ok(r.motifs.length >= 4);
    const affiche = [];
    await assert.rejects(() => principal(['--projet', `projet-${PIEGE}-os`, '--fichier', '/f.json', '--oui'], {
      lireFichier: () => JSON.stringify(brut), lireJeton: () => 'j', lireLie: async () => `projet-${PIEGE}-app`,
      lireEnLigne: async () => ({ brut: { espaces: [APPART(`autre${PIEGE}`)] }, updateTime: 't' }), ecrire: async () => {}, afficher: (t) => affiche.push(t),
    }), (e) => { affiche.push(e.message); return true; });
    const tout = [...r.motifs, ...affiche].join('\n');
    assert.ok(!tout.includes(PIEGE), tout);
  });
});
