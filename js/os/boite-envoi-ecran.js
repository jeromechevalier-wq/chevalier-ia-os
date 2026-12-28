// Réglages > Mon espace : le bloc repliable « Boîte d'envoi des e-mails » (gabarit « fenêtre e-mail », E4, spec § 5.2). Chargé à l'ouverture de la section (import()), jamais au démarrage.
// Il branche la boîte d'où partent les e-mails écrits dans l'appli (bouton « Envoyer »). Visible des comptes TITULAIRES seulement (`estCompteTitulaire`, affichage) :
// la vraie barrière est au serveur, qui contrôle le titulaire à chaque appel (actions `courriel_regler` et `courriel_debrancher` de la porte, écran seulement).
// RÈGLES :
//  - Pas de champ libre pour le serveur d'envoi : une liste « Type de boîte » et, pour deux types, un « Numéro du serveur ». Le serveur choisit le reste dans sa liste fermée.
//  - Le mot de passe : champ masqué, jamais pré-rempli, jamais ré-affiché, vidé après chaque appel. Il part au serveur et ne revient pas. Rien n'est gardé dans la page ni dans le navigateur.
//  - Tout passe par la porte (`clientBase().action`) : aucune adresse réseau écrite ici.
import { h, toast, confirmer } from './ui.js';
import { clientBase, verifierAcces } from './acces-base.js';
import { creerBlocRepliable } from './bloc-repliable.js';
import { chargement, carteErreur } from './outils-ecran.js';

