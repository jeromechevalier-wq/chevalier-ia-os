// Écran « Sociétés » (PR 5) : la liste des sociétés de la trésorerie (clients et fournisseurs), pour les ranger, les relier à un fournisseur des Achats et réunir deux orthographes de la même société.
// Écran de liste : la barre commune (barre-liste.js), pas de Kanban (une société n'avance pas par étapes) ni d'Archives (une société réunie reste dans l'historique de ses lignes). Tout ce qui s'écrit passe par
// les portes du serveur (donnees.js, fenetres-societes.js) ; la liste est ensuite relue en entier. Une donnée manquante s'écrit « – » suivi d'un ⓘ qui dit pourquoi.
import { h, icone, remplir, vider, valeurManquante } from '../../os/ui.js';
import { lien } from '../../os/router.js';
import { verifierAcces } from '../../os/acces-base.js';
import { feuilleExcel } from '../../os/feuille-excel.js';
import { barreListe, enteteListe } from '../crm/barre-liste.js';
import { dessinerAcces, zoneChargement, zoneErreur } from './acces.js';
import { messageErreur, dateCourte } from './logique.js';
import { BULLES_SOCIETES, FILTRES_SENS, MOT_FAMILLE, MOT_SENS, ROUTE_SOCIETES, TEXTES_SOCIETES as T, filtrerSocietes } from './logique-societes.js';
import { ouvrirFicheSociete, ouvrirReunir } from './fenetres-societes.js';
import { ROUTE_TABLEAU } from './logique.js';

/** Largeur de chaque colonne de la feuille (colgroup, feuille façon Excel du 15/12/2026). */
const LARGEURS = Object.freeze({ nom: '22%', sens: '11%', famille: '11%', salaires: '10%', fournisseur: '18%', lignes: '8%', activite: '12%', actions: '8%' });
/** Largeur minimale lisible de chaque colonne, en pixels (étape B) : au-dessous, le cadre défile en travers, la colonne des sociétés reste figée à gauche. */
const MINIMUMS = Object.freeze({ nom: 240, sens: 130, famille: 130, salaires: 100, fournisseur: 220, lignes: 100, activite: 150, actions: 130 });

