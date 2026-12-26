// « Créer un chantier » quand l'espace est relié à un logiciel de chantier (écran 7 validé le 26/12) : la saisie, le récapitulatif et le « Oui », la réponse, et le bandeau des demandes à vérifier.
// Le serveur décide (actions `creations_*`) : sans réponse « possible » (compte non titulaire, clé absente, base sans la migration), les écrans ne changent pas.
// Rien n'est renvoyé tout seul : un appel par clic. Une panne ou une réponse perdue se dit « à vérifier », jamais « refusé ».
import { h, icone, dialogue, champIntelligent } from '../../os/ui.js';
import { naviguer } from '../../os/router.js';
import { noterCreationTiers } from '../../os/badges.js';
import { fournirClients } from './clients-chantiers.js';
import { dateFr, lireBudget, LIMITES_CHANTIER, MESSAGE_DATES_INVERSEES } from './chantiers-logique.js';
import { lireMontant, PHRASE_MONTANT_INVALIDE } from './vendu-chantier.js';
import { ajouterFeuillesChantier } from './chantier-gestes.js';
import { adresseRentabiliteChantier } from './onglet-chantier-liens.js';

export const LOGICIEL = 'le logiciel de chantier';
export const TEXTES_CREATION = Object.freeze({
  intro: 'Ce chantier sera créé dans le logiciel de chantier. Il n’est enregistré ici qu’après sa confirmation.',
  effacer: 'Un chantier créé là-bas ne peut pas être effacé d’ici.',
  homonyme: 'Un chantier de ce nom existe déjà.',
  refus: 'Le logiciel de chantier a refusé la demande. Rien n’est enregistré ici. Ta saisie est gardée.',
  aVerifier: 'On ne sait pas s’il a été créé là-bas. Rien n’est enregistré ici comme créé. Ne le ressaisis pas.',
  absent: 'Le logiciel de chantier répond, mais ce chantier n’y est pas.',
  injoignable: 'La liste là-bas n’a pas pu être lue en entier. Réessaie dans un instant.',
  tropTot: 'Trop tôt pour conclure : réessaie dans une minute.',
  doublon: 'Deux chantiers là-bas portent cette demande. Regarde dans le logiciel de chantier : rien n’est enregistré ici.',
  nomDifferent: 'Le chantier trouvé là-bas porte un autre nom. Regarde dans le logiciel de chantier : rien n’est enregistré ici.',
  pasPartie: 'Rien n’est parti. Tu peux le ressaisir.',
  autreIdentifiant: 'Le chantier trouvé là-bas ne porte pas la référence de cette demande. Regarde dans le logiciel de chantier : rien n’est enregistré ici.',
  fermer: 'Rien ne part. Vérifie d’abord dans le logiciel de chantier : si le chantier y est, ne le ressaisis pas. Fermer la demande libère seulement son nom ici.',
  ferme: 'Rien n’a été envoyé. Si le chantier est dans le logiciel de chantier, ne le ressaisis pas.',
  fermerTropTot: 'La demande vient de partir : attends quelques minutes avant de la fermer.',
});

/** L'état donné par le serveur, ou null (l'écran reste comme avant). */
export async function lireEtatCreation(client) {
  try {
    const r = await client.action('creations_etat', {});
    const etat = { possible: r.possible === true, logiciel: r.nom_logiciel || LOGICIEL, demandes: Array.isArray(r.demandes) ? r.demandes : [] };
    noterCreationTiers(etat.possible);
    return etat;
  } catch (e) {
    console.warn('Création chez le logiciel de chantier : état non lu', e?.codeServeur ?? e?.code ?? e?.message);
    return null;
  }
}

const euros = (n) => (n === null ? '' : new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(n));
const nombre = (texte) => (texte.trim() === '' ? null : lireMontant(texte));

/** Ce qui manque ou cloche dans la saisie, ou null. */
export function verifierSaisie(c) {
  if (!c.nom.trim() || !c.client.trim() || !c.date_debut || !c.date_fin) return 'Le nom, le client et les deux dates sont obligatoires.';
  if (c.nom.trim().length > LIMITES_CHANTIER.nom || c.client.trim().length > LIMITES_CHANTIER.client || c.adresse.trim().length > LIMITES_CHANTIER.adresse) return 'Un des textes est trop long.';
  if (c.date_fin < c.date_debut) return MESSAGE_DATES_INVERSEES;
  if (c.vendu.trim() && lireMontant(c.vendu) === null) return PHRASE_MONTANT_INVALIDE;
  if (Number.isNaN(lireBudget(c.budget))) return PHRASE_MONTANT_INVALIDE;
  return null;
}
export const champsAEnvoyer = (c) => ({
  nom: c.nom.trim(), client: c.client.trim(), adresse: c.adresse.trim(), date_debut: c.date_debut, date_fin: c.date_fin,
  vendu_ht: nombre(c.vendu), budget_ht: lireBudget(c.budget),
});

