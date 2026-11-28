// Alerte « écriture refusée » de la base d'une maison, partie A (script de création ou de renommage, 29/11/2026).
// Un test par critère, le nom commence par son numéro (L1…L8). Aucun appel réseau, aucun gcloud : faux jeton et fausse API Monitoring.
// Dépôt public : valeurs inventées seulement (projet-piege-…, adresse en .test, identifiants piégés).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  ANCIEN_NOM_POLITIQUE, NOM_CONDITION, MOTIFS_REFUS, nomPolitique, filtreRefus, politiqueAttendue, comparerPolitique, canalAttendu,
} from '../scripts/maison/alerte-refus-modele.js';
import { principal, lireArguments, lireJetonGcloud, MESSAGE_ATTENTE } from '../scripts/maison/alerte-refus.js';

const racine = fileURLToPath(new URL('../', import.meta.url));

const PROJET = 'projet-piege-4821';
const ESPACE = 'atelier-dupont';
const ADRESSE = 'Piege.Alerte@exemple.test';
const CANAL = `projects/${PROJET}/notificationChannels/918273645546372819`;
const AUTRE_CANAL = `projects/${PROJET}/notificationChannels/111222333444555666`;
const POLITIQUE = `projects/${PROJET}/alertPolicies/827364554637281901`;
const JETON = 'jeton-essai-xyz';
const PIEGES = [PROJET, ADRESSE, ADRESSE.toLowerCase(), '918273645546372819', '827364554637281901', '111222333444555666', JETON];

const ARGS = ['--projet', PROJET, '--espace', ESPACE, '--courriel', ADRESSE];

/** Fausse API : état modifiable, journal des appels. */
function fausseApi({ api = 'ENABLED', canaux = [], politiques = [], statuts = {} } = {}) {
  const appels = [];
  const requete = async ({ methode, url, corps, jeton, projet }) => {
    appels.push({ methode, url, corps, jeton, projet });
    const cle = `${methode} ${url.includes('serviceusage') ? 'api' : url.includes('notificationChannels') ? 'canaux' : 'politiques'}`;
    if (statuts[cle]) return { statut: statuts[cle], json: { error: { message: `détail avec ${PROJET}` } } };
    if (url.includes('serviceusage')) return { statut: 200, json: { state: api } };
    if (methode === 'GET' && url.includes('notificationChannels')) return { statut: 200, json: { notificationChannels: canaux } };
    if (methode === 'GET' && url.includes('alertPolicies')) return { statut: 200, json: { alertPolicies: politiques } };
    if (methode === 'POST' && url.includes('notificationChannels')) return { statut: 200, json: { ...corps, name: CANAL } };
    if (methode === 'POST' && url.includes('alertPolicies')) return { statut: 200, json: { ...corps, name: POLITIQUE } };
    if (methode === 'PATCH') return { statut: 200, json: { ...corps, name: POLITIQUE } };
    return { statut: 500, json: null };
  };
  return { appels, requete };
}

async function lancer(args, api, autres = {}) {
  const sorties = [];
  const resultat = await principal(args, { lireJeton: () => JETON, requete: api.requete, lireFichier: () => { throw new Error('pas de fichier'); }, afficher: (t) => sorties.push(t), ...autres });
  return { resultat, sorties, ecritures: api.appels.filter((c) => c.methode !== 'GET') };
}

const canalBon = (extra = {}) => ({ name: CANAL, type: 'email', enabled: true, labels: { email_address: ADRESSE.toLowerCase() }, ...extra });
const politiqueBonne = (extra = {}) => ({ ...politiqueAttendue({ projet: PROJET, espace: ESPACE, canal: CANAL }), name: POLITIQUE, ...extra });

