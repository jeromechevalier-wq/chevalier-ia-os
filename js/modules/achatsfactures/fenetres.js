// Fenêtres de la page « Examiner » et de « + Facture » (PR 8b) : « Nos contrôles anti-arnaque », créer l'agence, motif (refus, acceptation malgré alerte, réouverture), relier à un chantier, ajouter une facture.
// Règle commune : une fenêtre qui écrit reste OUVERTE si le serveur refuse (le message du serveur est dit dans la fenêtre, la saisie est gardée) ; elle ne se ferme que si l'écriture a réussi.
// Aucune écriture n'est faite ici : chaque fenêtre reçoit une fonction `executer` fournie par la page (qui passe par la couche des actions métier).
import { h, dialogue, champIntelligent } from '../../os/ui.js';
import { fenetreAction, MESSAGE_PAR_DEFAUT } from '../achatscommun/fenetre-action.js';
import { naviguer, lien as lienRoute } from '../../os/router.js';
import { EXPLICATIONS, BIENTOT, ACTIFS, AVERTISSEMENT_LONG, INFO_COMPTE } from './explications.js';
import { MOTIF_MIN, MOTIF_MAX, motifValide } from './decision.js';
import { verifierChampsAgence } from './agences.js';
import { verifierChantierCreation } from './logique-appli.js';
import { verifierFichierPdf, envoyerFacture, suivreSelection, TAILLE_MAX_OCTETS, tailleLisibleMo } from './upload.js';

// A53 (29/11/2026) : `fenetreAction` (et son message par défaut) est DÉPLACÉE dans achatscommun/fenetre-action.js (la fiche fournisseur commune s'en sert) ; redonnée ici à l'identique.
export { fenetreAction, MESSAGE_PAR_DEFAUT };

// ------------------------------------------------------------------ « Nos contrôles anti-arnaque »
/** Explication de chaque vérification : à quoi elle sert, un exemple, ses limites, quoi faire. Les contrôles à venir sont dits « bientôt ». */
export function fenetreControles() {
  const bloc = (id, titre) => {
    const e = EXPLICATIONS[id];
    return h('section', { class: 'controle-explique', dataset: { controle: id } }, h('h3', {}, titre),
      h('p', {}, h('b', {}, 'À quoi ça sert : '), e.quoi), h('p', {}, h('b', {}, 'Un exemple : '), e.cas),
      h('p', {}, h('b', {}, 'Ses limites : '), e.limite), h('p', {}, h('b', {}, 'Que faire : '), e.faire));
  };
  return dialogue({
    titre: 'Nos contrôles anti-arnaque', classe: 'dialogue-formulaire dialogue-controles',
    contenu: h('div', { class: 'pile', dataset: { role: 'controles-explications' } },
      h('p', { class: 'aide' }, AVERTISSEMENT_LONG), ACTIFS.map((a) => bloc(a.id, a.titre)),
      h('h3', {}, 'Bientôt'), BIENTOT.map((b) => h('p', {}, h('b', {}, `${b.titre} : `), b.quoi)),
      h('p', { class: 'aide' }, INFO_COMPTE)),
    boutons: [{ libelle: 'Fermer', valeur: true, style: 'principal' }],
  });
}

// ------------------------------------------------------------------ motif (refus, acceptation malgré alerte, réouverture)
/** Fenêtre avec un motif obligatoire (3 à 500 caractères). `executer(motif)` écrit. `texteInitial` : motif proposé (ex. doublon). */
export function fenetreMotif({ titre, consigne, libelle, style = 'principal', texteInitial = '', executer }) {
  let champ = null;
  return fenetreAction({
    titre, libelle, style,
    contenu: (majBouton) => {
      champ = h('textarea', { class: 'champ', rows: 4, maxlength: MOTIF_MAX, 'aria-label': 'Motif', dataset: { champ: 'motif' }, oninput: majBouton }, texteInitial);
      return [h('p', {}, consigne), champ, h('p', { class: 'aide' }, `De ${MOTIF_MIN} à ${MOTIF_MAX} caractères.`)];
    },
    pret: () => !!champ && motifValide(champ.value),
    executer: () => executer(champ.value.trim()),
  });
}

// ------------------------------------------------------------------ A80 : IBAN déclaré faux ailleurs (proposition A du dessin validé le 30/11/2026)
export const TITRE_IBAN_FAUX_AILLEURS = 'IBAN déclaré faux ailleurs';
export const TEXTE_IBAN_FAUX_AILLEURS = 'Cet IBAN a été déclaré faux pour un autre fournisseur. Si tu paies dessus, l’argent peut partir chez un fraudeur.';
export const QUESTION_IBAN_FAUX_AILLEURS = 'As-tu appelé le fournisseur sur un numéro que tu connais déjà\u00a0?'; // espace insécable : le « ? » ne passe jamais seul à la ligne
export const LIBELLE_OUI_IBAN_FAUX_AILLEURS = 'Oui, j’ai vérifié : accepter';
/** Fenêtre rouge ouverte au clic sur « Accepter malgré les alertes » quand l'IBAN de la facture a été déclaré faux pour un autre fournisseur (règle de la base, 041).
 *  Rend true (« Oui, j'ai vérifié : accepter ») ou false (« Annuler », la croix, Échap : rien n'est envoyé). Aucune écriture ici. */