/** La réponse à montrer (couleur, titre, texte), à partir de l'issue rendue par le serveur. */
export function reponseDe(issue, { demande = null, phrase = null } = {}) {
  const t = TEXTES_CREATION;
  if (issue === 'cree') return { ton: 'bon', titre: 'Ça a marché', texte: `Chantier créé dans le logiciel de chantier et enregistré ici${demande?.code ? ` (${demande.code})` : ''}.` };
  if (issue === 'refuse') return { ton: 'refus', titre: 'Refusé', texte: t.refus };
  if (issue === 'rien_parti') return { ton: 'refus', titre: 'Rien n’est parti', texte: phrase ?? t.pasPartie };
  if (issue === 'pas_partie') return { ton: 'refus', titre: 'Rien n’est parti', texte: t.pasPartie };
  if (issue === 'abandonne') return { ton: 'attente', titre: 'Demande abandonnée', texte: 'Rien n’est enregistré ici.' };
  if (issue === 'ferme') return { ton: 'attente', titre: 'Demande fermée', texte: t.ferme };
  const texte = { autre_identifiant: t.autreIdentifiant, fermer_trop_tot: t.fermerTropTot, absent: t.absent, injoignable: t.injoignable, trop_tot: t.tropTot, doublon: t.doublon, nom_different: t.nomDifferent }[issue];
  return { ton: 'attente', titre: 'Pas de réponse : à vérifier', texte: phrase ?? texte ?? t.aVerifier };
}
/** Une panne entre l'écran et notre serveur : « rien n'est parti » seulement sur un refus net (4xx) ; tout le reste est « à vérifier ». */
export const issueDePanne = (e) => (e?.statut >= 400 && e.statut < 500 && e.codeServeur !== 'creation_deja_partie' ? { issue: 'rien_parti', phrase: e.message } : { issue: 'a_verifier' });

const carte = (r) => h('div', { class: `creation-reponse ${r.ton}`, role: 'status', dataset: { role: 'creation-reponse', ton: r.ton } }, h('strong', {}, r.titre), h('p', {}, r.texte));

async function saisir(c, etat, chantiers) {
  let bouton = null;
  const probleme = h('p', { class: 'aide', role: 'status', hidden: true, dataset: { role: 'creation-probleme' } });
  const maj = () => {
    const p = verifierSaisie(c);
    probleme.hidden = !p || !c.nom.trim();
    probleme.textContent = p ?? '';
    if (bouton) bouton.disabled = Boolean(p);
  };
  const saisie = (cle) => (e) => { c[cle] = e.target.value; maj(); };
  const champ = (cle, etiquette, attrs = {}, obligatoire = false, aide = null) => h('label', { class: 'bloc-champ' },
    h('span', { class: 'etiquette' }, etiquette, obligatoire ? h('span', { class: 'obligatoire' }, ' *') : null),
    h('input', { class: 'champ', type: 'text', autocomplete: 'off', value: c[cle], dataset: { champ: cle }, oninput: saisie(cle), ...attrs }),
    aide ? h('span', { class: 'aide' }, aide) : null);
  const client = champIntelligent({ etiquette: 'Client', libre: true, texteInitial: c.client, fournir: fournirClients(chantiers),
    surSaisie: (t) => { c.client = t; maj(); }, surChoix: (el) => { c.client = el ? el.libelle : client.entree.value; maj(); } });
  client.entree.dataset.champ = 'client';
  const formulaire = h('form', { class: 'formulaire-chantier', dataset: { role: 'formulaire-creation-tiers' }, onsubmit: (e) => { e.preventDefault(); bouton?.click(); } },
    h('p', { class: 'aide' }, TEXTES_CREATION.intro),
    champ('nom', 'Nom du chantier', {}, true),
    h('div', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, 'Client', h('span', { class: 'obligatoire' }, ' *')), client.element),
    h('div', { class: 'groupe-deux' }, champ('date_debut', 'Date de début', { type: 'date' }, true), champ('date_fin', 'Date de fin prévue', { type: 'date' }, true)),
    champ('adresse', 'Adresse'),
    h('div', { class: 'groupe-deux' },
      champ('vendu', 'Vendu HT (€)', { inputMode: 'decimal' }, false, 'Envoyé au logiciel de chantier.'),
      champ('budget', 'Budget HT (€)', { inputMode: 'decimal' }, false, 'Reste ici.')),
    probleme);
  const suite = await dialogue({
    titre: 'Nouveau chantier', classe: 'dialogue-formulaire dialogue-chantier', contenu: formulaire,
    boutons: [{ libelle: 'Annuler', valeur: false }, { libelle: `Envoyer au logiciel de chantier`, valeur: true, style: 'principal', avantFermeture: () => !verifierSaisie(c) }],
    auMontage: ({ boite }) => { bouton = boite.querySelector('.dialogue-pied [data-valeur="true"]'); maj(); },
  });
  return suite === true;
}