describe('L1 filtre et nom de la politique', () => {
  test('L1 filtreRefus rend exactement le filtre constaté ; chaque motif y est ; nomPolitique suit la décision 8', () => {
    const attendu = 'resource.type="cloudsql_database" AND logName="projects/projet-exemple/logs/cloudsql.googleapis.com%2Fpostgres.log" AND textPayload:"ERROR:" AND NOT textPayload:"user=postgres" AND (textPayload=~"violates check constraint .*_liste" OR textPayload:"est un reflet" OR textPayload:"Chemin inconnu" OR textPayload:"ne change pas" OR textPayload:"permission denied")';
    assert.equal(filtreRefus('projet-exemple'), attendu);
    assert.equal(MOTIFS_REFUS.length, 5);
    for (const m of MOTIFS_REFUS) assert.ok(filtreRefus('projet-exemple').includes(`"${m.texte}"`), m.texte);
    assert.equal(nomPolitique('atelier-dupont'), 'atelierdupont - base - écriture refusée');
    assert.equal(nomPolitique('Pas valide !'), null);
  });
});

describe('L2 motifs « maison » présents dans les migrations', () => {
  test('L2 chaque motif maison existe dans au moins un fichier outils/base/migrations/*.sql', () => {
    const dossier = `${racine}outils/base/migrations/`;
    const sql = readdirSync(dossier).filter((f) => f.endsWith('.sql')).map((f) => readFileSync(`${dossier}${f}`, 'utf8'));
    assert.ok(sql.length > 0);
    const maison = MOTIFS_REFUS.filter((m) => m.marque);
    assert.deepEqual(maison.map((m) => m.marque).sort(), ['Chemin inconnu', '_liste', 'est un reflet', 'ne change pas'].sort());
    for (const m of maison) assert.ok(sql.some((t) => t.includes(m.marque)), `motif absent des migrations : ${m.marque}`);
  });
});

