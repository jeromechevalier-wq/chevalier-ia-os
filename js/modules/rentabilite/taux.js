// Réglages « Personnes et taux horaires » (L2-B), en mode autonome seulement. Le mode est celui lu par la carte « D'où viennent les chiffres » (`surMode`) : pas de seconde lecture.
// Aucun calcul ici : après chaque geste, la vue est relue.
import { h, icone, remplir, toast, valeurManquante } from '../../os/ui.js';
import { clientBase, actionsBase } from '../../os/acces-base.js';
import { fenetreAction } from '../achatscommun/fenetre-action.js';
import { DUREE_MESSAGE } from '../achatscommun/dates.js';
import { TEXTE_CHARGEMENT } from '../achatscommun/etat.js';
import { creerDonnees, vueAbsenteDeLaBase } from './donnees.js';
import { TEXTES_HEURES } from './heures-logique.js';
import { creerCaseFiche } from '../../os/case-fiche/case-fiche.js';
import { creationComplete } from '../../os/case-fiche/logique.js';
import { classerEchecFiche } from '../achatscommun/chantier-client-logique.js';
import { ID_TAUX, TEXTES_TAUX as T, ajouterFicheChoisie, creerSalarie, donneesSalaries, estDoublon, lireTaux, rangeeTaux, salarieDeCeNom } from './taux-logique.js';

