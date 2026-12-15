// Se connecter sans compte Google (11/12/2026), partie sans navigateur : la règle des fournisseurs, les décisions de l'écran, la page OAuth et les DEUX
// routeurs OAuth, éteint puis allumé. Les numéros sont ceux des critères d'acceptation (docs/connexion-sans-google.md).
// Parcours dans le navigateur : tests/e2e/connexion-sans-google.spec.js.
import './_fiche-essai.js';
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { moyensAllumes, fournisseursAcceptes, autreMoyenAllume } from '../js/os/connexion-moyens.js';
import * as L from '../js/os/connexion-logique.js';
import { etapesDeConnexion, MODE_EMPLOI, MODE_EMPLOI_RACINE } from '../js/modules/mcp/logique.js';
import { creerRouteurOauth } from '../functions/src/oauth/routeur.js';
import { creerRouteurOauthClients } from '../functions/src/clients/routeur-oauth.js';
import { creerEspaces } from '../functions/src/clients/espaces.js';
import { creerLecteurMoyens, DUREE_CACHE_MOYENS_MS, DELAI_LECTURE_MOYENS_MS } from '../functions/src/oauth/moyens.js';
import { pageAutorisation, aideLienEmail } from '../functions/src/oauth/page.js';
import { pageAutorisationClient } from '../functions/src/clients/page.js';
import { creerAccesMemoire } from '../functions/src/coeur/donnees.js';

const RACINE = fileURLToPath(new URL('..', import.meta.url));
const ALLUME = ['microsoft', 'lienEmail'];
const CALLBACK = 'https://claude.ai/api/mcp/auth_callback';
const DEMANDE = { client_id: 'cli_essai', redirect_uri: CALLBACK, code_challenge: 'a'.repeat(43) };
const ESPACE = { client: 'a', marque: { nom: 'Cabinet Alpha', couleur: '#336699', logo: null } };

describe('La règle unique des fournisseurs', () => {
  test('1 éteint par défaut : champ absent, illisible ou mal formé = Google seul', () => {
    for (const valeur of [undefined, null, '', 'microsoft', { microsoft: true }, [], ['Microsoft'], ['autre'], true]) {
      assert.deepEqual(fournisseursAcceptes(moyensAllumes(valeur)), ['google.com'], JSON.stringify(valeur));
      assert.equal(autreMoyenAllume(moyensAllumes(valeur)), false);
    }
    assert.deepEqual(fournisseursAcceptes(undefined), ['google.com']);
  });
  test('2 allumé : chaque moyen ajoute son fournisseur, et lui seul', () => {
    assert.deepEqual(fournisseursAcceptes(moyensAllumes(['microsoft'])), ['google.com', 'microsoft.com']);
    assert.deepEqual(fournisseursAcceptes(moyensAllumes(['lienEmail'])), ['google.com', 'password']);
    assert.deepEqual(fournisseursAcceptes(moyensAllumes(ALLUME)), ['google.com', 'microsoft.com', 'password']);
  });
  test('1 serveur : lecture de reglages_maison/public avec un cache court ; absente ou en panne = éteint, une panne n’est pas gardée', async () => {
    let fiche = { mode_crm: true };
    let panne = false;
    let heure = 0;
    let lectures = 0;
    const lire = creerLecteurMoyens({ donnees: { document: async (c, id) => { lectures += 1; assert.equal(`${c}/${id}`, 'reglages_maison/public'); if (panne) throw new Error('panne'); return fiche; } }, maintenant: () => heure });
    assert.equal(await lire(), undefined);
    fiche = { connexion: ALLUME };
    assert.equal(await lire(), undefined, 'cache');
    heure += DUREE_CACHE_MOYENS_MS + 1;
    assert.deepEqual(await lire(), ALLUME);
    heure += DUREE_CACHE_MOYENS_MS + 1;
    panne = true;
    assert.equal(await lire(), undefined, 'panne : éteint, même si c’était allumé');
    panne = false;
    assert.deepEqual(await lire(), ALLUME, 'la panne n’a pas été gardée');
    assert.equal(lectures, 4);
  });
  test('1 serveur : une lecture trop lente (plus de 2 s) = éteint, et ce n’est pas gardé', async () => {
    assert.equal(DELAI_LECTURE_MOYENS_MS, 2000);
    let lente = true;
    let lectures = 0;
    let minuteur;
    const lire = creerLecteurMoyens({ delaiMs: 20, donnees: { document: () => { lectures += 1; return lente ? new Promise((ok) => { minuteur = setTimeout(() => ok({ connexion: ALLUME }), 5000); }) : Promise.resolve({ connexion: ALLUME }); } } });
    const debut = Date.now();
    assert.equal(await lire(), undefined);
    assert.ok(Date.now() - debut < 2000, 'on n’a pas attendu la base');
    clearTimeout(minuteur);
    lente = false;
    assert.deepEqual(await lire(), ALLUME, 'la lecture suivante relit');
    assert.equal(lectures, 2);
  });
  test('1 serveur : aucune variable d’environnement ni paramètre d’adresse n’allume ; la plateforme des clients n’injecte rien', () => {
    for (const f of ['functions/src/oauth/moyens.js', 'js/os/connexion-moyens.js']) assert.doesNotMatch(readFileSync(join(RACINE, f), 'utf8'), /process\.env|searchParams/);
    for (const f of ['functions/src/index.js', 'functions-plateforme/src/mcp-clients.js']) assert.doesNotMatch(readFileSync(join(RACINE, f), 'utf8'), /lireMoyens/);
    const script = readFileSync(join(RACINE, 'scripts/preparer-fonctions.js'), 'utf8');
    assert.equal((script.match(/'connexion-moyens\.js', 'version\.json'|'village-jeu-regles\.js', 'connexion-moyens\.js'\]/g) || []).length, 2, 'les deux listes de copie');
  });
});