/** Les types de boîte proposés : les mots de la liste fermée du serveur. `numero` : ce type demande le numéro du serveur. */
export const TYPES_BOITE_ECRAN = Object.freeze([
  Object.freeze({ id: 'ovh_mxplan', libelle: 'OVH : MX Plan ou Zimbra', numero: false }),
  Object.freeze({ id: 'ovh_pro', libelle: 'OVH : E-mail Pro', numero: true }),
  Object.freeze({ id: 'ovh_exchange', libelle: 'OVH : Exchange', numero: true }),
]);
export const PHRASE_PAS_POSSIBLE = 'Pas possible pour l’instant.';
/** Les refus du serveur (codes fermés) et leur phrase. `boite_refusee` s'écrit sous le mot de passe ; les autres dans le message du bas de page. */
const REFUS = Object.freeze({
  reglage_refuse: 'Vérifie le type de boîte, le numéro du serveur, l’adresse e-mail et le mot de passe. Rien n’a été enregistré.',
  boite_refusee: 'OVH refuse cette adresse ou ce mot de passe. Rien n’a été enregistré.',
  boite_injoignable: 'OVH ne répond pas pour l’instant. Rien n’a été enregistré : réessaie dans un moment.',
  pas_installe: 'L’envoi d’e-mails n’est pas encore installé dans cet espace. Rien n’a été enregistré.',
  pas_possible: PHRASE_PAS_POSSIBLE,
});
/** La réponse à « Tester et enregistrer » s'est perdue (réseau coupé, réponse illisible, panne du serveur) : le serveur a pu enregistrer avant. */
const REPONSE_PERDUE = 'La réponse du serveur ne nous est pas arrivée : on ne sait pas si la boîte a été enregistrée.';
const reponsePerdue = (e) => !REFUS[e?.codeServeur] && !(e?.statut >= 400 && e.statut < 500);
/** Ce que l'e-mail d'essai est devenu quand il n'est pas parti : une phrase orange, la boîte reste branchée. */
const ESSAI_PAS_PARTI = Object.freeze({
  plafond: 'La boîte est branchée. L’e-mail d’essai n’est pas parti : le maximum d’e-mails du jour est atteint.',
  echec: 'La boîte est branchée, mais l’e-mail d’essai n’est pas parti. Réessaie « Tester et enregistrer » dans un moment.',
  incertain: 'La boîte est branchée. On ne sait pas si l’e-mail d’essai est parti : regarde dans la boîte.',
});
const FORME_ADRESSE = /^[a-z0-9._%+'-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i;   // la règle d'adresse unique (écran, serveur, base) ; le serveur revérifie
const FORME_NUMERO = /^[1-9][0-9]{0,2}$/;
const jourFr = (iso) => { const d = new Date(iso); return Number.isFinite(d.getTime()) ? new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric' }).format(d) : ''; };

const donneesPorte = Object.freeze({
  etat: () => clientBase().action('courriel_etat', { reglage: true }),
  regler: (c) => clientBase().action('courriel_regler', c),
  debrancher: () => clientBase().action('courriel_debrancher', {}),
});

function champ(libelle, saisie, cle, aide = null) {
  const erreur = h('p', { class: 'erreur', role: 'alert', hidden: true, dataset: { erreur: cle } });
  const element = h('label', { class: 'bloc-champ boite-envoi-champ', dataset: { champ: cle } }, h('span', { class: 'etiquette' }, libelle), saisie, aide ? h('span', { class: 'aide' }, aide) : null, erreur);
  return { element, dire: (t) => { erreur.textContent = t ?? ''; erreur.hidden = !t; saisie.classList.toggle('invalide', Boolean(t)); } };
}

/**
 * Le bloc. `etatPage.vivant` : la page Réglages est encore montée ; `donnees` : les appels à la porte (remplacés dans les essais).
 * Rend l'élément du bloc, caché tant que l'état n'est pas lu, et caché pour de bon si l'espace n'a pas ce service (pas de base réglée, porte plus ancienne).
 */
export function blocBoiteEnvoi({ etatPage = { vivant: true }, donnees = donneesPorte } = {}) {
  const bloc = creerBlocRepliable({ ecran: 'reglages-espace', cle: 'boite-envoi', titre: 'Boîte d’envoi des e-mails', role: 'boite-envoi', ouvertParDefaut: true, classe: 'boite-envoi' });
  bloc.element.id = 'reglages-boite-envoi';
  bloc.element.hidden = true;
  let etat = null;   // { branche, de, branche_le, type, numero } : ce que le serveur a dit en dernier
  const lireEtat = (r) => ({ branche: r?.branche === true, de: r?.de ?? null, branche_le: r?.branche_le ?? null, type: r?.type ?? null, numero: r?.numero ?? null });

  const ligneEtat = h('p', { class: 'boite-envoi-etat', role: 'status', dataset: { role: 'etat-boite' } });
  const ligneEssai = h('p', { class: 'boite-envoi-attention', role: 'status', hidden: true, dataset: { role: 'essai-boite' } });
  const type = h('select', { class: 'champ', 'aria-label': 'Type de boîte', dataset: { cle: 'type-boite' }, onchange: () => suivreType() },
    ...TYPES_BOITE_ECRAN.map((t) => h('option', { value: t.id }, t.libelle)));
  const numero = h('input', { type: 'text', class: 'champ champ-court', inputmode: 'numeric', maxlength: '3', autocomplete: 'off', 'aria-label': 'Numéro du serveur', dataset: { cle: 'numero-serveur' } });
  const adresse = h('input', { type: 'email', class: 'champ', maxlength: '254', autocomplete: 'off', spellcheck: 'false', placeholder: 'achats@exemple.fr', 'aria-label': 'Adresse e-mail', dataset: { cle: 'adresse-boite' } });
  // Jamais pré-rempli, jamais ré-affiché : `new-password` demande au navigateur de ne rien proposer ni retenir.
  const motDePasse = h('input', { type: 'password', class: 'champ', maxlength: '200', autocomplete: 'new-password', 'aria-label': 'Mot de passe', dataset: { cle: 'mot-de-passe-boite' } });
  const champType = champ('Type de boîte', type, 'type-boite');
  const champNumero = champ('Numéro du serveur', numero, 'numero-serveur', 'Le chiffre écrit dans le nom du serveur, dans ton espace client OVH (pro?.mail.ovh.net ou ex?.mail.ovh.net).');
  const champAdresse = champ('Adresse e-mail', adresse, 'adresse-boite', 'L’adresse complète de la boîte : les e-mails partiront de cette adresse.');
  const champMotDePasse = champ('Mot de passe', motDePasse, 'mot-de-passe-boite', 'Il est vérifié auprès d’OVH, puis rangé dans un coffre protégé du serveur. Il n’est jamais ré-affiché : pour le changer, retape-le.');
  const tester = h('button', { type: 'button', class: 'bouton bouton-principal', delaiOccupe: 120000, dataset: { action: 'tester-boite' }, onclick: () => regler() }, 'Tester et enregistrer');
  const debrancher = h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'debrancher-boite' }, onclick: () => couper() }, 'Débrancher');
  const typeChoisi = () => TYPES_BOITE_ECRAN.find((t) => t.id === type.value) ?? TYPES_BOITE_ECRAN[0];

  function suivreType() {
    champNumero.element.hidden = !typeChoisi().numero;
    if (!typeChoisi().numero) { numero.value = ''; champNumero.dire(''); }
  }

  /** Présélectionne le choix enregistré ; inconnu (porte plus ancienne, secret posé à la main) : la liste reste comme elle est. */
  function reafficherChoix() {
    if (TYPES_BOITE_ECRAN.some((t) => t.id === etat?.type)) { type.value = etat.type; numero.value = etat.numero ?? ''; }
    suivreType();
  }

  function afficher() {
    const branchee = etat?.branche === true && typeof etat.de === 'string' && etat.de !== '';
    const depuis = branchee && etat.branche_le ? jourFr(etat.branche_le) : '';
    bloc.mettre({ resume: branchee ? 'branchée' : 'pas encore branchée' });
    ligneEtat.textContent = branchee ? `Branchée : ${etat.de}${depuis ? `, depuis le ${depuis}` : ''}` : 'Pas encore branchée.';
    ligneEtat.dataset.etat = branchee ? 'branchee' : 'pas-branchee';
    bloc.element.dataset.etat = ligneEtat.dataset.etat;
    debrancher.hidden = !branchee;
    motDePasse.placeholder = branchee ? 'Retape-le pour changer de boîte ou de mot de passe' : '';
  }

  /** Les contrôles de l'écran (le serveur refait les siens) : rend la demande, ou null après avoir écrit quoi corriger sous le champ. */
  function lireFormulaire() {
    const t = typeChoisi();
    const n = numero.value.trim();
    const a = adresse.value.trim();
    champNumero.dire(t.numero && !FORME_NUMERO.test(n) ? 'Écris le numéro du serveur (un nombre).' : '');
    champAdresse.dire(FORME_ADRESSE.test(a) && a.length <= 254 ? '' : 'Écris l’adresse e-mail complète de la boîte.');
    champMotDePasse.dire(/\S/.test(motDePasse.value) ? '' : 'Écris le mot de passe de la boîte.');
    if (bloc.element.querySelector('.erreur:not([hidden])')) return null;
    return { type: t.id, ...(t.numero ? { numero: n } : {}), adresse: a, mot_de_passe: motDePasse.value };
  }

  async function regler() {
    ligneEssai.hidden = true;
    const demande = lireFormulaire();
    if (!demande) return;
    try {
      const r = await donnees.regler(demande);
      etat = lireEtat(r);
      adresse.value = '';
      numero.value = '';
      reafficherChoix();
      afficher();
      if (r?.essai === 'parti') toast(`Boîte branchée. Un e-mail d’essai vient de partir à ${etat.de}.`);
      else { ligneEssai.textContent = ESSAI_PAS_PARTI[r?.essai] ?? ESSAI_PAS_PARTI.echec; ligneEssai.hidden = false; toast('Boîte branchée.'); }
    } catch (e) {
      if (reponsePerdue(e)) return direReponsePerdue();   // le `finally` vide le mot de passe sans attendre la relecture
      const phrase = REFUS[e?.codeServeur] ?? 'L’enregistrement n’a pas abouti. Vérifie ta connexion et réessaie. Rien n’a été enregistré.';
      if (e?.codeServeur === 'boite_refusee') champMotDePasse.dire(phrase);
      else toast(phrase, { type: 'erreur', duree: 0, action: { libelle: 'Fermer', surClic: () => {} } });
    } finally {
      motDePasse.value = '';   // le mot de passe ne reste jamais dans la page, que l'appel ait réussi ou non
    }
  }

  /** Jamais « rien n'a été enregistré » dans le doute : on relit l'état et on dit ce qu'on a pu lire. Les choix tapés restent, pour réessayer. */
  async function direReponsePerdue() {
    let suite = 'L’état vient d’être relu : vérifie-le, et au besoin réessaie « Tester et enregistrer ».';
    try {
      etat = lireEtat(await donnees.etat());
      afficher();
    } catch { suite = 'L’état n’a pas pu être relu : recharge la page dans un moment pour vérifier.'; }
    toast(`${REPONSE_PERDUE} ${suite}`, { type: 'erreur', duree: 0, action: { libelle: 'Fermer', surClic: () => {} } });
  }

  async function couper() {
    if (!(await confirmer('Débrancher la boîte d’envoi ?', 'Les e-mails ne partiront plus depuis l’appli : il faudra les copier dans ta messagerie. Tu confirmes ?', { libelleOk: 'Débrancher' }))) return;
    try {
      await donnees.debrancher();
      etat = { branche: false, de: null, branche_le: null };
      ligneEssai.hidden = true;
      afficher();
      toast('Boîte débranchée.');
    } catch (e) {
      toast(REFUS[e?.codeServeur] ?? 'La boîte n’a pas pu être débranchée. Vérifie ta connexion et réessaie.', { type: 'erreur', duree: 0, action: { libelle: 'Fermer', surClic: () => {} } });
    }
  }

  async function charger() {
    try {
      if ((await verifierAcces()).etat !== 'connecte') return;   // pas de base réglée dans cet espace : pas de boîte d'envoi à brancher
      if (!etat) bloc.mettre({ corps: chargement() });
      const r = await donnees.etat();
      etat = lireEtat(r);
    } catch (e) {
      if (!etatPage.vivant) return;
      // Espace sans ce service (porte plus ancienne, essais sans faux serveur) : le bloc reste caché.
      if (e?.codeServeur === 'action_inconnue' || e?.statut === 404 || e?.code === 'mode_test') return;
      bloc.mettre({ corps: carteErreur(e, 'L’état de la boîte d’envoi n’a pas pu être lu.', charger) });
      bloc.element.hidden = false;
      return;
    }
    if (!etatPage.vivant) return;
    reafficherChoix();
    bloc.mettre({ corps: [
      ligneEtat, ligneEssai,
      h('p', { class: 'aide' }, 'C’est la boîte d’où partent les e-mails que tu écris dans l’appli. Une seule boîte pour tout l’espace.'),
      h('div', { class: 'boite-envoi-champs' }, champType.element, champNumero.element, champAdresse.element, champMotDePasse.element),
      h('p', { class: 'aide' }, 'Le serveur se connecte à OVH avec ces valeurs. Si OVH accepte, la boîte est enregistrée et un e-mail d’essai lui est envoyé.'),
      h('div', { class: 'boite-envoi-boutons' }, tester, debrancher),
    ] });
    bloc.element.hidden = false;
    afficher();
  }
  void charger();
  return bloc.element;
}
