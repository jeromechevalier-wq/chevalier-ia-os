// A61 (29/11/2026) : e-mail à Jérôme quand un bâtiment relevé par la Console devient injoignable, puis quand il redevient joignable ; rien tant que rien ne change.
// Un test par critère, le nom commence par « A61 ». Aucun appel réseau ni émulateur : la base du CRM est un faux Firestore en mémoire (transactions simplifiées),
// l'API Monitoring est fausse. Dépôt public : valeurs inventées seulement (projet-piege-…, adresse en .test, « Espace essai A »).
import './_fiche-essai.js';
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { releverBatiments, ligneDeJournalReleve, ecrireReleve } from '../functions/src/console/releve.js';
import { ligneAlerteReleve, MESSAGES_ALERTE_RELEVE, sorteDe } from '../functions/src/console/alerte-releve.js';
import { principal, filtreAlerte, ALERTES, politiqueAttendue, lireArguments, TOUTES_LES_ALERTES, ALERTE_ABSENCE, metriqueAttendue, filtreMetrique, filtreAbsence, TYPE_METRIQUE, masquerAdresse } from '../scripts/console-alerte-injoignable.js';
import { MESSAGE_RELEVE_TERMINE } from '../functions/src/console/alerte-releve.js';

const racine = fileURLToPath(new URL('../', import.meta.url));
const lire = (chemin) => readFileSync(`${racine}${chemin}`, 'utf8');

/** Faux Firestore en mémoire : documents par chemin, transaction qui applique tout de suite (un seul appelant ici). */
function fausseBase() {
  const docs = new Map();
  let n = 0;
  const ref = (chemin) => ({
    chemin,
    get: async () => ({ exists: docs.has(chemin), data: () => ({ ...docs.get(chemin) }) }),
    collection: (nom) => coll(`${chemin}/${nom}`),
  });
  const coll = (chemin) => ({ doc: (id) => ref(`${chemin}/${id ?? `auto${(n += 1)}`}`) });
  return {
    docs,
    collection: (nom) => coll(nom),
    runTransaction: async (f) => f({
      get: (r) => r.get(),
      set: (r, d, o) => { docs.set(r.chemin, o?.merge ? { ...(docs.get(r.chemin) ?? {}), ...d } : { ...d }); },
      update: (r, d) => { docs.set(r.chemin, { ...docs.get(r.chemin), ...d }); },
    }),
  };
}

/** Un bâtiment dont la fiche de version se lit, ou pas (`etat.joignable`). */
const batiment = (etat, version = '2.60.0') => ({
  collection: () => ({ doc: () => ({ get: async () => { if (!etat.joignable) throw new Error('PERMISSION_DENIED projet-piege-4821'); return { exists: true, data: () => ({ version, structure_code: 1 }) }; } }) }),
});

const MAISON_A = { cle: 'maison-a', nom: 'Espace essai A', genre: 'maison', etat: 'en_service', projets: [], lecture_projet: 'projet-piege-4821' };

/** Un monde : CRM tamponné, immeuble et maison A réglables ; `relever` lance un relevé et garde alertes et journal. */
function monde({ alerter } = {}) {
  const os = fausseBase();
  os.docs.set('reglages_maison/version', { version: '2.60.0', structure_code: 1 });
  os.docs.set('reglages_maison/registre_console', { batiments: [MAISON_A] });
  const immeuble = { joignable: true };
  const maison = { joignable: true };
  const alertes = [];
  const journal = [];
  let t = 1;
  const relever = async () => {
    t += 1;
    return releverBatiments({
      dbOs: () => os, dbApp: async () => batiment(immeuble), ouvrirBase: () => batiment(maison), horodatage: () => t, delaiMs: 200,
      journal: (e) => journal.push(ligneDeJournalReleve(e)),
      alerter: alerter ?? (async (a) => { alertes.push(a); }),
    });
  };
  const releve = (cle) => os.docs.get(`reglages_maison/registre_console/releves/${cle}`);
  return { os, immeuble, maison, alertes, journal, relever, releve };
}

