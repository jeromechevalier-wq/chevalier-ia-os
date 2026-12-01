// Robot « démo du devis vocal » (brief A4, contrôle réduit) : règles pures et appels n8n. Sans réseau, sans secret, sans navigateur.
// Lancer : node --test tests/robot-demo-vocal-regles.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ErreurRobot } from '../scripts/robots/commun/journal.js';
import {
  METIERS, PAGES_PROPRES, PISTES, adresseCatalogue, adressePage, causeN8n, exemplePour, metierDuPassage, numeroDuPassage, piste, prochainMetier,
  reperesPage, totalDansReponse, verdict, verifierBrouillon, verifierReponse,
} from '../scripts/robots/demo-vocal/regles.js';
import { construireAppelN8n, creerClientN8n, normaliser, PLAFOND_APPELS_HTTP, PLAFOND_MESSAGES } from '../scripts/robots/demo-vocal/n8n.js';
import { lireSante } from '../scripts/robots/demo-vocal/site.js';
import { lireSecretsDemo } from '../scripts/robots/demo-vocal/secrets.js';
import { API, CATALOGUE, ENTETE, REPONSE1, REPONSE2, SECRET, WEBHOOK, fauxFetch, fauxGoogle, journalMemoire } from './_robot-demo-vocal-monde.js';

const utc = (a, m, j) => new Date(Date.UTC(a, m - 1, j, 9));
const ErreurCode = (code) => (e) => e instanceof ErreurRobot && e.code === code && e.message === code;

test('R1 rotation : un métier différent le 1er et le 16 ; 19 passages de suite couvrent les 19 métiers ; forçage ; métier inconnu refusé (E_METIER)', () => {
  assert.equal(METIERS.length, 19);
  assert.equal(new Set(METIERS).size, 19);
  assert.deepEqual(METIERS.slice(0, 6), [...PAGES_PROPRES]);
  assert.notEqual(metierDuPassage(utc(2026, 12, 1)), metierDuPassage(utc(2026, 12, 16)));
  assert.equal(metierDuPassage(utc(2026, 12, 15)), metierDuPassage(utc(2026, 12, 1)));
  const vus = new Set();
  let d = utc(2026, 12, 1);
  for (let i = 0; i < 19; i++) { vus.add(metierDuPassage(d)); d = d.getUTCDate() >= 16 ? utc(d.getUTCFullYear(), d.getUTCMonth() + 2, 1) : utc(d.getUTCFullYear(), d.getUTCMonth() + 1, 16); }
  assert.equal(vus.size, 19);
  assert.equal(numeroDuPassage(utc(2027, 1, 1)), numeroDuPassage(utc(2026, 12, 16)) + 1, 'le 1er janvier suit le 16 décembre');
  assert.equal(prochainMetier(utc(2026, 12, 1)), metierDuPassage(utc(2026, 12, 16)));
  assert.equal(prochainMetier(utc(2026, 12, 16)), metierDuPassage(utc(2027, 1, 1)));
  assert.equal(metierDuPassage(utc(2026, 12, 1), 'vitrier'), 'vitrier');
  assert.equal(metierDuPassage(utc(2026, 12, 1), '  '), metierDuPassage(utc(2026, 12, 1)), 'forçage vide = rotation');
  assert.throws(() => metierDuPassage(utc(2026, 12, 1), 'boulanger'), ErreurCode('E_METIER'));
  // Adresses : page propre pour les 6, page générale sinon ; catalogue sur le chemin publié.
  const base = 'https://site.exemple.test/solutions/devis-vocal';
  assert.equal(adressePage(base, 'plombier'), 'https://site.exemple.test/solutions/devis-vocal/plombier/');
  assert.equal(adressePage(base, 'vitrier'), 'https://site.exemple.test/solutions/devis-vocal/');
  assert.equal(adresseCatalogue(base, 'vitrier'), 'https://site.exemple.test/solutions/devis-vocal/catalogues/vitrier.json');
  assert.throws(() => adressePage('http://site.exemple.test/', 'vitrier'), ErreurCode('E_REGLAGE'));
  assert.throws(() => adressePage(undefined, 'vitrier'), ErreurCode('E_REGLAGE'));
});

