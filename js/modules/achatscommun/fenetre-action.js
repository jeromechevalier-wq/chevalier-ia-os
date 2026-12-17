// Fenêtre dont le bouton principal écrit (A53, 29/11/2026) : DÉPLACÉE telle quelle de js/modules/achatsfactures/fenetres.js (qui la redonne à l'identique), pour que la fiche
// fournisseur commune (achatscommun/fiche-fournisseur.js) s'en serve aussi depuis l'écran Fournisseurs.
// Règle commune : une fenêtre qui écrit reste OUVERTE si le serveur refuse (le message du serveur est dit dans la fenêtre, la saisie est gardée) ; elle ne se ferme que si l'écriture a réussi.
// Aucune écriture n'est faite ici : la fenêtre reçoit une fonction `executer` fournie par la page (qui passe par la couche des actions métier).
import { h, dialogue } from '../../os/ui.js';

export const MESSAGE_PAR_DEFAUT = 'Une erreur est survenue, réessaie dans un instant.';
const messageDe = (e) => (e instanceof Error && e.message ? e.message : MESSAGE_PAR_DEFAUT);

/**
 * Fenêtre dont le bouton principal écrit. `executer()` renvoie une promesse : si elle lève, la fenêtre RESTE ouverte avec le message ; sinon elle se ferme et la promesse de `fenetreAction` rend { ok: true, resultat }.
 * Fermer sans valider rend null. `pret()` (facultatif) dit si le bouton peut être cliqué ; `majBouton()` est à rappeler quand ce que `pret` ou `libelleDe` lit change.
 * `libelleDe()` (facultatif) : le texte du bouton principal quand il suit la saisie. `autre` (facultatif) : { libelle, executer }, un second bouton qui écrit, entre « Annuler » et le principal, avec les mêmes règles.
 * `sousBoutons` (facultatif, spec 10 PR 10c) : un élément posé SOUS la rangée des boutons (ex. la raison d'un bouton grisé, écrite dessous comme sur le dessin validé).
 */
export function fenetreAction({ titre, classe = 'dialogue-formulaire', contenu, libelle, libelleDe = null, libelleRetour = 'Annuler', style = 'principal', executer, autre = null, pret = null, apres = null, messageErreur = null, sousBoutons = null }) {
  const erreur = h('p', { class: 'erreur', role: 'alert', hidden: true, dataset: { erreur: 'fenetre' } });
  let bouton = null;
  let boutonAutre = null;
  let resultat = null;
  let occupe = false;
  let fermerFenetre = () => {};
  const majBouton = () => {
    if (boutonAutre) boutonAutre.disabled = occupe;
    if (!bouton) return;
    bouton.disabled = occupe || (pret ? !pret() : false);
    if (libelleDe) bouton.textContent = libelleDe();
  };
  // `m` : un texte, ou des éléments (message avec un lien) fabriqués par `messageErreur(e, fermer)`.
  const dire = (m) => { erreur.replaceChildren(...(m == null || m === '' ? [] : [m].flat())); erreur.hidden = !m; };
  const ecrivant = (action) => async () => {
    if (occupe) return false;
    occupe = true; dire(null); majBouton();
    try { resultat = await action(); } catch (e) { occupe = false; dire(messageErreur?.(e, () => fermerFenetre()) ?? messageDe(e)); majBouton(); return false; }
    return true;
  };
  const p = dialogue({
    titre, classe, contenu: h('div', { class: 'pile' }, contenu(majBouton, dire), erreur),
    peutFermer: () => !occupe,
    boutons: [{ libelle: libelleRetour, valeur: null },
      ...(autre ? [{ libelle: autre.libelle, valeur: 'ok', avantFermeture: ecrivant(autre.executer) }] : []),
      { libelle, valeur: 'ok', style, avantFermeture: ecrivant(executer) }],
    auMontage: ({ boutons, fermer }) => {
      bouton = boutons.at(-1); boutonAutre = autre ? boutons[1] : null; fermerFenetre = () => fermer(null);
      if (sousBoutons && bouton?.parentElement) bouton.parentElement.after(sousBoutons);
      majBouton(); apres?.({ majBouton, dire });
    },
  });
  return p.then((v) => (v === 'ok' ? { ok: true, resultat } : null));
}
