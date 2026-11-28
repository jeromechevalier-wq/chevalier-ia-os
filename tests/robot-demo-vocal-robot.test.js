// Robot « démo du devis vocal » (brief A4, contrôle réduit) : un passage entier dans un monde factice (faux site, faux serveur public,
// faux n8n, faux Google, faux nodemailer). Aucun réseau, aucun secret, aucun navigateur.
// Lancer : node --test tests/robot-demo-vocal-robot.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { executer, LIBELLES } from '../scripts/robots/demo-vocal/robot.js';
import { construireCourriel, OBJET_OK, OBJET_PROBLEME, PHRASE_CONTROLE, SIGNATURE, lireLiens } from '../scripts/robots/demo-vocal/rapport.js';
import { API, BASE, CATALOGUE, ENTETE, REPONSE1, REPONSE2, SECRET, SECRETS, SMTP, WEBHOOK, fauxFetch, fauxGoogle, fauxNodemailer, pageHtml, passage } from './_robot-demo-vocal-monde.js';

const ROBOT = fileURLToPath(new URL('../scripts/robots/demo-vocal/robot.js', import.meta.url));
const hote = (u) => new URL(u).hostname;

// Lignes permises dans le journal public.
const PERMISES = [
  /^::add-mask::/,
  /^[✓✗] [^:\n]+ \(\d+\.\d s\)$/,
  /^[^:\n]+ : \d+$/,
  /^::error::E_[A-Z0-9_]+$/,
  /^résultat : (OK|PROBLÈME)$/,
];
function journalPropre(lignes) {
  for (const l of lignes) {
    assert.ok(PERMISES.some((re) => re.test(l)), `ligne non permise : ${l}`);
    if (!l.startsWith('::add-mask::')) assert.ok(!/pi[eè]ge|exemple\.test|@/i.test(l), `donnée dans le journal : ${l}`);
  }
}

test('R3 seules adresses appelées : la page, le catalogue, /api/health et le webhook ; aucun POST au serveur public, rien vers l\'anti-robot', async () => {
  const p = passage();
  const r = await executer(p.parametres);
  assert.equal(r.verdict, 'OK');
  const urls = p.monde.appels.map((a) => `${a.method} ${a.url}`);
  assert.deepEqual(urls, [
    `GET ${BASE}electricien/`,
    `GET ${API}/api/health`,
    'GET https://site-piege.exemple.test/solutions/devis-vocal/catalogues/electricien.json',
    `POST ${WEBHOOK}`,
    `POST ${WEBHOOK}`,
  ]);
  for (const a of p.monde.appels) {
    assert.ok(!/challenges\.cloudflare\.com|turnstile/i.test(a.url), a.url);
    if (a.url.startsWith(API)) assert.deepEqual([a.method, a.url], ['GET', `${API}/api/health`], 'un seul appel au serveur public : la santé');
    if (a.method !== 'GET') assert.equal(a.url, WEBHOOK, 'seul le webhook reçoit un POST');
    if (a.body) assert.ok(!/turnstile/i.test(a.body), 'aucun jeton anti-robot dans les messages');
  }
  // Métier sans page propre : la page générale.
  const g = passage({ env: { OS_DEMO_VOCAL_PAGE: BASE, ROBOT_METIER: 'vitrier' }, monde: fauxFetch({ catalogue: { status: 200, corps: { ...CATALOGUE, metier: 'Vitrier' } } }) });
  await executer(g.parametres);
  assert.equal(g.monde.appels[0].url, BASE);
});

test('R5 un passage n\'envoie jamais plus de 2 messages ni plus de 3 appels HTTP à n8n ; la nouvelle tentative est dite dans l\'e-mail', async () => {
  const p = passage({ monde: fauxFetch({ n8n: [new TypeError('coupure'), { status: 200, corps: REPONSE1 }, { status: 200, corps: REPONSE2 }] }) });
  const r = await executer(p.parametres);
  assert.equal(r.verdict, 'OK');
  assert.equal(p.monde.appels.filter((a) => a.url === WEBHOOK).length, 3);
  assert.match(p.nodemailer.envois[0].html, /refaire un appel/);
  assert.ok(p.lignes.includes('nouvelles tentatives : 1'));
  assert.ok(p.lignes.includes('messages à l\'assistant : 2'));
  // Code HTTP au premier message : 1 seul appel, aucun deuxième message.
  const h = passage({ monde: fauxFetch({ n8n: [{ status: 502, corps: 'Bad gateway' }] }) });
  const rh = await executer(h.parametres);
  assert.equal(rh.verdict, 'PROBLÈME');
  assert.equal(h.monde.appels.filter((a) => a.url === WEBHOOK).length, 1);
  assert.equal(rh.etapes.find((e) => e.cle === 'message1').cause, 'n8n_panne');
  assert.equal(rh.etapes.find((e) => e.cle === 'message2').fait, false);
});