describe('Écran : décisions et adresses', () => {
  test('3 l’adresse de retour du lien est toujours la racine de l’application, avec l’espace seulement', () => {
    const origine = 'https://exemple.web.app';
    assert.equal(L.adresseRetourLien({ origine }), `${origine}/`);
    assert.equal(L.adresseRetourLien({ origine, client: 'atelier' }), `${origine}/?espace=atelier`);
    for (const client of ['../oauth', 'a/b', 'A B', 'x?y=1', '']) assert.equal(L.adresseRetourLien({ origine, client }), `${origine}/`, client);
  });
  test('3 retour du lien : reconnu, espace retrouvé, code retiré de l’adresse', () => {
    const href = 'https://exemple.web.app/?espace=atelier&apiKey=k&oobCode=abc&mode=signIn&lang=fr#/espace/atelier';
    assert.equal(L.adresseDeLien(href), true);
    assert.equal(L.adresseDeLien('https://exemple.web.app/?mode=signIn'), false);
    assert.equal(L.espaceDuLien(href), 'atelier');
    assert.equal(L.espaceDuLien('https://exemple.web.app/?mode=signIn&oobCode=a', { client: 'ferme' }), 'ferme');
    assert.equal(L.espaceDuLien('https://exemple.web.app/?espace=..%2Fx', { client: 'ferme' }), null);
    assert.equal(L.adresseSansLien(href), '/#/espace/atelier');
    assert.equal(L.adresseSansLien('https://exemple.web.app/?emulateurs=1&oobCode=a&mode=signIn&continueUrl=x'), '/?emulateurs=1');
  });
  test('3 messages clairs : lien expiré, déjà utilisé, mauvaise adresse, quota ; une adresse inconnue ne se devine pas', () => {
    assert.deepEqual(L.erreurFinDeLien('auth/expired-action-code'), { message: L.MESSAGE_LIEN_EXPIRE, lienPerdu: true });
    assert.deepEqual(L.erreurFinDeLien('auth/invalid-action-code'), { message: L.MESSAGE_LIEN_UTILISE, lienPerdu: true });
    assert.deepEqual(L.erreurFinDeLien('auth/invalid-email'), { message: L.MESSAGE_MAUVAISE_ADRESSE, lienPerdu: false });
    assert.equal(L.messageErreurEnvoi('auth/quota-exceeded'), L.MESSAGE_QUOTA);
    assert.equal(L.messageErreurEnvoi('auth/invalid-email'), L.MESSAGE_ADRESSE_INVALIDE);
    for (const code of ['auth/admin-restricted-operation', 'auth/user-disabled', 'auth/user-not-found']) assert.equal(L.messageErreurEnvoi(code), null, `${code} : même message qu’un envoi réussi`);
  });
  test('3 lien ouvert alors qu’un compte est déjà connecté : un message, sauf si le lien a été demandé pour ce même compte', () => {
    assert.equal(L.avisLienDejaConnecte('a@exemple.test', 'A@exemple.test '), null);
    for (const duLien of ['b@exemple.test', undefined, '']) assert.match(L.avisLienDejaConnecte('a@exemple.test', duLien), /déjà connecté avec a@exemple\.test.*n’a pas été utilisé/);
  });
  test('4 Microsoft à l’adresse non prouvée : vers le lien, ou refus normal si le lien est éteint', () => {
    const cas = (fournisseur, emailVerifie, m) => L.decisionMicrosoft({ fournisseur, emailVerifie, moyens: moyensAllumes(m) });
    assert.equal(cas('microsoft.com', false, ALLUME), 'lien');
    assert.equal(cas('microsoft.com', false, ['microsoft']), 'refus');
    assert.equal(cas('microsoft.com', true, ALLUME), null);
    assert.equal(cas('google.com', false, ALLUME), null);
  });
  test('4 aucun code n’envoie d’e-mail de vérification, ne force emailVerified ni ne lie des comptes', () => {
    const fichiers = (d) => readdirSync(join(RACINE, d)).flatMap((n) => (statSync(join(RACINE, d, n)).isDirectory() ? fichiers(`${d}/${n}`) : n.endsWith('.js') ? [`${d}/${n}`] : []));
    for (const f of [...fichiers('js'), ...fichiers('functions/src'), ...fichiers('functions-plateforme/src')]) {
      assert.doesNotMatch(readFileSync(join(RACINE, f), 'utf8'), /sendEmailVerification\s*\(|generateEmailVerificationLink|emailVerified:\s*true|linkWith(Popup|Redirect|Credential)/, f);
    }
  });
  test('2 la page « Connecter mon ChatGPT » ne dit plus « Google » seulement quand un autre moyen est allumé', () => {
    assert.equal(etapesDeConnexion(MODE_EMPLOI, false), MODE_EMPLOI);
    for (const etapes of [MODE_EMPLOI, MODE_EMPLOI_RACINE]) assert.doesNotMatch(JSON.stringify(etapesDeConnexion(etapes, true)), /Google/);
  });
});

describe('Page OAuth (les deux)', () => {
  let avant;
  before(() => { avant = process.env.GCLOUD_PROJECT; process.env.GCLOUD_PROJECT = 'chevalier-ia-app'; }); // la page d'un client lit l'adresse de son site
  after(() => { process.env.GCLOUD_PROJECT = avant ?? ''; });
  const pages = (moyens) => [pageAutorisation(DEMANDE, { moyens }), pageAutorisationClient(DEMANDE, ESPACE, { moyens })];
  test('1 éteint : Google seul, textes d’avant', () => {
    for (const html of [...pages(moyensAllumes([])), pageAutorisation(DEMANDE), pageAutorisationClient(DEMANDE, ESPACE)]) {
      assert.match(html, /Se connecter avec Google/);
      assert.match(html, /connecte-toi avec ton compte Google\./);
      assert.match(html, /La connexion Google a échoué\. Réessaie\./);
      assert.doesNotMatch(html, /Microsoft|OAuthProvider|aide-lien|lien reçu par e-mail/);
    }
  });
  test('2 allumé : bouton Microsoft et phrase d’aide, sans champ d’adresse ni envoi de lien', () => {
    for (const html of pages(moyensAllumes(ALLUME))) {
      assert.match(html, /id="se-connecter-microsoft">Se connecter avec Microsoft</);
      assert.ok(html.includes(aideLienEmail(true).replaceAll("'", '&#39;')));
      assert.match(html, /new OAuthProvider\('microsoft\.com'\)/);
      assert.doesNotMatch(html, /<input|<form|sendSignInLinkToEmail|signInWithEmailLink|sendEmailVerification/);
    }
  });
  test('2 lien allumé sans Microsoft : la phrase d’aide ne cite pas Microsoft', () => {
    for (const html of pages(moyensAllumes(['lienEmail']))) {
      assert.match(html, /Pas de compte Google \? Connecte-toi/);
      assert.doesNotMatch(html, /Microsoft/);
    }
    assert.match(aideLienEmail(true), /^Pas de compte Google ou Microsoft \?/);
  });
  test('2 le script de la page reste du JavaScript valide dans les quatre réglages', async () => {
    const { Script } = await import('node:vm');
    for (const m of [[], ['microsoft'], ['lienEmail'], ALLUME]) {
      const script = pageAutorisation(DEMANDE, { moyens: moyensAllumes(m) }).split('<script type="module">')[1].split('</script>')[0];
      new Script(`(async () => {${script.replace(/^import .*$/gm, '')}\n})`);
    }
  });
});

// ---------------------------------------------------------------- les deux routeurs

const JERO = 'jerome.chevalier@gmail.com';
const ALICE = 'alice@exemple.test';
const identites = (autorise, intrus) => ({
  GOOGLE: { email: autorise, emailVerifie: true, fournisseur: 'google.com' },
  MICROSOFT: { email: autorise, emailVerifie: true, fournisseur: 'microsoft.com' },
  LIEN: { email: autorise, emailVerifie: true, fournisseur: 'password' },
  'MICROSOFT-NON-VERIFIE': { email: autorise, emailVerifie: false, fournisseur: 'microsoft.com' },
  'LIEN-NON-VERIFIE': { email: autorise, emailVerifie: false, fournisseur: 'password' },
  'MICROSOFT-INTRUS': { email: intrus, emailVerifie: true, fournisseur: 'microsoft.com' },
  'LIEN-INTRUS': { email: intrus, emailVerifie: true, fournisseur: 'password' },
  FACEBOOK: { email: autorise, emailVerifie: true, fournisseur: 'facebook.com' },
});

function criteres(nom, { projet, origine, chemin, autorise, creer }) {
  describe(nom, () => {
    let serveur, base, allumes, avant;
    before(async () => {
      avant = process.env.GCLOUD_PROJECT;
      process.env.GCLOUD_PROJECT = projet;
      const table = identites(autorise, 'intrus@exemple.test');
      const routeur = creer({ verifierIdToken: async (j) => { if (!table[j]) throw new Error('invalide'); return table[j]; }, lireMoyens: async () => allumes });
      serveur = createServer((req, res) => {
        const morceaux = [];
        req.on('data', (m) => morceaux.push(m));
        req.on('end', async () => {
          const t = Buffer.concat(morceaux).toString('utf8');
          req.body = t ? JSON.parse(t) : undefined;
          if (!(await routeur.traiter(req, res, {}))) { res.writeHead(404); res.end(); }
        });
      });
      await new Promise((ok) => serveur.listen(0, '127.0.0.1', ok));
      base = `http://127.0.0.1:${serveur.address().port}`;
    });
    after(() => { serveur.close(); process.env.GCLOUD_PROJECT = avant; });

    const approuver = async (idToken) => {
      const challenge = createHash('sha256').update(randomBytes(32).toString('base64url')).digest('base64url');
      const r = await fetch(`${base}${chemin}/approve`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origine() }, body: JSON.stringify({ client_id: 'cli_essai', redirect_uri: CALLBACK, code_challenge: challenge, decision: 'allow', id_token: idToken }) });
      return { statut: r.status, corps: await r.json() };
    };
    const page = async () => (await fetch(`${base}${chemin}/authorize?${new URLSearchParams({ ...DEMANDE, response_type: 'code', code_challenge_method: 'S256' })}`)).text();

    test('5 éteint : Google accepté, microsoft.com et password refusés', async () => {
      for (const valeur of [undefined, [], 'microsoft']) {
        allumes = valeur;
        assert.equal((await approuver('GOOGLE')).statut, 200);
        for (const j of ['MICROSOFT', 'LIEN', 'FACEBOOK']) assert.equal((await approuver(j)).statut, 403, j);
        assert.doesNotMatch(await page(), /Se connecter avec Microsoft/);
      }
    });
    test('5 allumé : microsoft.com et password acceptés si e-mail vérifié et compte autorisé', async () => {
      allumes = ALLUME;
      for (const j of ['GOOGLE', 'MICROSOFT', 'LIEN']) {
        const r = await approuver(j);
        assert.equal(r.statut, 200, `${j} ${JSON.stringify(r.corps)}`);
        assert.match(r.corps.redirect, /code=cia_c_/);
      }
      assert.match(await page(), /Se connecter avec Microsoft/);
    });
    test('5 allumé : e-mail non vérifié et compte non autorisé toujours refusés, même refus neutre', async () => {
      allumes = ALLUME;
      const messages = new Set();
      for (const j of ['MICROSOFT-NON-VERIFIE', 'LIEN-NON-VERIFIE', 'MICROSOFT-INTRUS', 'LIEN-INTRUS', 'FACEBOOK']) {
        const r = await approuver(j);
        assert.equal(r.statut, 403, j);
        assert.equal(r.corps.redirect, undefined);
        messages.add(r.corps.message);
      }
      assert.equal(messages.size, 1);
      assert.doesNotMatch([...messages][0], /Google/);
    });
    test('5 un seul moyen allumé n’ouvre pas l’autre', async () => {
      allumes = ['microsoft'];
      assert.equal((await approuver('LIEN')).statut, 403);
      allumes = ['lienEmail'];
      assert.equal((await approuver('MICROSOFT')).statut, 403);
    });
  });
}

