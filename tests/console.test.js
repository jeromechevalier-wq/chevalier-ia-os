// Module Console (phase 0, 16/11/2026) : accès réservé à Jérôme (C1 à C4), jamais de valeur de secret (C7), Filet de sécurité (C5, C6), sélecteur (C8), export (C9).
// Les écrans (C5, C6, C8, C10) sont aussi vus dans un navigateur : tests/e2e/console.spec.js. Ici : tout ce qui se vérifie sans navigateur.
import './_fiche-essai.js'; // chantier 0 : fiche reglages_maison des essais (comptes d'avant), branchée en mémoire sur le serveur
import { avecProjet, ECRAN_ESSAI } from './_reglages-maison-essai.js';
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { readFileSync } from 'node:fs';
import { creerAppelConsole, COMPTES_CONSOLE as LIRE_COMPTES_CONSOLE } from '../functions/src/console/appel.js';
const COMPTES_CONSOLE = await LIRE_COMPTES_CONSOLE(); // chantier 0 : liste lue dans la fiche reglages_maison/maison (celle des essais : _fiche-essai.js)
import { peutVoirConsole } from '../js/modules/console/acces.js';
import { remplirComptesMaison, viderComptesMaison } from '../js/os/comptes-maison.js';
import { LIGNES_FILET, etatLigne, lignesAvecEtat, resumeFilet, texteEtat, PLATEFORMES, plateformeValide, lignesVersions, ligneVersion, texteEtatVersion, texteHistorique, LIBELLES_BATIMENTS, TEXTE_VERSION_VIDE, tableauVersionsModules, lignesExportVersionsModules, texteModulesReleve, TEXTE_MODULES_VIDE, detailBatiment, registreIllisible, conformiteIllisible } from '../js/modules/console/logique.js';
import { MOTIFS_BATIMENTS } from '../functions/src/console/batiments.js';
import { MOTIFS_CONFORMITE } from '../functions/src/console/conformite.js';
import { IDS_MODULES, MODULES_DECLARES, modulesActifsDuClient, verifierActivation, interrupteursDuClient, moduleDeRoute } from '../js/os/registre.js';
import { MODULES, MODULES_CLIENT } from '../js/os/modules.js';

const JEROME = COMPTES_CONSOLE[0];
const demande = (token) => ({ auth: token === undefined ? undefined : { token }, data: {} });
const appel = creerAppelConsole({ version: '9.9.9' });
const refus = async (requete, code) => assert.rejects(() => appel(requete), (e) => e.code === code, `attendu ${code}`);

describe('Console : accès côté serveur (C1 à C3, C7)', () => {
  test('C1 un appel sans connexion est refusé', async () => {
    await refus(demande(undefined), 'unauthenticated');
  });

  test('C2 le compte de Jérôme (e-mail vérifié) est accepté ; le même e-mail non vérifié est refusé', async () => {
    // Chantier 0 : « plateforme » = le projet Google où tourne la fonction (chez Jérôme : chevalier-ia-os, comme avant).
    assert.deepEqual(await avecProjet('chevalier-ia-os', () => appel(demande({ email: JEROME, email_verified: true }))), { version: '9.9.9', serveur: 'ok', plateforme: 'chevalier-ia-os' });
    await refus(demande({ email: JEROME, email_verified: false }), 'permission-denied');
    await refus(demande({ email: JEROME }), 'permission-denied');
  });

  test('C3 le bot, un éditeur client, un lecteur, un jeton d\'assistant sont refusés', async () => {
    for (const email of ['jeromebot.chevalierbot@gmail.com', 'editeur@client-fictif.example', 'lecteur@client-fictif.example', 'assistant@client-fictif.example']) {
      await refus(demande({ email, email_verified: true }), 'permission-denied');
    }
    await refus(demande({ email_verified: true }), 'permission-denied'); // jeton sans e-mail (assistant OAuth)
    await refus(demande({ sub: 'bot', role: 'complet', email_verified: true }), 'permission-denied'); // le profil ne suffit pas : seule l'identité compte
  });

  test('C3 la liste de l\'écran et celle du serveur ne contiennent que Jérôme', () => {
    assert.deepEqual([...COMPTES_CONSOLE], [JEROME]);
    assert.deepEqual([...ECRAN_ESSAI.comptes_jerome_seul], [JEROME]); // chantier 0, navigateur : la liste de l'écran vient de reglages_maison/ecran
  });

  test('C7 la réponse et le journal ne contiennent aucune valeur de secret ni d\'e-mail', async () => {
    const lignes = [];
    const a = creerAppelConsole({ version: '1.0.0', journal: (e) => lignes.push(JSON.stringify(e)) });
    const r = await avecProjet('projet-essai-1', () => a(demande({ email: JEROME, email_verified: true, secret: 'FAUSSE-VALEUR-DE-SECRET' }))); // projet fixé : le test passe aussi hors des émulateurs
    await assert.rejects(() => a(demande({ email: 'intrus@client-fictif.example', email_verified: true })));
    assert.deepEqual(Object.keys(r).sort(), ['plateforme', 'serveur', 'version']);
    assert.ok(![JSON.stringify(r), ...lignes].some((t) => /FAUSSE-VALEUR|@/.test(t)));
  });
});