export async function fenetreIbanFauxAilleurs() {
  const r = await dialogue({
    titre: `⚠ ${TITRE_IBAN_FAUX_AILLEURS}`, classe: 'dialogue-iban-faux-ailleurs',
    contenu: h('div', { class: 'pile', dataset: { role: 'iban-faux-ailleurs' } }, h('p', {}, TEXTE_IBAN_FAUX_AILLEURS), h('p', { class: 'question-iban-faux' }, QUESTION_IBAN_FAUX_AILLEURS)),
    boutons: [{ libelle: 'Annuler', valeur: false }, { libelle: LIBELLE_OUI_IBAN_FAUX_AILLEURS, valeur: true, style: 'principal' }],
    // Relecture Fable N2 : le focus va sur « Annuler » (dialogue() prend sinon le dernier bouton) : Entrée juste après l'ouverture n'accepte jamais.
    auMontage: ({ boutons }) => boutons[0]?.setAttribute('autofocus', ''),
  });
  return r === true;
}

// ------------------------------------------------------------------ créer l'agence
const CHAMPS_AGENCE = [
  ['nom_fournisseur', 'Nom de l’entreprise', 'text'], ['siret', 'SIRET de l’agence (14 chiffres)', 'text'], ['siren', 'SIREN de l’entreprise (9 chiffres)', 'text'],
  ['nom_agence', 'Nom de l’agence', 'text'], ['ville', 'Ville', 'text'],
];

/** Créer l'agence du fournisseur (champs pré-remplis avec ce que la lecture a vu). `executer(champs)` renvoie la réponse du serveur (l'agence créée). */
export function fenetreAgence({ champsInitiaux, executer, consigne = 'L’agence n’existe pas encore pour ce fournisseur : elle sera créée, puis choisie pour cette facture.' }) {
  const saisies = {};
  return fenetreAction({
    titre: 'Créer l’agence du fournisseur', libelle: 'Créer l’agence',
    contenu: () => [
      h('p', { class: 'aide' }, consigne),
      CHAMPS_AGENCE.map(([cle, etiquette, type]) => h('label', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, etiquette),
        saisies[cle] = h('input', { class: 'champ', type, value: champsInitiaux[cle] ?? '', dataset: { champ: cle }, autocomplete: 'off' })))],
    executer: () => {
      const champs = Object.fromEntries(CHAMPS_AGENCE.map(([cle]) => [cle, saisies[cle].value]));
      const probleme = verifierChampsAgence(champs);
      if (probleme) throw new Error(probleme);
      return executer(champs);
    },
  });
}

// ------------------------------------------------------------------ créer un chantier (ligne « + Créer un chantier » du cadre Chantier, 05/12/2026)
const CHAMPS_CHANTIER = [['nom', 'Nom du chantier', 'Nom du chantier'], ['code', 'Code (facultatif)', 'Attribué automatiquement (CH-0001…)'], ['client', 'Client', 'Nom du client'], ['adresse', 'Adresse', 'Adresse du chantier']];

/**
 * Créer un chantier depuis la page Examiner : mêmes champs et mêmes contrôles que le « + Chantier » du volet (nom obligatoire, code facultatif, client, adresse ; statut « en préparation » ;
 * le budget et les dates se règlent dans l'écran Chantiers). `fournirClient` (facultatif) : les clients déjà écrits sur les chantiers, proposés dès 3 lettres dans « Client » (texte libre). `executer(champs)` renvoie la réponse du serveur (`chantier_id`). La fenêtre reste ouverte si le serveur refuse (règle commune de fenetreAction).
 */
export function fenetreNouveauChantier({ executer, fournirClient = null }) {
  const saisies = {};
  return fenetreAction({
    titre: 'Nouveau chantier', libelle: 'Créer le chantier',
    contenu: () => [
      h('p', { class: 'aide' }, 'Le chantier sera créé « En préparation », puis choisi pour cette facture. Le budget et les dates se règlent dans l’écran Chantiers.'),
      CHAMPS_CHANTIER.map(([cle, etiquette, indice]) => {
        if (cle === 'client' && fournirClient) { // texte libre avec suggestions (comme le « + Chantier » du volet)
          const ci = champIntelligent({ etiquette, placeholder: indice, libre: true, fournir: fournirClient });
          ci.entree.dataset.champ = cle;
          saisies[cle] = ci.entree;
          return h('div', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, etiquette), ci.element);
        }
        return h('label', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, etiquette),
          saisies[cle] = h('input', { class: 'champ', type: 'text', placeholder: indice, autocomplete: 'off', dataset: { champ: cle } }));
      })],
    executer: () => {
      const champs = Object.fromEntries(CHAMPS_CHANTIER.map(([cle]) => [cle, saisies[cle].value]));
      const probleme = verifierChantierCreation(champs);
      if (probleme) throw new Error(probleme);
      return executer(champs);
    },
  });
}

