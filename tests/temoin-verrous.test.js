// gabarit:propre (les verrous du module d'exemple : jamais recopié par le générateur)
// C2.3 : les trois verrous du module témoin (drapeau `gabarit`). Il ne s'allume dans aucun espace, sauf en mode d'essai, que SEUL js/main.js ouvre et seulement sur les émulateurs.
// V1 le drapeau (js/os/registre.js) ; V2 verifierActivation refuse tout module `gabarit` sans l'option du mode d'essai ; V3 une seule écriture de cette option, dans js/main.js.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as R from '../js/os/registre.js';
import { modulesDeLaMaison } from '../js/os/maison-modules.js';

const RACINE = fileURLToPath(new URL('..', import.meta.url));
const lire = (f) => readFileSync(join(RACINE, f), 'utf8');
/** Tous les fichiers de code d'un dossier (chemins depuis la racine), copies générées comprises ; jamais les dépendances installées. */
function fichiers(dossier) {
  const depart = join(RACINE, dossier);
  if (!existsSync(depart)) return [];
  const vus = [];
  const parcourir = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
      const chemin = join(d, e.name);
      if (e.isDirectory()) parcourir(chemin);
      else if (/\.(js|mjs|cjs|json|html)$/.test(e.name)) vus.push(relative(RACINE, chemin));
    }
  };
  parcourir(depart);
  return vus;
}
/** Le code sans ses commentaires (blocs, lignes entières, fins de ligne) : un commentaire n'ouvre rien. Une adresse « https://… » dans un texte n'est pas touchée. */
const sansCommentaires = (texte) => texte.replace(/\/\*[\s\S]*?\*\//g, (bloc) => bloc.replace(/[^\n]/g, '')).split('\n').map((l) => (/^\s*(\/\/|\*)/.test(l) ? '' : l.replace(/\s\/\/\s.*$/, ''))).join('\n');
/** L'option écrite « à vrai » dans un objet : `essai: true`, `'essai': true`, `"essai":true`. */
const ESSAI_VRAI = /\bessai\b['"]?\s*:\s*true\b/g;
/** Toute autre façon de la rendre vraie : `essai = true` (valeur par défaut ou affectation), `.essai = true`. */
const ESSAI_POSE = /\bessai\b\s*=\s*true\b/g;
const occurrences = (liste, motif = ESSAI_VRAI) => liste.flatMap((f) => sansCommentaires(lire(f)).split('\n').flatMap((ligne, i) => (ligne.match(motif) ?? []).map(() => ({ fichier: f, ligne: i + 1, texte: ligne.trim() }))));

/** Tous les appels `nom(…)` d'un texte : la liste de leurs arguments (découpés au premier niveau), hors la déclaration `function nom(`. */
function appelsDe(texte, nom) {
  const code = sansCommentaires(texte);
  const vus = [];
  for (const m of code.matchAll(new RegExp(`(function\\s+)?\\b${nom}\\(`, 'g'))) {
    if (m[1]) continue;
    const args = [];
    let courant = '';
    let niveau = 0;
    let i = m.index + m[0].length;
    for (; i < code.length; i += 1) {
      const c = code[i];
      if ('([{'.includes(c)) niveau += 1;
      if (')]}'.includes(c)) { if (niveau === 0) break; niveau -= 1; }
      if (c === ',' && niveau === 0) { args.push(courant.trim()); courant = ''; } else courant += c;
    }
    if (courant.trim()) args.push(courant.trim());
    vus.push(args);
  }
  return vus;
}

const temoin = R.moduleDeclare('temoin');
const MODULES_TOUS = R.MODULES_DECLARES.map((m) => ({ id: m.id, prefixe: m.prefixe, seulJerome: m.seulJerome === true, surReglage: m.surReglage === true }));
const ids = (choix) => choix.modules.map((m) => m.id);

/** Ce qu'un module `gabarit` doit toujours porter (V1) : la liste des fautes d'une liste de déclarations. */
function fautesGabarit(modules) {
  return modules.filter((m) => m.gabarit !== undefined).flatMap((m) => [
    m.gabarit === true ? null : `${m.id} : gabarit vaut true ou n'est pas écrit`,
    m.seulJerome === true ? null : `${m.id} : un module gabarit porte seulJerome: true`,
    m.surReglage === true ? null : `${m.id} : un module gabarit porte surReglage: true`,
    (m.outilsMcp ?? []).length === 0 ? null : `${m.id} : un module gabarit ne déclare aucun outil MCP`,
  ].filter(Boolean));
}

describe('C2.3 V1 : le drapeau `gabarit`', () => {
  test('C2.3 le témoin est déclaré gabarit, réservé (seulJerome) et sur réglage (surReglage), sans collection ni outil MCP', () => {
    assert.ok(temoin);
    assert.equal(temoin.gabarit, true);
    assert.equal(temoin.seulJerome, true);
    assert.equal(temoin.surReglage, true);
    assert.deepEqual([...temoin.collections], []);
    assert.deepEqual([...temoin.outilsMcp], []);
    assert.deepEqual([...temoin.dependances], []);
    assert.match(lire('js/os/registre.js'), /\* {2}- gabarit\b|gabarit\s+:/, 'le champ `gabarit` est décrit dans le commentaire des champs');
  });
  test('C2.3 un module `gabarit` sans `seulJerome` + `surReglage` est refusé ; le registre n’en contient aucun', () => {
    assert.deepEqual(fautesGabarit(R.MODULES_DECLARES), []);
    assert.equal(fautesGabarit([{ id: 'x', gabarit: true, seulJerome: true, surReglage: true, outilsMcp: [] }]).length, 0);
    assert.equal(fautesGabarit([{ id: 'x', gabarit: true, surReglage: true }]).length, 1);
    assert.equal(fautesGabarit([{ id: 'x', gabarit: true, seulJerome: true }]).length, 1);
    assert.equal(fautesGabarit([{ id: 'x', gabarit: true }]).length, 2);
    assert.equal(fautesGabarit([{ id: 'x', gabarit: 'oui', seulJerome: true, surReglage: true }]).length, 1);
    assert.equal(fautesGabarit([{ id: 'x', gabarit: true, seulJerome: true, surReglage: true, outilsMcp: ['lire_x'] }]).length, 1);
  });
  test('C2.3 le témoin n’est dans aucun groupe du menu, ni dans IDS_MODULES, ni dans la liste des modules des clients', async () => {
    assert.equal(R.IDS_MODULES.includes('temoin'), false);
    assert.equal(R.groupeDuModule('temoin'), null);
    const groupes = JSON.stringify(R.GROUPES_MENU);
    assert.doesNotMatch(groupes, /temoin/);
    for (const liste of [R.ORDRE_COLONNE, Object.keys(R.INTERRUPTEURS), Object.values(R.INTERRUPTEURS).flat(), Object.keys(R.CREATIONS_DU_MENU), R.COMPTEURS_SUIVIS]) assert.doesNotMatch(JSON.stringify(liste), /temoin/);
    assert.deepEqual(R.modulesDeNom('temoin').filter((id) => id !== 'temoin'), []);
    const texte = lire('js/os/modules.js');
    assert.match(texte, /export const MODULES_CLIENT = MODULES_DECLARES\.filter\(\(d\) => !d\.seulJerome\)/); // la plateforme des clients ne connaît que cette liste : le témoin (seulJerome) n'y est pas
  });
  test('C2.3 ni dans « Modules actifs », ni dans les listes d’interrupteurs : chez un client, dans une maison, catalogue entier compris, même allumé de force', () => {
    const tous = R.MODULES_DECLARES.map((m) => m.id);
    for (const actifs of [[], ['temoin'], tous]) {
      for (const lignes of [R.interrupteursDuClient(actifs), R.interrupteursDeLaMaison(actifs), R.interrupteursDeLaMaison(actifs, { catalogue: true })]) {
        assert.doesNotMatch(JSON.stringify(lignes), /temoin|Fiches témoin/);
      }
    }
    // Les autres lignes ne bougent pas : le catalogue garde un interrupteur par bloc du menu, sans la Console.
    assert.ok(R.interrupteursDeLaMaison([], { catalogue: true }).some((l) => l.id === 'visites'));
    assert.ok(R.interrupteursDuClient([]).some((l) => l.id === 'crm'));
  });
});

describe('C2.3 V2 : verifierActivation refuse tout module `gabarit` hors mode d’essai', () => {
  test('C2.3 sans le mode d’essai : refusé sans `maison`, refusé avec `maison`', () => {
    for (const options of [undefined, {}, { maison: false }, { maison: true }, { maison: true, essai: false }]) {
      const v = R.verifierActivation(['temoin'], options);
      assert.equal(v.ok, false, JSON.stringify(options));
      assert.deepEqual(v.actifs, []);
      assert.match(v.erreurs.join(' '), /module d'exemple/);
    }
  });
  test('C2.3 seule la valeur exacte `true` ouvre : "true", 1, "oui", un objet ne suffisent pas', () => {
    for (const essai of ['true', 1, 'oui', {}, [], null]) assert.deepEqual(R.verifierActivation(['temoin'], { maison: true, essai }).actifs, [], String(essai));
  });
  test('C2.3 avec le mode d’essai (et `maison`) : accepté ; le mode d’essai sans `maison` reste refusé (module réservé)', () => {
    const v = R.verifierActivation(['temoin'], { maison: true, essai: true });
    assert.deepEqual(v, { ok: true, actifs: ['temoin'], erreurs: [] });
    assert.deepEqual(R.verifierActivation(['temoin'], { essai: true }).actifs, []);
  });
  test('C2.3 les autres modules ne changent pas : mêmes réponses avec ou sans la nouvelle option', () => {
    const tous = R.MODULES_DECLARES.filter((m) => !m.gabarit).map((m) => m.id);
    for (const demandes of [tous, ['affaires'], ['projets'], ['visites', 'devis'], ['console'], ['inconnu'], []]) {
      for (const maison of [false, true]) {
        const avant = R.verifierActivation(demandes, { maison });
        assert.deepEqual(R.verifierActivation(demandes, { maison, essai: false }), avant);
        assert.deepEqual(R.verifierActivation(demandes, { maison, essai: true }), avant, 'le mode d’essai n’ouvre rien d’autre que les modules gabarit');
      }
    }
    // Un refus du témoin ne retire rien aux autres modules demandés.
    assert.deepEqual(R.verifierActivation(['affaires', 'temoin'], { maison: true }).actifs, ['affaires']);
  });
  test('C2.3 la fiche d’un client de la plateforme qui nomme le témoin ne l’allume pas', () => {
    const lu = R.modulesActifsDuClient({ modules: { temoin: true, affaires: true } });
    assert.deepEqual(lu.actifs, ['affaires']);
    assert.match(lu.erreurs.join(' '), /Module inconnu : « temoin »/); // un client ne peut même pas le nommer (comme la Console)
    assert.ok(!R.moduleAccessible('temoin', lu.actifs));
  });
  test('C2.3 dans une maison : jamais sans réglage (même titulaire, même en mode d’essai) ; nommé par le réglage, seulement en mode d’essai', () => {
    for (const titulaire of [false, true]) {
      for (const essai of [false, true]) assert.equal(ids(modulesDeLaMaison(MODULES_TOUS, { titulaire, essai })).includes('temoin'), false);
      const sans = modulesDeLaMaison(MODULES_TOUS, { titulaire, brut: ['temoin', 'echeances'] });
      assert.deepEqual(ids(sans).filter((id) => id !== 'console'), ['echeances']);
      assert.match(sans.avertissements.join(' '), /module d'exemple/);
      assert.equal(sans.accueil, 'echeances/liste');
      const avec = modulesDeLaMaison(MODULES_TOUS, { titulaire, brut: ['temoin', 'echeances'], essai: true });
      assert.deepEqual(ids(avec).filter((id) => id !== 'console').sort(), ['echeances', 'temoin']);
      assert.deepEqual(avec.avertissements, []);
    }
  });
});

describe('C2.3 V3 : une seule porte ouvre le mode d’essai', () => {
  const CHAINE = ['js/main.js', 'js/os/maison-modules.js', 'js/os/registre.js'];
  test('C2.3 `essai: true` est écrit exactement 1 fois dans le code de js/ : dans js/main.js, sous la condition MODE_EMULATEURS', () => {
    const vues = occurrences(fichiers('js'));
    assert.equal(vues.length, 1, JSON.stringify(vues));
    assert.equal(vues[0].fichier, 'js/main.js');
    assert.equal(vues[0].texte, 'const OPTION_ESSAI = MODE_EMULATEURS && CROCHETS_TEST.sansEssaiGabarit !== true ? { essai: true } : {};');
    // Dans les trois fichiers par où l'option voyage, elle n'est rendue vraie d'aucune autre façon (valeur par défaut, affectation).
    assert.deepEqual(occurrences(CHAINE, ESSAI_POSE), []);
    // Le verrou voit les autres façons de l'écrire, et ne compte pas un commentaire.
    for (const forme of ['{ essai: true }', "{ 'essai': true }", '{ "essai":true }']) assert.equal((forme.match(ESSAI_VRAI) ?? []).length, 1, forme);
    for (const forme of ['essai = true', 'o.essai=true', '{ essai = true } = {}']) assert.equal((forme.match(ESSAI_POSE) ?? []).length, 1, forme);
    assert.equal(sansCommentaires('a(); // { essai: true }\n/* { essai: true } */\n * `{ essai: true }`\nb("https://exemple.test");').match(ESSAI_VRAI), null);
    assert.match(sansCommentaires('b("https://exemple.test"); c({ essai: true });'), /exemple\.test.*essai: true/);
  });
  test('C2.3 l’option ne voyage que par deux appels : js/main.js → modulesDeLaMaison → verifierActivation', () => {
    const maison = lire('js/os/maison-modules.js');
    assert.match(maison, /export function modulesDeLaMaison\(tous, \{ titulaire = false, brut, masques = \[\], essai = false \} = \{\}\)/);
    assert.match(lire('js/os/registre.js'), /export function verifierActivation\(demandes, \{ maison = false, essai = false \} = \{\}\)/);
    assert.match(lire('js/os/registre.js'), /if \(m\.gabarit && essai !== true\) \{/);
    // Tous les appels de l'écran, un par un : les options sont écrites en clair à l'appel (jamais une variable), et seuls ces deux-là portent l'option.
    const vus = [];
    for (const f of fichiers('js')) {
      for (const nom of ['verifierActivation', 'modulesDeLaMaison']) for (const args of appelsDe(lire(f), nom)) vus.push(`${f} ${nom}(…, ${args[1] ?? ''})`);
    }
    assert.deepEqual(vus.sort(), [
      'js/main.js modulesDeLaMaison(…, { titulaire: peutVoirConsole(compte), brut: modulesEcranBrut(), masques: caches.masques, ...OPTION_ESSAI })',
      'js/os/maison-modules.js verifierActivation(…, { maison: true })', // devisSurSql : jamais le mode d'essai
      'js/os/maison-modules.js verifierActivation(…, { maison: true, essai })',
      'js/os/registre.js verifierActivation(…, )', // modulesActifsDuClient (plateforme des clients) : aucune option
    ]);
  });
  test('C2.3 rien dans le serveur (functions/, functions-plateforme/), les scripts ni les outils ne passe l’option : chaque appel, un par un', () => {
    const ailleurs = [...fichiers('functions'), ...fichiers('functions-plateforme'), ...fichiers('scripts'), ...fichiers('outils')].filter((f) => f.endsWith('js'));
    assert.ok(ailleurs.filter((f) => f.startsWith('functions/src/')).length > 50 && ailleurs.some((f) => f.startsWith('functions-plateforme/src/')), 'les dossiers du serveur sont bien lus');
    const COPIES = /^(functions\/partage|functions-plateforme\/serveur\/partage)\/(registre|maison-modules)\.js$/; // copies générées des deux fichiers de l'écran, déjà contrôlés ci-dessus
    const vus = [];
    for (const f of ailleurs) {
      const texte = lire(f);
      assert.doesNotMatch(texte, /OPTION_ESSAI|sansEssaiGabarit/, f);
      if (COPIES.test(f)) continue;
      for (const nom of ['verifierActivation', 'modulesDeLaMaison']) {
        for (const args of appelsDe(texte, nom)) {
          assert.ok(args.length <= 2 && [undefined, '{ maison: true }'].includes(args[1]), `${f} : ${nom}(…, ${args[1]}) : les options doivent être absentes ou exactement { maison: true }`);
          vus.push(f.replace(/^functions-plateforme\/serveur\//, 'functions/'));
        }
      }
    }
    // Les appelants connus du serveur et des scripts (la copie du serveur pour la plateforme, si elle est générée, compte comme le serveur).
    assert.deepEqual([...new Set(vus)].sort(), ['functions/src/console/conformite.js', 'functions/src/mcp/outils-maison.js', 'scripts/modules-jerome-seul.js', 'scripts/plateforme/commun.js']);
    for (const [copie, source] of [['functions/partage/registre.js', 'js/os/registre.js'], ['functions/partage/maison-modules.js', 'js/os/maison-modules.js']]) {
      if (existsSync(join(RACINE, copie))) assert.deepEqual(occurrences([copie]).concat(occurrences([copie], ESSAI_POSE)), [], copie);
      assert.deepEqual(occurrences([source]).concat(occurrences([source], ESSAI_POSE)), [], source);
    }
    for (const f of readdirSync(join(RACINE, '.github/workflows'))) assert.doesNotMatch(lire(`.github/workflows/${f}`), /OPTION_ESSAI|sansEssaiGabarit|gabarit\s*[:=]/, f);
  });
  test('C2.3 aucune porte dérobée : ni réglage d’espace, ni adresse d’un vrai site, ni stockage du navigateur', () => {
    const main = lire('js/main.js');
    assert.match(main, /import \{ CROCHETS_TEST, MODE_EMULATEURS \} from '\.\/os\/firebase\.js';/);
    assert.equal([...sansCommentaires(main).matchAll(/OPTION_ESSAI/g)].length, 2, 'une définition, un usage');
    // Le mode émulateurs : la page est servie par l'ordinateur lui-même ET l'adresse le demande ; les crochets de test sont vides en dehors.
    const firebase = lire('js/os/firebase.js');
    assert.match(firebase, /export const MODE_EMULATEURS =\s*\['localhost', '127\.0\.0\.1'\]\.includes\(location\.hostname\) &&\s*new URLSearchParams\(location\.search\)\.get\('emulateurs'\) === '1';/);
    assert.match(firebase, /const EMU = \(MODE_EMULATEURS && window\.__emulateurs\) \|\| \{\};/);
    assert.match(firebase, /export const CROCHETS_TEST = EMU;/);
    // Le crochet de test ne sait que FERMER le mode d'essai (parcours « sans le mode d'essai »), et un seul fichier le lit.
    assert.equal(fichiers('js').filter((f) => lire(f).includes('sansEssaiGabarit')).join(), 'js/main.js');
    // Les deux fichiers copiés tels quels au serveur ne lisent ni la page, ni l'adresse, ni un stockage : le mode leur arrive en paramètre.
    for (const f of ['js/os/registre.js', 'js/os/maison-modules.js']) {
      assert.doesNotMatch(sansCommentaires(lire(f)), /\bwindow\b|\blocation\b|localStorage|sessionStorage|document\.|firebase\.js|__emulateurs/, f);
    }
    assert.match(lire('scripts/preparer-fonctions.js'), /registre\.js/);
  });
});