/** Le récapitulatif : rien ne part sans le « Oui ». Rend { corriger } ou l'issue de l'envoi. */
async function confirmer(client, champs, etat) {
  let homonyme = false;
  try { homonyme = (await client.action('creations_homonymes', { nom: champs.nom })).homonymes.length > 0; } catch (e) { return { issue: 'rien_parti', phrase: e?.statut < 500 ? e.message : 'La base ne répond pas. Rien n’est parti.' }; }
  const id = crypto.randomUUID();
  let enCours = false;
  let resultat = null;
  const attente = h('p', { class: 'aide', role: 'status', hidden: true, dataset: { role: 'creation-attente' } });
  const ligne = (etiquette, valeur) => h('tr', {}, h('th', {}, etiquette), h('td', {}, valeur));
  const contenu = h('div', { class: 'creation-recap', dataset: { role: 'creation-recap' } },
    h('p', {}, h('strong', {}, 'Voici ce qui va partir au logiciel de chantier.')),
    h('table', {}, h('tbody', {}, ligne('Nom', champs.nom), ligne('Client', champs.client), ligne('Début', dateFr(champs.date_debut)), ligne('Fin prévue', dateFr(champs.date_fin)),
      ligne('Adresse', champs.adresse), ligne('Vendu HT', euros(champs.vendu_ht)))),
    homonyme ? h('p', { class: 'creation-orange', dataset: { role: 'creation-homonyme' } }, TEXTES_CREATION.homonyme, ' ',
      h('a', { href: '#', onclick: (e) => { e.preventDefault(); naviguer('reglages/rentabilite/reglages-rentabilite-relier'); } }, 'Voir les chantiers à relier')) : null,
    h('p', { class: 'creation-orange' }, TEXTES_CREATION.effacer), attente);
  const suite = await dialogue({
    titre: 'Créer ce chantier ?', classe: 'dialogue-formulaire dialogue-chantier', contenu, peutFermer: () => !enCours,
    // Jamais le focus sur « Oui » : une touche Entrée répétée ne doit rien envoyer.
    auMontage: ({ boutons }) => boutons[0].focus(),
    boutons: [
      { libelle: 'Corriger', valeur: 'corriger', avantFermeture: () => !enCours },
      { libelle: `Oui, créer dans ${etat.logiciel}`, valeur: 'oui', style: 'principal', avantFermeture: async () => {
        if (enCours || resultat) return false;
        enCours = true; attente.hidden = false; attente.textContent = 'Envoi…';
        try {
          resultat = await client.action('creations_envoyer', { id, champs, homonyme_vu: homonyme });
          if (resultat.issue === 'accepte') {
            attente.textContent = 'Vérification là-bas…';
            try { resultat = await client.action('creations_verifier', { id }); } catch { resultat = { issue: 'a_verifier' }; }
          }
        } catch (e) { resultat = issueDePanne(e); } finally { enCours = false; }
        return true;
      } },
    ],
  });
  if (resultat) return { ...resultat, id };
  return { corriger: suite === 'corriger' };
}

/** La réponse, avec la suite qu'elle permet. Rend 'corriger' si la saisie doit revenir. */
async function montrer(client, resultat) {
  let r = resultat;
  for (;;) {
    const reponse = reponseDe(r.issue, r);
    const contenu = h('div', {}, carte(reponse));
    let suivant = null;
    const boutons = [{ libelle: 'Fermer', valeur: 'fermer' }];
    if (r.issue === 'cree') boutons.push({ libelle: 'Ouvrir le chantier', valeur: 'ouvrir', style: 'principal' });
    else if (reponse.ton === 'refus') boutons.push({ libelle: 'Corriger', valeur: 'corriger', style: 'principal' });
    else if (!['abandonne', 'ferme'].includes(r.issue)) {
      boutons.push({ libelle: 'Vérifier là-bas', valeur: 'verifier', style: 'principal', avantFermeture: async () => {
        try { suivant = await client.action('creations_verifier', { id: r.id }); } catch (e) { suivant = { issue: 'a_verifier', phrase: e?.statut < 500 ? e.message : null }; }
        return true;
      } });
    }
    const choix = await dialogue({ titre: 'Nouveau chantier', classe: 'dialogue-formulaire dialogue-chantier', contenu, boutons });
    if (choix === 'verifier' && suivant) { r = { ...suivant, id: r.id }; continue; }
    if (choix === 'ouvrir' && r.demande?.chantier) naviguer(adresseRentabiliteChantier(r.demande.chantier));
    return choix === 'corriger' ? 'corriger' : null;
  }
}

