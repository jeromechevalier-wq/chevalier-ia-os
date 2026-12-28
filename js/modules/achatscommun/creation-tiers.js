// « Créer un chantier » quand l'espace est relié à un logiciel de chantier (écran 7 validé le 26/12) : la saisie, le récapitulatif et le « Oui », la réponse, et le bandeau des envois sans réponse.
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
  // Textes validés par le propriétaire le 26/12 (question 36).
  aVerifier: 'Ton chantier y est peut-être, peut-être pas. Ne le recrée pas : il risquerait d’être en double. Attends une minute, puis clique sur Vérifier.',
  bandeau: 'Le logiciel de chantier n’a pas répondu : le chantier y est peut-être, peut-être pas. Ne le recrée pas avant d’avoir vérifié.',
  absent: 'Le logiciel de chantier répond, mais le chantier n’y est pas encore. Revérifie dans une minute.',
  absentSur: 'Vérifié deux fois : il n’est pas dans le logiciel de chantier. Clique sur « J’ai regardé moi-même », puis « Il n’y est pas », et recrée-le.',
  injoignable: 'La liste des chantiers n’a pas pu être lue. Réessaie dans quelques minutes.',
  tropTot: 'L’envoi date de moins d’une minute. Réessaie dans une minute.',
  doublon: 'Ce chantier est en double dans le logiciel de chantier. Supprime celui en trop là-bas, puis clique sur Vérifier.',
  nomDifferent: (nom) => `Remets le nom « ${nom} » dans le logiciel de chantier, puis clique sur Vérifier.`,
  pasPartie: 'Rien n’est parti. Tu peux le ressaisir.',
  autreIdentifiant: 'Le chantier est dans le logiciel de chantier. Clique sur « J’ai regardé moi-même », puis « Il y est ».',
  fermer: (nom) => `Dis ce que tu as vu pour « ${nom} ». Rien n’est envoyé ni effacé dans le logiciel de chantier.`,
  ferme: 'Rien n’a été envoyé. Si le chantier est dans le logiciel de chantier, ne le ressaisis pas.',
  vuPresent: 'Ne le recrée pas.',
  vuAbsent: 'Tu peux le créer à nouveau avec « + Chantier ».',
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

/** La réponse à montrer (couleur, titre, texte), à partir de l'issue rendue par le serveur. `vu` : ce que la personne dit avoir vu avant de fermer la demande. */
export function reponseDe(issue, { demande = null, phrase = null, vu = null } = {}) {
  const t = TEXTES_CREATION;
  const attente = (titre, texte) => ({ ton: 'attente', titre, texte: phrase ?? texte });
  if (issue === 'cree') return { ton: 'bon', titre: 'Chantier créé', texte: `Il est bien dans le logiciel de chantier. Il est maintenant enregistré ici${demande?.code ? ` (${demande.code})` : ''}.` };
  if (issue === 'refuse') return { ton: 'refus', titre: 'Refusé', texte: t.refus };
  if (issue === 'rien_parti') return { ton: 'refus', titre: 'Rien n’est parti', texte: phrase ?? t.pasPartie };
  if (issue === 'pas_partie') return { ton: 'refus', titre: 'Rien n’est parti', texte: t.pasPartie };
  if (issue === 'abandonne') return { ton: 'attente', titre: 'Demande abandonnée', texte: 'Rien n’est enregistré ici.' };
  if (issue === 'ferme') return { ton: 'attente', titre: 'C’est noté', texte: vu === 'present' ? t.vuPresent : vu === 'absent' ? t.vuAbsent : t.ferme };
  if (issue === 'absent') return demande?.vides >= 2 ? attente('Le chantier n’y est pas', t.absentSur) : attente('Pas trouvé pour l’instant', t.absent);
  if (issue === 'trop_tot') return attente('Trop tôt pour le dire', t.tropTot);
  if (issue === 'fermer_trop_tot') return attente('Trop tôt pour le dire', t.fermerTropTot);
  if (issue === 'injoignable') return attente('Vérification impossible pour l’instant', t.injoignable);
  if (issue === 'nom_different') return attente('Trouvé, mais sous un autre nom', t.nomDifferent(demande?.nom ?? ''));
  if (issue === 'doublon') return attente('Trouvé deux fois', t.doublon);
  if (issue === 'autre_identifiant') return attente('Trouvé, mais impossible à relier', t.autreIdentifiant);
  return attente('Le logiciel de chantier n’a pas répondu', t.aVerifier);
}
/** Une panne entre l'écran et notre serveur : « rien n'est parti » seulement sur un refus net (4xx) ; tout le reste est « à vérifier ». */
export const issueDePanne = (e) => (e?.statut >= 400 && e.statut < 500 && e.codeServeur !== 'creation_deja_partie' ? { issue: 'rien_parti', phrase: e.message } : { issue: 'a_verifier' });

