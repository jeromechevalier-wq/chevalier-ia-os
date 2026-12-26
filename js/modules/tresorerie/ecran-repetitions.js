// Écran « Dépenses qui reviennent » (PR 5) : ce qui revient chaque mois, trimestre ou année (loyer, assurance, abonnement…). Une dépense qui revient crée ses lignes À L'AVANCE dans le tableau (mois en cours
// et deux suivants, « montant à confirmer ») ; l'écran sert à la créer, la modifier et dire « elle ne revient plus ». Écran de liste : la barre commune, pas de Kanban (deux états seulement : en cours ou arrêtée,
// donc des pastilles « En cours | Arrêtées | Toutes »). Tout s'écrit par les portes du serveur ; la liste est relue en entier ensuite. Une donnée manquante s'écrit « – » suivi d'un ⓘ qui dit pourquoi.
import { h, icone, remplir, vider, valeurManquante } from '../../os/ui.js';
import { lien } from '../../os/router.js';
import { verifierAcces } from '../../os/acces-base.js';
import { feuilleExcel } from '../../os/feuille-excel.js';
import { barreListe, enteteListe } from '../crm/barre-liste.js';
import { dessinerAcces, zoneChargement, zoneErreur } from './acces.js';
import { messageErreur, dateCourte, ROUTE_TABLEAU, libelleMoyen } from './logique.js';
import { eurosChamp } from './logique-fenetres.js';
import { BULLES_REPETITIONS, FILTRES_ETAT, ROUTE_REPETITIONS, TEXTES_REPETITIONS as T, filtrerRepetitions, phraseRythme } from './logique-societes.js';
import { ouvrirFicheRepetition } from './fenetres-societes.js';
import { creerDepenseRecurrente, surTresorerieAjoutee } from './creations.js';

/** Largeur de chaque colonne de la feuille (colgroup, feuille façon Excel du 15/12/2026). */
const LARGEURS = Object.freeze({ societe: '22%', rythme: '23%', montant: '13%', moyen: '14%', prochaine: '15%', etat: '13%' });
/** Largeur minimale lisible de chaque colonne, en pixels (étape B) : au-dessous, le cadre défile en travers, la colonne des sociétés reste figée à gauche.
 *  1085 px en tout : la feuille tient dans une fenêtre de 1400 px, menu du module affiché (« État » n'est plus coupée, 24/12/2026). */
const MINIMUMS = Object.freeze({ societe: 240, rythme: 215, montant: 150, moyen: 150, prochaine: 180, etat: 150 });

