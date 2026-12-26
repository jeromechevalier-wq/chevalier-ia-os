// Serveur de test, PR 2 (06/12/2026), spec « environnement-test » du second cerveau : ce que fait la PAGE sur le site de test.
// Critères : S1 quel serveur ? · S2 modules (J5) · S3 connexion propre au site (C6) · S4 aucune lecture de Firestore sur le test · S5 la couche d'accès garde le préfixe /base-porte (C7)
// · S6 bandeau (E1) · S7 Réglages en lecture seule (J7) · S8 fichiers de configuration (C4, C8). Aucune adresse réelle : tout est fictif.
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import {
  serveurDepuisHote, serveurDuNavigateur, estServeurTest, modulesDuServeur, accueilDuServeurTest, MODULES_SERVEUR_TEST, compteDuServeur, besoinsDuServeur, connexionDuSiteTest, lireConnexionDuSite,
  CHEMIN_CONNEXION_SITE, MESSAGE_CONNEXION_TEST_ILLISIBLE, SERVEUR_TEST, SERVEUR_PRODUCTION, TEXTE_BANDEAU_SERVEUR_TEST,
} from '../js/os/serveur.js';
import { definirConnexion, lireConnexion, MESSAGE_NON_REGLEE, PREFIXE_PORTE_SITE } from '../js/os/base-reglages.js';
import { creerClient } from '../js/os/supabase.js';
import { afficherBandeauServeurTest } from '../js/os/bandeau-serveur-test.js';
import { titreOnglet } from '../js/os/serveur.js';
import { MODULES } from '../js/os/modules.js';
import { sectionsEspaceVisibles } from '../js/os/registre.js';
import { besoinsServis } from '../js/os/village-damier.js';

const lire = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const https = (hote, chemin = '') => `${['https', ''].join(':')}//${hote}${chemin}`;
const SITE = https('maison-essai-test.web.app');

describe('S1 quel serveur sert la page', () => {
  test('S1.1 un site dont l\'identifiant finit par « -test » est le serveur de test (web.app, firebaseapp.com, canal de prévisualisation, casse et point final ignorés)', () => {
    for (const h of ['maison-essai-test.web.app', 'maison-essai-test.firebaseapp.com', 'maison-essai-test--canal-1.web.app', 'MAISON-ESSAI-TEST.WEB.APP', 'maison-essai-test.web.app.']) {
      assert.equal(serveurDepuisHote(h), SERVEUR_TEST, h);
    }
  });
  test('S1.2 le serveur de production et les faux amis restent « production » (rien ne change là où le bandeau ne doit pas être)', () => {
    for (const h of ['maison-essai.web.app', 'maison-essai.firebaseapp.com', 'maison-essai-testing.web.app', 'test.web.app', '-test.web.app', 'maison-essai-test.evil.example', 'maison-essai-test.web.app.evil.example',
      'sous.maison-essai-test.web.app', 'localhost', '', null, undefined, 42]) {
      assert.equal(serveurDepuisHote(h), SERVEUR_PRODUCTION, String(h));
    }
  });
  test('S1.3 le serveur de la page vient de son hôte ; le crochet « simulé » ne vaut que sur localhost et ne peut que restreindre', () => {
    assert.equal(serveurDuNavigateur({ location: { hostname: 'maison-essai-test.web.app' } }), SERVEUR_TEST);
    assert.equal(serveurDuNavigateur({ location: { hostname: 'maison-essai.web.app' } }), SERVEUR_PRODUCTION);
    assert.equal(serveurDuNavigateur({ location: { hostname: 'localhost' }, __serveurSimule: 'test' }), SERVEUR_TEST);
    assert.equal(serveurDuNavigateur({ location: { hostname: 'maison-essai.web.app' }, __serveurSimule: 'test' }), SERVEUR_PRODUCTION, 'un crochet ne s\'accepte pas sur un vrai site');
    assert.equal(serveurDuNavigateur({}), SERVEUR_PRODUCTION);
    assert.equal(estServeurTest({ location: { hostname: 'maison-essai-test.web.app' } }), true);
  });
});

