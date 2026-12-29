// Liste « Filtre : <nom> ▾ » des vues table (règle 5, Jérôme, 29/11/2026, docs/consignes-ui.md « Sortes de vues ») : elle remplace le signet sans texte.
// Contenu : « Aucun filtre », les filtres enregistrés de la personne (chacun avec ses 3 dessins toujours visibles : Modifier les critères, Renommer, Supprimer),
// puis « + Enregistrer le filtre actuel… ». Composant commun : Personnes, Organisations, Affaires (barreFiltres) et Projets.
// Stockage inchangé (crm_parametres/filtres) ; un filtre créé ici porte `proprietaire` (facultatif) : voir filtres-enregistres-logique.js.
import { h, icone, remplir, demanderTexte, ouvrirMenu, toast } from '../../os/ui.js';
import { retirerAvecAnnulation } from '../../os/retrait.js';
import * as D from './donnees.js';
import { idAleatoire } from './logique.js';
import * as F from './filtres-enregistres-logique.js';

const monEmail = () => D.compteCourant()?.email || '';

/**
 * options :
 * - liste : 'personnes' | 'organisations' | 'affaires' | 'projets' ;
 * - lireCriteres() : critères en cours ; appliquer(c) : pose des critères complets ; completer(c) : critères complets de la liste ;
 * - actifs(c) : vrai si au moins un critère est posé (recherche comprise : c'est ce qui permet « Enregistrer le filtre actuel… », comme l'ancien signet) ;
 * - ouvrirFenetre(criteres, enregistrer) : ouvre la fenêtre « Filtres » remplie avec ces critères et le bouton `enregistrer`
 *   ({ libelle, action(c) }) ; renvoie les critères choisis ou null.
 * Renvoie { element, maj(), optionEnregistrer() } : `optionEnregistrer()` donne le bouton « Enregistrer ce filtre » de la fenêtre ouverte par « Filtres ».
 */