/** Monte l'écran. `donnees` (donnees.js), `verifier` (l'accès à la base). Rend la fonction d'arrêt. */
export function rendreSocietes(conteneur, { donnees, verifier = verifierAcces }) {
  const page = h('div', { class: 'page page-tresorerie', dataset: { module: 'tresorerie', ecran: 'societes' } });
  vider(conteneur);
  conteneur.append(page);
  let vivant = true;
  let numero = 0;
  let reponse = null;
  const etat = { sens: 'tous', texte: '' };

  const corps = h('div', { class: 'tresorerie-corps', dataset: { role: 'corps' } });
  const retour = h('a', { class: 'bouton bouton-discret tresorerie-retour', href: lien(ROUTE_TABLEAU), dataset: { role: 'retour' } }, icone('chevron-left', { taille: 16 }), T.retour);
  page.append(corps);

  const rechargerApresEcriture = () => { if (vivant) lire(); };
  const ouvrirCreer = () => ouvrirFicheSociete({ donnees, liste: reponse?.societes ?? [], fournisseursLibres: reponse?.fournisseurs_libres ?? [], surFait: rechargerApresEcriture });

  function dessinerLigne(s) {
    const ouvrir = () => ouvrirFicheSociete({ donnees, societe: s, liste: reponse.societes, fournisseursLibres: reponse.fournisseurs_libres, surFait: rechargerApresEcriture });
    return h('tr', { class: 'tresorerie-ligne tresorerie-clic', onclick: ouvrir, dataset: { societe: s.id } },
      h('td', { class: 'tresorerie-nom', dataset: { libelle: T.colonnes.nom, role: 'nom' } }, h('button', { type: 'button', class: 'tresorerie-lien tresorerie-nom-texte', title: s.nom, onclick: (e) => { e.stopPropagation(); ouvrir(); } }, s.nom)),
      h('td', { dataset: { libelle: T.colonnes.sens, role: 'sens' } }, MOT_SENS[s.sens] ?? ''),
      h('td', { dataset: { libelle: T.colonnes.famille, role: 'famille' } }, MOT_FAMILLE[s.famille] ?? ''),
      h('td', { dataset: { libelle: T.colonnes.salaires, role: 'salaires' } }, s.salaires ? h('span', { class: 'tresorerie-pastille-salaires', dataset: { role: 'marque-salaires' } }, 'Salaires') : ''),
      h('td', { dataset: { libelle: T.colonnes.fournisseur, role: 'fournisseur' } }, s.fournisseur_nom ? s.fournisseur_nom : valeurManquante(BULLES_SOCIETES.fournisseur, T.colonnes.fournisseur)),
      h('td', { class: 'tresorerie-montant', dataset: { libelle: T.colonnes.lignes, role: 'nb-lignes' } }, String(s.nb_lignes)),
      h('td', { dataset: { libelle: T.colonnes.activite, role: 'activite' } }, s.derniere_activite ? dateCourte(s.derniere_activite) : valeurManquante(BULLES_SOCIETES.activite, T.colonnes.activite)),
      h('td', { dataset: { libelle: T.colonnes.actions, role: 'actions' } }, h('button', { type: 'button', class: 'bouton bouton-petit bouton-secondaire', dataset: { role: 'reunir' },
        onclick: (e) => { e.stopPropagation(); ouvrirReunir({ donnees, societe: s, liste: reponse.societes, surFait: rechargerApresEcriture }); } }, T.reunir)));
  }

  function dessiner() {
    if (!vivant || !reponse) return;
    const visibles = filtrerSocietes(reponse.societes, etat);
    const compteur = h('span', { class: 'compteur', dataset: { role: 'compteur' } }, ` ${visibles.length}`);
    const entete = enteteListe({
      titre: h('h1', { class: 'tresorerie-titre' }, T.titre), compteur, retour,
      actions: [h('button', { type: 'button', class: 'bouton bouton-principal', dataset: { role: 'ajouter-societe' }, onclick: ouvrirCreer }, `+ ${T.ajouter}`)],
    });
    const pastilles = h('div', { class: 'tresorerie-actions', role: 'group', 'aria-label': 'Filtrer par sens', dataset: { role: 'filtres-sens' } }, FILTRES_SENS.map((f) => h('button', {
      type: 'button', class: `tresorerie-action${etat.sens === f.id ? ' choisie' : ''}`, 'aria-pressed': String(etat.sens === f.id), dataset: { sens: f.id },
      onclick: () => { etat.sens = f.id; dessiner(); },
    }, f.libelle)));
    const barre = barreListe({ recherche: { placeholder: T.rechercher, valeur: etat.texte, surSaisie: (v) => { etat.texte = v; dessinerTableauSeul(); } }, elements: { filtres: pastilles } });
    const zone = h('div', { dataset: { role: 'zone-tableau' } });
    remplir(corps, entete, barre.element, zone);
    dessinerTableauSeul();
    function dessinerTableauSeul() {
      const lignes = filtrerSocietes(reponse.societes, etat);
      compteur.textContent = ` ${lignes.length}`;
      if (!lignes.length) {
        zone.replaceChildren(h('div', { class: 'etat-vide carte-section', role: 'status', dataset: { etat: 'vide' } }, h('p', {}, reponse.societes.length ? T.aucuneTrouvee : T.aucune)));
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
      const rep = await donnees.lireSocietes();
      if (!vivant || n !== numero) return;
      reponse = rep;
    } catch (e) {
      if (!vivant || n !== numero) return;
      const m = messageErreur(e);
      if (m.acces) { reponse = null; dessinerAcces(corps, 'reconnexion', demarrer); return; }
      reponse = null;
      remplir(corps, zoneErreur(m.texte, m.reessayer ? () => { reponse = null; demarrer(false); } : null, T.reessayer, m.code));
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
  return () => { vivant = false; };
}

/** Adresse de l'écran (pour les liens). */
export const lienSocietes = () => lien(ROUTE_SOCIETES);