describe('A61 alerte au changement d\'état seulement', () => {
  test('A61 1 joignable puis injoignable : UNE alerte « injoignable » (sorte seulement), état gardé dans le relevé', async () => {
    const m = monde();
    await m.relever();
    assert.deepEqual(m.alertes, [], 'tout est joignable : aucune alerte');
    m.immeuble.joignable = false;
    const r = await m.relever();
    assert.equal(r.resultats.immeuble, 'injoignable');
    assert.deepEqual(m.alertes, [{ transition: 'injoignable', sorte: 'immeuble' }]);
    assert.equal(m.releve('immeuble').alerte_injoignable, true);
    assert.equal(m.releve('immeuble').motif, 'injoignable');
    assert.equal(m.releve('os').alerte_injoignable, undefined, 'les autres bâtiments ne bougent pas');
  });

  test('A61 2 injoignable deux heures de suite (et une troisième) : pas de second e-mail', async () => {
    const m = monde();
    await m.relever();
    m.immeuble.joignable = false;
    await m.relever();
    await m.relever();
    await m.relever();
    assert.equal(m.alertes.length, 1);
    assert.equal(m.releve('immeuble').alerte_injoignable, true);
  });

  test('A61 3 retour : UNE alerte « joignable », état remis à faux ; l\'heure suivante, plus rien', async () => {
    const m = monde();
    await m.relever();
    m.immeuble.joignable = false;
    await m.relever();
    await m.relever();
    m.immeuble.joignable = true;
    const r = await m.relever();
    assert.equal(r.resultats.immeuble, 'vu');
    assert.deepEqual(m.alertes, [{ transition: 'injoignable', sorte: 'immeuble' }, { transition: 'joignable', sorte: 'immeuble' }]);
    assert.equal(m.releve('immeuble').alerte_injoignable, false);
    assert.equal(m.releve('immeuble').motif, null);
    await m.relever();
    assert.equal(m.alertes.length, 2, 'toujours joignable : rien de plus');
    // Un deuxième aller-retour donne de nouveau un e-mail chaque fois.
    m.immeuble.joignable = false; await m.relever();
    m.immeuble.joignable = true; await m.relever();
    assert.deepEqual(m.alertes.map((a) => a.transition), ['injoignable', 'joignable', 'injoignable', 'joignable']);
  });

  test('A61 4 échec d\'envoi : une ligne « alerte_echec » sans nom, le relevé continue (tous les bâtiments écrits, statut ok)', async () => {
    const m = monde({ alerter: async () => { throw new Error('panne envoi maison-a projet-piege-4821'); } });
    await m.relever();
    m.immeuble.joignable = false; m.maison.joignable = false;
    const r = await m.relever();
    assert.equal(r.statut, 'ok');
    assert.deepEqual(r.resultats, { os: 'vu', immeuble: 'injoignable', 'maison-a': 'injoignable' });
    assert.equal(m.releve('maison-a').motif, 'injoignable', 'le bâtiment après l\'échec est quand même écrit');
    const echecs = m.journal.map((l) => JSON.parse(l)).filter((l) => l.message === 'console releve alerte_echec');
    assert.deepEqual(echecs, [{ severity: 'WARNING', message: 'console releve alerte_echec' }, { severity: 'WARNING', message: 'console releve alerte_echec' }]);
    assert.ok(!m.journal.some((l) => /maison-a|projet-piege|panne|Espace/.test(l)));
    assert.match(m.journal.at(-2), /console releve ok/);
    assert.match(m.journal.at(-1), /console releve termine/, 'A68 : « relevé terminé » en dernier');
    // Pas de nouvel essai à l'heure suivante (l'état est gardé) : l'e-mail perdu n'est pas renvoyé chaque heure.
    await m.relever();
    assert.equal(m.journal.filter((l) => /alerte_echec/.test(l)).length, 2);
  });

  test('A61 4 un envoi qui ne répond pas est abandonné après le délai : le relevé se termine quand même', async () => {
    const m = monde({ alerter: () => new Promise(() => {}) });
    await m.relever();
    m.immeuble.joignable = false;
    const debut = Date.now();
    const r = await m.relever();
    assert.ok(Date.now() - debut < 3000);
    assert.equal(r.statut, 'ok');
    assert.ok(m.journal.some((l) => /alerte_echec/.test(l)));
  });

  test('A61 5 bâtiment jamais joint (premier relevé injoignable, droit pas encore donné) : aucune alerte ; un retour sans alerte « injoignable » partie : aucune alerte', async () => {
    const m = monde();
    m.maison.joignable = false;
    await m.relever();
    await m.relever();
    assert.deepEqual(m.alertes, []);
    // Relevé déjà « injoignable » avant ce changement (aucun état d'alerte) : son retour n'envoie rien.
    m.os.docs.set('reglages_maison/registre_console/releves/immeuble', { version: '2.60.0', structure_code: 1, motif: 'injoignable', dernier_contact_ok: 1 });
    m.maison.joignable = true;
    await m.relever();
    assert.deepEqual(m.alertes, []);
    // ecrireReleve garde son ancienne forme (une chaîne).
    assert.equal(await ecrireReleve({ dbOs: m.os, cle: 'os', lecture: { ok: false }, horodatage: () => 9 }), 'injoignable');
  });

  test('A61 6 une maison : sorte « maison », jamais sa clé ; un retour sans tampon compte comme joignable', async () => {
    const m = monde();
    await m.relever();
    m.maison.joignable = false;
    await m.relever();
    assert.deepEqual(m.alertes, [{ transition: 'injoignable', sorte: 'maison' }]);
    // Retour d'une maison sans tampon (fiche absente) : contact réussi = retour.
    const sansTampon = { collection: () => ({ doc: () => ({ get: async () => ({ exists: false }) }) }) };
    await releverBatiments({ dbOs: () => m.os, dbApp: async () => batiment({ joignable: true }), ouvrirBase: () => sansTampon, horodatage: () => 99, delaiMs: 200, alerter: async (a) => { m.alertes.push(a); } });
    assert.deepEqual(m.alertes.at(-1), { transition: 'joignable', sorte: 'maison' });
    assert.equal(m.releve('maison-a').alerte_injoignable, false);
    assert.deepEqual([sorteDe('os'), sorteDe('immeuble'), sorteDe('maison-a'), sorteDe('nimporte')], ['os', 'immeuble', 'maison', 'maison']);
  });
});