test('R6 un total faux, un total absent de la réponse, une question au lieu de la ligne', async () => {
  const faux = passage({ monde: fauxFetch({ n8n: [{ status: 200, corps: REPONSE1 }, { status: 200, corps: { ...REPONSE2, reply: 'Le total du devis est de 999,00 € HT.' } }] }) });
  const rf = await executer(faux.parametres);
  assert.equal(rf.verdict, 'PROBLÈME');
  const tot = rf.etapes.find((e) => e.cle === 'total');
  assert.deepEqual([tot.ok, tot.cause], [false, 'total_faux']);
  assert.match(tot.detail, /656,10 € ≠ 999,00 €/);
  assert.match(faux.nodemailer.envois[0].html, /Calcul ou affichage faux/);
  const somme = passage({ monde: fauxFetch({ n8n: [{ status: 200, corps: REPONSE1 }, { status: 200, corps: { ...REPONSE2, reply: 'C\'est ajouté.' } }] }) });
  const rs = await executer(somme.parametres);
  assert.equal(rs.verdict, 'OK');
  assert.match(rs.etapes.find((e) => e.cle === 'total').detail, /comparé à la somme des lignes/);
  // Total absent du devis : c'est dit ; et sans total dit non plus : « total non vérifiable », ✗.
  const absent = passage({ monde: fauxFetch({ n8n: [{ status: 200, corps: REPONSE1 }, { status: 200, corps: { ...REPONSE2, quote: { lines: REPONSE2.quote.lines } } }] }) });
  const ra = await executer(absent.parametres);
  assert.equal(ra.verdict, 'OK');
  assert.match(ra.etapes.find((e) => e.cle === 'total').detail, /total absent du devis : somme des lignes utilisée/);
  assert.match(absent.nodemailer.envois[0].html, /total absent du devis/);
  const rien = passage({ monde: fauxFetch({ n8n: [{ status: 200, corps: REPONSE1 }, { status: 200, corps: { ...REPONSE2, reply: 'C\'est ajouté.', quote: { lines: REPONSE2.quote.lines } } }] }) });
  const rr = await executer(rien.parametres);
  assert.equal(rr.verdict, 'PROBLÈME');
  const tr = rr.etapes.find((e) => e.cle === 'total');
  assert.deepEqual([tr.ok, tr.cause], [false, 'total_non_verifiable']);
  assert.match(tr.detail, /total non vérifiable/);
  const question = passage({ monde: fauxFetch({ n8n: [{ status: 200, corps: { reply: 'Voulez-vous vraiment ajouter cette prise ?', quote: null } }] }) });
  const rq = await executer(question.parametres);
  assert.equal(rq.verdict, 'PROBLÈME');
  assert.equal(rq.etapes.find((e) => e.cle === 'message1').cause, 'devis_vide');
  assert.equal(question.monde.appels.filter((a) => a.url === WEBHOOK).length, 1, 'pas de message pour répondre « oui »');
  assert.match(question.nodemailer.envois[0].html, /Voulez-vous vraiment ajouter cette prise \?/, 'la réponse est citée');
});

test('R7 e-mail préparé absent de la réponse → ✗ et PROBLÈME', async () => {
  const p = passage({ monde: fauxFetch({ n8n: [{ status: 200, corps: REPONSE1 }, { status: 200, corps: { ...REPONSE2, draft: null } }] }) });
  const r = await executer(p.parametres);
  assert.equal(r.verdict, 'PROBLÈME');
  const b = r.etapes.find((e) => e.cle === 'brouillon');
  assert.deepEqual([b.fait, b.ok, b.cause], [true, false, 'brouillon_absent']);
});

