// Page d'autorisation OAuth (GET /oauth/authorize) : connexion (la même que l'appli, via Firebase Auth), puis écran de consentement.
// Le serveur ne fait confiance qu'à ce qu'il revérifie (POST /oauth/approve : jeton d'identité contrôlé, moyen de connexion accepté, compte autorisé, demande revalidée).
// Google toujours ; bouton Microsoft si allumé. Avec le lien par e-mail allumé, la page ne fait qu'EXPLIQUER : elle ne demande aucune adresse et n'envoie AUCUN lien
// (sinon un attaquant ferait envoyer à sa victime un vrai e-mail qui l'amènerait à autoriser la session de l'attaquant) ; elle réutilise la session ouverte dans l'appli.
// Rien de ce que contient la page n'est un secret. La configuration Firebase du navigateur n'est plus écrite ici (chantier 0, 25/11/2026) : la page la lit à l'adresse
// réservée de Firebase Hosting, /__/firebase/init.json, sur le site même qui la sert (le CRM de Jérôme ou la plateforme), et force authDomain = <projet>.web.app
// (comme l'appli : init.json donne <projet>.firebaseapp.com).

import { redirectionBoucleLocale } from './boucle-locale.js';
import { autreMoyenAllume } from '../../partage/connexion-moyens.js';
const FIREBASE = 'https://www.gstatic.com/firebasejs/12.19.0';
/** La phrase d'aide du lien par e-mail ; elle ne cite Microsoft que si son bouton est là. */
export const aideLienEmail = (microsoft) => `Pas de compte Google${microsoft ? ' ou Microsoft' : ''} ? Connecte-toi d’abord à l’application dans ce navigateur avec le lien reçu par e-mail, puis relance la connexion depuis ton assistant.`;
/** Début du message de refus du verrou « avant création » (outils/verrou-creation-compte/regle.js ; même texte que js/os/connexion-logique.js, un test le verrouille). */
export const DEBUT_REFUS_VERROU = 'Ce compte ne peut pas être créé de cette façon';
const AUTRE_MOYEN = 'Cette adresse a déjà un accès par un autre moyen de connexion. Utilise le même moyen que la première fois.';
/** Adresse réservée de Firebase Hosting qui donne la configuration web du projet du site. */
export const ADRESSE_CONFIG_HEBERGEMENT = '/__/firebase/init.json';

/** En-têtes de la page : pas d'encadrement (clic piégé), pas de mise en cache, pas de lien de retour. */
export const ENTETES_PAGE = Object.freeze({
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
});

export const echapper = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
/** JSON sûr dans un <script type="application/json"> : `<` devient \u003c, impossible de refermer la balise. */
export const jsonSur = (o) => JSON.stringify(o).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

export const STYLE = `
:root{color-scheme:light dark;--fond:#f6f7f9;--carte:#fff;--texte:#14181f;--discret:#5a6472;--bord:#d9dee5;--accent:#1a56db;--danger:#b42318}
@media (prefers-color-scheme:dark){:root{--fond:#0f1319;--carte:#181e27;--texte:#eef1f5;--discret:#9aa5b4;--bord:#2b3441;--accent:#6ea1ff;--danger:#ff8a80}}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:16px;background:var(--fond);color:var(--texte);font:16px/1.5 system-ui,-apple-system,Segoe UI,sans-serif}
main{width:100%;max-width:440px;background:var(--carte);border:1px solid var(--bord);border-radius:16px;padding:24px}
h1{font-size:1.25rem;margin:0 0 12px}p{margin:0 0 12px}.discret{color:var(--discret);font-size:.9rem}
button{width:100%;min-height:48px;margin-top:8px;border-radius:12px;border:1px solid var(--bord);background:transparent;color:var(--texte);font:inherit;font-weight:600;cursor:pointer}
button.principal{background:var(--accent);border-color:var(--accent);color:#fff}button:disabled{opacity:.6;cursor:default}
.long{overflow-wrap:anywhere;word-break:break-all;font-size:.85rem}.alerte{color:var(--danger);font-weight:600}.droits{border:1px solid var(--bord);border-radius:12px;padding:12px;margin:12px 0}
[hidden]{display:none!important}`;

export const enveloppe = (titre, corps, styleEnPlus = '') => `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow">
<title>${echapper(titre)}</title><style>${STYLE}${styleEnPlus}</style></head><body><main>${corps}</main></body></html>`;

