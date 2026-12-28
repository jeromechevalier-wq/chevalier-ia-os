// Réglages « Rentabilité chantier » : la carte « D'où viennent les chiffres ». Les deux blocs sont des repères, pas des boutons ; le seul geste (changer de mode)
// est réservé à l'administrateur de l'appli, et le serveur le contrôle à chaque appel. Depuis le 26/12/2026 il est grisé pour tous (CHANGEMENT_DE_MODE_OUVERT, reglages-logique.js).
import { h, icone, iconeInfo, remplir, toast } from '../../os/ui.js';
import { clientBase, actionsBase, verifierAcces } from '../../os/acces-base.js';
import { estCompteTitulaire } from '../../os/comptes-maison.js';
import { texteAcces, TEXTE_CHARGEMENT } from '../achatscommun/etat.js';
import { fenetreAction } from '../achatscommun/fenetre-action.js';
import { DUREE_MESSAGE } from '../achatscommun/dates.js';
import { creerDonnees, vueAbsenteDeLaBase } from './donnees.js';
import { abonner, lireEtat } from './tiers.js';
import { compterARelier, phraseARelier, TEXTES_TIERS } from './tiers-logique.js';
import { ID_SECTION, TEXTES_MODE as T, blocsMode, boutonDuMode, messageApresChangement, phraseDepuisLe } from './reglages-logique.js';

/** Le jour d'aujourd'hui à Paris, « AAAA-MM-JJ ». */
const aujourdhui = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

/** Ajoute la carte à `page`. `compte`, `lecture` : ceux que donne la page Réglages. Renvoie la fonction d'arrêt. */
export function carteMode(page, { compte = null, lecture = false } = {}, { surMode = () => {} } = {}) {
  const donnees = creerDonnees({ client: clientBase, actions: actionsBase });
  const corps = h('div', { class: 'rentabilite-mode-corps' });
  page.append(h('section', { class: 'carte-section rentabilite-reglages', id: ID_SECTION }, h('h2', {}, icone('chart-column', { taille: 18 }), T.titre), corps));
  let vivant = true;
  let numeroLecture = 0;
  let mode = null;
  let depuisLeMode = null; // 223 : montrée, jamais saisie ici
  let connexion = null; // l'état de la connexion (tiers.js)
  let possible = false; // le mode relié est ouvert : clé posée et connexion déjà réussie

  async function lireConnexion() {
    const etat = await lireEtat(donnees);
    let prouvee = Boolean(etat.cle && etat.connexion?.derniere_copie_le);
    if (etat.cle && !prouvee) {
      try { prouvee = (await donnees.lireEchanges()).lignes.some((l) => l.genre === 'connexion' && l.resultat === 'reussi'); } catch (e) { console.warn('Rentabilité : historique non lu', e?.code ?? e?.message); }
    }
    return { etat, prouvee };
  }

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
    const bouton = boutonDuMode({ mode, administrateur, possible, lecteur: lecture || compte?.role === 'lecteur' });
    const depuis = phraseDepuisLe(mode, depuisLeMode);
    remplir(corps, blocsMode(mode, { possible }).map(bloc),
      depuis ? h('p', { dataset: { role: 'mode-depuis' } }, depuis) : null,
      mode === 'relie' && connexion?.cle !== true ? h('p', { class: 'rentabilite-avis', role: 'status', dataset: { role: 'relie-sans-connexion' } }, T.relieSansConnexion) : null,
      h('p', { class: 'aide', dataset: { role: 'mode-reserve' } }, bouton.phrase),
      // occupe: false : le bouton ouvre une fenêtre et attend la personne (c'est la fenêtre qui travaille)
      bouton.affiche ? h('div', {}, h('button', { occupe: false, type: 'button', class: 'bouton bouton-secondaire', disabled: bouton.actif ? null : true, 'aria-disabled': bouton.actif ? null : 'true',
        dataset: { action: 'changer-mode' }, onclick: changer }, T.changer)) : null);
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
    const [lue, depuisLu] = await Promise.all([lireConnexion(), donnees.lireDepuisLe()]);
    if (perimee()) return null;
    depuisLeMode = depuisLu;
    ({ etat: connexion, prouvee: possible } = lue);
    dessiner();
    surMode(mode); // la carte des taux n'existe qu'en mode autonome
    return mode;
  }

  async function changer() {
    const vers = mode === 'relie' ? 'autonome' : 'relie';
    let aRelier = null;
    if (vers === 'relie') {
      try { aRelier = compterARelier(await donnees.lireARelier()); } catch (e) { console.warn('Rentabilité : chantiers à relier non lus', e?.code ?? e?.message); }
    }
    if (!vivant) return;
    const champ = h('input', { class: 'champ', type: 'date', required: true, value: aujourdhui(), dataset: { champ: 'depuis-le' } });
    const rien = aRelier !== null && aRelier.labas + aRelier.ici === 0;
    const reste = aRelier === null ? TEXTES_TIERS.lectureRelier : rien ? phraseARelier(aRelier, Boolean(connexion?.connexion?.derniere_copie_le))
      : `Encore à relier : ${aRelier.labas} du logiciel de chantier, ${aRelier.ici} d'ici sans équivalent.`;
    const r = await fenetreAction({
      titre: vers === 'relie' ? T.fenetreTitreRelie : T.fenetreTitre,
      classe: 'dialogue-formulaire rentabilite-fenetre-mode', // le refus du serveur en rouge (css/rentabilite.css)
      libelle: vers === 'relie' ? T.confirmerRelie : T.confirmer,
      libelleRetour: T.annuler,
      pret: () => champ.value !== '',
      contenu: (majBouton) => {
        champ.addEventListener('input', majBouton);
        return [h('label', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, T.champDate), champ),
          vers === 'relie' ? h('p', { class: 'rentabilite-avis', dataset: { role: 'reste-a-relier' } }, reste) : null,
          h('p', { class: 'aide' }, vers === 'relie' ? `${T.aideRelie} ${T.aideDate}` : T.aideDate)].filter(Boolean);
      },
      executer: () => donnees.reglerMode(champ.value, vers),
    });
    if (!r || !vivant) return;
    const depuisLe = champ.value;
    const relu = await charger(true);
    if (relu && vivant) toast(messageApresChangement({ reponse: r.resultat, mode: relu, depuisLe, vers }), { duree: DUREE_MESSAGE });
  }

  const desabonner = abonner((source) => { if (source === 'connexion' && mode !== null) void charger(true); });
  void charger();
  return () => { vivant = false; desabonner(); };
}