describe('Console : accès côté écran et registre (C4)', () => {
  test('C4 le menu n\'est montré qu\'au compte de Jérôme', () => {
    // Chantier 0, navigateur : la liste vient de reglages_maison/ecran, lue à la connexion. Pas encore lue = personne ne voit la Console.
    viderComptesMaison();
    assert.equal(peutVoirConsole({ email: JEROME }), false, 'liste pas encore lue : jamais d\'ouverture par défaut');
    remplirComptesMaison(ECRAN_ESSAI);
    assert.equal(peutVoirConsole({ email: JEROME }), true);
    assert.equal(peutVoirConsole({ email: JEROME.toUpperCase() }), true);
    for (const c of [null, undefined, {}, { email: 'jeromebot.chevalierbot@gmail.com' }, { email: 'editeur@client-fictif.example' }, { email: 42 }]) assert.equal(peutVoirConsole(c), false);
  });

  test('C4 la Console est déclarée réservée et n\'est jamais un module de client', () => {
    const c = MODULES_DECLARES.find((m) => m.id === 'console');
    assert.equal(c.seulJerome, true);
    assert.ok(!IDS_MODULES.includes('console'));
    assert.ok(MODULES.some((m) => m.id === 'console' && m.seulJerome === true));
    assert.ok(!MODULES_CLIENT.some((m) => m.id === 'console'));
    assert.ok(!interrupteursDuClient([]).some((l) => l.id === 'console'));
    assert.equal(moduleDeRoute('console')?.id, 'console');
    assert.deepEqual(c.outilsMcp, []); // aucun outil d'assistant : la Console n'est pas pilotable par un assistant
  });

  test('C4 « modules.console: true » chez un client est refusé et n\'active rien', () => {
    const r = modulesActifsDuClient({ modules: { console: true, veille: true } });
    assert.ok(!r.actifs.includes('console'));
    assert.ok(r.actifs.includes('veille'));
    assert.ok(r.erreurs.some((e) => e.includes('console')));
    const v = verifierActivation(['console']);
    assert.equal(v.ok, false);
    assert.deepEqual(v.actifs, []);
  });

  test('C4 les fonctions n\'existent que chez Jérôme (déclarées réservées) et le navigateur n\'appelle que consoleEtat, consoleVersions, consoleBatiments et consoleConformite (jamais la porte du robot)', () => {
    const ecarts = readFileSync(new URL('./ecarts-fonctions.test.js', import.meta.url), 'utf8');
    for (const f of ['consoleEtat', 'consoleVersions', 'consoleBatiments', 'consoleReleve', 'consoleConformite', 'consoleConformiteRobot']) assert.match(ecarts, new RegExp(`${f}: 'normal`), f);
    const donnees = readFileSync(new URL('../js/modules/console/donnees.js', import.meta.url), 'utf8');
    assert.deepEqual([...donnees.matchAll(/httpsCallable\(fonctions\(\), '([A-Za-z]+)'\)/g)].map((m) => m[1]), ['consoleEtat', 'consoleVersions', 'consoleBatiments', 'consoleConformite']);
    assert.doesNotMatch(donnees, /consoleConformiteRobot/);
  });

  test('C4 la coque ne monte la Console que pour le compte de Jérôme', () => {
    const main = readFileSync(new URL('../js/main.js', import.meta.url), 'utf8');
    assert.match(main, /modulesDeLaMaison\(MODULES_TOUS, \{ titulaire: peutVoirConsole\(compte\), brut: modulesEcranBrut\(\), masques: caches\.masques, \.\.\.OPTION_ESSAI \}\)/); // 27/12/2026 : + l'option du mode d'essai (module témoin), vide hors des émulateurs
  });
});