test('R2 santé : 200 + n8nConnected + clé anti-robot → ✓ ; false, 5xx, délai ou clé anti-robot vide → ✗ avec la bonne piste', async () => {
  const sante = async (s) => lireSante({ fetch: fauxFetch({ sante: s }).fetch, api: API });
  assert.deepEqual(await sante({ status: 200, corps: { n8nConnected: true, turnstileSitekey: 'cle' } }), { ok: true });
  const faux = await sante({ status: 200, corps: { n8nConnected: false, turnstileSitekey: 'cle' } });
  assert.equal(faux.cause, 'n8n_deconnecte');
  assert.match(PISTES[faux.cause].piste, /Réglage du serveur Cloud Run perdu/);
  const cinq = await sante({ status: 503, corps: { error: 'x' } });
  assert.equal(cinq.cause, 'sante_http');
  assert.match(PISTES[cinq.cause].piste, /Serveur Cloud Run éteint ou fermé/);
  const delai = await sante(Object.assign(new Error('délai'), { name: 'TimeoutError' }));
  assert.equal(delai.cause, 'sante_http');
  for (const cle of [null, '', '  ', undefined]) {
    const r = await sante({ status: 200, corps: { n8nConnected: true, turnstileSitekey: cle } });
    assert.equal(r.cause, 'antirobot_absent', String(cle));
    assert.match(PISTES[r.cause].piste, /anti-robot/);
  }
  // La santé est un GET, sans suivre de redirection, à l'adresse API + /api/health.
  const m = fauxFetch();
  await lireSante({ fetch: m.fetch, api: `${API}/` });
  assert.deepEqual(m.appels.map((a) => [a.method, a.url, a.redirect]), [['GET', `${API}/api/health`, 'error']]);
});