export function choixFiltreEnregistre({ liste, lireCriteres, appliquer, completer, actifs, ouvrirFenetre }) {
  const visibles = () => F.filtresVisibles(D.etat.filtres, liste, monEmail());
  const aDesFiltres = (c) => actifs({ ...c, recherche: '' });
  const texte = h('span', { class: 'choix-filtre-texte' });
  const element = h('button', { type: 'button', class: 'bouton bouton-secondaire choix-filtre', 'data-action': 'filtres-enregistres', 'aria-haspopup': 'menu',
    onclick: () => ouvrirListe() }, icone('bookmark', { taille: 16 }), texte, icone('chevron-down', { taille: 14 }));

  function maj() {
    const c = lireCriteres();
    const enCours = F.filtreEnCours(visibles(), c, completer);
    const libelle = F.libelleChoix(enCours, aDesFiltres(c));
    texte.textContent = libelle;
    element.title = libelle;
    element.setAttribute('aria-label', `${libelle}. Choisir un filtre enregistré`);
  }

  async function ecrire(items, messageFait) {
    try {
      await D.enregistrerFiltres(items);
      if (messageFait) toast(messageFait);
      return true;
    } catch (e) {
      console.warn(e);
      toast('Enregistrement impossible. Réessaie.', { type: 'erreur' });
      return false;
    }
  }

  /** Demande un nom puis enregistre `criteres` comme nouveau filtre. Renvoie true si c'est fait. */
  async function enregistrerSous(criteres) {
    const nom = await demanderTexte('Enregistrer ce filtre', { libelle: 'Nom du filtre' });
    if (!nom) return false;
    const erreur = F.erreurNom(nom, visibles());
    if (erreur) { toast(erreur, { type: 'erreur' }); return false; }
    const filtre = F.nouveauFiltre({ nom, liste, criteres: completer(criteres), filtres: D.etat.filtres, email: monEmail(), suffixe: idAleatoire().slice(0, 4) });
    const ok = await ecrire([...D.etat.filtres, filtre], 'Filtre enregistré');
    maj();
    return ok;
  }

  async function modifierCriteres(f) {
    const r = await ouvrirFenetre(completer(f.criteres || {}), { libelle: 'Mettre à jour ce filtre',
      action: (c) => ecrire(F.majCriteresFiltre(D.etat.filtres, f.id, completer(c)), 'Filtre mis à jour') });
    if (r) appliquer(completer(r));
    maj();
  }

  async function renommer(f) {
    const nom = await demanderTexte('Renommer le filtre', { libelle: 'Nom du filtre', valeur: f.nom });
    if (!nom) return;
    const erreur = F.erreurNom(nom, visibles(), f.id);
    if (erreur) { toast(erreur, { type: 'erreur' }); return; }
    await ecrire(F.renommerFiltre(D.etat.filtres, f.id, nom), 'Filtre renommé');
    maj();
  }

  async function supprimer(f) {
    const avant = D.etat.filtres;
    // La liste est relue au moment d'écrire : un filtre arrivé pendant la confirmation n'est pas effacé.
    await retirerAvecAnnulation({ titre: 'Supprimer le filtre', message: F.messageSuppression(f.nom), libelleOk: 'Supprimer le filtre', danger: true,
      faire: () => D.enregistrerFiltres(F.supprimerFiltre(D.etat.filtres, f.id)), defaire: () => D.enregistrerFiltres(F.remettreALaPlace(D.etat.filtres, f, avant.findIndex((x) => x.id === f.id))), messageFait: 'Filtre supprimé', messageErreur: 'Suppression impossible. Réessaie.' });
    maj();
  }

  /** Un dessin seul sur la ligne d'un filtre (29/12/2026) : son nom au survol et pour un robot ; la liste se ferme puis le geste se fait. */
  const dessin = (f, { action, nom, icone: trace, faire }, fermer) => h('button', { type: 'button', class: 'bouton-icone choix-filtre-geste', title: nom, 'aria-label': `${nom} « ${f.nom} »`,
    dataset: { action }, onclick: () => { fermer(); void faire(f); } }, icone(trace, { taille: 16 }));
  const GESTES = [
    { action: 'criteres-filtre', nom: 'Modifier les critères', icone: 'funnel', faire: modifierCriteres },
    { action: 'renommer-filtre', nom: 'Renommer', icone: 'pencil', faire: renommer },
    { action: 'supprimer-filtre', nom: 'Supprimer', icone: 'trash-2', faire: supprimer },
  ];

  function ouvrirListe() {
    const c = lireCriteres();
    const liste_ = visibles();
    const enCours = F.filtreEnCours(liste_, c, completer);
    let fermer = () => {};
    const lignes = liste_.map((f) => {
      const actif = enCours?.id === f.id;
      return { noeud: h('div', { class: `choix-filtre-ligne${actif ? ' actif' : ''}`, role: 'group', 'aria-label': f.nom, dataset: { filtre: f.id } },
        h('button', { type: 'button', role: 'menuitem', class: 'menu-pop-entree', 'aria-current': actif ? 'true' : null,
          onclick: () => { fermer(); appliquer(completer(f.criteres || {})); maj(); } },
        icone(actif ? 'check' : 'bookmark', { taille: 16 }), f.nom),
        GESTES.map((g) => dessin(f, g, () => fermer()))) };
    });
    fermer = ouvrirMenu(element, [
      { libelle: 'Aucun filtre', desactive: !aDesFiltres(c), titreInfo: aDesFiltres(c) ? null : 'Aucun filtre n’est posé.',
        action: () => { appliquer(completer({ recherche: c.recherche || '' })); maj(); } },
      ...(lignes.length ? [{ separateur: true }, ...lignes] : [{ texte: 'Aucun filtre enregistré pour l’instant.' }]),
      { separateur: true },
      { libelle: 'Enregistrer le filtre actuel…', icone: 'plus', desactive: !actifs(c), titreInfo: actifs(c) ? null : F.RAISON_SANS_CRITERE, action: () => enregistrerSous(lireCriteres()) },
    ]);
  }

  const optionEnregistrer = () => ({ libelle: 'Enregistrer ce filtre', action: (c) => enregistrerSous(c) });
  maj();
  return { element, maj, optionEnregistrer };
}