describe('Console : une panne n\'est pas un vide', () => {
  test('relevés illisibles : le détail le dit, il n\'annonce pas « aucun relevé »', () => {
    const d = detailBatiment({ motifs: [MOTIFS_BATIMENTS.releves] }, 'immeuble');
    assert.deepEqual(d.releve, { vide: true, illisible: MOTIFS_BATIMENTS.releves, lignes: [], motif: null, historique: [] });
    assert.equal(detailBatiment({ motifs: [] }, 'immeuble').releve.illisible, undefined);
  });

  test('registre illisible : signalé comme tel, pas comme un registre vide', () => {
    assert.equal(registreIllisible({ motifs: [MOTIFS_BATIMENTS.registre] }), true);
    assert.equal(registreIllisible({ motifs: [MOTIFS_BATIMENTS.releves] }), false);
    assert.equal(registreIllisible({ motifs: [] }), false);
  });

  test('tableau de conformité illisible : reconnu par le motif du serveur', () => {
    assert.equal(conformiteIllisible({ passage: null, lignes: [], motifs: [MOTIFS_CONFORMITE.conformite] }), true);
    assert.equal(conformiteIllisible({ passage: null, lignes: [], motifs: [MOTIFS_CONFORMITE.registre] }), false);
    assert.equal(conformiteIllisible({ passage: null, lignes: [] }), false);
  });

  test('une vérification faite hier soir n\'est pas « aujourd\'hui » (jour de Paris)', () => {
    const matin = new Date('2026-11-16T07:00:00Z'); // 08:00 à Paris
    const lire = (verifieLe) => texteEtat(lignesAvecEtat([{ id: 'budget', verifieLe }], matin).find((l) => l.id === 'budget'));
    assert.equal(lire('2026-11-15T21:00:00Z'), 'Vérifié hier'); // 22:00 à Paris, la veille
    assert.equal(lire('2026-11-15T23:30:00Z'), 'Vérifié aujourd\'hui'); // 00:30 à Paris, le jour même
  });
});