test('R4 appel n8n : champs exacts du serveur de la démo ; nom d\'en-tête lu dans le secret Google', async () => {
  const p1 = construireAppelN8n({ premier: true, sessionId: 's-1', metierId: 'electricien', catalogue: CATALOGUE, message: '  Ajoute « x » pour 1 unité.  ' });
  assert.deepEqual(p1, {
    type: 'message', premier_appel: true, session_id: 's-1', metier_id: 'electricien', metier: 'Électricien', catalogue_json: CATALOGUE,
    message: 'Ajoute « x » pour 1 unité.', environnement: 'demonstration', envoi_email_autorise: false,
  });
  const p2 = construireAppelN8n({ premier: false, sessionId: 's-1', metierId: 'electricien', catalogue: CATALOGUE, message: 'y' });
  assert.equal(p2.premier_appel, false);
  assert.equal(p2.catalogue_json, CATALOGUE, 'catalogue entier à chaque appel');
  // Messages fabriqués comme la page (copie de exampleFor).
  assert.equal(exemplePour({ nom: 'A', unite: 'u' }), 'Ajoute « A » pour 1 unité.');
  assert.equal(exemplePour({ nom: 'B', unite: 'm²' }), 'Ajoute « B » pour une surface de 4 m par 3 m.');
  assert.equal(exemplePour({ nom: 'C', unite: 'ml' }), 'Ajoute « C » pour 8 ml.');
  assert.equal(exemplePour({ nom: 'D', unite: 'm³' }), 'Ajoute « D » pour 3 m³.');
  assert.equal(exemplePour({ nom: 'E', unite: 'ens' }), 'Ajoute « E » pour 1 ens.');
  // Normalisation : copie de normalize.
  assert.deepEqual(normaliser([{ json: { output: 'o', devis: { lines: [] }, brouillon: { subject: 's' } } }]), { reply: 'o', quote: { lines: [] }, draft: { subject: 's' } });
  assert.deepEqual(normaliser({ x: 1 }), { reply: 'Réponse traitée.', quote: null, draft: null });
  assert.equal(normaliser('texte').reply, 'texte');
  // En-tête : son NOM vient du secret Google { adresse, entete }, le secret partagé en est la valeur.
  const g = fauxGoogle();
  const { journal } = journalMemoire();
  const s = await lireSecretsDemo({ projet: 'projet-piege-demo', journal, client: g.client });
  assert.deepEqual(s, { secret: SECRET, adresse: WEBHOOK, entete: ENTETE });
  assert.deepEqual(g.lus, ['projects/projet-piege-demo/secrets/n8n-secret-partage/versions/latest', 'projects/projet-piege-demo/secrets/OS_DEMO_VOCAL_N8N_WEBHOOK/versions/latest']);
  const m = fauxFetch();
  const c = creerClientN8n({ fetch: m.fetch, adresse: s.adresse, entete: s.entete, secret: s.secret });
  await c.envoyer(p1);
  assert.equal(m.appels[0].method, 'POST');
  assert.equal(m.appels[0].headers[ENTETE], SECRET);
  assert.equal(m.appels[0].redirect, 'error');
  assert.deepEqual(JSON.parse(m.appels[0].body), p1);
  // Secret Google mal formé, adresse non https, en-tête invalide, panne : E_SECRETS, sans détail.
  for (const webhook of ['pas du json', JSON.stringify({ adresse: 'http://x.exemple.test', entete: 'X-A' }), JSON.stringify({ adresse: WEBHOOK, entete: 'X A:' })]) {
    await assert.rejects(lireSecretsDemo({ projet: 'projet-piege-demo', journal, client: fauxGoogle({ webhook }).client }), ErreurCode('E_SECRETS'));
  }
  await assert.rejects(lireSecretsDemo({ projet: 'projet-piege-demo', journal, client: fauxGoogle({ panne: new Error('permission refusée pour robot@projet-piege-demo') }).client }), ErreurCode('E_SECRETS'));
  await assert.rejects(lireSecretsDemo({ projet: '', journal, client: g.client }), ErreurCode('E_SECRETS'));
});

test('R5 économie : 2 messages au plus, 3 appels HTTP au plus ; une seule nouvelle tentative par passage, sur coupure réseau ou délai, jamais sur un code HTTP', async () => {
  const reseau = () => new TypeError('fetch failed vers hote-webhook-piege');
  const delai = () => Object.assign(new Error('délai'), { name: 'TimeoutError' });
  const ok1 = { status: 200, corps: REPONSE1 }, ok2 = { status: 200, corps: REPONSE2 };
  const client = (n8n) => { const m = fauxFetch({ n8n }); return { m, c: creerClientN8n({ fetch: m.fetch, adresse: WEBHOOK, entete: ENTETE, secret: SECRET }) }; };
  assert.equal(PLAFOND_MESSAGES, 2);
  assert.equal(PLAFOND_APPELS_HTTP, 3);
  // Cas normal : 2 messages, 2 appels ; un 3e message est refusé sans appel.
  let { m, c } = client([ok1, ok2]);
  await c.envoyer({}); await c.envoyer({});
  await assert.rejects(c.envoyer({}), ErreurCode('E_PLAFOND'));
  assert.equal(m.appels.length, 2);
  // Coupure puis réponse : une nouvelle tentative, 3 appels pour 2 messages.
  ({ m, c } = client([reseau(), ok1, ok2]));
  await c.envoyer({}); await c.envoyer({});
  assert.deepEqual([m.appels.length, c.appels, c.nouvellesTentatives], [3, 3, 1]);
  // Délai dépassé deux fois : une seule nouvelle tentative, puis E_N8N (cause délai).
  ({ m, c } = client([delai(), delai()]));
  await assert.rejects(c.envoyer({}), (e) => e.code === 'E_N8N' && e.details.cause === 'delai');
  assert.equal(m.appels.length, 2);
  // Coupure au message 1 (tentative refaite), coupure au message 2 : plus de tentative, 3 appels en tout.
  ({ m, c } = client([reseau(), ok1, reseau(), ok2]));
  await c.envoyer({});
  await assert.rejects(c.envoyer({}), (e) => e.code === 'E_N8N' && e.details.cause === 'reseau');
  assert.equal(m.appels.length, 3);
  // Code HTTP : aucune nouvelle tentative.
  for (const status of [500, 502, 504, 402, 429]) {
    ({ m, c } = client([{ status, corps: 'erreur' }, ok1]));
    await assert.rejects(c.envoyer({}), (e) => e.code === 'E_N8N' && e.details.statut === status);
    assert.equal(m.appels.length, 1, String(status));
  }
});