test('R9 e-mail : objet exact, tableau des étapes, phrase du contrôle sans navigateur, HTML échappé, signature de Charles, sans capture ni lien si les liens manquent', async () => {
  const p = passage();
  await executer(p.parametres);
  const m = p.nodemailer.envois[0];
  assert.equal(m.subject, OBJET_OK);
  assert.equal(m.to, SECRETS.RECAP_DESTINATAIRE);
  assert.equal(m.from, SMTP.de);
  assert.ok(m.html.includes(PHRASE_CONTROLE.replace(/'/g, '&#39;')));
  assert.ok(m.html.indexOf('Contrôle fait par GitHub sans navigateur') < m.html.indexOf('La démo devis vocal marche.'), 'la phrase est en tête');
  assert.ok(m.html.includes(SIGNATURE));
  assert.ok(m.text.includes(SIGNATURE) && m.text.includes(PHRASE_CONTROLE));
  for (const l of Object.values(LIBELLES)) assert.ok(m.html.includes(l.replace(/'/g, '&#39;')), l);
  assert.equal((m.html.match(/<tr>/g) || []).length, 7);
  assert.ok(!/cid:|<img/i.test(m.html), 'aucune capture');
  assert.ok(!/<a\s/i.test(m.html), 'aucun lien sans OS_DEMO_VOCAL_LIENS');
  assert.ok(!m.attachments?.length);
  assert.match(m.html, /Électricien/);
  assert.match(m.html, /page propre/);

  const base = {
    date: new Date(Date.UTC(2026, 11, 16, 9)), metier: 'vitrier', libelleMetier: 'Vitrier', acces: 'page générale', prochain: 'etancheur', reponses: ['<script>alert(1)</script> & « x »'],
    etapes: [{ libelle: 'Page publique de la démo lue', fait: true, ok: false, ms: 1200, detail: 'page générale', cause: 'page_changee' }, { libelle: 'Catalogue', fait: false, ok: false, ms: 0 }],
    verdict: 'PROBLÈME', piste: { cause: 'n8n_panne', casse: 'L\'assistant ne répond pas.', piste: 'n8n en panne ou workflow dépublié.', action: 'Ouvrir n8n.', lien: 'n8n' },
  };
  const sans = construireCourriel({ ...base, liens: lireLiens(undefined), lienPassage: null });
  assert.equal(sans.objet, OBJET_PROBLEME);
  assert.ok(!sans.html.includes('<script>'), 'HTML échappé');
  assert.ok(sans.html.includes('&lt;script&gt;alert(1)&lt;/script&gt; &amp; « x »'));
  assert.ok(!/<a\s/.test(sans.html));
  assert.match(sans.html, /Ce qui casse :/);
  assert.match(sans.html, /non faite/);
  assert.match(sans.html, /2026-12-16 à 10:00/, 'heure de Paris');
  const avec = construireCourriel({ ...base, liens: lireLiens(JSON.stringify({ n8n: 'https://n8n-console.exemple.test/x', autre: 'https://y.exemple.test', site: 'javascript:alert(1)' })), lienPassage: 'https://depot.exemple.test/actions/runs/1' });
  assert.match(avec.html, /<a href="https:\/\/n8n-console\.exemple\.test\/x">Ouvrir n8n\.<\/a>/);
  assert.match(avec.html, /<a href="https:\/\/depot\.exemple\.test\/actions\/runs\/1">voir le passage<\/a>/);
  assert.ok(!/javascript:/.test(avec.html));
  assert.deepEqual(lireLiens('pas du json'), {});
});

test('R10 journal public : seulement ✓/✗, durées, comptes, codes et masques ; adresse de l\'API, webhook, hôtes et secret masqués ; erreur de bibliothèque jamais citée', async () => {
  const p = passage();
  const r = await executer(p.parametres);
  assert.equal(r.code, 0);
  journalPropre(p.lignes);
  const masques = p.lignes.filter((l) => l.startsWith('::add-mask::')).map((l) => l.slice('::add-mask::'.length));
  for (const v of [API, hote(API), WEBHOOK, hote(WEBHOOK), SECRET]) assert.ok(masques.includes(v), `masque absent : ${v}`);
  // Le masque de l'API est posé avant l'appel de santé (ordre des lignes : masque, puis ✓ de la page).
  assert.ok(p.lignes.indexOf(`::add-mask::${API}`) < p.lignes.findIndex((l) => l.startsWith('✓ Page publique')));

  // Pièges : erreur réseau qui cite l'adresse, réponse n8n piégée, panne SMTP qui cite l'hôte et le compte.
  const piege = passage({
    monde: fauxFetch({ sante: new Error(`connect ECONNREFUSED ${API}`), page: { status: 200, corps: pageHtml() } }),
  });
  await executer(piege.parametres);
  journalPropre(piege.lignes);
  assert.ok(piege.lignes.includes('::error::E_SANTE_HTTP'));
  const smtp = passage({ nodemailer: fauxNodemailer({ panne: new Error(`Invalid login: 535 ${SMTP.utilisateur} sur ${SMTP.hote}`) }) });
  const rs = await executer(smtp.parametres);
  journalPropre(smtp.lignes);
  assert.ok(smtp.lignes.includes('::error::E_COURRIEL'));
  assert.equal(rs.code, 1);
  const g = passage({ google: fauxGoogle({ panne: new Error('PERMISSION_DENIED robot@projet-piege-demo') }) });
  const rg = await executer(g.parametres);
  journalPropre(g.lignes);
  assert.equal(rg.etapes.find((e) => e.cle === 'message1').cause, 'secrets');
  assert.equal(g.monde.appels.filter((a) => a.url === WEBHOOK).length, 0);
});

test('R11 --essai : page, santé et catalogue seulement ; aucun appel n8n, aucun e-mail, aucun secret ; seulement des comptes', async () => {
  const p = passage({ secrets: {}, argv: ['--essai'] });
  p.parametres.lireSecrets = async () => { throw new Error('ne doit pas être appelé'); };
  p.parametres.chargerNodemailer = async () => { throw new Error('ne doit pas être appelé'); };
  const r = await executer(p.parametres);
  assert.equal(r.code, 0);
  assert.deepEqual(r.etapes.map((e) => e.cle), ['page', 'sante', 'catalogue']);
  assert.deepEqual(p.monde.appels.map((a) => a.method), ['GET', 'GET', 'GET']);
  assert.ok(!p.monde.appels.some((a) => a.url === WEBHOOK));
  assert.ok(p.lignes.includes('appels n8n : 0'));
  assert.ok(p.lignes.includes('e-mail envoyé : 0'));
  journalPropre(p.lignes);
  // Même chose par la variable du workflow.
  const v = passage({ secrets: {}, env: { OS_DEMO_VOCAL_PAGE: BASE, ROBOT_ESSAI: 'true', ROBOT_METIER: 'electricien' } });
  assert.equal((await executer(v.parametres)).code, 0);
  assert.equal(v.nodemailer.envois.length, 0);
  // Un essai qui trouve l'anti-robot débranché finit en rouge.
  const a = passage({ secrets: {}, argv: ['--essai'], monde: fauxFetch({ sante: { status: 200, corps: { n8nConnected: true, turnstileSitekey: null } } }) });
  assert.equal((await executer(a.parametres)).code, 1);
});

test('R13 code de sortie : 0 si OK et e-mail parti ; 1 si PROBLÈME, si l\'e-mail n\'est pas parti ou si un réglage manque', async () => {
  assert.equal((await executer(passage().parametres)).code, 0);
  const probleme = passage({ monde: fauxFetch({ page: { status: 404, corps: 'introuvable' } }) });
  const rp = await executer(probleme.parametres);
  assert.deepEqual([rp.code, rp.verdict], [1, 'PROBLÈME']);
  assert.equal(probleme.nodemailer.envois.length, 1, 'l\'e-mail PROBLÈME part quand même');
  assert.equal(probleme.nodemailer.envois[0].subject, OBJET_PROBLEME);
  const refuse = passage({ nodemailer: fauxNodemailer({ acceptes: false }) });
  assert.equal((await executer(refuse.parametres)).code, 1);
  const sansSmtp = passage({ secrets: { RECAP_DESTINATAIRE: 'a@exemple.test' } });
  assert.equal((await executer(sansSmtp.parametres)).code, 1);
  assert.deepEqual(sansSmtp.lignes, ['::error::E_REGLAGE']);
  assert.equal(sansSmtp.monde.appels.length, 0);
  const sansProjet = passage({ secrets: { SMTP_ROBOT: SECRETS.SMTP_ROBOT, RECAP_DESTINATAIRE: SECRETS.RECAP_DESTINATAIRE } });
  const rsp = await executer(sansProjet.parametres);
  assert.equal(rsp.code, 1);
  assert.equal(rsp.etapes.find((e) => e.cle === 'message1').cause, 'reglage');
  assert.equal(sansProjet.nodemailer.envois.length, 1);
  // Le vrai point d'entrée : sans réglage, il sort en 1 avec un code seul, sans aucun appel réseau.
  const env = { PATH: process.env.PATH, ROBOT_METIER: 'electricien' };
  const s = spawnSync(process.execPath, [ROBOT], { env, encoding: 'utf8', timeout: 20_000 });
  assert.equal(s.status, 1);
  assert.equal(s.stdout.trim(), '::error::E_REGLAGE');
  assert.equal(s.stderr.trim(), '');
  const inconnu = spawnSync(process.execPath, [ROBOT, '--essai'], { env: { ...env, ROBOT_METIER: 'boulanger', OS_DEMO_VOCAL_PAGE: BASE }, encoding: 'utf8', timeout: 20_000 });
  assert.equal(inconnu.status, 1);
  assert.equal(inconnu.stdout.trim(), '::error::E_METIER');
  assert.ok(ENTETE && SECRET && REPONSE1);
});