describe('Console : Filet de sécurité (C5, C6, C8)', () => {
  const maintenant = new Date('2026-11-16T12:00:00Z');
  const il = (jours) => new Date(maintenant.getTime() - jours * 86_400_000).toISOString();

  test('C5 une ligne jamais vérifiée ou trop ancienne est rouge, une ligne dans le délai est à jour', () => {
    const l = { id: 'x', delai: 30 };
    assert.deepEqual(etatLigne(l, undefined, maintenant), { etat: 'jamais', jours: null });
    assert.deepEqual(etatLigne(l, { verifieLe: il(10) }, maintenant), { etat: 'ok', jours: 10 });
    assert.deepEqual(etatLigne(l, { verifieLe: il(30) }, maintenant), { etat: 'ok', jours: 30 });
    assert.deepEqual(etatLigne(l, { verifieLe: il(31) }, maintenant), { etat: 'ancien', jours: 31 });
    assert.deepEqual(etatLigne(l, { verifieLe: 'pas une date' }, maintenant), { etat: 'jamais', jours: null });
    assert.equal(etatLigne(l, { verifieLe: { toDate: () => new Date(maintenant) } }, maintenant).etat, 'ok'); // Timestamp Firestore
  });

  test('C5 toutes les lignes du filet sont listées, dans l\'ordre, avec leur état et leur note', () => {
    const lignes = lignesAvecEtat([{ id: 'budget', verifieLe: il(5), note: 'Alerte à 50 %' }], maintenant);
    assert.deepEqual(lignes.map((x) => x.id), LIGNES_FILET.map((x) => x.id));
    assert.equal(lignes.find((x) => x.id === 'budget').etat, 'ok');
    assert.equal(lignes.find((x) => x.id === 'budget').note, 'Alerte à 50 %');
    assert.equal(lignes.find((x) => x.id === 'restauration').etat, 'jamais');
    assert.deepEqual(resumeFilet(lignes), { total: LIGNES_FILET.length, ok: 1, aRefaire: LIGNES_FILET.length - 1 });
    assert.equal(texteEtat(lignes.find((x) => x.id === 'budget')), 'Vérifié il y a 5 jours');
    assert.equal(texteEtat(lignes.find((x) => x.id === 'restauration')), 'Jamais vérifié');
  });

  test('C6 cas vide : aucune fiche enregistrée donne « jamais » partout (l\'écran dit « Aucune vérification enregistrée »)', () => {
    assert.ok(lignesAvecEtat([], maintenant).every((x) => x.etat === 'jamais'));
    assert.ok(lignesAvecEtat(undefined, maintenant).every((x) => x.etat === 'jamais'));
    const ecran = readFileSync(new URL('../js/modules/console/ecran.js', import.meta.url), 'utf8');
    assert.match(ecran, /Aucune vérification enregistrée/);
    assert.match(ecran, /dataset: \{ action: 'reessayer' \}/); // cas d'erreur : bouton « Réessayer »
  });

  test('C8 « Toutes les plateformes » est en premier ; une plateforme inconnue retombe sur elle', () => {
    assert.equal(PLATEFORMES[0].id, 'toutes');
    assert.equal(PLATEFORMES[0].libelle, 'Toutes les plateformes');
    assert.equal(plateformeValide('clients'), 'clients');
    assert.equal(plateformeValide('nimporte'), 'toutes');
    assert.equal(plateformeValide(undefined), 'toutes');
  });

  test('le bouton « Réessayer » relance l\'écoute et une vérification déjà datée est modifiée (copie « avant » du journal), pas recréée', () => {
    const donnees = readFileSync(new URL('../js/modules/console/donnees.js', import.meta.url), 'utf8');
    assert.match(donnees, /export function reessayer\(\)/);
    assert.match(donnees, /existe \? ecritureModifier\('console_filet'/);
    const ecran = readFileSync(new URL('../js/modules/console/ecran.js', import.meta.url), 'utf8');
    assert.equal((ecran.match(/D\.reessayer\(\)/g) || []).length, 2);
  });

  test('C9 l\'export du module est déclaré (Réglages > Sauvegarde) et lit la table du filet', () => {
    const c = MODULES_DECLARES.find((m) => m.id === 'console');
    assert.ok(c.reglages.sections.some((s) => s.id === 'reglages-export-console'));
    assert.deepEqual(c.collections, ['console_filet']);
    const donnees = readFileSync(new URL('../js/modules/console/donnees.js', import.meta.url), 'utf8');
    assert.match(donnees, /lireToutPourExport/);
  });

  test('aucune description de l\'infrastructure dans le code ni dans les docs de la Console (dépôt public)', () => {
    for (const f of ['../docs/console.md', '../functions/src/index.js', '../.github/A-FAIRE.md']) {
      assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), 'utf8'), /console-serveur|claude-lecture/, f);
    }
    for (const f of ['../js/modules/console/logique.js', '../js/modules/console/ecran.js', '../js/modules/console/donnees.js', '../js/modules/console/schema.js', '../js/modules/console/schema-textes.js', '../js/modules/console/detail.js', '../js/modules/console/export.js', '../functions/src/console/appel.js', '../functions/src/console/registre.js', '../functions/src/console/releve.js', '../functions/src/console/batiments.js', '../scripts/console-registre.js']) {
      const t = readFileSync(new URL(f, import.meta.url), 'utf8');
      assert.doesNotMatch(t, /iam\.gserviceaccount\.com|projects\/[a-z0-9-]+\/secrets|AIza[0-9A-Za-z_-]{20,}/, f);
    }
  });
});