test('R6 verdict du devis : 1 puis 2 lignes ; total ≠ total dit → total_faux ; sans total dit → comparé à la somme ; question au lieu de ligne → PROBLÈME', () => {
  assert.equal(verifierReponse(1, REPONSE1).ok, true);
  const v2 = verifierReponse(2, REPONSE2);
  assert.deepEqual([v2.ok, v2.lignes, v2.total, v2.totalDit, v2.comparaison], [true, 2, 656.1, 656.1, 'reponse']);
  const faux = verifierReponse(2, { ...REPONSE2, reply: 'Le total du devis est de 700,00 € HT.' });
  assert.deepEqual([faux.ok, faux.cause], [false, 'total_faux']);
  assert.match(PISTES.total_faux.piste, /Calcul ou affichage faux/);
  const somme = verifierReponse(2, { ...REPONSE2, reply: 'C\'est fait.' });
  assert.deepEqual([somme.ok, somme.comparaison, somme.totalDit], [true, 'somme', 656.1]);
  const sommeFausse = verifierReponse(2, { ...REPONSE2, reply: 'C\'est fait.', quote: { ...REPONSE2.quote, total_ht: 1 } });
  assert.deepEqual([sommeFausse.ok, sommeFausse.cause, sommeFausse.comparaison], [false, 'total_faux', 'somme']);
  const sansTotal = verifierReponse(2, { ...REPONSE2, quote: { lines: REPONSE2.quote.lines } });
  assert.deepEqual([sansTotal.ok, sansTotal.total, sansTotal.totalAbsentDuDevis], [true, 656.1, true], 'sans total_ht : somme des lignes, et c\'est dit');
  assert.equal(verifierReponse(2, REPONSE2).totalAbsentDuDevis, false);
  const rien = verifierReponse(2, { ...REPONSE2, reply: 'C\'est fait.', quote: { lines: REPONSE2.quote.lines, total_ht: null } });
  assert.deepEqual([rien.ok, rien.cause, rien.comparaison], [false, 'total_non_verifiable', 'aucune'], 'aucun total : jamais un ✓');
  assert.match(PISTES.total_non_verifiable.casse, /pas pu être vérifié/);
  const question = verifierReponse(1, { reply: 'Voulez-vous que j\'ajoute la prise ?', quote: null, draft: null });
  assert.deepEqual([question.ok, question.cause], [false, 'devis_vide']);
  assert.equal(verifierReponse(1, { ...REPONSE2 }).cause, 'nombre_lignes');
  // Le DERNIER « total … € HT », écrit à la française.
  assert.equal(totalDansReponse('Ligne : 372,80 € HT. Le total du devis est de 1 234,56 € HT. Puis le total est de 2 000,10 € HT.'), 2000.1);
  assert.equal(totalDansReponse('Total : 656.10 € HT'), 656.1);
  assert.equal(totalDansReponse('Total 1 234,5 € HT'), 1234.5);
  assert.equal(totalDansReponse('aucun montant'), null);
});

