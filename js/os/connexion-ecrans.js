// Les boutons des écrans de connexion (shell.js et espace.js). Moyens éteints : le bouton Google SEUL, tel quel, rien n'est ajouté à la page.
// Allumés : « Se connecter avec Microsoft », puis le lien par e-mail ; ou, si la page vient d'un lien reçu, le formulaire qui termine la connexion.
import { h, icone } from './ui.js';
import { connecterMicrosoft, envoyerLienConnexion, terminerLienConnexion, lienDeConnexionPresent, lienMemorise } from './auth.js';
import { moyensDeConnexion } from './connexion-logique.js';

const champAdresse = (valeur = '') => h('input', {
  type: 'email', class: 'connexion-champ', name: 'adresse', value: valeur, placeholder: 'Votre adresse e-mail', 'aria-label': 'Votre adresse e-mail',
  autocomplete: 'email', autocapitalize: 'off', spellcheck: false, maxlength: '120', required: true,
});
const zoneMessage = () => h('p', { class: 'connexion-message', role: 'status', hidden: true });
const dire = (zone, texte, { erreur = false } = {}) => { zone.textContent = texte; zone.hidden = !texte; zone.classList.toggle('erreur', erreur); };

function boutonMicrosoft(classe, message) {
  const b = h('button', { type: 'button', class: classe, dataset: { action: 'connexion-microsoft' }, onclick: async () => {
    b.disabled = true;
    dire(message, '');
    try { dire(message, await connecterMicrosoft(), { erreur: true }); } finally { b.disabled = false; }
  } }, icone('log-in', { taille: 18 }), 'Se connecter avec Microsoft');
  return b;
}

function formulaireEnvoi(classe, client, enAvant) {
  const adresse = champAdresse(lienMemorise()?.email ?? '');
  const message = zoneMessage();
  const envoyer = h('button', { type: 'submit', class: classe }, icone('mail', { taille: 18 }), 'Recevoir le lien');
  const formulaire = h('form', { class: `connexion-lien${enAvant ? ' en-avant' : ''}`, novalidate: true, dataset: { role: 'lien-email' }, onsubmit: async (e) => {
    e.preventDefault();
    envoyer.disabled = true;
    dire(message, '');
    try {
      const r = await envoyerLienConnexion(adresse.value, client);
      dire(message, r.message, { erreur: !r.ok });
    } finally { envoyer.disabled = false; }
  } },
  h('p', { class: 'connexion-lien-titre' }, 'ou recevoir un lien de connexion par e-mail'),
  adresse, envoyer, message);
  if (enAvant) queueMicrotask(() => adresse.focus());
  return formulaire;
}

function choix({ boutonGoogle, classe, client, lienEnAvant }) {
  const m = moyensDeConnexion();
  if (!m.microsoft && !m.lienEmail) return [boutonGoogle];
  const message = zoneMessage();
  return [boutonGoogle, h('div', { class: 'connexion-autres' },
    m.microsoft ? [boutonMicrosoft(classe, message), message] : null,
    m.lienEmail ? formulaireEnvoi(classe, client, lienEnAvant) : null)];
}

/** La page vient du lien reçu : la connexion se termine sur un CLIC. Lien expiré ou déjà utilisé : les moyens de connexion reviennent, avec la raison. */
function formulaireFin(options) {
  const adresse = champAdresse(lienMemorise()?.email ?? '');
  const message = zoneMessage();
  const valider = h('button', { type: 'submit', class: options.classe }, icone('log-in', { taille: 18 }), 'Me connecter');
  const bloc = h('div', { class: 'connexion-fin' });
  bloc.append(h('form', { class: 'connexion-lien en-avant', novalidate: true, dataset: { role: 'fin-lien' }, onsubmit: async (e) => {
    e.preventDefault();
    valider.disabled = true;
    dire(message, '');
    const r = await terminerLienConnexion(adresse.value);
    if (r.ok) return; // la surveillance du compte prend la suite
    valider.disabled = false;
    if (!r.lienPerdu) { dire(message, r.message, { erreur: true }); return; }
    bloc.replaceChildren(h('p', { class: 'connexion-message erreur', role: 'alert' }, r.message), ...choix({ ...options, lienEnAvant: true }));
  } },
  h('p', { class: 'connexion-lien-titre' }, 'Confirmez votre adresse e-mail pour vous connecter.'),
  adresse, valider, message));
  return bloc;
}

/**
 * Les éléments à poser à la place du bouton Google. `boutonGoogle` : le bouton de l'écran ; `classe` : classes des boutons en plus (même taille, non remplis) ;
 * `client` : espace d'un client (le lien y ramène) ; `lienEnAvant` : mettre le champ du lien en avant (compte Microsoft refusé).
 */
export function moyensSurLEcran({ boutonGoogle, classe, client = null, lienEnAvant = false }) {
  const options = { boutonGoogle, classe, client, lienEnAvant };
  return lienDeConnexionPresent() ? [formulaireFin(options)] : choix(options);
}
