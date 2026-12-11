// Essai à la main sur l'émulateur Auth + Functions (jamais lancé par GitHub). Depuis la racine du dépôt :
//   (cd outils/verrou-creation-compte && npm ci) && firebase emulators:exec --config firebase.verrou.json --only auth,functions --project demo-verrou "node outils/verrou-creation-compte/essai-emulateur.mjs"
// (a) Google passe ; (b) lien e-mail d'une adresse neuve passe ; (c) mot de passe refusé ; (d) Microsoft non vérifié refusé ; (e) Microsoft vérifié passe ; (f) un membre existant se connecte ; (f ter) un compte non vérifié d'avant le verrou se connecte par mot de passe.
import assert from 'node:assert/strict';

const AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9199';
const PROJET = process.env.GCLOUD_PROJECT || 'demo-verrou';
const BASE = `http://${AUTH}/identitytoolkit.googleapis.com/v1`;
const post = async (chemin, corps) => {
  const r = await fetch(`${BASE}/${chemin}?key=fausse-cle`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corps) });
  return { statut: r.status, corps: await r.json().catch(() => ({})) };
};
const jeton = (o) => JSON.stringify(o);
const idp = (providerId, sub, email, verifie) => post('accounts:signInWithIdp', {
  requestUri: 'http://localhost', returnSecureToken: true,
  postBody: `id_token=${encodeURIComponent(jeton({ sub, email, email_verified: verifie }))}&providerId=${providerId}`,
});
const resultats = [];
const noter = (nom, attendu, r) => {
  const ok = attendu === 'passe' ? r.statut === 200 : r.statut !== 200;
  resultats.push({ nom, attendu, statut: r.statut, erreur: r.corps?.error?.message?.slice(0, 120) ?? '', ok });
};

noter('a Google (adresse vérifiée)', 'passe', await idp('google.com', 'g-1', 'google.neuf@example.test', true));
noter('a bis Google (adresse non vérifiée)', 'passe', await idp('google.com', 'g-2', 'google.nv@example.test', false));

const adresseLien = 'lien.neuf@example.test';
assert.equal((await post('accounts:sendOobCode', { requestType: 'EMAIL_SIGNIN', email: adresseLien, continueUrl: 'http://localhost/' })).statut, 200);
const codes = await (await fetch(`http://${AUTH}/emulator/v1/projects/${PROJET}/oobCodes`)).json();
const code = codes.oobCodes.filter((c) => c.email === adresseLien && c.requestType === 'EMAIL_SIGNIN').at(-1)?.oobCode;
assert.ok(code, 'code du lien introuvable');
noter('b lien e-mail d’une adresse neuve', 'passe', await post('accounts:signInWithEmailLink', { email: adresseLien, oobCode: code }));

noter('c mot de passe (inscription)', 'refuse', await post('accounts:signUp', { email: 'mdp.neuf@example.test', password: 'Essai-1234567', returnSecureToken: true }));
noter('d Microsoft non vérifié', 'refuse', await idp('microsoft.com', 'm-1', 'ms.nv@entreprise.example', false));
noter('e Microsoft vérifié', 'passe', await idp('microsoft.com', 'm-2', 'ms.v@outlook.example', true));

// f : un membre existant (créé avant le verrou : par l'API d'administration de l'émulateur) se connecte avec Google, sans repasser par la création.
const admin = await fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJET}/accounts`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer owner' }, body: JSON.stringify({ email: 'membre@example.test', emailVerified: true, localId: 'membre-1' }) });
assert.equal(admin.status, 200);
noter('f membre existant (Google, 2e connexion)', 'passe', await idp('google.com', 'g-3', 'membre@example.test', true));
noter('f bis membre existant (2e connexion Google, même compte)', 'passe', await idp('google.com', 'g-3', 'membre@example.test', true));

// f ter : le verrou ne se déclenche pas à la CONNEXION. Compte à mot de passe non vérifié « d'avant le verrou », créé par l'API d'administration, puis connecté avec son mot de passe.
const ancien = await fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJET}/accounts`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer owner' }, body: JSON.stringify({ email: 'ancien@example.test', password: 'Essai-1234567', emailVerified: false, localId: 'ancien-1' }) });
assert.equal(ancien.status, 200);
noter('f ter connexion par mot de passe d’un compte non vérifié d’avant le verrou', 'passe', await post('accounts:signInWithPassword', { email: 'ancien@example.test', password: 'Essai-1234567', returnSecureToken: true }));

for (const r of resultats) console.log(`${r.ok ? 'OK  ' : 'ECHEC'} ${r.nom} : attendu ${r.attendu}, statut ${r.statut}${r.erreur ? ` (${r.erreur})` : ''}`);
if (resultats.some((r) => !r.ok)) process.exit(1);