describe('S2 modules du serveur de test (J5 : Achats et Courrier seulement)', () => {
  test('S2.1 la liste est exactement les modules Achats et Courrier, et chacun existe vraiment', () => {
    assert.deepEqual([...MODULES_SERVEUR_TEST].sort(), ['achatsarticles', 'achatschantiers', 'achatsfactures', 'achatsfournisseurs', 'courrier', 'tableauachats']);
    const ids = MODULES.map((m) => m.id);
    for (const id of MODULES_SERVEUR_TEST) assert.ok(ids.includes(id), `${id} n'est plus un module déclaré`);
  });
  test('S2.2 sur le test, Devis, Affaires, Console, Pilotage… disparaissent ; l\'ordre des modules gardés est celui d\'avant', () => {
    const gardes = modulesDuServeur(MODULES, SERVEUR_TEST).map((m) => m.id);
    assert.deepEqual(gardes, MODULES.map((m) => m.id).filter((id) => MODULES_SERVEUR_TEST.includes(id)));
    for (const interdit of ['devis', 'devisbase', 'console', 'affaires', 'projets', 'pilotage', 'mcp', 'automatisations', 'rdv', 'veille', 'tableaudebord', 'reseauxsociaux']) assert.ok(!gardes.includes(interdit), interdit);
  });
  test('S2.3 sur la production, la liste est rendue telle quelle (même objet : aucun changement)', () => {
    assert.equal(modulesDuServeur(MODULES, SERVEUR_PRODUCTION), MODULES);
  });
  test('S2.4 l\'accueil du test est l\'entrée du premier module gardé ; sans module, les Réglages', () => {
    const gardes = modulesDuServeur(MODULES, SERVEUR_TEST);
    assert.equal(accueilDuServeurTest(gardes), gardes[0].entrees[0].chemin);
    assert.equal(accueilDuServeurTest([]), 'reglages');
  });
});

const fichier = (corps, { ok = true } = {}) => async () => ({ ok, json: async () => { if (corps instanceof Error) throw corps; return corps; } });
const valable = () => ({ adresseBase: PREFIXE_PORTE_SITE, clePublique: 'cle-publique-fictive', espace: 'espace-test' });