const carte = (r) => h('div', { class: `creation-reponse ${r.ton}`, role: 'status', dataset: { role: 'creation-reponse', ton: r.ton } }, h('p', {}, r.texte));
/** « envoyé le JJ/MM à HH h MM », à l'heure du poste. */
const envoyeLe = (quand) => {
  const d = new Date(quand);
  if (!quand || Number.isNaN(d.getTime())) return null;
  const n = (x) => String(x).padStart(2, '0');
  return `envoyé le ${n(d.getDate())}/${n(d.getMonth() + 1)} à ${n(d.getHours())} h ${n(d.getMinutes())}`;
};
const DELAI_FERMETURE_MS = 5 * 60_000;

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
    const boutons = [{ libelle: r.issue === 'a_verifier' ? 'Plus tard' : 'Fermer', valeur: 'fermer' }];
    if (r.issue === 'cree') boutons.push({ libelle: 'Ouvrir le chantier', valeur: 'ouvrir', style: 'principal' });
    else if (reponse.ton === 'refus') boutons.push({ libelle: 'Corriger', valeur: 'corriger', style: 'principal' });
    else if (!['abandonne', 'ferme'].includes(r.issue)) {
      boutons.push({ libelle: 'Vérifier', valeur: 'verifier', style: 'principal', avantFermeture: async () => {
        try { suivant = await client.action('creations_verifier', { id: r.id }); } catch (e) { suivant = { issue: 'a_verifier', phrase: e?.statut < 500 ? e.message : null }; }
        return true;
      } });
    }
    const choix = await dialogue({ titre: reponse.titre, classe: 'dialogue-formulaire dialogue-chantier', contenu, boutons });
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

/** Le bouton « + Chantier » et le bandeau des envois sans réponse d'une liste en mode relié. La zone est vidée dès que ce n'est pas possible. L'état est lu UNE fois (la liste se redessine souvent). */
export async function peindreCreationTiers(zone, { relie, lecteur, client, chantiers = () => [], apres = null }) {
  if (!relie || lecteur) { zone.replaceChildren(); zone.hidden = true; delete zone.dataset.lu; return; }
  if (zone.dataset.lu) return;
  zone.dataset.lu = '1';
  const etat = await lireEtatCreation(client());
  if (!etat || (!etat.possible && !etat.demandes.length)) { zone.replaceChildren(); zone.hidden = true; return; }
  ajouterFeuillesChantier();
  const relire = () => { delete zone.dataset.lu; apres?.(); void peindreCreationTiers(zone, { relie, lecteur, client, chantiers, apres }); };
  const agir = async (action, d, vu = null) => {
    let r;
    try { r = await client().action(action, { id: d.id }); } catch (e) { r = { issue: 'a_verifier', phrase: e?.statut < 500 ? e.message : null }; }
    await montrer(client(), { ...r, id: d.id, vu });
    relire();
  };
  // Sortie à la main d'une demande que la vérification ne tranche pas : on dit ce qu'on a vu, focus sur « Annuler ». Les deux réponses ferment la demande.
  const fermer = async (d) => {
    const vu = await dialogue({ titre: 'Tu as regardé dans le logiciel de chantier ?', contenu: h('p', {}, TEXTES_CREATION.fermer(d.nom)), auMontage: ({ boutons }) => boutons[0].focus(),
      boutons: [{ libelle: 'Annuler', valeur: false }, { libelle: 'Il n’y est pas', valeur: 'absent' }, { libelle: 'Il y est', valeur: 'present' }] });
    if (vu === 'absent' || vu === 'present') await agir('creations_fermer', d, vu);
  };
  const demande = (d) => {
    const bouton = (libelle, action, classe, clic = () => agir(action, d)) => h('button', { type: 'button', class: `bouton ${classe}`, dataset: { action }, onclick: clic }, libelle);
    const moiMeme = bouton('J’ai regardé moi-même', 'creations_fermer', 'bouton-secondaire', () => fermer(d));
    // La base refuse la fermeture pendant 5 minutes après l'envoi : le bouton est grisé, puis s'ouvre tout seul.
    const attente = new Date(d.parti_le ?? 0).getTime() + DELAI_FERMETURE_MS - Date.now();
    if (attente > 0) {
      moiMeme.disabled = true;
      moiMeme.title = 'Possible 5 minutes après l’envoi';
      setTimeout(() => { moiMeme.disabled = false; moiMeme.removeAttribute('title'); }, Math.min(attente, DELAI_FERMETURE_MS));
    }
    return h('div', { class: 'creation-demande', dataset: { demande: d.id } },
      h('span', {}, h('strong', {}, d.nom), ...[d.client, envoyeLe(d.parti_le)].filter(Boolean).map((x) => ` · ${x}`)),
      h('span', { class: 'creation-gestes' }, bouton('Vérifier', 'creations_verifier', 'bouton-principal'),
        d.renvoi_possible ? bouton('Renvoyer', 'creations_renvoyer', 'bouton-secondaire') : null, moiMeme));
  };
  const n = etat.demandes.length;
  zone.hidden = false;
  zone.replaceChildren(...[
    n ? h('div', { class: 'creation-reponse attente', dataset: { role: 'creation-bandeau' } }, h('strong', {}, `${n} chantier${n > 1 ? 's envoyés' : ' envoyé'} sans réponse`), h('p', {}, TEXTES_CREATION.bandeau), ...etat.demandes.map(demande)) : null,
    etat.possible ? h('div', {}, h('button', { type: 'button', class: 'bouton bouton-principal', dataset: { action: 'nouveau-chantier-tiers' },
      onclick: () => ouvrirCreationTiers({ client: client(), etat, chantiers: chantiers(), apres: relire }) }, icone('plus', { taille: 16 }), 'Chantier')) : null,
  ].filter(Boolean));
}