let ouverte = false;
/** La saisie, le récapitulatif, l'envoi, la réponse. `apres()` : l'écran se relit. */
export async function ouvrirCreationTiers({ client, etat, chantiers = [], apres = null }) {
  if (ouverte) return;
  ouverte = true;
  ajouterFeuillesChantier();
  const c = { nom: '', client: '', adresse: '', date_debut: '', date_fin: '', vendu: '', budget: '' };
  let parti = false;
  try {
    while (await saisir(c, etat, chantiers)) {
      const r = await confirmer(client, champsAEnvoyer(c), etat);
      if (r.corriger) continue;
      if (!r.issue) return;
      parti = true;
      if ((await montrer(client, r)) !== 'corriger') return;
    }
  } finally {
    ouverte = false;
    if (parti) apres?.();
  }
}

/** Le bouton « + Chantier » et le bandeau « à vérifier » d'une liste en mode relié. La zone est vidée dès que ce n'est pas possible. L'état est lu UNE fois (la liste se redessine souvent). */
export async function peindreCreationTiers(zone, { relie, lecteur, client, chantiers = () => [], apres = null }) {
  if (!relie || lecteur) { zone.replaceChildren(); zone.hidden = true; delete zone.dataset.lu; return; }
  if (zone.dataset.lu) return;
  zone.dataset.lu = '1';
  const etat = await lireEtatCreation(client());
  if (!etat || (!etat.possible && !etat.demandes.length)) { zone.replaceChildren(); zone.hidden = true; return; }
  ajouterFeuillesChantier();
  const relire = () => { delete zone.dataset.lu; apres?.(); void peindreCreationTiers(zone, { relie, lecteur, client, chantiers, apres }); };
  const agir = async (action, d) => {
    let r;
    try { r = await client().action(action, { id: d.id }); } catch (e) { r = { issue: 'a_verifier', phrase: e?.statut < 500 ? e.message : null }; }
    await montrer(client(), { ...r, id: d.id });
    relire();
  };
  // Sortie à la main d'une demande que la vérification ne tranche pas : une confirmation, focus sur « Annuler ».
  const fermer = async (d) => {
    const oui = await dialogue({ titre: 'Fermer cette demande ?', contenu: h('p', {}, TEXTES_CREATION.fermer), auMontage: ({ boutons }) => boutons[0].focus(),
      boutons: [{ libelle: 'Annuler', valeur: false }, { libelle: 'J’ai vérifié, fermer', valeur: true, style: 'principal' }] });
    if (oui === true) await agir('creations_fermer', d);
  };
  const demande = (d) => {
    const vide = d.vides >= 2 && !d.accepte;
    const bouton = (libelle, action, classe) => h('button', { type: 'button', class: `bouton ${classe}`, disabled: action !== 'creations_verifier' && !d.renvoi_possible,
      title: action !== 'creations_verifier' && !d.renvoi_possible ? 'Pas encore ouvert.' : null, dataset: { action }, onclick: () => agir(action, d) }, libelle);
    return h('div', { class: 'creation-demande', dataset: { demande: d.id } },
      h('span', {}, h('strong', {}, d.nom), ' · ', d.client, vide ? ` · ${TEXTES_CREATION.absent}` : ''),
      h('span', { class: 'creation-gestes' }, bouton('Vérifier là-bas', 'creations_verifier', 'bouton-principal'),
        vide ? bouton('Renvoyer', 'creations_renvoyer', 'bouton-secondaire') : null, vide ? bouton('Abandonner la demande', 'creations_abandonner', 'bouton-secondaire') : null,
        h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'creations_fermer' }, onclick: () => fermer(d) }, 'Fermer sans rien envoyer')));
  };
  const n = etat.demandes.length;
  zone.hidden = false;
  zone.replaceChildren(...[
    n ? h('div', { class: 'creation-reponse attente', dataset: { role: 'creation-bandeau' } }, h('strong', {}, `${n} chantier${n > 1 ? 's' : ''} à vérifier`), h('p', {}, TEXTES_CREATION.aVerifier), ...etat.demandes.map(demande)) : null,
    etat.possible ? h('div', {}, h('button', { type: 'button', class: 'bouton bouton-principal', dataset: { action: 'nouveau-chantier-tiers' },
      onclick: () => ouvrirCreationTiers({ client: client(), etat, chantiers: chantiers(), apres: relire }) }, icone('plus', { taille: 16 }), 'Chantier')) : null,
  ].filter(Boolean));
}