export function carteTaux(page, { compte = null, lecture = false } = {}) {
  const donnees = creerDonnees({ client: clientBase, actions: actionsBase });
  const lecteur = lecture || compte?.role === 'lecteur';
  let vivant = true;
  let numeroLecture = 0;
  const corps = h('div', { class: 'rentabilite-mode-corps' });
  const section = h('section', { class: 'carte-section rentabilite-reglages', id: ID_TAUX, hidden: true }, h('h2', {}, icone('users', { taille: 18 }), T.titre), corps);
  page.append(section);

  const etatPlein = (role, message, reessayer = false) => remplir(corps, h('div', { class: 'rentabilite-panne', role: reessayer ? 'alert' : 'status', dataset: { etat: role } }, h('p', {}, message),
    reessayer ? h('button', { occupe: false, type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer' }, onclick: () => { void charger(); } }, 'Réessayer') : null));

  async function charger(silencieux = false) {
    const numero = ++numeroLecture;
    const perimee = () => !vivant || numero !== numeroLecture;
    if (!silencieux) etatPlein('chargement', TEXTE_CHARGEMENT);
    let lignes;
    try { lignes = await donnees.lireOuvriers(); } catch (e) {
      if (perimee()) return;
      if (vueAbsenteDeLaBase(e)) { etatPlein('pas-installe', TEXTES_HEURES.pasInstalle); return; }
      console.warn('Rentabilité : personnes non lues', e?.code ?? e?.message);
      etatPlein('erreur', T.erreur, true);
      return;
    }
    if (!perimee()) dessiner(lignes.map(rangeeTaux));
  }

  const manque = (nom) => valeurManquante(T.sansTaux, nom);
  function rangee(r) {
    // Un stylo par information : il suit le taux. Sans taux, « Donner un taux » reste en bouton jaune.
    // occupe: false : le bouton ouvre une fenêtre et attend la personne
    const nom = `Modifier : ${T.taux.toLowerCase()} de ${r.nom}`;
    const stylo = lecteur || r.taux === null ? null : h('button', { occupe: false, type: 'button', class: 'bouton-icone rentabilite-stylo', 'aria-label': nom, title: T.changer, dataset: { action: 'changer-taux' }, onclick: () => { void changer(r); } }, icone('pencil', { taille: 14 }));
    const donner = lecteur || r.taux !== null ? null : h('button', { occupe: false, type: 'button', class: 'bouton bouton-principal', 'aria-label': `${T.donner} : ${r.nom}`, dataset: { action: 'donner-taux' }, onclick: () => { void changer(r); } }, T.donner);
    return h('tr', { dataset: { personne: r.id } },
      h('td', { class: 'rentabilite-fort' }, r.nom),
      h('td', { class: 'montant' }, h('span', { dataset: { role: 'taux' } }, r.tauxFr || manque(T.taux)), stylo),
      h('td', { dataset: { role: 'depuis' } }, r.depuis || manque(T.depuis)),
      h('td', { class: 'rentabilite-gris', dataset: { role: 'avant' } }, r.avant || '–'),
      h('td', { class: 'rentabilite-gestes' }, donner));
  }

  function dessiner(rangees) {
    const table = rangees.length ? h('div', { class: 'zone-tableau' }, h('table', { class: 'tableau rentabilite-tableau rentabilite-taux', dataset: { role: 'taux' } },
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, T.personne), h('th', { scope: 'col', class: 'montant' }, T.taux), h('th', { scope: 'col' }, T.depuis), h('th', { scope: 'col' }, T.avant),
        h('th', { scope: 'col' }, h('span', { class: 'sr-only' }, 'Geste')))),
      h('tbody', {}, rangees.map(rangee)))) : h('p', { class: 'etat-vide', role: 'status', dataset: { etat: 'vide' } }, lecteur ? T.videLecteur : T.vide);
    remplir(corps, h('p', { class: 'aide' }, T.intro), table,
      h('div', { class: 'rentabilite-taux-pied' },
        lecteur ? null : h('button', { occupe: false, type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'ajouter-personne' }, onclick: () => { void ajouter(); } }, T.ajouter),
        h('span', { class: 'aide' }, T.aide)));
  }

  async function changer(r) {
    const champ = h('input', { class: 'champ', type: 'text', inputMode: 'decimal', autocomplete: 'off', value: r.taux === null ? '' : r.taux.toFixed(2).replace('.', ','), dataset: { champ: 'taux' } });
    const fait = await fenetreAction({
      titre: r.taux === null ? T.donner : T.changer,
      classe: 'dialogue-formulaire rentabilite-fenetre-mode', // le refus du serveur en rouge (css/rentabilite.css)
      libelle: T.enregistrer,
      pret: () => lireTaux(champ.value) !== null,
      contenu: (majBouton) => {
        champ.addEventListener('input', majBouton);
        champ.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); champ.closest('.dialogue')?.querySelector('.bouton-principal:not(:disabled)')?.click(); } });
        return [h('p', { class: 'rentabilite-fort' }, r.nom), h('label', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, T.champ), champ), h('p', { class: 'aide' }, T.aide)];
      },
      executer: () => donnees.poserTaux(r.id, lireTaux(champ.value)),
    });
    if (!fait || !vivant) return;
    toast(fait.resultat?.inchange === true ? T.inchange : T.enregistre, { duree: DUREE_MESSAGE });
    await charger(true);
  }

  // La case commune « fiche » : on choisit une personne déjà en fiche ; un nom absent de la liste se crée. Une fiche d'un autre type n'est jamais changée : elle est doublée (la fenêtre le dit avant).
  async function ajouter() {
    let confirmer = false;
    let majBouton = () => {};
    const repertoire = donneesSalaries();
    const effet = h('p', { class: 'aide', role: 'status', hidden: true, dataset: { role: 'effet' } });
    let rien = false; // la fiche choisie n'a rien à ajouter (déjà salariée, ou sa fiche « salarié » existe)
    let verification = 0;
    let enAttente = false;
    let choisie = null;
    const dire = (texte) => { effet.textContent = texte; effet.hidden = !texte; };
    async function verifier(choix) {
      const numero = ++verification;
      const salarie = choix?.type?.code === 'salarie';
      rien = salarie;
      enAttente = Boolean(choix?.type) && !salarie;
      dire(salarie ? T.dejaSalarie : '');
      majBouton();
      if (!enAttente) return;
      let existe = false;
      try { existe = await salarieDeCeNom(choix.nom); } catch { /* relu au moment d'écrire */ }
      if (numero !== verification) return;
      enAttente = false;
      rien = existe;
      dire(existe ? T.jumelle : T.doublee(choix.type.nom));
      majBouton();
    }
    const c = creerCaseFiche({
      libelle: T.personne, donnees: repertoire, avecFournisseurs: false, types: ['salarie'], annulerCreation: false, textes: { listeVide: T.listeVide },
      surChange: () => {
        confirmer = false;
        if (c.etat.choix !== choisie) { choisie = c.etat.choix; void verifier(choisie); }
        majBouton();
      },
    });
    const fait = await fenetreAction({
      titre: T.ajouterTitre,
      classe: 'dialogue-formulaire rentabilite-fenetre-mode',
      libelle: T.creer,
      pret: () => (c.etat.choix ? !rien && !enAttente : creationComplete(c.etat.creation)),
      contenu: (maj) => {
        majBouton = maj;
        return [h('div', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, T.personne), c.element), effet];
      },
      messageErreur: (e) => (e?.doublonMontre ? '' : null),
      executer: async () => {
        if (c.etat.choix) return ajouterFicheChoisie(c.etat.choix.id, repertoire.etiquetteSalarie());
        try { return await creerSalarie(c.etat.creation.nom, { confirmer }); } catch (e) {
          if (!estDoublon(e)) throw e;
          const k = classerEchecFiche(e);
          c.montrerDoublon({ ficheExistante: k.ficheExistante ?? null, creerQuandMeme: () => { confirmer = true; c.element.closest('.dialogue')?.querySelector('.dialogue-pied .bouton-principal')?.click(); } });
          throw Object.assign(new Error('doublon'), { doublonMontre: true });
        }
      },
    });
    if (!fait || !vivant) return;
    toast(fait.resultat === 'deja' ? T.dejaSalarie : T.ajoutee, { duree: DUREE_MESSAGE });
    await charger(true);
  }

  return {
    /** `mode` : 'autonome' | 'relie' | null (pas lu). La carte n'existe qu'en mode autonome. */
    surMode(mode) {
      if (!vivant) return;
      const montrer = mode === 'autonome';
      if (montrer === !section.hidden) return;
      section.hidden = !montrer;
      if (montrer) void charger(); else numeroLecture += 1;
    },
    arreter() { vivant = false; },
  };
}
