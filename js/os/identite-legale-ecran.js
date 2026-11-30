// Carte « Identité légale » de Réglages > Mon espace (30/11/2026, A7 ; décisions de Jérôme du 30/11) : nom officiel de l'entreprise, SIREN et adresse postale.
// Dans toute maison (celle de Jérôme comprise), jamais sur la plateforme des clients ni dans le portail devis (js/os/identite-legale.js, identiteLegaleVisible).
// Privée : seuls les comptes de l'espace la voient (document reglages_maison/identite). UN bouton « Enregistrer » ; chaque changement est noté dans le journal.
// La clé de contrôle du SIREN est vérifiée ici (les règles vérifient seulement « 9 chiffres »). Un compte qui n'écrit pas voit les valeurs, champs désactivés, sans bouton.
// Lecture refusée (règles pas encore publiées dans cette maison : le site part avant les règles) : texte calme, le reste de la page Réglages marche.
// Les fonctions de données sont injectables ({ lire, enregistrer }) pour les essais de pannes ; elles lèvent des Error qui portent `code`.
import { h, icone, remplir, toast } from './ui.js';
import { BORNES_IDENTITE_LEGALE, MESSAGES_IDENTITE_LEGALE, identiteLegaleVide, verifierIdentiteLegale } from './identite-legale.js';
import { lireIdentiteLegale, enregistrerIdentiteLegale } from './identite-legale-donnees.js';

const AIDE_PRIVEE = 'Le nom officiel, le SIREN et l’adresse de ton entreprise. Seuls les comptes de cet espace les voient. Chaque changement est noté dans le journal.';

// Les six champs, dans l'ordre de l'écran. `cle` : nom du champ dans le document ; `role` : data-champ (et data-role="erreur-<role>").
const CHAMPS = [
  { cle: 'raison_sociale', role: 'raison-sociale', libelle: 'Nom officiel de l’entreprise', max: BORNES_IDENTITE_LEGALE.raison_sociale },
  { cle: 'siren', role: 'siren', libelle: 'SIREN', max: 14, numerique: true, aide: '9 chiffres.' }, // 14 : on peut taper des espaces (« 123 456 782 »)
  { cle: 'adresse_ligne1', role: 'adresse-ligne1', libelle: 'Adresse', max: BORNES_IDENTITE_LEGALE.adresse_ligne1 },
  { cle: 'adresse_ligne2', role: 'adresse-ligne2', libelle: 'Complément d’adresse', max: BORNES_IDENTITE_LEGALE.adresse_ligne2 },
  { cle: 'code_postal', role: 'code-postal', libelle: 'Code postal', max: 7, numerique: true },
  { cle: 'ville', role: 'ville', libelle: 'Ville', max: BORNES_IDENTITE_LEGALE.ville },
];

const messageSelonCode = (err) => (err?.code === 'permission-denied' ? MESSAGES_IDENTITE_LEGALE.refus : MESSAGES_IDENTITE_LEGALE.panne);