describe('A61 ligne d\'alerte, branchement et alerte de Monitoring', () => {
  test('A61 7 ligneAlerteReleve : sévérité, message fixe et sorte ; rien d\'autre, jamais une clé', () => {
    assert.deepEqual(JSON.parse(ligneAlerteReleve({ transition: 'injoignable', sorte: 'immeuble', cle: 'maison-a', nom: 'Espace essai A' })), { severity: 'WARNING', message: MESSAGES_ALERTE_RELEVE.injoignable, sorte: 'immeuble' });
    assert.deepEqual(JSON.parse(ligneAlerteReleve({ transition: 'joignable', sorte: 'maison-a' })), { severity: 'NOTICE', message: MESSAGES_ALERTE_RELEVE.joignable, sorte: 'maison' });
  });

  test('A61 8 consoleReleve écrit la ligne d\'alerte dans le journal ; aucun envoi de courrier ni secret dans le relevé', () => {
    const index = lire('functions/src/index.js');
    const bloc = index.slice(index.indexOf('export const consoleReleve'), index.indexOf('export const consoleReleve') + 1200);
    assert.match(bloc, /alerter: \(a\) => \{ process\.stdout\.write\(`\$\{ligneAlerteReleve\(a\)\}\\n`\); \}/);
    assert.doesNotMatch(bloc.slice(0, bloc.indexOf('\n);')), /secrets:/);
    for (const f of ['functions/src/console/releve.js', 'functions/src/console/alerte-releve.js']) assert.doesNotMatch(lire(f).replace(/^\/\/.*$/gm, ''), /nodemailer|sendMail|smtp|gmail/i, f);
  });

  test('A61 9 l\'alerte de Monitoring filtre exactement les lignes écrites par la fonction ; une par changement', () => {
    assert.deepEqual(ALERTES.map((a) => a.transition), ['injoignable', 'joignable']);
    for (const a of ALERTES) {
      assert.equal(filtreAlerte(a.transition), `jsonPayload.message="${JSON.parse(ligneAlerteReleve({ transition: a.transition })).message}"`);
      const p = politiqueAttendue(a, 'projects/projet-piege-4821/notificationChannels/1');
      assert.deepEqual([p.enabled, p.alertStrategy.notificationRateLimit.period, p.notificationChannels.length], [true, '300s', 1]);
      assert.equal(p.conditions[0].conditionMatchedLog.labelExtractors.sorte, 'EXTRACT(jsonPayload.sorte)');
    }
  });

  const PROJET = 'projet-piege-4821';
  const ADRESSE = 'Piege.Alerte@exemple.test';
  const CANAL = `projects/${PROJET}/notificationChannels/918273645546372819`;
  const fausseApi = ({ canaux = [], politiques = [], metrique = null } = {}) => {
    const appels = [];
    const requete = async ({ methode, url, corps }) => {
      appels.push({ methode, url, corps });
      if (url.includes('serviceusage')) return { statut: 200, json: { state: 'ENABLED' } };
      if (methode === 'GET' && url.includes('logging.googleapis.com')) return metrique ? { statut: 200, json: metrique } : { statut: 404, json: null };
      if (methode === 'POST' && url.includes('logging.googleapis.com')) return { statut: 200, json: corps };
      if (methode === 'GET' && url.includes('notificationChannels')) return { statut: 200, json: { notificationChannels: canaux } };
      if (methode === 'GET' && url.includes('alertPolicies')) return { statut: 200, json: { alertPolicies: politiques } };
      if (methode === 'POST' && url.includes('notificationChannels')) return { statut: 200, json: { ...corps, name: CANAL } };
      if (methode === 'POST') return { statut: 200, json: { ...corps, name: `projects/${PROJET}/alertPolicies/1` } };
      return { statut: 500, json: null };
    };
    return { appels, requete };
  };
  const lancer = async (args, api) => {
    const sorties = [];
    const resultat = await principal(args, { lireJeton: () => 'jeton-essai-xyz', requete: api.requete, afficher: (t) => sorties.push(t) });
    return { resultat, sorties, ecritures: api.appels.filter((c) => c.methode !== 'GET') };
  };

  test('A61 10 script : essai à blanc sans écriture ; --oui crée le canal et les deux alertes ; canal existant réutilisé ; rien à refaire ensuite ; aucune valeur affichée', async () => {
    assert.throws(() => lireArguments(['--projet', PROJET]), /--courriel/);
    const essai = await lancer(['--projet', PROJET, '--courriel', ADRESSE], fausseApi());
    assert.deepEqual([essai.resultat, essai.ecritures.length], ['essai', 0]);
    const neuf = await lancer(['--projet', PROJET, '--courriel', ADRESSE, '--oui'], fausseApi());
    assert.equal(neuf.resultat, 'ecrit');
    const genre = (e) => (e.url.includes('notificationChannels') ? 'canal' : e.url.includes('logging.googleapis.com') ? 'compteur' : 'alerte');
    assert.deepEqual(neuf.ecritures.map((e) => [genre(e), e.corps.displayName ?? e.corps.name]), [['canal', 'os - console - e-mail des alertes'], ['compteur', 'os_console_releve_termine'], ['alerte', ALERTES[0].nom], ['alerte', ALERTES[1].nom], ['alerte', ALERTE_ABSENCE.nom]]);
    assert.deepEqual(neuf.ecritures.slice(2).map((e) => e.corps.notificationChannels), [[CANAL], [CANAL], [CANAL]]);
    const canal = { name: CANAL, type: 'email', enabled: true, labels: { email_address: ADRESSE.toLowerCase() } };
    const reutilise = await lancer(['--projet', PROJET, '--courriel', ADRESSE, '--oui'], fausseApi({ canaux: [canal] }));
    assert.deepEqual(reutilise.ecritures.map(genre), ['compteur', 'alerte', 'alerte', 'alerte'], 'canal à la même adresse : réutilisé, pas recréé');
    const enPlace = await lancer(['--projet', PROJET, '--courriel', ADRESSE, '--oui'], fausseApi({ canaux: [canal], politiques: TOUTES_LES_ALERTES.map((a) => politiqueAttendue(a, CANAL)), metrique: metriqueAttendue() }));
    assert.deepEqual([enPlace.resultat, enPlace.ecritures.length], ['rien', 0]);
    for (const s of [essai, neuf, reutilise, enPlace]) assert.ok(!s.sorties.some((l) => /projet-piege|Piege\.Alerte|piege\.alerte|918273645546372819|jeton-essai/.test(l)), s.sorties.join(' | '));
  });
});