// ------------------------------------------------------------------ relier à un chantier
/** Choisir un chantier (obligatoire) pour une facture acceptée sans chantier. `fournir(saisie)` : résultats du champ ; `executer(chantierId)` écrit. */
export function fenetreLiaison({ fournir, executer, phraseFerme, titre = 'Relier à un chantier', libelle = 'Relier', consigne = 'Choisis le chantier auquel rattacher cette facture.' }) {
  let choisi = null;
  const note = h('p', { class: 'erreur', role: 'status', hidden: true });
  return fenetreAction({
    titre, libelle,
    contenu: (majBouton) => {
      const champ = champIntelligent({ etiquette: 'Chantier', placeholder: 'Chercher un chantier', icone: 'search', ouvrirAuFocus: true, fournir,
        surChoix: (el) => { choisi = el; const ph = el && phraseFerme ? phraseFerme(el.id) : null; note.textContent = ph ?? ''; note.hidden = !ph; majBouton(); } });
      return [h('p', {}, consigne), champ.element, note];
    },
    pret: () => !!choisi && note.hidden,
    executer: () => executer(choisi.id),
  });
}

/**
 * A32 (29/11/2026) : confirmation du changement de chantier d'une facture déjà reliée. « Retour » ne change rien ; « Oui, changer de chantier » écrit
 * (`executer()` : si elle lève, la fenêtre reste ouverte avec le message). Rend { ok: true, resultat } ou null.
 */
export function fenetreChangementChantier({ ancien, nouveau, executer }) {
  return fenetreAction({
    titre: 'Changer le chantier de cette facture ?', libelle: 'Oui, changer de chantier', libelleRetour: 'Retour',
    contenu: () => [h('p', { dataset: { role: 'ancien-chantier' } }, h('b', {}, 'Ancien : '), `${ancien}.`),
      h('p', { dataset: { role: 'nouveau-chantier' } }, h('b', {}, 'Nouveau : '), `${nouveau}.`),
      h('p', { class: 'aide' }, 'La décision sur la facture ne change pas. Le changement est noté dans le journal.')],
    executer,
  });
}

// ------------------------------------------------------------------ « + Facture »
/**
 * Message d'une facture déjà ajoutée : « Cette facture a déjà été ajoutée le … » puis un lien « Ouvrir la facture existante » (si son identifiant est connu),
 * qui ferme la fenêtre et ouvre la page Examiner de cette fiche. Toute autre erreur : null (message texte habituel).
 */
export function messageAjoutDoublon(e, fermer) {
  if (!e || e.code !== 'doublon') return null;
  const texte = h('span', { dataset: { role: 'doublon-message' } }, e.message);
  if (!e.factureId) return texte;
  const route = `achatsfactures/examiner/${encodeURIComponent(e.factureId)}`;
  const lien = h('a', { href: lienRoute(route), dataset: { role: 'facture-existante', facture: e.factureId },
    onclick: (ev) => { ev.preventDefault(); fermer(); naviguer(route); } }, 'Ouvrir la facture existante');
  return [texte, ' ', lien];
}

/**
 * Ajouter une facture reçue par courrier : un PDF de 10 Mo au plus. Le contrôle du fichier se fait avant l'envoi ; `actions` est la couche des actions métier (ajouterFacture) ;
 * `lireFiche(id)` (facultatif) relit la fiche rendue pour reconnaître une facture déjà ajoutée ; le résultat est { factureId, lectureReussie, lignesEcrites }.
 */
export function fenetreAjout({ actions, lireFiche = null }) {
  let fichier = null;
  const probleme = h('p', { class: 'erreur', role: 'alert', hidden: true, dataset: { erreur: 'fichier' } });
  const nom = h('p', { class: 'aide', dataset: { role: 'fichier-choisi' } }, 'Aucun fichier choisi.');
  let majBoutonRef = () => {};
  const selection = suivreSelection();
  const entree = h('input', { type: 'file', accept: 'application/pdf,.pdf', class: 'champ', dataset: { champ: 'fichier-facture' }, 'aria-label': 'Choisir un PDF',
    onchange: async (e) => {
      fichier = null; majBoutonRef();
      const n = selection.nouveau(); // une vérification lente d'un fichier plus ancien est ignorée
      const f = e.target.files?.[0];
      if (!f) { nom.textContent = 'Aucun fichier choisi.'; probleme.hidden = true; return; }
      nom.textContent = `${f.name} · ${tailleLisibleMo(f.size)}`;
      const m = await verifierFichierPdf(f);
      if (!selection.estCourant(n)) return;
      probleme.textContent = m ?? ''; probleme.hidden = !m;
      fichier = m ? null : f; majBoutonRef();
    } });
  return fenetreAction({
    titre: 'Ajouter une facture', libelle: 'Envoyer',
    contenu: (majBouton) => { majBoutonRef = majBouton; return [h('p', {}, `Choisis le PDF de la facture (${tailleLisibleMo(TAILLE_MAX_OCTETS)} au plus). Elle arrivera dans « À valider » après lecture.`), entree, nom, probleme]; },
    pret: () => !!fichier,
    executer: () => envoyerFacture(fichier, { actions, lireFiche }),
    messageErreur: messageAjoutDoublon,
  });
}