test('R7 e-mail préparé : présent avec objet et corps → ✓ ; absent ou vide → ✗', () => {
  assert.deepEqual(verifierBrouillon({ subject: 'Devis', body: 'Bonjour' }), { ok: true });
  assert.deepEqual(verifierBrouillon({ objet: 'Devis', corps: 'Bonjour' }), { ok: true });
  for (const d of [null, undefined, {}, { subject: 'Devis' }, { subject: ' ', body: 'x' }, { subject: 'x', body: '' }]) {
    assert.deepEqual(verifierBrouillon(d), { ok: false, cause: 'brouillon_absent' }, JSON.stringify(d));
  }
  assert.match(PISTES.brouillon_absent.casse, /e-mail préparé/);
});

test('R8 pistes : chaque ligne du tableau « Si ça casse » donne la bonne piste', () => {
  const cas = [
    [{ cause: 'http', statut: 502 }, 'n8n_panne', /n8n en panne ou workflow dépublié/],
    [{ cause: 'http', statut: 504 }, 'n8n_panne', /n8n en panne/],
    [{ cause: 'delai' }, 'n8n_panne', /n8n en panne/],
    [{ cause: 'json' }, 'n8n_panne', /n8n en panne/],
    [{ cause: 'credit', statut: 402 }, 'credit', /Crédit OpenRouter de la démo épuisé/],
    [{ cause: 'reseau' }, 'reseau', /Coupure réseau/],
  ];
  for (const [details, attendu, re] of cas) {
    assert.equal(causeN8n(details), attendu, JSON.stringify(details));
    assert.match(PISTES[attendu].piste, re);
  }
  // Une réponse qui parle de crédit sans ligne → crédit ; devis vide → le modèle n'appelle plus l'outil.
  assert.equal(verifierReponse(1, { reply: 'Erreur 402 : insufficient credits', quote: null }).cause, 'credit');
  assert.match(PISTES.devis_vide.piste, /n'appelle plus l'outil de calcul/);
  assert.match(PISTES.sante_http.piste, /Cloud Run éteint/);
  assert.match(PISTES.n8n_deconnecte.piste, /adresse n8n/);
  assert.match(PISTES.page_changee.piste, /pas forcément une panne/);
  // Une page changée ne se dit pas « démo en panne ».
  assert.ok(!/démo en panne/i.test(PISTES.page_changee.casse + PISTES.page_changee.piste));
  // Première étape en échec ; tout bon → pas de piste, verdict OK.
  const etapes = [{ fait: true, ok: true }, { fait: true, ok: false, cause: 'credit' }, { fait: false, ok: false }];
  assert.equal(piste(etapes).cause, 'credit');
  assert.equal(verdict(etapes), 'PROBLÈME');
  assert.equal(piste([{ fait: true, ok: true }]), null);
  assert.equal(verdict([{ fait: true, ok: true }]), 'OK');
  assert.equal(verdict([]), 'PROBLÈME');
  assert.equal(piste([{ fait: true, ok: false, cause: 'inconnue' }]).piste, PISTES.inattendu.piste);
  // Erreur HTTP 500 dont le corps parle de crédit → crédit.
  return (async () => {
    const m = fauxFetch({ n8n: [{ status: 500, corps: '{"error":"insufficient credits"}' }] });
    const c = creerClientN8n({ fetch: m.fetch, adresse: WEBHOOK, entete: ENTETE, secret: SECRET });
    await assert.rejects(c.envoyer({}), (e) => e.details.cause === 'credit');
  })();
});

test('R3 repères de la page : demo-chat, cadre anti-robot et meta demo-api lus dans le HTML, sans exécuter la page', () => {
  assert.deepEqual(reperesPage('<meta content="https://a.exemple.test" name="demo-api"><div id="demo-chat"></div><div id=\'turnstile\'></div>'), { demoChat: true, turnstile: true, api: 'https://a.exemple.test' });
  assert.deepEqual(reperesPage('<meta name="demo-api" content=""><div id="demo-chat">'), { demoChat: true, turnstile: false, api: '' });
  assert.deepEqual(reperesPage(null), { demoChat: false, turnstile: false, api: '' });
});