describe('S3 connexion propre au site (C6)', () => {
  test('S3.1 une connexion valable (adresse relative ou la même adresse en entier) donne la porte DU SITE, avec le préfixe', () => {
    for (const adresse of [PREFIXE_PORTE_SITE, `${SITE}${PREFIXE_PORTE_SITE}`, `${SITE}${PREFIXE_PORTE_SITE}/`]) {
      const r = connexionDuSiteTest({ ...valable(), adresseBase: adresse }, SITE);
      assert.equal(r.ok, true, adresse);
      assert.equal(r.connexion.adresseBase, `${SITE}${PREFIXE_PORTE_SITE}`);
      assert.equal(r.connexion.espace, 'espace-test');
    }
  });
  test('S3.2 une adresse d\'un AUTRE hôte (la porte directe, la production), un autre chemin, des paramètres ou des identifiants sont refusés', () => {
    const refusees = [https('autre-hote.example', PREFIXE_PORTE_SITE), https('maison-essai.web.app', PREFIXE_PORTE_SITE), `${SITE}/rest`, `${SITE}${PREFIXE_PORTE_SITE}/autre`,
      `${SITE}${PREFIXE_PORTE_SITE}?x=1`, `${SITE}${PREFIXE_PORTE_SITE}#a`, https('u:p@maison-essai-test.web.app', PREFIXE_PORTE_SITE), '', '/', '//autre-hote.example/base-porte', 42, null];
    for (const a of refusees) assert.equal(connexionDuSiteTest({ ...valable(), adresseBase: a }, SITE).ok, false, String(a));
  });
  test('S3.3 les adresses d\'automatisation sont TOUJOURS vides sur le test, même si le fichier en donne (rien ne part vers le n8n de la production)', () => {
    const r = connexionDuSiteTest({ ...valable(), webhooks: { validation: https('auto.exemple.test', '/a'), actions: https('auto.exemple.test', '/b'), suggestions: https('auto.exemple.test', '/c'), ajoutFacture: https('auto.exemple.test', '/d') } }, SITE);
    assert.equal(r.ok, true);
    assert.deepEqual(r.connexion.webhooks, { validation: '', actions: '', suggestions: '', ajoutFacture: '' });
  });
  test('S3.4 une clé publique ou un espace manquant, un fichier illisible, un site sans https : refusés', () => {
    assert.equal(connexionDuSiteTest({ ...valable(), clePublique: '' }, SITE).ok, false);
    assert.equal(connexionDuSiteTest({ ...valable(), espace: '' }, SITE).ok, false);
    assert.equal(connexionDuSiteTest({ ...valable(), espace: 'Espace Faux' }, SITE).ok, false);
    for (const brut of [null, undefined, 'texte', 42, [], true]) assert.equal(connexionDuSiteTest(brut, SITE).ok, false, String(brut));
    assert.equal(connexionDuSiteTest(valable(), 'http://maison-essai-test.web.app').ok, false);
    assert.equal(connexionDuSiteTest(valable(), 'pas une adresse').ok, false);
  });

  describe('lecture du fichier du site', () => {
    beforeEach(() => definirConnexion(null));
    test('S3.5 le fichier est lu sur CE site, sans cache, sans redirection, sans identifiants ; la connexion est mise en mémoire pour toute la page', async () => {
      const appels = [];
      const c = await lireConnexionDuSite({ origineSite: SITE, fetchImpl: async (url, options) => { appels.push({ url, options }); return { ok: true, json: async () => valable() }; } });
      assert.equal(appels.length, 1);
      assert.equal(appels[0].url, `${SITE}${CHEMIN_CONNEXION_SITE}`);
      assert.equal(appels[0].options.cache, 'no-store');
      assert.equal(appels[0].options.redirect, 'error');
      assert.equal(appels[0].options.credentials, 'omit');
      assert.equal(c.adresseBase, `${SITE}${PREFIXE_PORTE_SITE}`);
      assert.equal(lireConnexion().espace, 'espace-test');
    });
    test('S3.6 fichier absent (404), réseau coupé, JSON cassé, connexion invalide : message lisible ET mémoire vide (jamais une ancienne connexion)', async () => {
      const cas = [fichier(valable(), { ok: false }), async () => { throw new Error('coupé'); }, fichier(new Error('json')), fichier({ adresseBase: https('autre-hote.example', PREFIXE_PORTE_SITE), clePublique: 'c', espace: 'e' })];
      for (const fetchImpl of cas) {
        definirConnexion({ adresseBase: https('production.exemple.test'), clePublique: 'ancienne', espace: 'production' }); // une connexion déjà en mémoire ne survit pas à l'échec
        await assert.rejects(() => lireConnexionDuSite({ origineSite: SITE, fetchImpl }), { message: MESSAGE_CONNEXION_TEST_ILLISIBLE });
        assert.throws(() => lireConnexion(), { message: MESSAGE_NON_REGLEE });
      }
    });
  });
});

