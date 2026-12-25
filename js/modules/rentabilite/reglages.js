// Réglages « Rentabilité chantier » : la carte « D'où viennent les chiffres ». Les deux blocs sont des repères, pas des boutons ; le seul geste (revenir en autonome depuis le mode relié)
// est réservé à l'administrateur de l'appli, et le serveur le contrôle à chaque appel.
import { h, icone, iconeInfo, remplir, toast } from '../../os/ui.js';
import { clientBase, actionsBase, verifierAcces } from '../../os/acces-base.js';
import { estCompteTitulaire } from '../../os/comptes-maison.js';
import { texteAcces, TEXTE_CHARGEMENT } from '../achatscommun/etat.js';
import { fenetreAction } from '../achatscommun/fenetre-action.js';
import { DUREE_MESSAGE } from '../achatscommun/dates.js';
import { creerDonnees, vueAbsenteDeLaBase } from './donnees.js';
import { ID_SECTION, TEXTES_MODE as T, blocsMode, messageApresChangement, peutChangerMode, phraseSousLesBlocs } from './reglages-logique.js';

/** Le jour d'aujourd'hui à Paris, « AAAA-MM-JJ ». */
const aujourdhui = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

/** Ajoute la carte à `page`. `compte`, `lecture` : ceux que donne la page Réglages. Renvoie la fonction d'arrêt. */
export function carteMode(page, { compte = null, lecture = false } = {}) {
  const donnees = creerDonnees({ client: clientBase, actions: actionsBase });
  const corps = h('div', { class: 'rentabilite-mode-corps' });
  page.append(h('section', { class: 'carte-section rentabilite-reglages', id: ID_SECTION }, h('h2', {}, icone('chart-column', { taille: 18 }), T.titre), corps));
  let vivant = true;
  let numeroLecture = 0;
  let mode = null;

  const etatPlein = (role, message, reessayer = false) => remplir(corps, h('div', { class: 'rentabilite-panne', role: reessayer ? 'alert' : 'status', dataset: { etat: role } }, h('p', {}, message),
    // occupe: false : le bloc est remplacé aussitôt par le chargement
    reessayer ? h('button', { occupe: false, type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer' }, onclick: () => { void charger(); } }, T.reessayer) : null));

  const bloc = (b) => h('div', { class: `rentabilite-mode${b.actif ? ' rentabilite-mode-actif' : ''}${b.grise ? ' rentabilite-mode-grise' : ''}`, 'aria-current': b.actif ? 'true' : null, dataset: { mode: b.id } },
    h('span', { class: 'rentabilite-rond', 'aria-hidden': 'true' }),
    h('div', { class: 'rentabilite-mode-texte' },
      h('p', { class: 'rentabilite-mode-titre' }, h('strong', {}, b.titre), b.actif ? h('span', { class: 'sr-only' }, ` (${T.enService})`) : null,
        b.grise ? [h('span', { class: 'rentabilite-pastille', dataset: { role: 'pas-possible' } }, T.pasPossible), iconeInfo(T.bullePasPossible, T.pasPossible)] : null),
      h('p', { class: 'rentabilite-mode-detail' }, b.detail)));

  function dessiner() {
    const administrateur = estCompteTitulaire(compte?.email);
    const bouton = peutChangerMode({ mode, administrateur, lecteur: lecture || compte?.role === 'lecteur' });
    remplir(corps, blocsMode(mode).map(bloc),
      mode === 'relie' ? h('p', { class: 'rentabilite-avis', role: 'status', dataset: { role: 'relie-sans-connexion' } }, T.relieSansConnexion) : null,
      h('p', { class: 'aide', dataset: { role: 'mode-reserve' } }, phraseSousLesBlocs({ mode, administrateur })),
      // occupe: false : le bouton ouvre une fenêtre et attend la personne (c'est la fenêtre qui travaille)
      bouton ? h('div', {}, h('button', { occupe: false, type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'changer-mode' }, onclick: changer }, T.changer)) : null);
  }

  /** `silencieux` : relecture après le geste, la carte reste affichée jusqu'à la réponse. Renvoie le mode lu, ou null. */
  async function charger(silencieux = false) {
    const numero = ++numeroLecture;
    const perimee = () => !vivant || numero !== numeroLecture;
    if (!silencieux) etatPlein('chargement', TEXTE_CHARGEMENT);
    let acces = 'illisible';
    try { acces = (await verifierAcces(false)).etat; } catch (e) { console.warn('Accès à la base : vérification impossible', e?.code ?? e?.message); }
    if (perimee()) return null;
    if (acces !== 'connecte') { etatPlein('acces', texteAcces(acces), true); return null; }
    try { mode = await donnees.lireMode(); } catch (e) {
      if (perimee()) return null;
      // `fonction_refusee` : le serveur en ligne n'ouvre pas encore la fonction (un 403, donc aussi « reconnexion » : à tester d'abord).
      if (vueAbsenteDeLaBase(e) || e?.codeServeur === 'fonction_refusee') { etatPlein('pas-installe', T.pasInstalle); return null; }
      if (e?.code === 'reconnexion') { etatPlein('acces', texteAcces('reconnexion'), true); return null; }
      console.warn('Rentabilité : mode non lu', e?.code ?? e?.message);
      etatPlein('erreur', T.erreur, true);
      return null;
    }
    if (perimee()) return null;
    dessiner();
    return mode;
  }

  async function changer() {
    const champ = h('input', { class: 'champ', type: 'date', required: true, value: aujourdhui(), dataset: { champ: 'depuis-le' } });
    const r = await fenetreAction({
      titre: T.fenetreTitre,
      classe: 'dialogue-formulaire rentabilite-fenetre-mode', // le refus du serveur en jaune, jamais en rouge (css/rentabilite.css)
      libelle: T.confirmer,
      libelleRetour: T.annuler,
      pret: () => champ.value !== '',
      contenu: (majBouton) => {
        champ.addEventListener('input', majBouton);
        return [h('label', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, T.champDate), champ), h('p', { class: 'aide' }, T.aideDate)];
      },
      executer: () => donnees.reglerMode(champ.value),
    });
    if (!r || !vivant) return;
    const depuisLe = champ.value;
    const relu = await charger(true);
    if (relu && vivant) toast(messageApresChangement({ reponse: r.resultat, mode: relu, depuisLe }), { duree: DUREE_MESSAGE });
  }

  void charger();
  return () => { vivant = false; };
}