/** Le formulaire, une fois l'identité lue. `valeurs` : six textes ; `modifiable` : faux = lecture seule. */
function formulaire(valeurs, { modifiable, etat, enregistrer }) {
  const entrees = {};
  const erreurs = {};
  const blocs = {};
  for (const c of CHAMPS) {
    const id = `identite-legale-${c.role}`;
    entrees[c.cle] = h('input', { type: 'text', class: 'champ', id, name: c.cle, value: valeurs[c.cle], maxlength: String(c.max), autocomplete: 'off', ...(c.numerique ? { inputmode: 'numeric' } : {}), dataset: { champ: c.role } });
    erreurs[c.cle] = h('p', { class: 'mon-espace-erreur-champ', role: 'alert', hidden: true, dataset: { role: `erreur-${c.role}` } });
    blocs[c.cle] = h('div', { class: 'mon-espace-champ' },
      h('label', { class: 'etiquette-champ', for: id }, c.libelle),
      entrees[c.cle], erreurs[c.cle],
      c.aide ? h('p', { class: 'aide' }, c.aide) : null);
  }
  const vide = h('p', { class: 'aide', dataset: { role: 'identite-vide' }, hidden: !identiteLegaleVide(valeurs) }, 'Rien n’est encore renseigné.');
  const message = h('p', { class: 'mon-espace-message', role: 'status', dataset: { role: 'message-identite' } });
  const bouton = h('button', { type: 'submit', class: 'bouton bouton-principal', dataset: { action: 'enregistrer-identite' } }, 'Enregistrer');
  const montrer = (el, texte) => { el.textContent = texte ?? ''; el.hidden = !texte; };

  async function envoyer(e) {
    e.preventDefault();
    if (!modifiable) return;
    montrer(message, '');
    for (const c of CHAMPS) montrer(erreurs[c.cle], '');
    const saisie = Object.fromEntries(CHAMPS.map((c) => [c.cle, entrees[c.cle].value]));
    const verdict = verifierIdentiteLegale(saisie);
    if (!verdict.ok) {
      for (const c of CHAMPS) if (verdict.erreurs[c.cle]) montrer(erreurs[c.cle], verdict.erreurs[c.cle]);
      entrees[CHAMPS.find((c) => verdict.erreurs[c.cle]).cle].focus(); // le curseur va sur le premier champ en erreur ; rien n'est écrit
      return;
    }
    bouton.disabled = true;
    try {
      await enregistrer(verdict.valeurs);
      if (!etat.vivant) return;
      for (const c of CHAMPS) entrees[c.cle].value = verdict.valeurs[c.cle]; // les valeurs rangées (SIREN en 9 chiffres collés)
      vide.hidden = !identiteLegaleVide(verdict.valeurs);
      montrer(message, 'Enregistré.');
      toast('Enregistré');
    } catch (err) {
      if (etat.vivant) montrer(message, messageSelonCode(err)); // ce qui a été tapé reste dans les champs
    } finally {
      bouton.disabled = false;
    }
  }

  const champs = h('fieldset', { class: 'mon-espace-champs', disabled: !modifiable },
    blocs.raison_sociale, blocs.siren, blocs.adresse_ligne1, blocs.adresse_ligne2,
    h('div', { class: 'identite-legale-ligne', dataset: { role: 'code-postal-ville' } }, blocs.code_postal, blocs.ville),
    modifiable ? h('div', { class: 'mon-espace-boutons' }, bouton) : null,
    message);
  return h('form', { class: 'mon-espace-formulaire', novalidate: true, onsubmit: envoyer }, vide, champs);
}

/**
 * Carte « Identité légale ». `ctx` : { editeur } ; `etat` : { vivant } (plus rien ne s'affiche après avoir quitté la page) ;
 * `lire`, `enregistrer` : fonctions de données (par défaut les vraies ; injectées pour les essais de pannes).
 */
export function carteIdentiteLegale(ctx, etat, { lire = lireIdentiteLegale, enregistrer = enregistrerIdentiteLegale } = {}) {
  const modifiable = ctx?.editeur !== false;
  const zone = h('div', { class: 'identite-legale-zone' });
  const charger = async () => {
    remplir(zone, h('div', { class: 'chargement-bloc', role: 'status', dataset: { etat: 'chargement' } }, h('span', { class: 'rond-chargement' }), h('span', { class: 'aide' }, 'Chargement…')));
    let valeurs;
    try {
      valeurs = await lire();
    } catch (e) {
      if (!etat.vivant) return;
      if (e?.code === 'permission-denied') {
        remplir(zone, h('p', { class: 'aide', dataset: { etat: 'indisponible' } }, MESSAGES_IDENTITE_LEGALE.indisponible));
        return;
      }
      remplir(zone, h('div', { class: 'mon-espace-erreur', role: 'alert', dataset: { etat: 'erreur' } },
        icone('triangle-alert', { taille: 16 }), h('p', {}, 'Chargement impossible, réessaie'),
        h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer' }, onclick: charger }, 'Réessayer')));
      return;
    }
    if (etat.vivant) remplir(zone, formulaire(valeurs, { modifiable, etat, enregistrer }));
  };
  charger();
  return h('section', { class: 'carte-section', id: 'reglages-identite-legale', dataset: { role: 'identite-legale' } },
    h('h2', {}, icone('building-2', { taille: 18 }), 'Identité légale'),
    h('p', { class: 'aide', dataset: { role: 'aide-privee' } }, AIDE_PRIVEE),
    zone);
}
