// Code partagé : créer un chantier avec la fenêtre courte « Nouveau chantier » (05/12/2026, page Examiner des Factures). RC3 (25/12/2026) : DÉPLACÉ ici depuis
// achatsfactures/fenetres.js et logique-appli.js (qui le redonnent à l'identique) pour que la Rentabilité chantier crée un chantier par la même porte, sans import entre modules.
// Aucune écriture n'est faite ici : la fenêtre reçoit une fonction `executer` fournie par la page (qui passe par la couche des actions métier, `creer_chantier`).
// Le formulaire n'a que nom, code (facultatif : vide = attribué par la base ; ensuite il ne change jamais, A40), client et adresse : le statut est toujours « en préparation »
// (comme le module Chantiers) ; le budget et les dates se règlent dans l'écran Chantiers.
// Copie de achatschantiers/logique.js (`verifierChantier(c, true)` et `corpsCreationChantier`), à garder identique : un module Achats n'importe pas un autre module.
// Verrou : tests/achatsfactures-appli.test.js compare ces deux fonctions à celles du module Chantiers sur les mêmes saisies.
import { h, champIntelligent } from '../../os/ui.js';
import { fenetreAction } from './fenetre-action.js';

export const LIMITES_CHANTIER = Object.freeze({ nom: 200, code: 40, client: 200, adresse: 300 });
export const STATUT_NOUVEAU_CHANTIER = 'en_preparation';

/** Contrôle de forme d'un nouveau chantier (le serveur refait les mêmes) : le code peut rester vide (la base l'attribue). Phrase française, ou null. */
export function verifierChantierCreation(c) {
  const nom = (c.nom ?? '').trim();
  if (!nom) return 'Le nom du chantier est obligatoire.';
  if (nom.length > LIMITES_CHANTIER.nom) return `Le nom est trop long (${LIMITES_CHANTIER.nom} caractères au maximum).`;
  if ((c.code ?? '').trim().length > LIMITES_CHANTIER.code) return `Le code est trop long (${LIMITES_CHANTIER.code} caractères au maximum).`;
  if ((c.client ?? '').trim().length > LIMITES_CHANTIER.client) return `Le client est trop long (${LIMITES_CHANTIER.client} caractères au maximum).`;
  if ((c.adresse ?? '').trim().length > LIMITES_CHANTIER.adresse) return `L’adresse est trop longue (${LIMITES_CHANTIER.adresse} caractères au maximum).`;
  return null;
}

/** Corps de `creer_chantier` : clés à plat (liste blanche du serveur), seulement les champs remplis, statut « en préparation ». Jamais d'identité. Code facultatif (vide = la base l'attribue ; ensuite il ne change jamais, A40). */
export function corpsCreationChantier(c) {
  const corps = { nom: (c.nom ?? '').trim(), statut: STATUT_NOUVEAU_CHANTIER };
  if ((c.code ?? '').trim()) corps.code = c.code.trim();
  if ((c.client ?? '').trim()) corps.client = c.client.trim();
  if ((c.adresse ?? '').trim()) corps.adresse = c.adresse.trim();
  return corps;
}

const CHAMPS_CHANTIER = [['nom', 'Nom du chantier', 'Nom du chantier'], ['code', 'Code (facultatif)', 'Attribué automatiquement (CH-0001…)'], ['client', 'Client', 'Nom du client'], ['adresse', 'Adresse', 'Adresse du chantier']];

/** La phrase d'aide de la page Examiner des Factures (celle d'origine). */
export const AIDE_CHANTIER_FACTURE = 'Le chantier sera créé « En préparation », puis choisi pour cette facture. Le budget et les dates se règlent dans l’écran Chantiers.';

/**
 * La fenêtre « Nouveau chantier » : mêmes champs et mêmes contrôles que le « + Chantier » du volet (nom obligatoire, code facultatif, client, adresse ; statut « en préparation »).
 * `fournirClient` (facultatif) : les clients déjà écrits sur les chantiers, proposés dès 3 lettres dans « Client » (texte libre). `aide` : la phrase en tête de la fenêtre.
 * `caseClient` (facultatif, chantier-client.js) : la case « Client » reliée aux personnes et organisations ; le chantier créé est relié juste après (raté : il reste créé, et `nonRelie` du résultat dit pourquoi).
 * `executer(champs)` renvoie la réponse du serveur (`chantier_id`). La fenêtre reste ouverte si le serveur refuse (règle commune de fenetreAction).
 */
export function fenetreNouveauChantier({ executer, fournirClient = null, aide = AIDE_CHANTIER_FACTURE, caseClient = null }) {
  const saisies = {};
  let nonRelie = '';
  return fenetreAction({
    titre: 'Nouveau chantier', libelle: 'Créer le chantier',
    contenu: () => [
      h('p', { class: 'aide' }, aide),
      CHAMPS_CHANTIER.map(([cle, etiquette, indice]) => {
        if (cle === 'client' && caseClient) return h('div', { class: 'bloc-champ', dataset: { role: 'client-fiche' } }, h('span', { class: 'etiquette' }, etiquette), caseClient.element);
        if (cle === 'client' && fournirClient) { // texte libre avec suggestions (comme le « + Chantier » du volet)
          const ci = champIntelligent({ etiquette, placeholder: indice, libre: true, fournir: fournirClient });
          ci.entree.dataset.champ = cle;
          saisies[cle] = ci.entree;
          return h('div', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, etiquette), ci.element);
        }
        return h('label', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, etiquette),
          saisies[cle] = h('input', { class: 'champ', type: 'text', placeholder: indice, autocomplete: 'off', dataset: { champ: cle } }));
      })],
    messageErreur: (e) => (e?.arret ? '' : null), // nom déjà pris : la case le dit sous elle
    executer: async () => {
      const champs = Object.fromEntries(CHAMPS_CHANTIER.map(([cle]) => [cle, saisies[cle]?.value ?? '']));
      const probleme = verifierChantierCreation(champs);
      if (probleme) throw new Error(probleme);
      if (!caseClient) return executer(champs);
      const liaison = await caseClient.resoudre();
      if (!liaison) throw Object.assign(new Error('arrêt'), { arret: true });
      const r = await executer({ ...champs, client: liaison.nom ?? '' });
      nonRelie = await caseClient.relier(r?.chantier_id, liaison.champs);
      return r;
    },
  }).then((r) => (r && nonRelie ? { ...r, nonRelie } : r));
}
