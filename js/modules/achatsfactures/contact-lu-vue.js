// B3 (22/12/2026) : la ligne « Contact du fournisseur (lu sur la facture) », en bas de la carte « La facture » (dessins validés du 22/12, 1 à 3). Fichier d'écran (pas copié vers le serveur).
// Le contact lu s'affiche tel qu'imprimé, SANS crayon (il se corrige là où il vit : contacts du fournisseur, écran Négociations). Un petit bouton gris PROPOSE de l'ajouter aux contacts du
// fournisseur : rien n'est ajouté sans ce clic, par la porte existante `ajouter_contact_fournisseur` (078), la même que l'écran Négociations et l'assistant. L'extraction n'est jamais modifiée.
// Les contacts actifs sont lus APRÈS l'affichage de la fiche (jamais bloquant) ; en panne, le bouton s'affiche quand même (la porte refuse un doublon).
import { h, toast, valeurManquante, iconeInfo, signalerBoutonOccupe } from '../../os/ui.js';
import { TEXTES_CONTACT_LU as T, etatContact, explicationContact, contactDejaConnu, corpsAjoutContact, natureEchec, phraseRefus as phraseDuRefus } from './contact-lu.js';

/**
 * `lireContacts(fournisseurId)` → { lecture, lignes } (ne lève jamais) ; `ajouterContact(corps)` : l'action de la porte ; `estLecteur()` : compte en lecture seule ; `vivant()` : l'écran est encore là.
 * Rend `bloc(f, bulleLecture)` : l'élément de la ligne (redessiné sur place quand les contacts arrivent ou qu'un ajout se termine).
 */
export function creerContactLu({ lireContacts, ajouterContact, estLecteur = () => false, vivant = () => true }) {
  let cle = null;          // facture + fournisseur de l'état ci-dessous
  let contacts = null;     // null : pas encore lus ; sinon { lecture, lignes }
  let demandes = false;    // la lecture des contacts est partie pour cette clé
  let geste = 'repos';     // repos | envoi | ajoute | panne | refus
  let phraseRefus = '';
  let element = null;
  let dernier = null;      // [f, bulleLecture] du dernier dessin

  const redessiner = () => {
    if (!vivant() || !element?.isConnected || !dernier) return;
    const n = dessiner(...dernier);
    element.replaceWith(n);
    element = n;
  };

  async function chargerContacts(fournisseurId, pour) {
    let r;
    try { r = await lireContacts(fournisseurId); } catch { r = { lecture: 'panne', lignes: [] }; }
    if (cle !== pour) return;
    contacts = r ?? { lecture: 'panne', lignes: [] };
    redessiner();
  }

  async function ajouter(fournisseurId, contact, bouton) {
    if (geste === 'envoi') return;
    const pour = cle;
    geste = 'envoi';
    signalerBoutonOccupe(bouton);
    try {
      await ajouterContact(corpsAjoutContact(fournisseurId, contact));
      if (cle !== pour) return;
      geste = 'ajoute';
      toast(T.ajoute);
    } catch (e) {
      if (cle !== pour) return;
      const nature = natureEchec(e);
      if (nature === 'doublon') { geste = 'ajoute'; void chargerContacts(fournisseurId, pour); } else if (nature === 'refus') { geste = 'refus'; phraseRefus = phraseDuRefus(e); } else geste = 'panne';
    }
    redessiner();
  }

  function actions(f, contact) {
    const fiche = f.fiche_fournisseur?.id ?? null;
    if (estLecteur() || !fiche) return null;   // lecteur : rien à faire ; fournisseur pas reconnu : l'ⓘ est à côté de la valeur
    if (geste === 'ajoute' || (contacts?.lecture === 'ok' && contactDejaConnu(contact, contacts.lignes))) {
      return h('span', { class: 'contact-lu-ok', dataset: { role: 'contact-lu-deja' } }, T.deja);
    }
    if (geste === 'refus') return h('span', { class: 'contact-lu-erreur', role: 'alert', dataset: { role: 'contact-lu-refus' } }, phraseRefus);
    const bouton = h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: geste === 'panne' ? 'contact-lu-reessayer' : 'contact-lu-ajouter' } }, geste === 'panne' ? T.reessayer : T.bouton);
    bouton.addEventListener('click', () => { void ajouter(fiche, contact, bouton); });
    if (geste === 'envoi') signalerBoutonOccupe(bouton);
    if (geste === 'panne') return [h('span', { class: 'contact-lu-erreur', role: 'alert', dataset: { role: 'contact-lu-panne' } }, T.panne), bouton];
    return bouton;
  }

  function valeur(contact) {
    const suite = [contact.telephone, contact.email].filter(Boolean);
    return [
      contact.nom ? h('b', { dataset: { role: 'contact-lu-nom' } }, contact.nom) : null,
      contact.fonction ? (contact.nom ? `, ${contact.fonction}` : contact.fonction) : null,
      suite.length ? `${contact.nom || contact.fonction ? ' · ' : ''}${suite.join(' · ')}` : null,
    ].filter(Boolean);
  }

  function dessiner(f, bulleLecture) {
    if (bulleLecture) {   // lecture pas finie : la bulle habituelle de la carte
      return h('div', { class: 'contact-lu', dataset: { role: 'contact-lu', etat: 'lecture' } }, h('span', { class: 'etiquette' }, T.titre),
        h('div', { class: 'valeur-lue', dataset: { role: 'contact-lu-valeur' } }, valeurManquante(bulleLecture, T.titre)));
    }
    const { etat, contact } = etatContact(f.extraction);
    const fiche = f.fiche_fournisseur?.id ?? null;
    let ligneValeur;
    if (etat === 'lu') {
      ligneValeur = h('div', { class: 'valeur-lue', dataset: { role: 'contact-lu-valeur' } }, ...valeur(contact),
        !fiche && !estLecteur() ? [' ', iconeInfo(T.sansFiche, 'Ajouter aux contacts du fournisseur')] : null);
    } else {
      ligneValeur = h('div', { class: 'valeur-lue', dataset: { role: 'contact-lu-valeur' } }, valeurManquante(explicationContact(etat), T.titre));
    }
    const gestes = etat === 'lu' ? actions(f, contact) : null;
    return h('div', { class: 'contact-lu', dataset: { role: 'contact-lu', etat } },
      h('span', { class: 'etiquette' }, T.titre), ligneValeur,
      gestes ? h('div', { class: 'contact-lu-actions' }, gestes) : null);
  }

  /** La ligne du contact de la facture `f` ; `bulleLecture` : la bulle d'une lecture pas finie (elle passe avant tout). */
  return function bloc(f, bulleLecture = null) {
    const { etat } = etatContact(f.extraction);
    const fiche = f.fiche_fournisseur?.id ?? null;
    const nouvelle = `${f.id}|${fiche ?? ''}`;
    if (nouvelle !== cle) { cle = nouvelle; contacts = null; geste = 'repos'; phraseRefus = ''; demandes = false; }
    // Lus une fois, seulement quand il y a de quoi proposer : contact lu, lecture finie, fournisseur reconnu, compte qui peut écrire.
    if (!demandes && etat === 'lu' && fiche && !bulleLecture && !estLecteur()) { demandes = true; queueMicrotask(() => { void chargerContacts(fiche, nouvelle); }); }
    dernier = [f, bulleLecture];
    element = dessiner(f, bulleLecture);
    return element;
  };
}