describe('S4 le test ne lit jamais la connexion de Firestore (partagée avec la production)', () => {
  const donnees = lire('js/os/base-reglages-donnees.js');
  test('S4.1 chargerConnexion rend la connexion du site AVANT toute lecture de Firestore, sans repli', () => {
    const corps = donnees.slice(donnees.indexOf('export async function chargerConnexion'), donnees.indexOf('export async function enregistrerConnexion'));
    const iTest = corps.indexOf('if (estServeurTest()) return lireConnexionDuSite();');
    assert.ok(iTest > 0, 'la branche du serveur de test manque');
    assert.ok(iTest < corps.indexOf('getDocFromServer'), 'la lecture de Firestore doit venir APRÈS la sortie du serveur de test');
    assert.ok(!/estServeurTest\(\)[^\n]*catch|catch[^\n]*getDocFromServer/.test(corps), 'aucun repli vers Firestore');
  });
  test('S4.2 enregistrer la connexion et donner un accès sont refusés sur le test (le document et les accès sont ceux de la production)', () => {
    const e = donnees.slice(donnees.indexOf('export async function enregistrerConnexion'), donnees.indexOf('export async function accorderAcces'));
    const a = donnees.slice(donnees.indexOf('export async function accorderAcces'));
    for (const [nom, corps, ecriture] of [['enregistrerConnexion', e, 'setDoc('], ['accorderAcces', a, 'httpsCallable(']]) {
      assert.ok(corps.indexOf('if (estServeurTest()) throw') > 0, `${nom} : refus manquant`);
      assert.ok(corps.indexOf('if (estServeurTest()) throw') < corps.indexOf(ecriture), `${nom} : le refus doit précéder l'écriture`);
    }
  });
  test('S4.3 sur le test : ni village (main.js), ni préférences d\'accueil, ni or du village (écrit dans Firestore), ni carte « Mon accueil » (Réglages)', () => {
    const main = lire('js/main.js');
    assert.match(main, /const serveurTest = serveurDuNavigateur\(\) === SERVEUR_TEST;/);
    assert.match(main, /choix\.modules = modulesDuServeur\(choix\.modules, SERVEUR_TEST\); choix\.accueil = accueilDuServeurTest\(choix\.modules\);/);
    assert.match(main, /besoinsServis\(besoinsDuServeur\(village\.besoins, serveurTest \? SERVEUR_TEST : SERVEUR_PRODUCTION\)/, 'main.js passe par besoinsDuServeur, sans réécriture de la valeur ensuite');
    assert.doesNotMatch(main, /besoinsVillage = besoinsServis\(village\.besoins/);
    const or = lire('js/os/village-or.js');
    const corps = or.slice(or.indexOf('export function activerOr'));
    assert.ok(corps.indexOf('if (estServeurTest()) return () => {};') > 0 && corps.indexOf('if (estServeurTest()) return () => {};') < corps.indexOf('ecouter('), 'l\'or n\'écoute rien sur le test');
    assert.match(lire('js/os/reglages.js'), /\.\.\.\(estServeurTest\(\) \? \{ accueil: null \} : \{\}\)/);
  });
});

describe('S4b comportement du démarrage sur le test', () => {
  const BESOINS = [{ id: 'b1', module: 'achatsfactures' }];
  test('S4.4 besoinsDuServeur : aucun village sur le test, même si Firestore en réclame un ; la production garde les siens', () => {
    assert.deepEqual(besoinsDuServeur(BESOINS, SERVEUR_TEST), []);
    assert.deepEqual(besoinsDuServeur(BESOINS, SERVEUR_PRODUCTION), BESOINS);
    assert.deepEqual(besoinsServis(besoinsDuServeur(BESOINS, SERVEUR_TEST), ['achatsfactures', 'reglages']), []);
  });
  test('S4.5 compteDuServeur : sur le test le compte est en lecture seule (ecrit === false), identité conservée, compte d\'origine intact ; production : le même compte', () => {
    const compte = { uid: 'u1', email: 'compte@exemple.test' };
    const lecture = compteDuServeur(compte, SERVEUR_TEST);
    assert.equal(lecture.ecrit, false);
    assert.equal(lecture.uid, 'u1');
    assert.equal(lecture.email, 'compte@exemple.test');
    assert.equal('ecrit' in compte, false, 'le compte d\'origine n\'est pas modifié');
    assert.equal(compteDuServeur(compte, SERVEUR_PRODUCTION), compte);
    assert.equal(compteDuServeur(null, SERVEUR_TEST), null);
  });
  test('S4.6 les démarrages qui écrivaient dans Firestore regardent `compte.ecrit` (socle et objectifs) et main.js leur donne le compte en lecture seule', () => {
    assert.match(lire('js/modules/crm/donnees.js'), /compte\?\.ecrit !== false\) initialiserParametres/);
    assert.match(lire('js/modules/crm/donnees.js'), /compte\?\.ecrit !== false\) \{ migrationRolesLancee/);
    assert.match(lire('js/os/objectifs.js'), /compte\?\.ecrit === false\) return;/);
    const main = lire('js/main.js');
    for (const f of ['demarrerObjectifs', 'demarrerJournal', 'demarrerSocle']) assert.match(main, new RegExp(`${f}\\(compteDemarrage`), f);
  });
});