/** Monte l'écran. `donnees` (donnees.js), `verifier` (l'accès à la base). Rend la fonction d'arrêt. */
export function rendreRepetitions(conteneur, { donnees, verifier = verifierAcces }) {
  const page = h('div', { class: 'page page-tresorerie', dataset: { module: 'tresorerie', ecran: 'repetitions' } });
  vider(conteneur);
  conteneur.append(page);
  let vivant = true;
  let numero = 0;
  let reponse = null;
  const etat = { etat: 'en_cours', texte: '' };

  const corps = h('div', { class: 'tresorerie-corps', dataset: { role: 'corps' } });
  const retour = h('a', { class: 'bouton bouton-discret tresorerie-retour', href: lien(ROUTE_TABLEAU), dataset: { role: 'retour' } }, icone('chevron-left', { taille: 16 }), T.retour);
  page.append(corps);

  const rechargerApresEcriture = () => { if (vivant) lire(); };
  const sansAjout = surTresorerieAjoutee(rechargerApresEcriture);

  function dessinerLigne(r) {
    const ouvrir = () => ouvrirFicheRepetition({ donnees, repetition: r, societes: reponse.societes, surFait: rechargerApresEcriture });
    return h('tr', { class: `tresorerie-ligne tresorerie-clic${r.arretee ? ' tresorerie-report' : ''}`, onclick: ouvrir, dataset: { repetition: r.id } },
      h('td', { class: 'tresorerie-nom', dataset: { libelle: T.colonnes.societe, role: 'nom' } }, h('button', { type: 'button', class: 'tresorerie-lien tresorerie-nom-texte', title: r.societe_nom, onclick: (e) => { e.stopPropagation(); ouvrir(); } }, r.societe_nom)),
      h('td', { dataset: { libelle: T.colonnes.rythme, role: 'rythme' } }, phraseRythme(r.periodicite, r.jour)),
      h('td', { class: 'tresorerie-montant', dataset: { libelle: T.colonnes.montant, role: 'montant' } }, `${(r.sens === 'client') !== r.avoir ? '+' : '-'}${eurosChamp(r.montant)}`),
      h('td', { dataset: { libelle: T.colonnes.moyen, role: 'moyen' } }, r.moyen ? libelleMoyen(r.moyen) : valeurManquante(BULLES_REPETITIONS.moyen, T.colonnes.moyen)),
      h('td', { dataset: { libelle: T.colonnes.prochaine, role: 'prochaine' } }, r.arretee ? valeurManquante(BULLES_REPETITIONS.arretee, T.colonnes.prochaine) : (r.prochaine_ligne ? dateCourte(r.prochaine_ligne) : valeurManquante(BULLES_REPETITIONS.prochaine, T.colonnes.prochaine))),
      h('td', { dataset: { libelle: T.colonnes.etat, role: 'etat' } }, h('span', { class: 'tresorerie-mot' }, r.arretee ? T.etatArretee : T.etatEnCours)));
  }

  function dessiner() {
    if (!vivant || !reponse) return;
    const compteur = h('span', { class: 'compteur', dataset: { role: 'compteur' } }, '');
    const entete = enteteListe({
      titre: h('h1', { class: 'tresorerie-titre' }, T.titre), compteur, retour,
    });
    const pastilles = h('div', { class: 'tresorerie-actions', role: 'group', 'aria-label': 'Filtrer par état', dataset: { role: 'filtres-etat' } }, FILTRES_ETAT.map((f) => h('button', {
      type: 'button', class: `tresorerie-action${etat.etat === f.id ? ' choisie' : ''}`, 'aria-pressed': String(etat.etat === f.id), dataset: { etat: f.id },
      onclick: () => { etat.etat = f.id; dessiner(); },
    }, f.libelle)));
    const barre = barreListe({ recherche: { placeholder: T.rechercher, valeur: etat.texte, surSaisie: (v) => { etat.texte = v; dessinerTableauSeul(); } }, elements: { filtres: pastilles } });
    const zone = h('div', { dataset: { role: 'zone-tableau' } });
    remplir(corps, entete, barre.element, zone);
    dessinerTableauSeul();
    function dessinerTableauSeul() {
      const lignes = filtrerRepetitions(reponse.repetitions, etat);
      compteur.textContent = ` ${lignes.length}`;
      if (!lignes.length) {
        const texte = reponse.repetitions.length === 0 ? T.aucune : (etat.etat === 'arretees' && !etat.texte ? T.aucuneArretee : T.aucuneTrouvee);
        zone.replaceChildren(h('div', { class: 'etat-vide carte-section', role: 'status', dataset: { etat: 'vide' } }, h('p', {}, texte),
          reponse.repetitions.length ? null : h('button', { type: 'button', class: 'bouton bouton-principal', dataset: { role: 'ajouter-repetition' }, onclick: creerDepenseRecurrente }, `+ ${T.ajouter}`)));
        return;
      }
      zone.replaceChildren(feuilleExcel({
        colonnes: Object.entries(T.colonnes).map(([id, libelle]) => ({ id, libelle, largeur: LARGEURS[id], min: MINIMUMS[id] })), lignes: lignes.map(dessinerLigne), classe: 'tableau tableau-tresorerie', classeCadre: 'zone-tableau tresorerie-zone',
      }).element);
    }
  }

  async function lire() {
    const n = ++numero;
    if (!reponse) remplir(corps, zoneChargement(T.chargement));
    try {
      const rep = await donnees.lireRepetitions();
      if (!vivant || n !== numero) return;
      reponse = rep;
    } catch (e) {
      if (!vivant || n !== numero) return;
      const m = messageErreur(e);
      if (m.acces) { reponse = null; dessinerAcces(corps, 'reconnexion', demarrer); return; }
      reponse = null;
      remplir(corps, zoneErreur(m.texte, m.reessayer ? () => { reponse = null; demarrer(false); } : null, 'Réessayer', m.code));
      return;
    }
    dessiner();
  }

  async function demarrer(forcer = false) {
    const n = ++numero;
    remplir(corps, zoneChargement(T.chargement));
    let e = 'illisible';
    try { e = (await verifier(forcer)).etat; } catch (err) { console.warn('Accès à la base : vérification impossible', err?.code ?? err?.message); }
    if (!vivant || n !== numero) return;
    if (e !== 'connecte') { dessinerAcces(corps, e, demarrer); return; }
    await lire();
  }

  demarrer(false);
  return () => { vivant = false; sansAjout(); };
}

/** Adresse de l'écran (pour les liens). */
export const lienRepetitions = () => lien(ROUTE_REPETITIONS);