criteres('Routeur OAuth de la maison (oauth/routeur.js)', {
  projet: 'chevalier-ia-os', origine: () => 'https://chevalier-ia-os.web.app', chemin: '/oauth', autorise: JERO,
  creer: (options) => creerRouteurOauth({ donnees: creerAccesMemoire({}), limitePostParMinute: 1_000_000, ...options }),
});
criteres('Routeur OAuth des clients (clients/routeur-oauth.js)', {
  projet: 'chevalier-ia-app', origine: () => 'https://chevalier-ia-app.web.app', chemin: '/oauth/a', autorise: ALICE,
  creer: (options) => {
    const donnees = creerAccesMemoire({
      marques: [{ id: 'a', actif: true, nom: 'Cabinet Alpha', couleur: '#336699' }],
      clients: [{ id: 'a', modules: { affaires: true, mcp: true } }],
      'clients/a/membres': [{ id: ALICE, role: 'editeur' }],
    });
    return creerRouteurOauthClients({ donnees, espaces: creerEspaces({ donnees }), limitePostParMinute: 1_000_000, ...options });
  },
});

// ---------------------------------------------------------------- ce que porte le jeton d'un lien e-mail

describe('Jeton d’un lien e-mail (émulateur Auth)', () => {
  const hote = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  test('5 un lien e-mail donne sign_in_provider « password », e-mail vérifié', { skip: !hote && 'sans émulateur Auth' }, async () => {
    const email = `lien-${randomBytes(6).toString('hex')}@exemple.test`;
    const projet = 'demo-chevalier-ia-os';
    const appel = async (action, corps) => {
      const r = await fetch(`http://${hote}/identitytoolkit.googleapis.com/v1/accounts:${action}?key=cle-factice-emulateurs`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) });
      assert.equal(r.status, 200, await r.clone().text());
      return r.json();
    };
    await appel('sendOobCode', { requestType: 'EMAIL_SIGNIN', email, continueUrl: 'http://localhost/', canHandleCodeInApp: true });
    const { oobCodes } = await (await fetch(`http://${hote}/emulator/v1/projects/${projet}/oobCodes`)).json();
    const { oobCode } = oobCodes.filter((c) => c.email === email).at(-1);
    const { idToken } = await appel('signInWithEmailLink', { email, oobCode });
    const jeton = JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url').toString('utf8'));
    assert.equal(jeton.firebase.sign_in_provider, 'password');
    assert.equal(jeton.email_verified, true);
  });

  test('4 bis comportement de l’émulateur, différent du vrai Firebase d’après la doc : un compte à mot de passe non vérifié garde son mot de passe après un lien sur la même adresse', { skip: !hote && 'sans émulateur Auth' }, async () => {
    const email = `mdp-${randomBytes(6).toString('hex')}@exemple.test`;
    const motDePasse = randomBytes(12).toString('base64url');
    const appel = async (action, corps) => {
      const r = await fetch(`http://${hote}/identitytoolkit.googleapis.com/v1/accounts:${action}?key=cle-factice-emulateurs`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) });
      return { statut: r.status, corps: await r.json() };
    };
    const lire = (t) => JSON.parse(Buffer.from(t.split('.')[1], 'base64url').toString('utf8'));
    assert.equal((await appel('signUp', { email, password: motDePasse, returnSecureToken: true })).statut, 200); // « l'attaquant », avant la personne
    assert.equal((await appel('sendOobCode', { requestType: 'EMAIL_SIGNIN', email, continueUrl: 'http://localhost/', canHandleCodeInApp: true })).statut, 200);
    const { oobCodes } = await (await fetch(`http://${hote}/emulator/v1/projects/demo-chevalier-ia-os/oobCodes`)).json();
    assert.equal((await appel('signInWithEmailLink', { email, oobCode: oobCodes.filter((c) => c.email === email).at(-1).oobCode })).statut, 200); // la personne
    const ensuite = await appel('signInWithPassword', { email, password: motDePasse, returnSecureToken: true });
    console.log('4 bis (émulateur, mot de passe) : connexion après le lien :', ensuite.statut, ensuite.statut === 200 ? `email_verified=${lire(ensuite.corps.idToken).email_verified}` : ensuite.corps.error?.message);
    assert.equal(ensuite.statut, 200);
    assert.equal(lire(ensuite.corps.idToken).email_verified, true);
  });
});