describe('L3 politique attendue', () => {
  test('L3 active, limite 300 s, fermeture 1800 s, un canal, condition conditionMatchedLog, nom selon la décision 8', () => {
    const p = politiqueAttendue({ projet: 'projet-exemple', espace: 'atelier-dupont', canal: 'projects/projet-exemple/notificationChannels/1' });
    assert.equal(p.enabled, true);
    assert.equal(p.alertStrategy.notificationRateLimit.period, '300s');
    assert.equal(p.alertStrategy.autoClose, '1800s');
    assert.equal(p.combiner, 'OR');
    assert.deepEqual(p.notificationChannels, ['projects/projet-exemple/notificationChannels/1']);
    assert.equal(p.conditions.length, 1);
    assert.equal(p.conditions[0].displayName, NOM_CONDITION);
    assert.equal(p.conditions[0].conditionMatchedLog.filter, filtreRefus('projet-exemple'));
    assert.equal(p.displayName, 'atelierdupont - base - écriture refusée');
    assert.match(p.documentation.content, /Rien n'a été écrit/);
    assert.deepEqual(comparerPolitique(p, p), []);
    const c = canalAttendu({ adresse: 'a@exemple.test', espace: 'atelier-dupont' });
    assert.equal(c.type, 'email');
    assert.equal(c.labels.email_address, 'a@exemple.test');
    assert.ok(!c.displayName.includes('@'));
  });
  test('L3 comparerPolitique liste les différences sans aucune valeur', () => {
    const attendue = politiqueAttendue({ projet: PROJET, espace: ESPACE, canal: CANAL });
    const autre = { displayName: 'x', enabled: false, conditions: [{ conditionMatchedLog: { filter: 'autre' } }], notificationChannels: [AUTRE_CANAL], alertStrategy: { notificationRateLimit: { period: '60s' }, autoClose: '1800s' } };
    const d = comparerPolitique(autre, attendue);
    assert.deepEqual(d, ['nom différent', 'filtre différent', 'désactivée', 'canal absent', "limite d'envoi différente"]);
    for (const v of PIEGES) assert.ok(!d.join(' ').includes(v));
  });
});

describe('L4 essai à blanc', () => {
  test('L4 sans --oui : aucune écriture, sortie sans projet, adresse ni identifiant', async () => {
    const api = fausseApi({ canaux: [canalBon()], politiques: [politiqueBonne({ displayName: ANCIEN_NOM_POLITIQUE })] });
    const { resultat, sorties, ecritures } = await lancer(ARGS, api);
    assert.equal(resultat, 'essai');
    assert.equal(ecritures.length, 0);
    const texte = sorties.join('\n');
    assert.match(texte, /canal e-mail : déjà en place/);
    assert.match(texte, /politique : à renommer/);
    for (const v of PIEGES) assert.ok(!texte.includes(v), 'valeur affichée');
  });
  test('L4 essai à blanc, rien n\'existe : « à créer » deux fois, aucune écriture', async () => {
    const api = fausseApi();
    const { sorties, ecritures } = await lancer(ARGS, api);
    assert.equal(ecritures.length, 0);
    assert.match(sorties.join('\n'), /canal e-mail : à créer/);
    assert.match(sorties.join('\n'), /politique : à créer/);
  });
  test('L4 une erreur de Google ne fait jamais apparaître le corps de la réponse (qui peut contenir le projet)', async () => {
    const api = fausseApi({ statuts: { 'GET politiques': 403 } });
    await assert.rejects(lancer(ARGS, api), (e) => { assert.match(e.message, /403/); for (const v of PIEGES) assert.ok(!e.message.includes(v)); return true; });
  });
});

describe('L5 --oui, rien n\'existe', () => {
  test('L5 crée le canal puis la politique, dans cet ordre, avec x-goog-user-project', async () => {
    const api = fausseApi();
    const { resultat, sorties, ecritures } = await lancer([...ARGS, '--oui'], api);
    assert.equal(resultat, 'ecrit');
    assert.equal(ecritures.length, 2);
    assert.ok(ecritures[0].url.endsWith(`/projects/${PROJET}/notificationChannels`));
    assert.equal(ecritures[0].methode, 'POST');
    assert.equal(ecritures[0].corps.labels.email_address, ADRESSE);
    assert.ok(ecritures[1].url.endsWith(`/projects/${PROJET}/alertPolicies`));
    assert.equal(ecritures[1].methode, 'POST');
    assert.deepEqual(ecritures[1].corps.notificationChannels, [CANAL]);
    assert.equal(ecritures[1].corps.displayName, 'atelierdupont - base - écriture refusée');
    for (const c of api.appels) assert.equal(c.projet, PROJET, 'en-tête x-goog-user-project');
    assert.ok(sorties.includes(MESSAGE_ATTENTE));
    for (const v of PIEGES) assert.ok(!sorties.join('\n').includes(v));
  });
  test('L5 l\'en-tête x-goog-user-project est bien posé par la requête par défaut', () => {
    const source = readFileSync(`${racine}scripts/maison/alerte-refus.js`, 'utf8');
    assert.match(source, /'x-goog-user-project': projet/);
    assert.ok(!/gcloud['"], \[['"](beta|alpha)/.test(source), 'pas de gcloud beta/alpha');
  });
  test('L5 un canal e-mail actif à la même adresse (casse différente) est réutilisé', async () => {
    const api = fausseApi({ canaux: [canalBon({ labels: { email_address: ADRESSE.toUpperCase() } })] });
    const { ecritures } = await lancer([...ARGS, '--oui'], api);
    assert.equal(ecritures.length, 1);
    assert.ok(ecritures[0].url.endsWith('/alertPolicies'));
    assert.deepEqual(ecritures[0].corps.notificationChannels, [CANAL]);
  });
});

describe('L6 --oui, une politique existe', () => {
  test('L6 sous l\'ancien nom : un seul PATCH de renommage, aucune création', async () => {
    const api = fausseApi({ canaux: [canalBon()], politiques: [politiqueBonne({ displayName: ANCIEN_NOM_POLITIQUE })] });
    const { resultat, ecritures } = await lancer([...ARGS, '--oui'], api);
    assert.equal(resultat, 'ecrit');
    assert.equal(ecritures.length, 1);
    assert.equal(ecritures[0].methode, 'PATCH');
    assert.ok(ecritures[0].url.endsWith(`/${POLITIQUE}?updateMask=displayName`));
    assert.deepEqual(ecritures[0].corps, { displayName: 'atelierdupont - base - écriture refusée' });
  });
  test('L6 ancien et nouveau nom présents : refus, aucune écriture', async () => {
    const api = fausseApi({ canaux: [canalBon()], politiques: [politiqueBonne(), politiqueBonne({ displayName: ANCIEN_NOM_POLITIQUE, name: `${POLITIQUE}9` })] });
    await assert.rejects(lancer([...ARGS, '--oui'], api), /deux politiques/);
    assert.equal(api.appels.filter((c) => c.methode !== 'GET').length, 0);
  });
  test('L6 tout identique : aucune écriture', async () => {
    const api = fausseApi({ canaux: [canalBon()], politiques: [politiqueBonne()] });
    const { resultat, sorties, ecritures } = await lancer([...ARGS, '--oui'], api);
    assert.equal(resultat, 'rien');
    assert.equal(ecritures.length, 0);
    assert.match(sorties.join('\n'), /déjà en place, identique/);
  });
  test('L6 différente sans --mettre-a-jour : aucune écriture, différences listées', async () => {
    const api = fausseApi({ canaux: [canalBon()], politiques: [politiqueBonne({ enabled: false, alertStrategy: { notificationRateLimit: { period: '60s' }, autoClose: '1800s' } })] });
    const { resultat, sorties, ecritures } = await lancer([...ARGS, '--oui'], api);
    assert.equal(resultat, 'rien');
    assert.equal(ecritures.length, 0);
    assert.match(sorties.join('\n'), /différences : désactivée, limite d'envoi différente/);
  });
  test('L6 différente avec --mettre-a-jour : un seul PATCH complet', async () => {
    const api = fausseApi({ canaux: [canalBon()], politiques: [politiqueBonne({ enabled: false })] });
    const { resultat, ecritures } = await lancer([...ARGS, '--oui', '--mettre-a-jour'], api);
    assert.equal(resultat, 'ecrit');
    assert.equal(ecritures.length, 1);
    assert.equal(ecritures[0].methode, 'PATCH');
    assert.match(ecritures[0].url, /updateMask=enabled$/, 'seulement les champs qui diffèrent');
    assert.equal(ecritures[0].corps.enabled, true);
  });
  test('L6 --mettre-a-jour garde les canaux déjà branchés (jamais moins)', async () => {
    const api = fausseApi({ canaux: [canalBon()], politiques: [politiqueBonne({ enabled: false, notificationChannels: [AUTRE_CANAL, CANAL] })] });
    const { ecritures } = await lancer([...ARGS, '--oui', '--mettre-a-jour'], api);
    assert.equal(ecritures.length, 1);
    assert.deepEqual(ecritures[0].corps.notificationChannels, [AUTRE_CANAL, CANAL]);
  });
  test('L6 --mettre-a-jour, canal à ajouter : les canaux en place plus le nôtre, masque nom + canaux pour une alerte sous l\'ancien nom', async () => {
    const api = fausseApi({ politiques: [politiqueBonne({ displayName: ANCIEN_NOM_POLITIQUE, notificationChannels: [AUTRE_CANAL] })] });
    const { ecritures } = await lancer([...ARGS, '--oui', '--mettre-a-jour'], api);
    assert.equal(ecritures.length, 2);
    assert.equal(ecritures[0].methode, 'POST');
    assert.match(ecritures[1].url, /updateMask=displayName,notificationChannels$/);
    assert.deepEqual(ecritures[1].corps.notificationChannels, [AUTRE_CANAL, CANAL]);
  });
  test('L6 ancien nom avec accent décomposé : à renommer, un seul PATCH, aucune création', async () => {
    const decompose = ` ${ANCIEN_NOM_POLITIQUE.normalize('NFD')} `;
    assert.notEqual(decompose.trim(), ANCIEN_NOM_POLITIQUE);
    const api = fausseApi({ canaux: [canalBon()], politiques: [politiqueBonne({ displayName: decompose })] });
    const { sorties, ecritures } = await lancer([...ARGS, '--oui'], api);
    assert.match(sorties.join('\n'), /politique : à renommer/);
    assert.equal(ecritures.length, 1);
    assert.equal(ecritures[0].methode, 'PATCH');
    assert.match(ecritures[0].url, /updateMask=displayName$/);
  });
  test('L6 même filtre sous un autre nom : refus, aucune écriture (à blanc et avec --oui)', async () => {
    for (const args of [ARGS, [...ARGS, '--oui'], [...ARGS, '--oui', '--mettre-a-jour']]) {
      const api = fausseApi({ canaux: [canalBon()], politiques: [politiqueBonne({ displayName: 'Alerte renommée à la main', conditions: [{ displayName: 'x', conditionMatchedLog: { filter: `  ${filtreRefus(PROJET).replace(/ AND /g, '\n AND ')} ` } }] })] });
      await assert.rejects(lancer(args, api), /même filtre existe sous un autre nom/);
      assert.equal(api.appels.filter((c) => c.methode !== 'GET').length, 0);
    }
  });
  test('L6 deux fois le nouveau nom : refus, aucune écriture', async () => {
    const api = fausseApi({ canaux: [canalBon()], politiques: [politiqueBonne(), politiqueBonne({ name: `${POLITIQUE}9` })] });
    await assert.rejects(lancer([...ARGS, '--oui'], api), /deux politiques/);
    assert.equal(api.appels.filter((c) => c.methode !== 'GET').length, 0);
  });
  test('L6 canal à la bonne adresse mais désactivé : refus, aucune écriture', async () => {
    const api = fausseApi({ canaux: [canalBon({ enabled: false })] });
    await assert.rejects(lancer([...ARGS, '--oui'], api), /désactivé/);
    assert.equal(api.appels.filter((c) => c.methode !== 'GET').length, 0);
  });
  test('L6 canal absent et politique en place, sans --mettre-a-jour : canal non créé', async () => {
    const api = fausseApi({ politiques: [politiqueBonne({ notificationChannels: [AUTRE_CANAL] })] });
    const { sorties, ecritures } = await lancer([...ARGS, '--oui'], api);
    assert.equal(ecritures.length, 0);
    assert.match(sorties.join('\n'), /Canal e-mail non créé/);
  });
  test('L6 deux --oui de suite : une seule création de chaque', async () => {
    const etat = { canaux: [], politiques: [] };
    const appels = [];
    const requete = async (c) => {
      appels.push(c);
      if (c.url.includes('serviceusage')) return { statut: 200, json: { state: 'ENABLED' } };
      if (c.methode === 'GET') return { statut: 200, json: c.url.includes('notificationChannels') ? { notificationChannels: etat.canaux } : { alertPolicies: etat.politiques } };
      if (c.url.includes('notificationChannels')) { const x = { ...c.corps, name: CANAL }; etat.canaux.push(x); return { statut: 200, json: x }; }
      const x = { ...c.corps, name: POLITIQUE }; etat.politiques.push(x); return { statut: 200, json: x };
    };
    const premier = await principal([...ARGS, '--oui'], { lireJeton: () => JETON, requete, afficher: () => {} });
    const second = await principal([...ARGS, '--oui'], { lireJeton: () => JETON, requete, afficher: () => {} });
    assert.equal(premier, 'ecrit');
    assert.equal(second, 'rien');
    assert.equal(appels.filter((c) => c.methode === 'POST').length, 2);
    assert.equal(etat.canaux.length + etat.politiques.length, 2);
  });
  test('L6 Google ne rend pas le nom du canal créé : message clair, pas de politique créée', async () => {
    const api = fausseApi();
    const requete = async (c) => (c.methode === 'POST' && c.url.includes('notificationChannels') ? { statut: 200, json: {} } : api.requete(c));
    await assert.rejects(principal([...ARGS, '--oui'], { lireJeton: () => JETON, requete, afficher: () => {} }), /n'a pas rendu le nom du canal/);
    assert.equal(api.appels.filter((c) => c.url.includes('alertPolicies') && c.methode === 'POST').length, 0);
  });
  test('L6 jamais de DELETE dans le script', () => {
    const source = readFileSync(`${racine}scripts/maison/alerte-refus.js`, 'utf8');
    assert.ok(!/['"]DELETE['"]/.test(source));
  });
});

describe('L7 prérequis et arguments', () => {
  test('L7 API Monitoring inactive : message clair, aucune écriture, rien d\'autre n\'est lu', async () => {
    const api = fausseApi({ api: 'DISABLED' });
    await assert.rejects(lancer([...ARGS, '--oui'], api), /API Monitoring n'est pas active/);
    assert.equal(api.appels.length, 1);
    assert.equal(api.appels.filter((c) => c.methode !== 'GET').length, 0);
  });
  test('L7 --projet hors MOTIF_PROJET ou --espace invalide : refus avant tout appel', async () => {
    for (const args of [
      ['--projet', 'X', '--espace', ESPACE, '--courriel', ADRESSE],
      ['--projet', PROJET, '--espace', 'Pas valide !', '--courriel', ADRESSE],
      ['--projet', PROJET, '--espace', ESPACE],
      ['--projet', PROJET, '--espace', ESPACE, '--courriel', 'pas-une-adresse'],
      [...ARGS, '--mettre-a-jour'],
      [...ARGS, '--inconnu'],
    ]) {
      const api = fausseApi();
      let jeton = false;
      await assert.rejects(principal(args, { lireJeton: () => { jeton = true; return JETON; }, requete: api.requete, afficher: () => {} }), Error, args.join(' '));
      assert.equal(api.appels.length, 0);
      assert.equal(jeton, false);
    }
    assert.throws(() => lireArguments(['--projet', 'X', '--espace', ESPACE, '--courriel', ADRESSE]), /--projet/);
  });
  test('L7 l\'adresse peut venir d\'un fichier privé (première ligne non vide)', async () => {
    const api = fausseApi();
    const { sorties } = await lancer(['--projet', PROJET, '--espace', ESPACE, '--courriel-fichier', '/chemin/prive'], api, { lireFichier: () => `\n  ${ADRESSE}  \n` });
    assert.match(sorties.join('\n'), /à créer/);
  });
});

describe('L8 jeton injectable', () => {
  test('L8 gcloud en échec : « jeton illisible (gcloud) », sans recopier le texte de gcloud', () => {
    let options = null;
    assert.throws(() => lireJetonGcloud({ executer: (cmd, args, o) => { options = o; throw new Error('texte de gcloud avec compte@exemple.test'); } }), (e) => {
      assert.match(e.message, /jeton illisible \(gcloud\)/);
      assert.ok(!e.message.includes('compte@exemple.test'));
      return true;
    });
    assert.deepEqual(options.stdio, ['ignore', 'pipe', 'ignore']);
    assert.equal(lireJetonGcloud({ executer: () => '  jeton-lu \n' }), 'jeton-lu');
  });
  test('L8 le jeton injecté est le seul utilisé (aucun gcloud dans les tests)', async () => {
    const api = fausseApi();
    let lu = 0;
    await principal([...ARGS, '--oui'], { lireJeton: () => { lu += 1; return 'autre-jeton'; }, requete: api.requete, afficher: () => {} });
    assert.equal(lu, 1);
    assert.ok(api.appels.length > 0);
    for (const c of api.appels) assert.equal(c.jeton, 'autre-jeton');
  });
});