// A68 (29/11/2026) : alerte « relevé absent depuis 3 h » (une ligne « relevé terminé » à chaque relevé, un compteur du journal, une alerte d'absence),
// et bilan en français du script (canal, compteur, chaque alerte ; adresse masquée ; rappel du déploiement).
describe('A68 relevé terminé, alerte d\'absence et bilan du script', () => {
  const termines = (journal) => journal.map((l) => JSON.parse(l)).filter((l) => l.message === MESSAGE_RELEVE_TERMINE);

  test('A68 1 la ligne « relevé terminé » est écrite à chaque passage, sans clé ni nombre, même si un bâtiment échoue', async () => {
    const m = monde();
    await m.relever();
    assert.deepEqual(termines(m.journal), [{ severity: 'INFO', message: 'console releve termine', releve: 'termine' }], 'champ fixe releve : la ligne reste en jsonPayload');
    // Bâtiments injoignables : le relevé va quand même au bout.
    m.immeuble.joignable = false; m.maison.joignable = false;
    await m.relever();
    assert.equal(termines(m.journal).length, 2);
    // Envoi d'alerte en panne : toujours une ligne.
    const p = monde({ alerter: async () => { throw new Error('panne'); } });
    await p.relever(); p.immeuble.joignable = false; await p.relever();
    assert.equal(termines(p.journal).length, 2);
    // Écriture d'un bâtiment qui échoue (statut « erreur ») : toujours une ligne, et en dernier.
    const casse = fausseBase();
    casse.docs.set('reglages_maison/version', { version: '2.60.0', structure_code: 1 });
    casse.runTransaction = async () => { throw new Error('écriture refusée maison-a'); };
    const journal = [];
    const r = await releverBatiments({ dbOs: () => casse, dbApp: async () => batiment({ joignable: true }), ouvrirBase: () => null, horodatage: () => 1, delaiMs: 200, journal: (e) => journal.push(ligneDeJournalReleve(e)) });
    assert.equal(r.statut, 'erreur');
    assert.deepEqual(JSON.parse(journal.at(-1)), { severity: 'INFO', message: MESSAGE_RELEVE_TERMINE, releve: 'termine' });
    assert.ok(!journal.some((l) => /maison-a|refusée/.test(l)));
    // Sans immeuble relié (une maison) : pas de relevé, pas de ligne.
    const sans = [];
    await releverBatiments({ dbOs: () => casse, dbApp: async () => null, ouvrirBase: () => null, horodatage: () => 1, journal: (e) => sans.push(ligneDeJournalReleve(e)) });
    assert.equal(termines(sans).length, 0);
  });

  test('A68 1 registre illisible : pas de ligne « relevé terminé » ; registre vide mais lisible : la ligne est écrite', async () => {
    const illisible = monde();
    illisible.os.docs.set('reglages_maison/registre_console', { batiments: 'pas une liste' });
    const base = illisible.os;
    const collectionNormale = base.collection;
    base.collection = (nom) => {
      const c = collectionNormale(nom);
      if (nom !== 'reglages_maison') return c;
      return { ...c, doc: (id) => (id === 'registre_console' ? { ...c.doc(id), get: async () => { throw new Error('lecture refusée'); } } : c.doc(id)) };
    };
    await illisible.relever();
    assert.equal(termines(illisible.journal).length, 0, 'registre qui lève : relevé incomplet, pas de « termine »');
    assert.ok(illisible.journal.some((l) => /console releve ok/.test(l)), 'le CRM et l\'immeuble sont quand même relevés');
    const vide = monde();
    vide.os.docs.set('reglages_maison/registre_console', { batiments: [] });
    await vide.relever();
    assert.equal(termines(vide.journal).length, 1);
    const absent = monde();
    absent.os.docs.delete('reglages_maison/registre_console');
    await absent.relever();
    assert.equal(termines(absent.journal).length, 1, 'registre absent (pas encore créé) : lisible, ligne écrite');
  });

  test('A68 2 le compteur filtre exactement la ligne « relevé terminé » ; l\'alerte d\'absence le lit, 3 heures, séries additionnées', () => {
    const ligne = JSON.parse(ligneDeJournalReleve({ statut: 'termine' }));
    assert.equal(filtreMetrique(), `(jsonPayload.message="${ligne.message}" OR textPayload="${ligne.message}")`);
    assert.equal(ligne.releve, 'termine');
    assert.match(filtreAbsence(), /^metric\.type="logging\.googleapis\.com\/user\/os_console_releve_termine" AND resource\.type="cloud_run_revision"$/);
    assert.equal(politiqueAttendue(ALERTE_ABSENCE, 'c').alertStrategy.autoClose, undefined, 'pas de fermeture automatique : défaut de Google (7 jours)');
    assert.equal(TYPE_METRIQUE, `logging.googleapis.com/user/${metriqueAttendue().name}`);
    assert.equal(ALERTE_ABSENCE.nom, 'os - console - relevé absent depuis 3 h');
    const p = politiqueAttendue(ALERTE_ABSENCE, 'projects/projet-piege-4821/notificationChannels/1');
    const c = p.conditions[0].conditionAbsent;
    assert.deepEqual([c.filter, c.duration, c.aggregations[0].crossSeriesReducer, p.enabled, p.notificationChannels.length], [filtreAbsence(), '10800s', 'REDUCE_SUM', true, 1]);
    assert.equal(p.alertStrategy.notificationRateLimit, undefined, 'limite d\'envoi refusée par Monitoring hors alertes de journaux');
    assert.equal(p.conditions[0].conditionMatchedLog, undefined);
  });

  const PROJET = 'projet-piege-4821';
  const ADRESSE = 'Piege.Alerte@exemple.test';
  const CANAL = `projects/${PROJET}/notificationChannels/918273645546372819`;
  const api = ({ canaux = [], politiques = [], metrique = null } = {}) => {
    const appels = [];
    const requete = async ({ methode, url, corps }) => {
      appels.push({ methode, url, corps });
      if (url.includes('serviceusage')) return { statut: 200, json: { state: 'ENABLED' } };
      if (url.includes('logging.googleapis.com')) return methode === 'GET' ? (metrique ? { statut: 200, json: metrique } : { statut: 404, json: null }) : { statut: 200, json: corps };
      if (methode === 'GET' && url.includes('notificationChannels')) return { statut: 200, json: { notificationChannels: canaux } };
      if (methode === 'GET' && url.includes('alertPolicies')) return { statut: 200, json: { alertPolicies: politiques } };
      if (methode === 'POST' && url.includes('notificationChannels')) return { statut: 200, json: { ...corps, name: CANAL } };
      return { statut: 200, json: { ...corps, name: `projects/${PROJET}/alertPolicies/1` } };
    };
    return { appels, requete };
  };
  const lancer = async (args, a) => {
    const sorties = [];
    const resultat = await principal(args, { lireJeton: () => 'jeton-essai-xyz', requete: a.requete, afficher: (t) => sorties.push(t) });
    return { resultat, sorties, ecritures: a.appels.filter((c) => c.methode !== 'GET') };
  };
  const canal = { name: CANAL, type: 'email', enabled: true, labels: { email_address: ADRESSE.toLowerCase() } };

  test('A68 3 essai à blanc : le script prévoit la 3e alerte et le compteur, sans rien écrire ; bilan clair et rappel du déploiement', async () => {
    const a = api({ canaux: [canal], politiques: ALERTES.map((x) => politiqueAttendue(x, CANAL)) });
    const r = await lancer(['--projet', PROJET, '--courriel', ADRESSE], a);
    assert.deepEqual([r.resultat, r.ecritures.length], ['essai', 0]);
    assert.ok(a.appels.some((c) => c.url.endsWith('/services/logging.googleapis.com')), 'API Logging vérifiée');
    assert.deepEqual(r.sorties, [
      "Bilan (essai à blanc : rien n'a été écrit) :",
      '- canal e-mail (P***@e***) : déjà présent, réutilisé',
      '- compteur du journal « relevé terminé » : à créer',
      '- alerte « os - console - bâtiment injoignable » : déjà présente',
      '- alerte « os - console - bâtiment de nouveau joignable » : déjà présente',
      '- alerte « os - console - relevé absent depuis 3 h » : à créer',
      'Pour écrire : relancer la même commande avec --oui.',
      "Rappel : aucun e-mail ne part avant le déploiement de la fonction `consoleReleve` (c'est elle qui écrit les lignes du journal que ces alertes surveillent).",
    ]);
    // Rien en place : canal à créer, trois alertes à créer.
    const vide = await lancer(['--projet', PROJET, '--courriel', ADRESSE], api());
    assert.ok(vide.sorties.includes('- canal e-mail (P***@e***) : à créer'));
    assert.equal(vide.sorties.filter((l) => /^- alerte .* : à créer$/.test(l)).length, 3);
  });

  test('A68 4 --oui : compteur créé avant l\'alerte d\'absence ; bilan « créé / déjà présente » ; puis plus rien à créer', async () => {
    const a = api({ canaux: [canal], politiques: ALERTES.map((x) => politiqueAttendue(x, CANAL)) });
    const r = await lancer(['--projet', PROJET, '--courriel', ADRESSE, '--oui'], a);
    assert.equal(r.resultat, 'ecrit');
    assert.deepEqual(r.ecritures.map((e) => e.corps.name ?? e.corps.displayName), ['os_console_releve_termine', ALERTE_ABSENCE.nom]);
    assert.deepEqual(r.ecritures[1].corps.notificationChannels, [CANAL], 'canal réutilisé');
    for (const attendu of ['Bilan (--oui) :', '- canal e-mail (P***@e***) : déjà présent, réutilisé', '- compteur du journal « relevé terminé » : créé',
      '- alerte « os - console - bâtiment injoignable » : déjà présente', '- alerte « os - console - relevé absent depuis 3 h » : créée', 'Tout ce qui manquait a été créé.']) {
      assert.ok(r.sorties.includes(attendu), attendu);
    }
    assert.ok(r.sorties.some((l) => /aucun e-mail ne part avant le déploiement/.test(l)));
    const neuf = await lancer(['--projet', PROJET, '--courriel', ADRESSE, '--oui'], api());
    assert.ok(neuf.sorties.includes('- canal e-mail (P***@e***) : créé'));
    const fini = await lancer(['--projet', PROJET, '--courriel', ADRESSE], api({ canaux: [canal], politiques: TOUTES_LES_ALERTES.map((x) => politiqueAttendue(x, CANAL)), metrique: metriqueAttendue() }));
    assert.equal(fini.resultat, 'rien');
    assert.ok(fini.sorties.includes('Rien à créer : tout est déjà en place.'));
    assert.ok(fini.sorties.some((l) => /aucun e-mail ne part avant le déploiement/.test(l)));
  });

  test('A68 5 la sortie ne contient jamais l\'adresse (ni projet, canal ou jeton), en essai à blanc comme avec --oui', async () => {
    assert.equal(masquerAdresse(ADRESSE), 'P***@e***');
    const sorties = [];
    for (const args of [[], ['--oui']]) {
      sorties.push(...(await lancer(['--projet', PROJET, '--courriel', ADRESSE, ...args], api())).sorties);
      sorties.push(...(await lancer(['--projet', PROJET, '--courriel', ADRESSE, ...args], api({ canaux: [canal] }))).sorties);
    }
    assert.ok(sorties.length > 10);
    assert.ok(!sorties.some((l) => /Piege\.Alerte|piege\.alerte|exemple\.test|projet-piege|918273645546372819|jeton-essai/i.test(l)), sorties.join(' | '));
  });

  test('A68 6 alertes en place mais aucun canal actif à l\'adresse lue (ou branchées sur un autre canal) : « autre canal, à corriger », jamais « tout est en place »', async () => {
    const autre = `projects/${PROJET}/notificationChannels/111`;
    const enPlaceAilleurs = { politiques: TOUTES_LES_ALERTES.map((x) => politiqueAttendue(x, autre)), metrique: metriqueAttendue() };
    for (const canaux of [[], [canal]]) {
      const r = await lancer(['--projet', PROJET, '--courriel', ADRESSE], api({ ...enPlaceAilleurs, canaux }));
      assert.equal(r.resultat, 'rien');
      assert.equal(r.ecritures.length, 0);
      assert.equal(r.sorties.filter((l) => /mais pas sur le canal e-mail actif de cette adresse : à corriger à la main/.test(l)).length, 3, r.sorties.join(' | '));
      assert.ok(r.sorties.includes('Alertes en place sur un autre canal : à corriger à la main dans la console (rien ne sera envoyé à cette adresse).'));
      assert.ok(!r.sorties.includes('Rien à créer : tout est déjà en place.'));
    }
    // Canal à l'adresse désactivé : refus, rien d'écrit (inchangé).
    await assert.rejects(lancer(['--projet', PROJET, '--courriel', ADRESSE], api({ ...enPlaceAilleurs, canaux: [{ ...canal, enabled: false }] })), /désactivé/);
    // Ancienne forme du filtre d'absence (sans ressource) sur le bon canal : acceptée comme identique.
    const ancienne = politiqueAttendue(ALERTE_ABSENCE, CANAL);
    ancienne.conditions[0].conditionAbsent.filter = `metric.type="${TYPE_METRIQUE}"`;
    const r = await lancer(['--projet', PROJET, '--courriel', ADRESSE], api({ canaux: [canal], politiques: [...ALERTES.map((x) => politiqueAttendue(x, CANAL)), ancienne], metrique: metriqueAttendue() }));
    assert.ok(r.sorties.includes('Rien à créer : tout est déjà en place.'), r.sorties.join(' | '));
  });

  test('A68 7 alerte d\'absence refusée juste après la création du compteur : « relance le script dans une minute »', async () => {
    const a = api({ canaux: [canal], politiques: ALERTES.map((x) => politiqueAttendue(x, CANAL)) });
    const requete = async (q) => (q.methode === 'POST' && q.url.includes('alertPolicies') ? (a.appels.push(q), { statut: 400, json: { error: { message: `metric ${PROJET}` } } }) : a.requete(q));
    await assert.rejects(principal(['--projet', PROJET, '--courriel', ADRESSE, '--oui'], { lireJeton: () => 'jeton-essai-xyz', requete, afficher: () => {} }),
      (e) => /relance le script dans une minute/.test(e.message) && !/projet-piege/.test(e.message));
    // Compteur déjà là : pas ce conseil.
    const b = api({ canaux: [canal], politiques: ALERTES.map((x) => politiqueAttendue(x, CANAL)), metrique: metriqueAttendue() });
    const requeteB = async (q) => (q.methode === 'POST' && q.url.includes('alertPolicies') ? { statut: 400, json: null } : b.requete(q));
    await assert.rejects(principal(['--projet', PROJET, '--courriel', ADRESSE, '--oui'], { lireJeton: () => 'jeton-essai-xyz', requete: requeteB, afficher: () => {} }),
      (e) => !/relance le script/.test(e.message));
  });
});