describe('S5 la couche d\'accès garde le préfixe /base-porte (C7)', () => {
  const badge = async () => ({ jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-test' } });
  const fauxReseau = (reponse) => { const appels = []; const f = async (url, options) => { appels.push({ url: String(url), options }); return reponse(String(url)); }; f.appels = appels; return f; };
  const rep = (corps, entetes = {}) => ({ ok: true, status: 200, headers: { get: (n) => entetes[n] ?? null }, json: async () => corps });
  const clientDe = (adresse, f) => creerClient({ lireConnexion: () => ({ adresseBase: adresse, clePublique: 'cle', espace: 'espace-test', webhooks: {} }), obtenirBadge: badge, fetchImpl: f });

  test('S5.1 sur le test, une lecture part vers <site>/base-porte/rest/v1/<table>', async () => {
    const f = fauxReseau(() => rep([{ id: 1 }], { 'Content-Range': '0-0/1' }));
    await clientDe(`${SITE}${PREFIXE_PORTE_SITE}`, f).lire('v_factures', { colonnes: ['id'], tri: ['id'] });
    assert.ok(f.appels[0].url.startsWith(`${SITE}${PREFIXE_PORTE_SITE}/rest/v1/v_factures?`), f.appels[0].url);
  });
  test('S5.2 une action et un appel de fonction gardent le préfixe aussi', async () => {
    const f = fauxReseau(() => rep({ ok: true }));
    const c = clientDe(`${SITE}${PREFIXE_PORTE_SITE}`, f);
    await c.action('archiver_facture', { id: 1 });
    await c.appeler('une_fonction', {});
    assert.equal(f.appels[0].url, `${SITE}${PREFIXE_PORTE_SITE}/action/archiver_facture`);
    assert.equal(f.appels[1].url, `${SITE}${PREFIXE_PORTE_SITE}/rest/v1/rpc/une_fonction`);
  });
  test('S5.3 le lien d\'un PDF (adresse relative rendue par la porte) garde le préfixe et reste sur le site', async () => {
    const f = fauxReseau((url) => (url.includes('/object/sign/') ? rep({ signedURL: '/storage/v1/object/sign/factures/a.pdf?token=t' }) : rep({})));
    const lien = await clientDe(`${SITE}${PREFIXE_PORTE_SITE}`, f).lienPdf('factures', 'a.pdf');
    assert.equal(lien, `${SITE}${PREFIXE_PORTE_SITE}/storage/v1/object/sign/factures/a.pdf?token=t`);
  });
  test('S5.4 production : une adresse sans préfixe, ou avec un autre chemin, se comporte comme avant (seule l\'origine compte)', async () => {
    for (const adresse of [https('porte.exemple.test'), `${https('porte.exemple.test')}/`, https('porte.exemple.test', '/un/autre/chemin'), https('porte.exemple.test', '/base-porteur')]) {
      const f = fauxReseau(() => rep([], { 'Content-Range': '*/0' }));
      await clientDe(adresse, f).lire('v_factures', { colonnes: ['id'], tri: ['id'] });
      assert.ok(f.appels[0].url.startsWith(`${https('porte.exemple.test')}/rest/v1/v_factures?`), `${adresse} -> ${f.appels[0].url}`);
    }
  });
});

describe('S11 titre de l\'onglet : « <nom de la maison> TEST » sur le serveur de test', () => {
  const TEST = { location: { hostname: 'maison-essai-test.web.app' } };
  const PROD = { location: { hostname: 'maison-essai.web.app' } };
  test('S11.1 le nom reçu suivi de « TEST » (une seule fois) ; en production, le nom tel quel', () => {
    assert.equal(titreOnglet('MAISON 01', TEST), 'MAISON 01 TEST');
    assert.equal(titreOnglet(titreOnglet('MAISON 01', TEST), TEST), 'MAISON 01 TEST');
    assert.equal(titreOnglet('MAISON 01', PROD), 'MAISON 01');
  });
  test('S11.2 avant et après la connexion, et à chaque changement : TOUTE écriture du titre de la page passe par titreOnglet', () => {
    const racine = new URL('../js/', import.meta.url);
    const ecritures = readdirSync(racine, { recursive: true }).filter((f) => f.endsWith('.js'))
      .flatMap((f) => readFileSync(new URL(f, racine), 'utf8').split('\n').filter((l) => /\b(document|doc)\.title\s*=[^=]/.test(l)).map((l) => `${f} : ${l.trim()}`));
    assert.ok(ecritures.length >= 4, 'le test ne tourne pas à vide');
    assert.deepEqual(ecritures.filter((l) => !/\.title = titreOnglet\(/.test(l)), []);
  });
});

describe('S6 bandeau « serveur de test » (E1)', () => {
  const fauxDoc = (titre = 'Chevalier IA OS') => {
    const enfants = [];
    const classes = new Set();
    const doc = {
      title: titre,
      createElement: () => ({ className: '', dataset: {}, attributs: {}, setAttribute(k, v) { this.attributs[k] = v; }, textContent: '' }),
      querySelector: (sel) => (sel === '.bandeau-serveur-test' ? enfants.find((e) => e.className === 'bandeau-serveur-test') ?? null : null),
      body: { prepend: (e) => enfants.unshift(e) },
      documentElement: { classList: { add: (c) => classes.add(c), contains: (c) => classes.has(c) } },
    };
    return { doc, enfants, classes };
  };
  test('S6.1 sur le test : un bandeau avec le texte convenu, décalant la page, et le titre de l\'onglet marqué ; posé une seule fois', () => {
    const { doc, enfants, classes } = fauxDoc();
    const b = afficherBandeauServeurTest(doc, { location: { hostname: 'maison-essai-test.web.app' } });
    assert.equal(b.textContent, TEXTE_BANDEAU_SERVEUR_TEST);
    assert.equal(b.attributs.role, 'status');
    assert.ok(classes.has('avec-bandeau-serveur-test'));
    assert.equal(doc.title, 'Chevalier IA OS TEST');
    assert.equal(afficherBandeauServeurTest(doc, { location: { hostname: 'maison-essai-test.web.app' } }), null);
    assert.equal(enfants.length, 1);
  });
  test('S6.2 sur la production : aucun bandeau, aucune classe, titre intact', () => {
    const { doc, enfants, classes } = fauxDoc();
    assert.equal(afficherBandeauServeurTest(doc, { location: { hostname: 'maison-essai.web.app' } }), null);
    assert.equal(enfants.length, 0);
    assert.equal(classes.size, 0);
    assert.equal(doc.title, 'Chevalier IA OS');
  });
  test('S6.3 le bandeau n\'a pas de bouton de fermeture et sa feuille de style existe (clair et sombre : variables de couleur, aucune couleur en dur)', () => {
    const src = lire('js/os/bandeau-serveur-test.js');
    assert.ok(!/addEventListener|localStorage|onclick/.test(src), 'le bandeau n\'est pas fermable et ne garde rien');
    const css = lire('css/os.css');
    const regle = css.split('\n').find((l) => l.startsWith('.bandeau-serveur-test {'));
    assert.ok(regle, 'règle .bandeau-serveur-test manquante');
    assert.ok(!/#[0-9a-f]{3,8}\b/i.test(regle), 'aucune couleur en dur');
    assert.match(regle, /var\(--info\)/);
    assert.match(lire('css/tokens.css'), /--h-bandeau-serveur-test:/);
    assert.match(lire('js/main.js'), /afficherBandeauServeurTest\(\);/);
  });
});

describe('S7 Réglages en lecture seule sur le test (J7)', () => {
  test('S7.1 reglages.js : le compte n\'est jamais « éditeur » sur le test', () => {
    assert.match(lire('js/os/reglages.js'), /const editeur = ctx\.editeur !== false && compteEcrit\(ctx\.compte\) && !estServeurTest\(\);/);
  });
  test('S7.2 sans droit d\'écriture, il ne reste que « Mon espace » : ni Déploiement, ni Mes tests, ni Connexion à la base, ni Modules actifs (même pour le titulaire)', () => {
    const ids = sectionsEspaceVisibles({ chezClient: false, editeur: false, jerome: true, techniques: true }).map((s) => s.id);
    assert.deepEqual(ids, ['espace']);
  });
});

describe('S8 fichiers de configuration du site de test (C4, C8)', () => {
  const test_ = JSON.parse(lire('firebase.serveur-test.json'));
  const prod = JSON.parse(lire('firebase.json'));
  const index = lire('functions/src/index.js');
  const exportsProd = [...index.matchAll(/^export const (\w+)\s*=/gm)].map(([, n]) => n.toLowerCase()).filter((n) => n !== 'baseportetest');

  test('S8.1 le site de test ne réécrit QUE /espace/** et /base-porte/** ; une seule fonction, la porte de test ; aucune fonction de production nommée', () => {
    const r = test_.hosting.rewrites;
    assert.deepEqual(r.map((x) => x.source).sort(), ['/base-porte/**', '/espace/**']);
    const serveurs = r.filter((x) => x.run || x.function || x.destination?.startsWith?.('http'));
    assert.equal(serveurs.length, 1);
    assert.equal(serveurs[0].run.serviceId, 'baseportetest');
    assert.equal(serveurs[0].run.region, 'europe-west9');
    const texte = JSON.stringify(test_).toLowerCase();
    for (const nom of exportsProd) assert.ok(!new RegExp(`"(serviceid|functionid)":\\s*"${nom}"`).test(texte), `${nom} (fonction de production) ne doit pas être nommée`);
    for (const interdite of ['/mcp', '/oauth', '/porte"', '/depot', '/tableau-de-bord', '.well-known']) assert.ok(!texte.includes(interdite), `${interdite} ne doit pas être exposé sur le test`);
  });
  test('S8.2 le serveur du service ciblé est bien celui de la fonction `basePorteTest` (Cloud Run met le nom en minuscules)', () => {
    assert.ok(index.includes('export const basePorteTest ='));
    assert.equal(test_.hosting.rewrites.find((x) => x.run).run.serviceId, 'basePorteTest'.toLowerCase());
  });
  test('S8.3 le site de test est désigné par une CIBLE Hosting (le nom réel « <projet>-test » est donné par la publication : aucun nom de client dans le dépôt public), publié avec les mêmes fichiers et les mêmes en-têtes que la production, sans se publier lui-même', () => {
    assert.equal(test_.hosting.target, 'serveur-test');
    assert.equal(test_.hosting.site, undefined, 'aucun nom de site écrit dans le dépôt');
    assert.equal(test_.hosting.public, prod.hosting.public);
    assert.deepEqual(test_.hosting.headers, prod.hosting.headers);
    for (const motif of prod.hosting.ignore) assert.ok(test_.hosting.ignore.includes(motif), `${motif} : ignoré en production, il doit l'être sur le test`);
    assert.ok(test_.hosting.ignore.includes('firebase.*.json'), 'firebase.serveur-test.json est couvert par firebase.*.json');
    assert.ok(test_.hosting.ignore.includes('outils/**'), 'connexion-base.exemple.json est couvert par outils/**');
    assert.deepEqual(test_.functions, prod.functions, 'sans cette section, la porte de test n\'est jamais publiée (la cible « --only » la limite à elle seule)');
    assert.equal(test_.firestore, undefined);
  });
  test('S8.4 firebase.json (production) ne connaît NI le site de test, NI la porte de test, NI le fichier de connexion du site (verrou C8)', () => {
    const texte = JSON.stringify(prod).toLowerCase();
    for (const motif of ['baseportetest', 'base-porte', 'serveur-test', 'connexion-base', '"site"', '"target"']) assert.ok(!texte.includes(motif), `${motif} ne doit pas entrer dans firebase.json`);
    assert.deepEqual(prod.hosting.rewrites.map((x) => x.source), ['/espace/**', '/mcp', '/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp', '/.well-known/oauth-authorization-server', '/oauth/**', '/assistant', '/.well-known/oauth-protected-resource/assistant', '/.well-known/oauth-authorization-server/assistant', '/porte', '/depot/**', '/tableau-de-bord']);
  });
  test('S8.5b la configuration du site de test est à la racine (firebase.serveur-test.json, jamais publiée : firebase.*.json est ignoré par la production ET par le test) ; l\'exemple de connexion vit dans outils/serveur-test/ (dossier non publié) ; aucun connexion-base.json réel dans le dépôt', () => {
    assert.ok(prod.hosting.ignore.includes('firebase.*.json'));
    assert.ok(prod.hosting.ignore.includes('outils/**'));
    assert.throws(() => lire('outils/serveur-test/firebase.serveur-test.json'), /ENOENT/, 'une seule copie de la configuration, à la racine');
    for (const f of ['connexion-base.json', 'outils/serveur-test/connexion-base.json']) assert.throws(() => lire(f), /ENOENT/, `${f} ne doit jamais être commité`);
    assert.doesNotThrow(() => lire('outils/serveur-test/connexion-base.exemple.json'));
  });
  test('S8.5 le fichier de connexion du site n\'est jamais commité (adresse, clé et espace de CE site) ; seul un exemple vide de valeurs vit dans le dépôt', () => {
    assert.match(lire('.gitignore'), /^connexion-base\.json$/m);
    const exemple = JSON.parse(lire('outils/serveur-test/connexion-base.exemple.json'));
    assert.deepEqual(Object.keys(exemple).sort(), ['adresseBase', 'clePublique', 'espace']);
    assert.equal(exemple.adresseBase, PREFIXE_PORTE_SITE);
    assert.match(exemple.clePublique, /^</);
    assert.match(exemple.espace, /^</);
  });
});