describe('Console : versions des bâtiments à l\'écran (phase 2, 28/11/2026)', () => {
  const plein = {
    cle: 'os', version: '2.59.0', depuis: '2026-11-28T09:00:00.000Z', vu_le: '2026-11-28T10:00:00.000Z', structure_code: 1, structure_base: null,
    etat_version: 'a_jour', etat_structure: 'inconnu', motif: null,
    historique: [{ version: '2.59.0', de_version: '2.58.0', le: '2026-11-28T09:00:00.000Z' }, { version: '2.58.0', de_version: null, le: '2026-11-27T09:00:00.000Z' }],
  };

  test('V10 une ligne par bâtiment : libellé du schéma, version, « depuis le … », « Version : … », « Structure : … », historique en phrases', () => {
    assert.deepEqual({ ...LIBELLES_BATIMENTS }, { os: 'Chevalier IA OS', immeuble: 'Chevalier IA App' });
    const l = ligneVersion(plein);
    assert.equal(l.libelle, 'Chevalier IA OS');
    assert.equal(l.version, '2.59.0');
    assert.equal(l.depuis, 'depuis le 28/11/2026');
    assert.equal(l.vuLe, 'vu le 28/11/2026 à 11:00');
    assert.deepEqual(l.textes, { version: 'Version : à jour', structure: 'Structure : inconnue' });
    assert.deepEqual(l.historique, ['2.59.0 (avant : 2.58.0), le 28/11/2026 à 10:00', '2.58.0 (premier tampon), le 27/11/2026 à 10:00']);
    assert.equal(l.vide, false);
    assert.equal(texteEtatVersion('en_retard'), 'en retard');
    assert.equal(texteEtatVersion('nimporte'), 'inconnue');
    assert.equal(texteEtatVersion('en_attente'), 'en attente du prochain tampon (moins d\'une heure)');
    assert.equal(ligneVersion({ ...plein, etat_version: 'en_attente' }).textes.version, 'Version : en attente du prochain tampon (moins d\'une heure)');
    // V4 à l'écran : quand seule la structure change, « structure 1 → 2 » au lieu de « 2.59.0 (avant : 2.59.0) »
    assert.equal(texteHistorique({ version: '2.59.0', de_version: '2.59.0', structure_code: 2, de_structure: 1, le: '2026-11-28T09:00:00.000Z' }), 'structure 1 → 2, le 28/11/2026 à 10:00');
    assert.equal(texteHistorique({ version: '2.59.0', de_version: '2.58.0', structure_code: 2, de_structure: 1, le: '2026-11-28T09:00:00.000Z' }), '2.59.0 (avant : 2.58.0), le 28/11/2026 à 10:00');
    assert.equal(ligneVersion({ ...plein, historique: Array.from({ length: 15 }, () => plein.historique[0]) }).historique.length, 10);
  });

  test('V11 cas vide : un bâtiment sans tampon dit « Version inconnue… » ; un immeuble non relié garde son motif', () => {
    const [os, immeuble] = lignesVersions({ batiments: [
      { cle: 'os', version: null, etat_version: 'inconnu', etat_structure: 'inconnu', motif: 'pas encore de tampon', historique: [] },
      { cle: 'immeuble', version: null, etat_version: 'inconnu', etat_structure: 'inconnu', motif: 'immeuble non relié', historique: [] },
    ] });
    assert.equal(os.vide, true);
    assert.equal(os.sansTampon, true);
    assert.equal(os.motif, null);
    assert.equal(immeuble.sansTampon, false, 'immeuble non relié : seulement le motif, pas « pas encore remis en ligne »');
    const illisible = ligneVersion({ cle: 'os', version: null, etat_version: 'inconnu', etat_structure: 'inconnu', motif: 'lecture impossible pour l\'instant', historique: [] });
    assert.deepEqual([illisible.sansTampon, illisible.motif], [false, 'lecture impossible pour l\'instant']);
    assert.equal(immeuble.libelle, 'Chevalier IA App');
    assert.equal(immeuble.motif, 'immeuble non relié');
    assert.equal(TEXTE_VERSION_VIDE, 'Version inconnue : ce bâtiment n\'a pas encore été remis en ligne avec le tampon.');
    assert.deepEqual(lignesVersions(null), []);
    assert.deepEqual(lignesVersions({ batiments: 'x' }), []);
  });

  test('V12 cas d\'erreur : message lisible et bouton « Réessayer » qui relit les versions', () => {
    const ecran = readFileSync(new URL('../js/modules/console/ecran.js', import.meta.url), 'utf8');
    assert.match(ecran, /dataset: \{ action: 'reessayer-versions' \}, onclick: charger \}, 'Réessayer'/);
    const donnees = readFileSync(new URL('../js/modules/console/donnees.js', import.meta.url), 'utf8');
    assert.match(donnees, /Les versions ne se lisent pas pour l\\'instant\./);
  });

  test('V14 l\'export du module ajoute les versions des bâtiments (une lecture en échec n\'empêche pas l\'export)', () => {
    const exp = readFileSync(new URL('../js/modules/console/export.js', import.meta.url), 'utf8');
    assert.match(exp, /lireVersions = D\.lireVersions/);
    assert.match(exp, /collections\.console_versions = /);
  });
});

