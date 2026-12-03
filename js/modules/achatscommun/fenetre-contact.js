// Code partagé des modules Achats (« À négocier », PR 3a, 03/12/2026, dessin validé par le propriétaire) : la fenêtre « Contacter le fournisseur » de la table des négociations.
// Elle montre les informations (fournisseur et agence sans téléphone, article, facture d'origine, prix de référence, prix facturé, écart), la phrase « Rien n'est envoyé… », un texte
// tout prêt MODIFIABLE (rien n'en est enregistré), « Copier le texte » (copie le texte tel qu'il est écrit), « Annuler » (la ligne reste « À négocier ») et « ✓ C'est fait, je l'ai
// contacté » (la ligne passe « En discussion »). Aucune écriture ici : `ecrire(corps)` est fourni par l'écran (porte `noter_contact_decision`). La fenêtre reste OUVERTE si la porte refuse.
// Logique pure (champs, texte, corps) : a-negocier.js, testée par node. L'agence est lue à l'ouverture (a-negocier-donnees.js).
import { h, icone, valeurManquante, toast } from '../../os/ui.js';
import { fenetreAction } from './fenetre-action.js';
import { feuilleCommune } from './fenetre-iban.js';
import { TEXTES_CONTACT, champsContact, texteContact, corpsContact, lignesTexte } from './a-negocier.js';

async function copier(texte) {
  try { await navigator.clipboard.writeText(texte); return true; } catch { return false; }
}

/**
 * Ouvre la fenêtre pour la ligne `ligne` (négociation et discussion jointes). `lettre` : la lettre du fournisseur ; `agence` : { texte, raison } (lue par l'appelant) ;
 * `entreprise` : le nom de l'entreprise de l'espace (signature, ou rien) ; `hausse` : { prix_premier, date_premier, prix_dernier, date_dernier, variation_pct } d'une ligne sans facture d'origine (ou null) ; `ecrire(corps)` : l'action `noter_contact_decision`. Rend { ok: true } après « C'est fait », sinon null.
 */
export function fenetreContact({ ligne, lettre = '', agence, entreprise = '', hausse = null, ecrire }) {
  feuilleCommune();
  const etat = { texte: texteContact(ligne, { entreprise, hausse }) };
  return fenetreAction({
    titre: TEXTES_CONTACT.titre, classe: 'dialogue-formulaire dialogue-contester dialogue-contact', libelle: TEXTES_CONTACT.fait, libelleRetour: TEXTES_CONTACT.annuler,
    contenu: () => {
      const zone = h('textarea', { class: 'champ ct-texte-suggere', rows: lignesTexte(etat.texte), id: 'ct-texte-contact', dataset: { role: 'texte-contact' }, 'aria-label': TEXTES_CONTACT.libelleTexte, oninput: (e) => { etat.texte = e.target.value; e.target.rows = lignesTexte(etat.texte); } });
      zone.value = etat.texte;
      return h('div', { class: 'pile' },
        h('div', { class: 'ct-champs', dataset: { role: 'contact-champs' } }, champsContact(ligne, { lettre, agence, hausse }).map((c) => h('div', { class: 'ct-champ', dataset: { champ: c.cle } },
          h('span', { class: 'etiquette' }, c.libelle),
          h('span', { class: `ct-valeur${c.attention ? ' ct-attention' : ''}` }, c.valeur ?? valeurManquante(c.pourquoi, c.libelle))))),
        h('p', { class: 'ct-rien-envoye', role: 'note', dataset: { role: 'rien-envoye' } }, TEXTES_CONTACT.rienEnvoye),
        h('label', { class: 'bloc-champ', for: 'ct-texte-contact' }, h('span', { class: 'etiquette' }, TEXTES_CONTACT.libelleTexte), zone),
        h('div', {}, h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'copier-texte' }, onclick: async () => {
          if (await copier(etat.texte)) toast(TEXTES_CONTACT.copie);
          else { zone.focus(); zone.select(); toast(TEXTES_CONTACT.copieImpossible, { type: 'erreur' }); }
        } }, icone('copy', { taille: 16 }), TEXTES_CONTACT.copier)));
    },
    executer: () => ecrire(corpsContact(ligne.decision_id)),
  });
}