/** Page d'erreur : demande invalide (jamais de redirection vers une adresse non vérifiée). */
export function pageErreur(message) {
  return enveloppe('Connexion impossible', `<h1>Connexion impossible</h1><p class="alerte">${echapper(message)}</p><p class="discret">Reviens dans Claude et relance la connexion du connecteur.</p>`);
}

/** `demande` : { client_id, redirect_uri, code_challenge, state?, resource? }, déjà validée par le serveur. */
/**
 * `options` (MCP des clients, clients/page.js) : { titre, titreOnglet, droits (HTML déjà sûr), pied (texte), urlApprouver, styleEnPlus, entete (HTML déjà sûr), moyens }.
 * Sans options : la page de Jérôme, inchangée (Google seul).
 */
export function pageAutorisation(demande, options = {}) {
  const {
    titre = 'Autoriser Claude à accéder à Chevalier IA OS ?',
    titreOnglet = 'Autoriser Claude',
    droits = `<p><strong>Cette application va pouvoir :</strong></p>
    <p>lire, créer, modifier et <strong>supprimer</strong> des fiches, des notes et des projets dans ta base.</p>`,
    pied = 'Tu peux couper cet accès à tout moment (voir docs/securite-et-pannes.md).',
    urlApprouver = '/oauth/approve',
    styleEnPlus = '',
    entete = '',
    moyens,
  } = options;
  const microsoft = moyens?.microsoft === true;
  const neutre = autreMoyenAllume(moyens);
  const echecConnexion = neutre ? 'La connexion a échoué. Réessaie.' : 'La connexion Google a échoué. Réessaie.';
  // Compte Microsoft à l'adresse non prouvée (domaine d'entreprise) : déconnexion et explication ; jamais d'e-mail de vérification.
  const refusMicrosoft = moyens?.lienEmail === true
    ? 'Pour des raisons de sécurité, connecte-toi d’abord à l’application dans ce navigateur avec le lien reçu par e-mail, puis relance la connexion depuis ton assistant.'
    : "Ce compte n'est pas autorisé.";
  // Boucle locale (Claude Code sur l'ordinateur) : le code part vers un programme de CET ordinateur. Cet avertissement est la protection principale
  // (n'importe quel programme de l'ordinateur peut lancer la demande) : il est toujours affiché, quelle que soit la page appelante, et en texte échappé.
  const local = redirectionBoucleLocale(demande?.redirect_uri);
  const avertissementLocal = local
    ? `<p class="alerte" id="avertissement-local">Le code sera renvoyé à un programme de <strong>cet ordinateur</strong> (${echapper(new URL(demande.redirect_uri).host)}). N'autorise que si tu viens toi-même de lancer la connexion depuis Claude Code.</p>`
    : '';
  const corps = `${entete}
<h1>${echapper(titre)}</h1>
${avertissementLocal}
<div id="etat-connexion" hidden>
  <p>Pour continuer, connecte-toi${neutre ? '' : ' avec ton compte Google'}.</p>
  <button type="button" class="principal" id="se-connecter">Se connecter avec Google</button>${microsoft ? `
  <button type="button" id="se-connecter-microsoft">Se connecter avec Microsoft</button>` : ''}${moyens?.lienEmail === true ? `
  <p class="discret" id="aide-lien">${echapper(aideLienEmail(microsoft))}</p>` : ''}
</div>
<div id="etat-consentement" hidden>
  <p>Connecté en tant que <strong id="compte"></strong>.</p>
  <div class="droits">
    ${droits}
    <p class="discret">Retour vers : <strong id="destination"></strong></p>
    <p class="discret">Connecteur : <code class="long" id="connecteur"></code></p>
    <p class="discret">Adresse de retour complète : <code class="long" id="adresse-retour"></code></p>
  </div>
  <button type="button" class="principal" id="autoriser">Autoriser</button>
  <button type="button" id="refuser">Refuser</button>
  <button type="button" id="changer">Changer de compte</button>
</div>
<p id="message" class="alerte" role="alert" hidden></p>
<p class="discret">${echapper(pied)}</p>
<script type="application/json" id="demande">${jsonSur(demande)}</script>
<script type="module">
import { initializeApp } from '${FIREBASE}/firebase-app.js';
import { getAuth, GoogleAuthProvider, ${microsoft ? 'OAuthProvider, ' : ''}signInWithPopup, signInWithRedirect, getRedirectResult, onAuthStateChanged, signOut } from '${FIREBASE}/firebase-auth.js';
const lire = (id) => JSON.parse(document.getElementById(id).textContent);
const demande = lire('demande');
const $ = (id) => document.getElementById(id);
let config;
try {
  const r = await fetch(${jsonSur(ADRESSE_CONFIG_HEBERGEMENT)}, { cache: 'no-store' });
  config = await r.json();
  if (!r.ok || typeof config?.projectId !== 'string' || !config.projectId) throw new Error('configuration');
} catch {
  $('message').textContent = 'Connexion impossible pour le moment (configuration du site introuvable). Réessaie.';
  $('message').hidden = false;
  throw new Error('configuration du site introuvable');
}
const auth = getAuth(initializeApp({ apiKey: config.apiKey, authDomain: config.projectId + '.web.app', projectId: config.projectId, appId: config.appId }));
const montrer = (etat) => { $('etat-connexion').hidden = etat !== 'connexion'; $('etat-consentement').hidden = etat !== 'consentement'; };
const dire = (texte) => { $('message').textContent = texte || ''; $('message').hidden = !texte; };
$('destination').textContent = new URL(demande.redirect_uri).host;
// Identifiant du connecteur et adresse de retour complète (hôte + chemin) : le chemin propre à un connecteur permet de repérer un faux lien. Texte seulement, jamais du HTML.
$('connecteur').textContent = demande.client_id;
{ const u = new URL(demande.redirect_uri); $('adresse-retour').textContent = u.host + u.pathname; }
const fournisseur = () => { const p = new GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' }); return p; };
const mobile = () => /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || window.matchMedia('(max-width: 767px)').matches;
let utilisateur = null;

async function envoyer(decision) {
  dire('');
  for (const id of ['autoriser', 'refuser', 'changer']) $(id).disabled = true;
  try {
    const corps = { ...demande, decision };
    if (decision === 'allow') corps.id_token = await utilisateur.getIdToken();
    const r = await fetch(${jsonSur(urlApprouver)}, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) });
    const j = await r.json().catch(() => ({}));
    if (r.ok && typeof j.redirect === 'string') { window.location.assign(j.redirect); return; }
    dire(j.message || "Ce compte n'est pas autorisé ou la demande a expiré. Relance la connexion depuis Claude.");
  } catch {
    dire('Connexion impossible pour le moment. Réessaie.');
  }
  for (const id of ['autoriser', 'refuser', 'changer']) $(id).disabled = false;
}

const echec = (e) => dire(${microsoft ? `e && e.code === 'auth/internal-error' && String(e.message || '').includes(${jsonSur(DEBUT_REFUS_VERROU)}) ? ${jsonSur(refusMicrosoft)} : ` : ''}${neutre ? `e && e.code === 'auth/account-exists-with-different-credential' ? ${jsonSur(AUTRE_MOYEN)} : ` : ''}${jsonSur(echecConnexion)});
async function connecter(choisi) {
  dire('');
  try {
    if (mobile()) await signInWithRedirect(auth, choisi());
    else await signInWithPopup(auth, choisi());
  } catch (e) {
    if (e && (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment')) { await signInWithRedirect(auth, choisi()); return; }
    if (!e || (e.code !== 'auth/popup-closed-by-user' && e.code !== 'auth/cancelled-popup-request')) echec(e);
  }
}
$('se-connecter').addEventListener('click', () => connecter(fournisseur));${microsoft ? `
const microsoft = () => { const p = new OAuthProvider('microsoft.com'); p.setCustomParameters({ prompt: 'select_account' }); return p; };
$('se-connecter-microsoft').addEventListener('click', () => connecter(microsoft));` : ''}
$('autoriser').addEventListener('click', () => envoyer('allow'));
$('refuser').addEventListener('click', () => envoyer('deny'));
$('changer').addEventListener('click', async () => { await signOut(auth); });
onAuthStateChanged(auth, ${microsoft ? 'async ' : ''}(u) => {${microsoft ? `
  if (u && !u.emailVerified) {
    const session = await u.getIdTokenResult().catch(() => null);
    if (session && session.signInProvider === 'microsoft.com') { dire(${jsonSur(refusMicrosoft)}); await signOut(auth); return; }
  }` : ''}
  utilisateur = u;
  if (u) { $('compte').textContent = u.email || ''; montrer('consentement'); } else montrer('connexion');
});
getRedirectResult(auth).catch(echec);
</script>`;
  return enveloppe(titreOnglet, corps, moyens?.lienEmail === true ? `${styleEnPlus}#aide-lien{margin-top:12px}` : styleEnPlus);
}