describe('Console : versions des modules (28/11/2026)', () => {
  const reponse = {
    version_reference: '2.60.0',
    modules_reference: { devis: '0.1.0', devisbase: '0.2.0', achatsfactures: '1.0.0' },
    batiments: [
      { cle: 'os', modules: { devis: '0.1.0', devisbase: '0.1.9', achatsfactures: '1.0.0', ancien: '3.0.0' }, etats_modules: { devis: 'a_jour', devisbase: 'en_retard', achatsfactures: 'a_jour' } },
      { cle: 'immeuble', modules: null, etats_modules: { devis: 'inconnu', devisbase: 'inconnu', achatsfactures: 'inconnu' } },
    ],
  };

  test('MV6 tableau : une ligne par module du code (nom du registre), version du code, version et état par bâtiment (libellés du bloc « Versions »)', () => {
    const t = tableauVersionsModules(reponse);
    assert.deepEqual(t.colonnes, [{ cle: 'os', libelle: 'Chevalier IA OS' }, { cle: 'immeuble', libelle: 'Chevalier IA App' }]);
    assert.deepEqual(t.lignes.map((l) => [l.nom, l.version]), [['Devis', '0.1.0'], ['Devis 0.2.0', '0.2.0'], ['Factures', '1.0.0']]);
    assert.deepEqual(t.lignes[1].batiments.map((b) => [b.version, b.etat, b.texte]), [['0.1.9', 'en_retard', 'en retard'], [null, 'inconnu', 'inconnue']]);
    assert.deepEqual(t.lignes[0].batiments[0], { cle: 'os', version: '0.1.0', etat: 'a_jour', texte: 'à jour' });
    assert.equal(t.vide, false);
  });

  test('MV8 cas vide : aucun bâtiment n\'a encore de modules : « inconnue » partout et la phrase du prochain tampon', () => {
    const t = tableauVersionsModules({ ...reponse, batiments: reponse.batiments.map((b) => ({ ...b, modules: null })) });
    assert.equal(t.vide, true);
    assert.ok(t.lignes.every((l) => l.batiments.every((b) => b.etat === 'inconnu' && b.version === null)));
    assert.equal(TEXTE_MODULES_VIDE, 'Les versions des bâtiments apparaîtront au prochain tampon (moins d\'une heure après le déploiement).');
    assert.deepEqual(tableauVersionsModules(null), { colonnes: [], lignes: [], vide: true });
  });

  test('MV9 détail d\'une maison : versions des modules du relevé en « nom version » ; « — » sans relevé ou sans modules', () => {
    assert.equal(texteModulesReleve({ modules: { devis: '0.1.0', achatsfactures: '1.0.0', 'Mauvais-Id': '1.0.0' } }), 'Devis 0.1.0, Factures 1.0.0');
    assert.equal(texteModulesReleve(undefined), '—');
    assert.equal(texteModulesReleve({ version: '2.59.0', modules: null }), '—');
  });

  test('MV12 historique : une ligne où seuls des modules changent dit lesquels ; la première fois, « versions des modules notées »', () => {
    const le = '2026-11-28T09:00:00.000Z';
    const base = { version: '2.60.0', de_version: '2.60.0', structure_code: 1, de_structure: 1, le };
    assert.equal(texteHistorique({ ...base, changements_modules: [{ id: 'devis', de: '0.1.0', a: '0.1.1' }, { id: 'achatsfactures', de: '1.0.0', a: '1.1.0' }] }),
      'modules : Devis 0.1.0 → 0.1.1, Factures 1.0.0 → 1.1.0, le 28/11/2026 à 10:00');
    assert.equal(texteHistorique({ ...base, changements_modules: [{ id: 'devis', de: null, a: '0.1.0' }, { id: 'veille', de: null, a: '1.0.0' }] }), 'versions des modules notées, le 28/11/2026 à 10:00');
    assert.equal(texteHistorique({ ...base, changements_modules: [{ id: 'ancien', de: '1.0.0', a: null }] }), 'modules : ancien 1.0.0 → —, le 28/11/2026 à 10:00');
    // La version change aussi : la phrase de version reste ; sans changement de module : inchangé.
    assert.equal(texteHistorique({ ...base, de_version: '2.59.0', changements_modules: [{ id: 'devis', de: '0.1.0', a: '0.1.1' }] }), '2.60.0 (avant : 2.59.0), le 28/11/2026 à 10:00');
    assert.equal(texteHistorique({ ...base, structure_code: 2, changements_modules: [{ id: 'devis', de: '0.1.0', a: '0.1.1' }] }), 'structure 1 → 2, le 28/11/2026 à 10:00');
    assert.equal(texteHistorique({ ...base, changements_modules: [] }), '2.60.0 (avant : 2.60.0), le 28/11/2026 à 10:00');
  });

  test('MV10 l\'export ajoute versions_modules { module, version_code, <bâtiment> }, sans aucun nom de projet', () => {
    assert.deepEqual(lignesExportVersionsModules(reponse), [
      { module: 'Devis', version_code: '0.1.0', os: '0.1.0', immeuble: null },
      { module: 'Devis 0.2.0', version_code: '0.2.0', os: '0.1.9', immeuble: null },
      { module: 'Factures', version_code: '1.0.0', os: '1.0.0', immeuble: null },
    ]);
    assert.deepEqual(lignesExportVersionsModules(null), []);
    const exp = readFileSync(new URL('../js/modules/console/export.js', import.meta.url), 'utf8');
    assert.match(exp, /collections\.versions_modules = LC\.lignesExportVersionsModules\(reponseVersions\)/);
    assert.doesNotMatch(JSON.stringify(lignesExportVersionsModules(reponse)), /projet|chevalier-ia-|demo-/);
  });
});
