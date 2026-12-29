// Brique « e-mail » du socle (gabarit « fenêtre e-mail », PR E1) : l'écran. La personne voit l'e-mail prêt, change ce qu'elle veut (adresses, objet, texte, pièces jointes),
// puis UN bouton « Envoyer ». L'e-mail part de la boîte de l'entreprise, par la porte (`courriel_envoyer`) : rien ne part jamais sans ce clic.
// Deux habillages, UN SEUL code : `creerBriqueEmail(options)` rend un élément à poser dans une fenêtre qui existe ; `ouvrirFenetreEmail(options)` le met seul dans sa fenêtre.
// Toutes les règles et toutes les phrases sont dans email-logique.js (pur, testé). La brique ne sait rien de l'appelant : il lui donne le départ, les pièces, les suggestions.
// Le résultat reste écrit DANS la brique (comme la fenêtre des devis), pas dans un message du bas de page : après un échec, la personne doit le lire à côté de son texte gardé.
// Compte lecteur : c'est l'appelant qui ne monte pas la brique.
import { h, icone, toast, dialogue, confirmer } from './ui.js';
import { saisieAdresses, poserFeuilleEmail } from './saisie-adresses.js';
import * as L from './email-logique.js';

const T = L.T;
let compteur = 0;

/** Un numéro de demande tiré au hasard (uuid) : le serveur ne l'accepte qu'une fois. */
function nouveauNumero() {
  if (typeof crypto?.randomUUID === 'function') return crypto.randomUUID();
  const o = crypto.getRandomValues(new Uint8Array(16));
  o[6] = (o[6] & 0x0f) | 0x40; o[8] = (o[8] & 0x3f) | 0x80;
  const x = [...o].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

/** Le contenu d'un fichier de l'ordinateur en base64 (sans l'en-tête « data: »). */
function enBase64(fichier) {
  return new Promise((resoudre, rejeter) => {
    const lecteur = new FileReader();
    lecteur.onerror = () => rejeter(new Error('lecture'));
    lecteur.onload = () => { const t = String(lecteur.result ?? ''); resoudre(t.slice(t.indexOf(',') + 1)); };
    lecteur.readAsDataURL(fichier);
  });
}

/**
 * La brique. Rend un élément à poser ; `element.brique` porte `rafraichir({ refaire })` (l'appelant le rappelle quand ses cases changent ou sur « Refaire le texte ») et `valeurs()`.
 * @param {object} o
 *  - usage, cible : le mot de l'usage (liste fermée du serveur) et les identifiants du sujet ; ils partent tels quels dans la demande
 *  - depart() : { a, cc, objet, message } de départ ; relu par `rafraichir` (un champ retouché n'est pas écrasé ; `refaire` refait l'objet et le message)
 *  - suggestions() : adresses proposées pendant la saisie
 *  - piecesProposees() : [{ id, nom, taille (octets, ou null : inconnue), sansFichier, voir(), telecharger() }]
 *  - empechement() : une raison de l'appelant qui grise « Envoyer », ou null
 *  - copier(valeurs) : le geste « Copier » de l'appelant (sans lui : le message va dans le presse-papiers)
 *  - apresEnvoi(resultat) : appelé quand l'e-mail est parti ({ etat, parti_le, refusees, metier, a, cc, demande_id })
 *  - proposerContact(adresse) : pour une adresse de « À » après l'envoi ; rend null (déjà connue : rien à proposer) ou { nom, agence, garder() }
 *  - donnees : { etat(), envoyer(demande) }, les appels à la porte ; sans elle, ceux de email-donnees.js
 *  - aideAdresse : la ligne grise sous « À » vide (défaut : « Tape l’adresse du destinataire. ») ; lienBrancher : { href } pour un titulaire quand la boîte n'est pas branchée ; fermer() : le bouton « Fermer » d'après l'envoi
 *  - surOccupe(vrai|faux) : appelé au début (dès le clic) et à la fin d'un envoi, pour que l'appelant fige ce qui est à lui
 */
export function creerBriqueEmail(o = {}) {
  poserFeuilleEmail();
  const uid = `email-${++compteur}`;
  const depart0 = lireDepart();
  const etat = { a: depart0.a, cc: depart0.cc, objet: depart0.objet, message: depart0.message, copieAMoi: o.copieAMoi !== false, proposees: lireProposees([]), ajoutees: [] };
  const touche = { a: false, cc: false, objet: false, message: false };
  let boite = { sorte: 'chargement', de: null }; // chargement | branchee | pas_branchee | indisponible
  let occupe = false;
  let occupeDit = false; // ce que l'appelant sait (`surOccupe`)
  let lectures = 0; // fichiers en cours de lecture
  let fini = null; // le résultat d'un envoi parti : la brique passe en lecture seule
  let basculeCopier = false; // après un refus « repli » : « Copier » devient le bouton jaune pour cet e-mail-là
  let incertain = false; // la dernière réponse ne dit pas si l'e-mail est parti : « Envoyer » demande une confirmation
  let demandeId = nouveauNumero();
  let donnees = o.donnees ?? null;
  let cleAjoutee = 0;
  let adressesFigees = false;
  let focusDonne = false;

  function lireDepart() {
    let d = {};
    try { d = o.depart?.() ?? {}; } catch (e) { console.warn(e); }
    const liste = (x) => (Array.isArray(x) ? x : x ? [x] : []).map((a) => String(a).trim()).filter(Boolean).slice(0, L.MAX_ADRESSES);
    return { a: liste(d.a), cc: liste(d.cc), objet: L.objetSurUneLigne(d.objet), message: String(d.message ?? '') };
  }
  /** Les pièces proposées par l'appelant ; une pièce retirée le reste (par identifiant) quand la liste est relue. */
  function lireProposees(avant) {
    let p = [];
    try { p = o.piecesProposees?.() ?? []; } catch (e) { console.warn(e); }
    const retirees = new Set(avant.filter((x) => x.retiree).map((x) => String(x.id)));
    return (Array.isArray(p) ? p : []).map((x) => ({ ...x, id: x.id, nom: String(x.nom ?? ''), taille: x.taille ?? null, sansFichier: x.sansFichier === true, retiree: retirees.has(String(x.id)) }));
  }
  const empechement = () => { try { return o.empechement?.() || null; } catch (e) { console.warn(e); return null; } };
  const repli = () => boite.sorte === 'pas_branchee' || boite.sorte === 'indisponible';
  const verrouille = () => occupe || Boolean(fini);

  // ---------------------------------------------------------------- les éléments
  const racine = h('div', { class: 'brique-email', dataset: { role: 'brique-email', etat: 'chargement' } });
  const chargement = h('p', { class: 'email-discret', role: 'status', dataset: { zone: 'chargement-email' } }, T.chargement);

  const valeurDe = h('span', { class: 'email-de', dataset: { valeur: 'de-email' } });
  const ligneDe = h('div', { class: 'email-ligne', dataset: { zone: 'de-email' } }, h('span', { class: 'etiquette email-etiquette' }, T.de), valeurDe);

  const adresses = saisieAdresses({
    lire: (cle) => (cle === 'copie' ? etat.cc : etat.a),
    ecrire: (cle, liste) => { if (cle === 'copie') { etat.cc = liste; touche.cc = true; } else { etat.a = liste; touche.a = true; } },
    surChangement: () => maj(),
    refus: L.refusAdresse,
    plafond: () => ({ max: L.MAX_ADRESSES, texte: T.maximumAdresses }),
    suggestions: () => { try { return o.suggestions?.() ?? []; } catch (e) { console.warn(e); return []; } },
    suffixe: '-email',
  });
  const [champA] = adresses.champs();
  champA.addEventListener('input', () => maj()); // une adresse en cours de frappe allume déjà « Envoyer » : le clic l'ajoute (ou montre son refus)
  const aideAdresse = h('p', { class: 'email-discret email-sous-champ', hidden: true, dataset: { zone: 'aide-adresse-email' } }, o.aideAdresse ?? T.aideAdresse);
  const erreurAdresses = h('p', { class: 'erreur email-sous-champ', role: 'alert', hidden: true, dataset: { erreur: 'adresses-email' } });

  const caseCopie = h('input', { type: 'checkbox', checked: etat.copieAMoi, dataset: { champ: 'copie-a-moi-email' }, onchange: () => { etat.copieAMoi = caseCopie.checked; } });
  const texteCopie = h('span', {});
  const ligneCopie = h('label', { class: 'case email-copie email-sous-champ', dataset: { zone: 'copie-a-moi-email' } }, caseCopie, texteCopie);

  const objet = h('input', { class: 'champ', type: 'text', id: `${uid}-objet`, maxlength: String(L.MAX_OBJET), autocomplete: 'off', dataset: { champ: 'objet-email' },
    oninput: () => { const propre = L.objetSurUneLigne(objet.value); if (propre !== objet.value) objet.value = propre; etat.objet = objet.value; touche.objet = true; maj(); } });
  const ligneObjet = h('div', { class: 'email-ligne', dataset: { zone: 'objet-email' } }, h('label', { class: 'etiquette email-etiquette', for: `${uid}-objet` }, T.objet), objet);
  const message = h('textarea', { class: 'champ email-message', rows: '8', maxlength: String(L.MAX_MESSAGE), 'aria-label': T.message, dataset: { champ: 'message-email' },
    oninput: () => { etat.message = message.value; touche.message = true; maj(); } });
  const erreurTexte = h('p', { class: 'erreur', role: 'alert', hidden: true, dataset: { erreur: 'texte-email' } });

  const titrePieces = h('span', { dataset: { valeur: 'titre-pieces-email' } });
  const maxPieces = h('span', { class: 'email-discret', dataset: { valeur: 'maximum-pieces-email' } }, T.maximumPoids);
  const listePieces = h('ul', { class: 'email-liste-pieces' });
  const choixFichiers = h('input', { type: 'file', multiple: true, hidden: true, accept: L.ACCEPT_FICHIERS, 'aria-label': 'Choisir des fichiers à joindre', dataset: { champ: 'fichiers-email' },
    onchange: () => { const f = [...choixFichiers.files]; choixFichiers.value = ''; return ajouterFichiers(f); } });
  // Ouvre le choix de fichiers de l'ordinateur : rien à attendre, le bouton ne passe pas « occupé ».
  const boutonAjouter = h('button', { type: 'button', class: 'email-ajouter', occupe: false, dataset: { action: 'ajouter-fichier-email' }, onclick: () => choixFichiers.click() }, T.ajouterFichier);
  const messagePieces = h('p', { hidden: true, dataset: { erreur: 'pieces-email' } });
  const blocPieces = h('div', { class: 'email-pieces', dataset: { zone: 'pieces-email' } },
    h('div', { class: 'email-pieces-tete' }, titrePieces, maxPieces), listePieces, boutonAjouter, choixFichiers, messagePieces);
  blocPieces.addEventListener('dragover', (e) => { if (!peutAjouter()) return; e.preventDefault(); blocPieces.classList.add('email-pieces-survol'); });
  blocPieces.addEventListener('dragleave', () => blocPieces.classList.remove('email-pieces-survol'));
  blocPieces.addEventListener('drop', (e) => { blocPieces.classList.remove('email-pieces-survol'); if (!peutAjouter()) return; e.preventDefault(); ajouterFichiers([...(e.dataTransfer?.files ?? [])]); });

  const phraseBoite = h('p', { class: 'email-discret', hidden: true, dataset: { zone: 'etat-boite-email' } });
  const resultat = h('div', { class: 'email-resultat', role: 'status', 'aria-live': 'polite', hidden: true, dataset: { zone: 'resultat-email' } });
  const question = h('div', { class: 'email-question', hidden: true, dataset: { zone: 'question-email' } });
  const contacts = h('div', { class: 'email-contacts', hidden: true, dataset: { zone: 'contacts-email' } });
  const enCours = h('p', { class: 'email-discret', role: 'status', hidden: true, dataset: { zone: 'en-cours-email' } }, T.enCours);

  // Un envoi avec 10 Mo de pièces peut être long : le bouton reste « occupé » jusqu'à 130 s (la porte coupe à 120 s).
  const boutonEnvoyer = h('button', { type: 'button', class: 'bouton bouton-principal', delaiOccupe: 130000, dataset: { action: 'envoyer-email' }, onclick: () => envoyer().finally(() => setTimeout(maj, 0)) }, T.envoyer); // `maj` après la libération du bouton occupé : c'est elle qui décide s'il est gris
  const boutonCopier = h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'copier-email' }, onclick: () => copier() }, T.copier);
  const boutonFermer = h('button', { type: 'button', class: 'bouton bouton-secondaire', hidden: true, occupe: false, dataset: { action: 'fermer-email' }, onclick: () => o.fermer?.(fini) }, T.fermer);
  const raison = h('p', { class: 'email-discret email-raison', id: `${uid}-raison`, hidden: true, dataset: { zone: 'raison-email' } });
  const actions = h('div', { class: 'email-actions' }, boutonEnvoyer, boutonCopier, boutonFermer);

  const corps = h('div', { class: 'email-corps', hidden: true },
    ligneDe, adresses.element, aideAdresse, erreurAdresses, ligneCopie, ligneObjet, message, erreurTexte, blocPieces);
  racine.append(chargement, corps, phraseBoite, resultat, question, contacts, enCours, actions, raison);
  actions.hidden = true;
  objet.value = etat.objet;
  message.value = etat.message;

  // ---------------------------------------------------------------- pièces
  const peutAjouter = () => boite.sorte === 'branchee' && !verrouille();
  const dire = (el, texte, ton = 'erreur') => {
    el.replaceChildren(...(texte ? (ton === 'limite' ? [icone('info', { taille: 16 }), h('span', {}, texte)] : [texte]) : []));
    el.className = ton === 'limite' ? 'email-limite' : 'erreur';
    if (el === erreurAdresses) el.classList.add('email-sous-champ');
    if (ton === 'limite') el.setAttribute('role', 'status'); else el.setAttribute('role', 'alert');
    el.hidden = !texte;
  };
  let refusPieces = null; // { texte, ton } : le dernier refus d'un fichier, ou du serveur ; il part au geste suivant sur les pièces

  async function ajouterFichiers(fichiers) {
    if (!peutAjouter() || !fichiers.length) return;
    refusPieces = null;
    for (const f of fichiers) {
      const decrit = { nom: f.name, taille: f.size };
      const refus = L.refusFichier(decrit);
      if (refus) { refusPieces = { texte: refus, ton: 'erreur' }; continue; }
      if (L.bilanPieces(etat.proposees, etat.ajoutees).nombre + lectures >= L.MAX_PIECES) { refusPieces = { texte: T.maximumPieces, ton: 'limite' }; continue; }
      if (f.size > L.POIDS_MAX) { refusPieces = { texte: `Trop lourd : ${L.tailleLisible(f.size)}, 10 Mo au plus.`, ton: 'limite' }; continue; } // jamais lu : il ne partirait pas
      lectures += 1; maj();
      try {
        const contenu = await enBase64(f);
        etat.ajoutees = [...etat.ajoutees, { cle: `ajoutee-${++cleAjoutee}`, nom: L.nomPropre(f.name), taille: f.size, contenu }];
      } catch {
        refusPieces = { texte: T.fichierIllisible, ton: 'erreur' };
      }
      lectures -= 1;
    }
    maj();
  }

  function dessinerPieces() {
    const enRepli = repli();
    const bilan = L.bilanPieces(etat.proposees, etat.ajoutees);
    titrePieces.textContent = enRepli ? `Pièces à joindre (${etat.proposees.filter((p) => !p.sansFichier).length})` : bilan.titre;
    maxPieces.hidden = enRepli;
    const fige = verrouille();
    const croix = (nom, action, surClic) => h('button', { type: 'button', class: 'bouton-icone email-piece-croix', occupe: false, 'aria-label': `Retirer ${nom}`, disabled: fige || null, dataset: { action }, onclick: surClic }, icone('x', { taille: 14 }));
    const lien = (libelle, action, surClic, nom) => h('button', { type: 'button', class: 'email-lien', 'aria-label': `${libelle} ${nom}`, dataset: { action }, onclick: surClic }, libelle);
    const lignes = etat.proposees.map((p) => {
      const taille = p.taille !== null && L.tailleLisible(p.taille) ? ` · ${L.tailleLisible(p.taille)}` : '';
      if (p.sansFichier) return h('li', { class: 'email-piece email-piece-sans-fichier', dataset: { piece: 'proposee', id: String(p.id), etat: 'sans-fichier' } }, h('span', { class: 'email-piece-nom' }, p.nom), h('span', { class: 'email-discret' }, T.sansFichier));
      if (enRepli) return h('li', { class: 'email-piece', dataset: { piece: 'proposee', id: String(p.id), etat: 'a-telecharger' } }, h('span', { class: 'email-piece-nom' }, `${p.nom}${taille}`),
        (p.telecharger || p.voir) ? lien(T.telecharger, 'telecharger-piece-email', () => (p.telecharger ?? p.voir)(), p.nom) : null);
      if (p.retiree) return h('li', { class: 'email-piece email-piece-retiree', dataset: { piece: 'proposee', id: String(p.id), etat: 'retiree' } }, h('span', { class: 'email-piece-nom' }, `${p.nom}${taille}`),
        fige ? null : lien(T.remettre, 'remettre-piece-email', () => { p.retiree = false; refusPieces = null; maj(); }, p.nom));
      return h('li', { class: 'email-piece', dataset: { piece: 'proposee', id: String(p.id), etat: 'jointe' } }, h('span', { class: 'email-piece-nom' }, `${p.nom}${taille}`),
        p.voir ? lien(T.voir, 'voir-piece-email', () => p.voir(), p.nom) : null,
        fini ? null : croix(p.nom, 'retirer-piece-email', () => { p.retiree = true; refusPieces = null; maj(); }));
    });
    const ajoutees = enRepli ? [] : etat.ajoutees.map((p) => h('li', { class: 'email-piece email-piece-ajoutee', dataset: { piece: 'ajoutee', etat: 'jointe' } }, h('span', { class: 'email-piece-nom' }, `${p.nom} · ${L.tailleLisible(p.taille)}`),
      h('span', { class: 'email-discret' }, T.ajoutee),
      fini ? null : croix(p.nom, 'retirer-ajoutee-email', () => { etat.ajoutees = etat.ajoutees.filter((x) => x.cle !== p.cle); refusPieces = null; maj(); })));
    listePieces.replaceChildren(...lignes, ...ajoutees);
    boutonAjouter.hidden = enRepli || Boolean(fini);
    boutonAjouter.disabled = occupe || lectures > 0;
    // Sous la liste : le refus du dernier fichier (ou du serveur), sinon la limite dépassée (trop lourd, trop de pièces), sinon la lecture en cours.
    const limite = enRepli ? null : bilan.phrase;
    if (refusPieces) dire(messagePieces, refusPieces.texte, refusPieces.ton);
    else if (limite) dire(messagePieces, limite, 'limite');
    else if (lectures > 0) dire(messagePieces, T.lecture, 'limite');
    else dire(messagePieces, '');
  }

  // ---------------------------------------------------------------- l'état de l'écran
  function raisonGris() {
    if (lectures > 0) return T.lecture;
    const enAttente = !etat.a.length && champA.value.trim() ? [champA.value.trim()] : etat.a; // une adresse tapée mais pas encore ajoutée : le clic la juge
    return L.raisonEnvoyerGris({ ...etat, a: enAttente }, empechement());
  }

  function maj() {
    const sorte = boite.sorte;
    racine.dataset.etat = fini ? 'envoye' : sorte === 'chargement' ? 'chargement' : sorte === 'branchee' ? (basculeCopier ? 'repli-copier' : 'pret') : sorte === 'pas_branchee' ? 'pas-branche' : 'indisponible';
    chargement.hidden = sorte !== 'chargement';
    corps.hidden = sorte === 'chargement';
    actions.hidden = sorte === 'chargement';
    const branchee = sorte === 'branchee';
    ligneDe.hidden = !branchee;
    valeurDe.textContent = boite.de ?? '';
    ligneCopie.hidden = !branchee;
    texteCopie.textContent = T.copieAMoi(boite.de ?? '');
    aideAdresse.hidden = etat.a.length > 0 || Boolean(champA.value.trim()) || Boolean(fini); // elle part dès la première lettre : rien ne bouge sous la souris au moment du clic sur « Envoyer »
    const fige = verrouille();
    if (fige !== adressesFigees) { adressesFigees = fige; adresses.desactiver(fige); } // seulement au changement : la saisie n'est pas redessinée à chaque frappe
    objet.readOnly = fige; message.readOnly = fige; caseCopie.disabled = fige;
    dessinerPieces();

    // La phrase de la boîte : pas branchée (avec le lien des Réglages pour un titulaire), ou état illisible (avec « Réessayer »).
    if (sorte === 'pas_branchee') phraseBoite.replaceChildren(boite.phrase ?? T.pasBranche, ...(o.lienBrancher?.href && !boite.phrase ? [' ', h('a', { class: 'email-lien', href: o.lienBrancher.href, dataset: { action: 'brancher-boite-email' } }, T.brancher)] : []));
    else if (sorte === 'indisponible') phraseBoite.replaceChildren(T.indisponible, ' ', h('button', { type: 'button', class: 'email-lien', dataset: { action: 'reessayer-etat-email' }, onclick: () => lireBoite() }, T.reessayer));
    phraseBoite.hidden = branchee || sorte === 'chargement';

    // Un seul bouton jaune : « Envoyer » ; « Copier » quand l'envoi n'est pas possible d'ici. Après l'envoi : « Fermer » seul (jamais « Annuler » à côté d'un e-mail parti).
    const copierJaune = !branchee || basculeCopier;
    boutonEnvoyer.hidden = !branchee || Boolean(fini);
    boutonEnvoyer.className = `bouton ${copierJaune ? 'bouton-secondaire' : 'bouton-principal'}`;
    boutonCopier.hidden = Boolean(fini);
    boutonCopier.className = `bouton ${copierJaune ? 'bouton-principal' : 'bouton-secondaire'}`;
    boutonCopier.disabled = occupe;
    boutonFermer.hidden = !fini || typeof o.fermer !== 'function';
    const r = branchee && !fini ? raisonGris() : null;
    if (boutonEnvoyer.dataset.etat !== 'occupe') boutonEnvoyer.disabled = occupe || Boolean(r) || !question.hidden;
    raison.textContent = r && !occupe ? r : '';
    raison.hidden = !raison.textContent;
    if (raison.hidden) boutonEnvoyer.removeAttribute('aria-describedby'); else boutonEnvoyer.setAttribute('aria-describedby', raison.id);
    enCours.hidden = !occupe;
    if (occupe !== occupeDit) { occupeDit = occupe; try { o.surOccupe?.(occupe); } catch (e) { console.warn(e); } }
  }

  const ligne = ({ ton, texte }) => h('p', { class: `email-resultat-ligne email-ton-${ton}`, dataset: { ton } }, ton === 'limite' ? icone('info', { taille: 16 }) : null, h('span', {}, texte));
  function montrerResultat(lignes, { code = '', garde = false } = {}) {
    resultat.replaceChildren(...lignes.map(ligne), ...(garde ? [h('p', { class: 'email-discret', dataset: { valeur: 'tout-est-garde-email' } }, T.gardes)] : []));
    resultat.dataset.code = code;
    resultat.hidden = !lignes.length;
  }
  function effacerMessages() {
    montrerResultat([]);
    dire(erreurAdresses, ''); dire(erreurTexte, '');
    refusPieces = null;
    question.replaceChildren(); question.hidden = true;
  }

  // ---------------------------------------------------------------- la boîte d'envoi
  async function lireBoite() {
    boite = { sorte: 'chargement', de: null };
    maj();
    try {
      if (!donnees) donnees = await import('./email-donnees.js');
      const e = L.lireEtat(await donnees.etat());
      if (!e.branche) boite = { sorte: 'pas_branchee', de: null };
      else if (e.restant !== null && e.restant <= 0) boite = { sorte: 'pas_branchee', de: null, phrase: L.lireRefus('plafond').texte }; // plafond du jour atteint : le même repli, avec sa phrase
      else boite = { sorte: 'branchee', de: e.de };
    } catch (e) {
      console.warn(e);
      boite = e?.codeServeur === 'pas_branche' ? { sorte: 'pas_branchee', de: null } : { sorte: 'indisponible', de: null };
    }
    maj();
    // Seule dans sa fenêtre : le curseur va là où il manque quelque chose (« À » vide), sinon dans l'objet (comme la fenêtre des devis). Posée chez un appelant, elle ne prend jamais le focus.
    if (o.focusAuDepart && !focusDonne) { focusDonne = true; if (etat.a.length) objet.focus(); else adresses.focus(); }
  }

  // ---------------------------------------------------------------- copier
  const valeurs = () => ({ a: [...etat.a], cc: [...etat.cc], objet: etat.objet, message: etat.message });
  async function copier() {
    if (occupe) return;
    if (typeof o.copier === 'function') { await o.copier(valeurs()); return; }
    try { await navigator.clipboard.writeText(etat.message); toast(T.copie); } catch (e) { console.warn(e); toast(T.copieImpossible, { type: 'erreur', duree: 0 }); }
  }

  // ---------------------------------------------------------------- envoyer
  /** Ne lève jamais : tout résultat et tout échec s'écrivent dans la brique. Un second clic pendant l'envoi ne fait rien (une seule demande). */
  async function envoyer({ renvoyer = false } = {}) {
    if (occupe || fini || boite.sorte !== 'branchee') return;
    if (!adresses.valider()) { maj(); return; } // une adresse tapée mais refusée : son motif est sous le champ, rien ne part
    if (raisonGris()) { maj(); return; }
    let accord = renvoyer;
    if (incertain) {
      // On ne sait pas si le premier est parti : renvoyer est un choix de la personne, jamais un automatisme. Accepté, c'est une nouvelle demande (nouveau numéro).
      if (!await confirmer(T.confirmerRenvoiTitre, T.confirmerRenvoi, { libelleOk: T.renvoyer })) return;
      demandeId = nouveauNumero(); incertain = false; accord = true;
    }
    effacerMessages();
    occupe = true; maj();
    const demande = L.construireDemande({ usage: o.usage, cible: o.cible, demandeId, etat, renvoyer: accord });
    let reponse = null; let erreur = null;
    try { reponse = await donnees.envoyer(demande); } catch (e) { console.warn(e); erreur = e ?? new Error('envoi'); }
    occupe = false;
    if (erreur) {
      const refus = L.lireRefus(erreur.codeServeur);
      if (refus.certain) demandeId = nouveauNumero(); // le serveur a dit que rien n'est parti : la prochaine demande est une autre demande
      if (refus.repli) basculeCopier = true;
      if (refus.champ === 'adresses') dire(erreurAdresses, refus.texte);
      else if (refus.champ === 'texte') dire(erreurTexte, refus.texte);
      else if (refus.champ === 'pieces') refusPieces = { texte: refus.texte, ton: 'erreur' };
      montrerResultat(refus.champ ? [] : [{ ton: refus.ton, texte: refus.texte }], { code: refus.code, garde: !refus.champ });
      maj();
      return;
    }
    const lu = L.lireReponse(reponse, demande.a);
    if (lu.sorte === 'a_confirmer') {
      // Le serveur n'a rien envoyé : il demande un accord. « Renvoyer » repart avec l'accord, sous un nouveau numéro de demande.
      demandeId = nouveauNumero();
      montrerResultat(lu.lignes, { code: 'a_confirmer' });
      question.replaceChildren(
        h('button', { type: 'button', class: 'bouton bouton-secondaire', delaiOccupe: 130000, dataset: { action: 'renvoyer-email' }, onclick: () => { question.hidden = true; return envoyer({ renvoyer: true }).finally(() => setTimeout(maj, 0)); } }, T.renvoyer),
        h('button', { type: 'button', class: 'bouton bouton-secondaire', occupe: false, dataset: { action: 'ne-pas-renvoyer-email' }, onclick: () => { effacerMessages(); maj(); } }, T.nePasRenvoyer));
      question.hidden = false;
      maj();
      return;
    }
    if (lu.sorte === 'incertain') {
      incertain = true;
      montrerResultat(lu.lignes, { code: 'incertain', garde: true });
      maj();
      return;
    }
    // Parti (ou déjà parti) : lecture seule, « Fermer », proposition de contact.
    fini = { etat: lu.sorte, parti_le: reponse.parti_le ?? null, refusees: lu.refusees, metier: reponse.metier ?? 'aucun', a: demande.a, cc: demande.cc, demande_id: demande.demande_id };
    montrerResultat(lu.lignes, { code: lu.sorte });
    maj();
    if (lu.sorte === 'parti') proposerContacts(lu.recues);
    try { o.apresEnvoi?.(fini); } catch (e) { console.warn(e); }
  }

  /** Après un envoi réussi : pour chaque adresse de « À » que l'appelant ne connaît pas, « Garder … dans les contacts ? ». Jamais ajoutée toute seule ; « Non merci » n'écrit rien. */
  function proposerContacts(adressesRecues) {
    if (typeof o.proposerContact !== 'function') return;
    const blocs = [];
    for (const adresse of adressesRecues) {
      let p = null;
      try { p = o.proposerContact(adresse); } catch (e) { console.warn(e); }
      if (!p || typeof p.garder !== 'function') continue;
      const refus = h('p', { class: 'erreur', role: 'alert', hidden: true });
      const bloc = h('div', { class: 'email-contact', dataset: { contact: adresse } });
      const garder = h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'garder-contact-email' },
        onclick: async () => {
          refus.hidden = true;
          try { await p.garder(adresse); bloc.replaceChildren(h('p', { class: 'email-ton-bon', dataset: { ton: 'bon' } }, T.contactGarde(adresse))); } catch (e) { console.warn(e); refus.textContent = T.contactRefuse; refus.hidden = false; }
        } }, T.garder);
      const non = h('button', { type: 'button', class: 'email-lien', dataset: { action: 'refuser-contact-email' }, onclick: () => { bloc.remove(); contacts.hidden = !contacts.children.length; } }, T.nonMerci);
      bloc.append(h('p', {}, L.phraseGarderContact(adresse, p)), h('div', { class: 'email-contact-boutons' }, garder, non), refus);
      blocs.push(bloc);
    }
    contacts.replaceChildren(...blocs);
    contacts.hidden = !blocs.length;
  }

  /** L'appelant a changé quelque chose (case cochée, « Refaire le texte ») : le départ et les pièces sont relus. Un champ retouché n'est pas écrasé ; `refaire` refait l'objet et le message. */
  function rafraichir({ refaire = false } = {}) {
    if (fini || occupe) return;
    const d = lireDepart();
    if (!touche.a) etat.a = d.a;
    if (!touche.cc) etat.cc = d.cc;
    if (refaire || !touche.objet) { etat.objet = d.objet; objet.value = d.objet; touche.objet = false; }
    if (refaire || !touche.message) { etat.message = d.message; message.value = d.message; touche.message = false; }
    etat.proposees = lireProposees(etat.proposees);
    adresses.dessiner();
    maj();
  }

  racine.brique = { rafraichir, valeurs, occupe: () => occupe, resultat: () => fini };
  maj();
  lireBoite();
  return racine;
}

/**
 * La brique seule dans sa fenêtre (« Préparer l'e-mail »). Mêmes options que `creerBriqueEmail`, plus `titre`.
 * Rend une promesse : le résultat de l'envoi si l'e-mail est parti, sinon null. Pendant l'envoi, rien ne ferme la fenêtre.
 */
export function ouvrirFenetreEmail(o = {}) {
  let fermerFenetre = () => {};
  const element = creerBriqueEmail({ ...o, focusAuDepart: true, fermer: () => fermerFenetre() });
  return dialogue({
    titre: o.titre ?? 'Préparer l’e-mail',
    classe: 'dialogue-formulaire dialogue-email',
    contenu: element,
    boutons: [], // la brique dessine ses propres boutons : les deux habillages ont le même code
    peutFermer: () => !element.brique.occupe(),
    auMontage: ({ fermer }) => { fermerFenetre = () => fermer(null, true); },
  }).then(() => element.brique.resultat());
}
