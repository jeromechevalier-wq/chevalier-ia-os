// Fenêtre « Nouvel article interne » du bouton jaune « + Article » de l'écran Articles (A36, 29/11/2026).
// Elle n'écrit que par l'action `creer_article_reference` (la même porte que « Enregistrer » de la fenêtre Association) : un nom et une unité, rien d'autre.
// Les contrôles sont ceux de la création dans la fenêtre Association (verifierNouvelleReference) : nom obligatoire, nom déjà pris refusé, unité obligatoire.
// Entrée n'envoie jamais rien : seul le bouton « Créer » agit (même règle que la fenêtre Association).
import { h, dialogue } from '../../os/ui.js';
import { messageErreur, UNITES_PROPOSEES, verifierNouvelleReference } from './logique.js';

let compteur = 0;

/** Phrase quand le nom tapé est déjà celui d'un article interne (on ne crée pas de doublon). */
export const texteNomExistant = (r) => `« ${r.nom} » existe déjà (unité : ${r.unite_reference}). Choisis un autre nom.`;

/**
 * @param {object} o
 *  references : les articles internes connus (contrôle du nom déjà pris) ;
 *  creer(nom, unite) : écrit par la porte ; lève une erreur si le serveur refuse.
 * @returns {Promise<{ nom: string, unite_reference: string } | null>} l'article créé, ou null si la fenêtre est fermée sans créer.
 */
export function ouvrirNouvelArticle({ references, creer }) {
  const uid = `nouvel-article${compteur += 1}`;
  let nom = '';
  let unite = '';
  let enCours = false;
  let erreur = null;
  let cree = null;
  let fermerFenetre = () => {};

  const verif = () => verifierNouvelleReference(nom, unite, references);
  const champNom = h('input', { class: 'champ', type: 'text', autocomplete: 'off', maxlength: 200, 'aria-describedby': `${uid}-message`, dataset: { role: 'nouvel-article-nom' },
    oninput: (e) => { nom = e.target.value; erreur = null; actualiser(); } });
  const champUnite = h('input', { class: 'champ', type: 'text', autocomplete: 'off', list: `${uid}-unites`, maxlength: 60, placeholder: 'sac, kg, m2, u…', dataset: { role: 'nouvel-article-unite' },
    oninput: (e) => { unite = e.target.value; erreur = null; actualiser(); } });
  const message = h('p', { id: `${uid}-message`, class: 'aide', 'aria-live': 'polite' });
  const blocErreur = h('p', { class: 'erreur', role: 'alert', hidden: true });
  const boutonAnnuler = h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'nouvel-article-annuler' }, onclick: () => fermerFenetre() }, 'Annuler');
  const boutonCreer = h('button', { type: 'button', class: 'bouton bouton-principal', disabled: true, dataset: { action: 'nouvel-article-creer' }, onclick: () => { void envoyer(); } }, 'Créer');
  const formulaire = h('form', { class: 'formulaire-rapprochement', onsubmit: (e) => e.preventDefault(), onkeydown: (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') e.preventDefault(); } },
    h('p', { class: 'aide' }, 'Un article interne est TON nom pour un produit. Les articles de tes fournisseurs y seront rapprochés, chacun avec son coefficient.'),
    h('div', { class: 'groupe-deux' },
      h('label', { class: 'dg-champ-nom' }, h('span', { class: 'etiquette' }, 'Nom de l’article interne'), champNom),
      h('label', { class: 'dg-champ-nom' }, h('span', { class: 'etiquette' }, 'Unité'), champUnite, h('datalist', { id: `${uid}-unites` }, UNITES_PROPOSEES.map((u) => h('option', { value: u }))))),
    message, blocErreur);

  function actualiser() {
    const v = verif();
    const texte = v.existante ? texteNomExistant(v.existante) : (nom.trim() || unite.trim()) && v.erreur ? v.erreur : '';
    message.className = v.existante ? 'erreur' : 'aide';
    message.textContent = texte;
    blocErreur.hidden = !erreur; blocErreur.textContent = erreur ?? '';
    champNom.disabled = enCours; champUnite.disabled = enCours; boutonAnnuler.disabled = enCours;
    boutonCreer.disabled = enCours || !v.ok;
    boutonCreer.textContent = enCours ? 'Création…' : 'Créer';
    if (enCours) boutonCreer.setAttribute('aria-busy', 'true'); else boutonCreer.removeAttribute('aria-busy');
  }

  async function envoyer() {
    const v = verif();
    if (!v.ok || enCours) return;
    enCours = true; erreur = null; actualiser();
    try {
      await creer(v.ok.nom, v.ok.unite_reference);
      cree = v.ok;
      enCours = false;
      fermerFenetre(true);
    } catch (e) {
      enCours = false; erreur = messageErreur(e); actualiser();
    }
  }

  return dialogue({
    titre: 'Nouvel article interne',
    contenu: formulaire,
    boutons: [],
    classe: 'dialogue-formulaire dialogue-nouvel-article',
    peutFermer: () => !enCours,
    auMontage: ({ boite, fermer }) => {
      fermerFenetre = (force = false) => fermer(null, force);
      boite.querySelector('.dialogue-pied').append(boutonAnnuler, boutonCreer);
      actualiser();
    },
  }).then(() => cree);
}
