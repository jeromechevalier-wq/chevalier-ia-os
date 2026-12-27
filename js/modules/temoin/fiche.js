// Module témoin : la fiche d'une fiche témoin (dans son onglet). Le gabarit commun des fiches (`creerFiche`), en lecture ; un seul geste : « Retirer » (rien n'est supprimé).
import { h, icone, remplir, confirmer, toast } from '../../os/ui.js';
import { naviguer } from '../../os/router.js';
import { dateFr, euros, messageRefus } from '../../os/formats-communs.js';
import { chargement, carteErreur, etatVide } from '../../os/outils-ecran.js';
import { creerFiche } from '../achatscommun/fiche.js';
import { donnees, accesManquant } from './donnees.js';
import { pastilleEtat } from './ecran-liste.js';

/** `poste` : l'onglet de travail de la fiche (il apprend son vrai nom). Rend la fonction qui quitte l'écran. */
export function rendreFiche(conteneur, { id, poste = null }) {
  let vivant = true;
  let numero = 0;
  let fiche = null;
  const page = h('div', { class: 'page page-fiche-temoin', dataset: { module: 'temoin' } });
  remplir(conteneur, page);

  async function charger(forcer = false) {
    const n = ++numero;
    remplir(page, chargement());
    let lue;
    try {
      const manque = await accesManquant(forcer);
      if (!vivant || n !== numero) return;
      if (manque) { remplir(page, carteErreur(null, manque, () => charger(true))); return; }
      lue = await donnees.fiche(id);
    } catch (e) {
      if (!vivant || n !== numero) return;
      // Une fiche qui n'existe pas (ou plus) n'est pas une panne : une phrase, sans « Réessayer ».
      if (e?.codeServeur === 'fiche_introuvable') remplir(page, etatVide('Cette fiche témoin n’existe pas.', { etat: 'introuvable' }));
      else remplir(page, carteErreur(e, 'Cette fiche témoin n’a pas pu être lue.', () => charger()));
      return;
    }
    if (!vivant || n !== numero) return;
    fiche = lue;
    poste?.nommer?.(lue.nom);
    dessiner();
  }

  async function retirer() {
    if (!(await confirmer('Retirer cette fiche témoin ?', 'Elle sort des listes ; rien n’est supprimé.', { libelleOk: 'Retirer' }))) return;
    try { await donnees.retirer(fiche.id); } catch (e) { toast(messageRefus(e), { type: 'erreur', duree: 8000 }); return; }
    toast('Fiche témoin retirée.');
    if (vivant) naviguer('temoin/liste');
  }

  function dessiner() {
    const lignes = [
      { cle: 'jour', libelle: 'Date', valeur: dateFr(fiche.jour) },
      { cle: 'montant', libelle: 'Montant', valeur: euros(fiche.montant) },
      { cle: 'etat', libelle: 'État', valeur: pastilleEtat(fiche.etat) },
    ];
    const boutonRetirer = h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'retirer' }, onclick: retirer }, icone('archive', { taille: 16 }), 'Retirer');
    const gabarit = creerFiche({ lignes, actionsLecture: [boutonRetirer], disposition: {
      ecran: 'fiche-temoin', uneColonne: true, ouverts: true, bandeau: null,
      entete: (barre) => h('header', { class: 'ff-tete' },
        h('div', { class: 'ff-titre' }, h('h2', { tabIndex: -1, dataset: { role: 'fiche-titre' } }, fiche.nom), h('p', { class: 'aide' }, 'Fiche témoin')),
        h('div', { class: 'ff-actions' }, barre)),
      groupes: [{ cle: 'resume', titre: 'Résumé', lignes: lignes.map((l) => l.cle) }],
      haut: [], gauche: [], bas: [],
    } });
    remplir(page, gabarit.element);
  }

  void charger();
  return () => { vivant = false; };
}
