// Écran Projets : Kanban par phase, liste, archives, fenêtre « Ajouter un projet », filtres et menus d'actions.
// Aucune règle métier ici : les règles sont dans logique.js (plans), exécutés par donnees.js.
import { annoncerMenu, h, icone, remplir, dialogue, toast, ouvrirMenu, lirePreference, ecrirePreference } from '../../os/ui.js';
import { naviguer } from '../../os/router.js';
import { celebrerCloture } from '../../os/celebrations.js';
import * as CRM from '../crm/donnees.js';
import { boutonFiltres as boutonFiltresCommun, fenetreFiltres, controleTests } from '../crm/filtres.js';
import * as L from '../crm/logique.js';
import {
  lienPersonne, lienOrganisation, pastilleActivite, selecteurPersonne, selecteurOrganisation, organisationChoisieOuSaisie, etatVide, planifier, nomCompte, selecteurTri, badgeTest, entreeMarquerTest
} from '../crm/composants.js';
import * as T from '../crm/tri.js';
import { enteteListe, basculeVues, barreListe } from '../crm/barre-liste.js';
import { choixFiltreEnregistre } from '../crm/filtres-enregistres.js';
import * as D from './donnees.js';
import * as P from './logique.js';
import { proposerSorties } from './factures.js';

import { cheminProjet, anneauProgression } from './composants.js';
import { chargement } from '../../os/outils-ecran.js';
const cfg = () => CRM.etat.config;

export { cheminProjet };

// État conservé pendant la session.
let criteres = P.criteresProjetsComplets();
let vue = 'kanban'; // kanban | liste | archives (Kanban et Liste sont mémorisés ; Archives a sa propre entrée de menu et son propre chemin)
const vueMemorisee = () => { const v = lirePreference('vue.projets', 'kanban'); return v === 'liste' ? 'liste' : 'kanban'; };
// Un seul tri pour le Kanban (à l'intérieur de chaque colonne), la Liste et les Archives : { critere, sens }, mémorisé sous `tri.projets`.
let tri = T.lireTriMemorise('projets', lirePreference);
let enDeplacement = false;

const aujourdhui = () => CRM.ctx().aujourdhui;
const taches = () => D.etat.taches;

/** Clés de tri des projets : les mêmes pour les cartes du Kanban et pour les lignes de la Liste. */
const CLES_TRI = {
  titre: (p) => L.normaliser(p.titre),
  creation: T.cleCreation,
  debut: (p) => p.dateDebut || null,
  fin: (p) => p.dateFin || null,
  personne: (p) => L.normaliser(CRM.personne(p.personneId)?.nom),
  organisation: (p) => L.normaliser(CRM.organisation(p.organisationId)?.nom),
  phase: (p) => P.rangPhase(p.phase, cfg()),
  statut: (p) => P.STATUTS_PROJET.findIndex((x) => x.id === P.statutProjetAffiche(p)),
};
const trierProjets = (projets) => T.trierSelon(projets, tri, CLES_TRI);

// ---------------------------------------------------------------- pastilles et actions communes

export function pastilleStatutProjet(p) {
  const statut = P.statutProjetAffiche(p);
  const s = P.STATUTS_PROJET.find((x) => x.id === statut);
  return h('span', { class: `pastille-statut statut-${statut}`, style: { '--couleur': s?.couleur || '#8d8993' } }, P.libelleStatutProjet(statut));
}

export function pastillePhase(phase) {
  return h('span', { class: 'pastille-statut', style: { '--couleur': P.couleurPhase(phase, cfg()) } }, P.libellePhase(phase, cfg()));
}

/** Pastille « Impayé » : un projet qui a au moins une facture abandonnée la garde, même clôturé. */
export function pastilleImpaye(p) {
  return P.aUnImpaye(p) ? h('span', { class: 'pastille-statut statut-impaye', style: { '--couleur': '#fd6455' }, title: 'Au moins une facture a été abandonnée', dataset: { role: 'impaye' } }, 'Impayé') : null;
}

/** Clôture bloquée par des factures à payer : message, deux sorties (marquer payée, ou clôturer avec impayé). `relancer(projet)` reprend l'action demandée après un paiement. */
async function sortirDuBlocage(p, plan, relancer) {
  const sortie = await proposerSorties(p, plan.facturesBloquantes);
  if (sortie === 'paye') return relancer(D.projet(p.id) ?? p);
  if (sortie?.impaye) return terminerProjet(p, sortie);
  return undefined;
}

/** Terminer, rouvrir : la règle est dans logique.js, ici seulement le message. `options.impaye` : { raison } pour clôturer malgré des factures à payer. */
export async function terminerProjet(p, options = {}) {
  let plan;
  try { plan = await D.terminer(p.id, options); } catch (e) { console.warn(e); toast('Changement impossible', { type: 'erreur' }); return undefined; }
  if (plan.erreurs?.factures) return sortirDuBlocage(p, plan, (q) => terminerProjet(q));
  if (Object.keys(plan.erreurs || {}).length) { toast(Object.values(plan.erreurs)[0], { type: 'erreur' }); return undefined; }
  const impaye = options.impaye ? ' avec impayé' : '';
  toast(`Projet terminé${impaye}`);
  if (plan.ecritures?.length) celebrerCloture('Projet terminé !', p.titre);
  return undefined;
}

/**
 * Action suggérée par la phase d'arrivée (réglage, aucune par défaut) : une fenêtre où l'on accepte ou refuse. Si on accepte, une tâche est ajoutée au projet,
 * dans cette phase. Jamais créée toute seule.
 */
async function proposerActionPhase(p, phase, suggestion) {
  const accepte = await dialogue({
    titre: 'Action suggérée',
    contenu: h('div', { class: 'pile', dataset: { role: 'action-suggeree' } },
      h('p', {}, `Le projet arrive en « ${P.libellePhase(phase, cfg())} ». Ajouter ce livrable ?`),
      h('p', {}, h('strong', {}, suggestion.titre), h('span', { class: 'aide' }, ` · pour le ${L.formatJour(suggestion.date)}`))),
    boutons: [{ libelle: 'Refuser', valeur: false }, { libelle: 'Accepter', valeur: true, style: 'principal' }],
  });
  if (!accepte) return;
  try { await D.creerTache(p.id, { titre: suggestion.titre, date: suggestion.date, phase }); toast('Livrable ajouté'); } catch (e) { console.warn(e); toast('Ajout impossible', { type: 'erreur' }); }
}

/** Changement de phase. Vers la Clôture, des factures à payer bloquent (si le suivi des paiements et la règle sont allumés) : même message et mêmes sorties que « Terminer ». */
export async function changerPhaseProjet(p, phase) {
  let plan;
  try { plan = await D.changerPhase(p.id, phase); } catch (e) { console.warn(e); toast('Changement impossible', { type: 'erreur' }); return undefined; }
  if (plan.erreurs?.factures) return sortirDuBlocage(p, plan, (q) => changerPhaseProjet(q, phase));
  if (Object.keys(plan.erreurs || {}).length) toast(Object.values(plan.erreurs)[0], { type: 'erreur' });
  else if (plan.suggestion) await proposerActionPhase(p, phase, plan.suggestion);
  return undefined;
}

export async function rouvrir(p) {
  try { await D.rouvrir(p.id); } catch (e) { console.warn(e); toast('Changement impossible', { type: 'erreur' }); return; }
  toast('Projet rouvert');
}

/** Archive ou désarchive (carte, liste et fiche). */
export async function basculerArchiveProjet(p) {
  try { await D.archiver(p.id, !p.archive); } catch (e) { console.warn(e); toast('Modification impossible', { type: 'erreur' }); }
}

/** Entrées « Déplacer vers… » d'un projet : une par phase. */
export function entreesDeplacement(p) {
  return P.phasesActives(cfg()).map((ph) => ({
    libelle: `Déplacer vers : ${ph.libelle}`, icone: 'arrow-right-left', desactive: p.phase === ph.id && !P.estProjetTermine(p),
    action: () => changerPhaseProjet(p, ph.id),
  }));
}

export function menuProjet(p) {
  return [
    { libelle: 'Ouvrir la fiche', icone: 'folder-kanban', action: () => naviguer(`projets/projets/${p.id}`) },
    ...(P.estProjetTermine(p)
      ? [{ libelle: 'Rouvrir', icone: 'rotate-ccw', action: () => rouvrir(p) }]
      : [
        { libelle: 'Terminer', icone: 'circle-check', action: () => terminerProjet(p) },
      ]),
    entreeMarquerTest(p, (patch) => D.majProjet(p.id, patch)),
    { libelle: p.archive ? 'Désarchiver' : 'Archiver', icone: p.archive ? 'archive-restore' : 'archive', action: () => basculerArchiveProjet(p) },
    { libelle: 'Supprimer définitivement…', icone: 'trash-2', danger: true, action: () => demanderSuppressionProjet(p) },
  ];
}

export async function demanderSuppressionProjet(p) {
  const champ = h('input', { class: 'champ', type: 'text', 'aria-label': `Tape « ${p.titre} » pour confirmer`, autocomplete: 'off', placeholder: p.titre });
  const r = await dialogue({
    titre: 'Supprimer définitivement ?',
    contenu: h('div', { class: 'pile' },
      h('p', {}, `Pour supprimer « ${p.titre} » avec ses livrables, notes et événements, tape son titre ci-dessous. Cette action est définitive. L’affaire liée n’est pas touchée.`), champ),
    boutons: [{ libelle: 'Annuler', valeur: false }, {
      libelle: 'Supprimer', valeur: true, style: 'danger',
      avantFermeture: () => L.confirmationValide(champ.value, p.titre) || (champ.classList.add('invalide'), false),
    }],
  });
  if (!r) return false;
  try { await D.supprimerProjet(p.id); } catch (e) { console.warn(e); toast('Suppression impossible', { type: 'erreur' }); return false; }
  toast('Projet supprimé');
  if (location.hash.includes(p.id)) naviguer('projets/projets');
  return true;
}

// ---------------------------------------------------------------- fenêtre « Ajouter un projet »

/** Liste des modèles actifs : « Aucun modèle » (projet vide) ou l'un d'eux. */
function selectModele(valeur = '') {
  return h('select', { class: 'champ', 'aria-label': 'Modèle' },
    h('option', { value: '' }, 'Aucun modèle (projet vide)'),
    P.modelesActifs(D.etat.modeles).map((m) => h('option', { value: m.id, selected: m.id === valeur }, m.nom)));
}

/** Seul le titre est obligatoire. `lien` : { personneId, organisationId } à préremplir. Un modèle, si on en choisit un, donne ses tâches au projet. */
export async function ouvrirCreationProjet({ personneId = null, organisationId = null } = {}) {
  const personneInitiale = personneId ? CRM.personne(personneId) : null;
  const orgInitiale = organisationId || personneInitiale?.organisationId || null;
  const champTitre = h('input', { class: 'champ', type: 'text', id: 'creation-projet-titre', autocomplete: 'off', 'aria-label': 'Titre', placeholder: 'Titre', autofocus: true });
  const orga = selecteurOrganisation({ valeurId: orgInitiale });
  const pers = selecteurPersonne({
    valeurId: personneId,
    surChoix: (el) => {
      const p = el ? CRM.personne(el.id) : null;
      if (p?.organisationId && !orga.choix()) { const o = CRM.organisation(p.organisationId); if (o) orga.definir({ id: o.id, libelle: o.nom }); }
    },
  });
  const modele = selectModele();
  const erreur = h('p', { class: 'erreur', role: 'alert' });
  let identifiant = null;
  const r = await dialogue({
    titre: 'Ajouter un projet',
    classe: 'dialogue-formulaire',
    contenu: h('div', { class: 'pile formulaire-creation' },
      h('div', { class: 'bloc-champ' }, h('label', { class: 'etiquette', for: 'creation-projet-titre' }, 'Titre'), champTitre),
      h('div', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, 'Personne'), pers.element),
      h('div', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, 'Organisation'), orga.element),
      h('label', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, 'Modèle'), modele),
      erreur),
    boutons: [{ libelle: 'Annuler', valeur: false }, {
      libelle: 'Enregistrer', valeur: true, style: 'principal',
      avantFermeture: async () => {
        const titre = L.nettoyerEspaces(champTitre.value);
        if (Object.keys(P.validerProjet({ titre })).length) { erreur.textContent = 'Le titre est obligatoire.'; champTitre.classList.add('invalide'); champTitre.focus(); return false; }
        try {
          const organisationIdChoisie = await organisationChoisieOuSaisie(orga);
          let idPersonne = pers.choix()?.id || null;
          if (!idPersonne && pers.texte()) {
            const existante = L.trouverDoublonsPersonne(CRM.etat.personnes, { nom: pers.texte() })[0];
            idPersonne = existante ? existante.id : await CRM.creerPersonne({ nom: pers.texte(), organisationId: organisationIdChoisie });
          }
          identifiant = await D.creerProjet({ titre, personneId: idPersonne, organisationId: organisationIdChoisie }, { modeleId: modele.value || null });
          return true;
        } catch (e) {
          console.warn(e);
          erreur.textContent = 'Enregistrement impossible, réessaie.';
          return false;
        }
      },
    }],
    auMontage: ({ boite, boutons }) => {
      boite.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.defaultPrevented && e.target.tagName === 'INPUT') { e.preventDefault(); boutons.at(-1).click(); }
      });
    },
  });
  if (r && identifiant) {
    toast('Projet ajouté', { lien: { libelle: 'Ouvrir la fiche', href: cheminProjet(identifiant) }, duree: 5000 });
    return identifiant;
  }
  return null;
}

/**
 * « Créer le projet » d'une affaire gagnée : le titre de l'affaire est proposé, le modèle de son offre est préselectionné (on peut en choisir un autre,
 * ou aucun). Renvoie l'identifiant du projet créé, ou null si la fenêtre est fermée.
 */
export async function ouvrirCreationProjetDepuisAffaire(affaire) {
  const champTitre = h('input', { class: 'champ', type: 'text', id: 'creation-projet-affaire-titre', autocomplete: 'off', 'aria-label': 'Titre', value: affaire.titre, autofocus: true });
  const modele = selectModele(P.modeleParOffre(D.etat.modeles, affaire.offreId)?.id || '');
  const erreur = h('p', { class: 'erreur', role: 'alert' });
  let identifiant = null;
  const r = await dialogue({
    titre: 'Créer le projet',
    classe: 'dialogue-formulaire',
    contenu: h('div', { class: 'pile formulaire-creation' },
      h('p', { class: 'aide' }, 'Le projet reprend la personne, l’organisation, l’offre, l’adresse GitHub et le dossier de l’affaire.'),
      h('div', { class: 'bloc-champ' }, h('label', { class: 'etiquette', for: 'creation-projet-affaire-titre' }, 'Titre'), champTitre),
      h('label', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, 'Modèle'), modele),
      erreur),
    boutons: [{ libelle: 'Annuler', valeur: false }, {
      libelle: 'Créer le projet', valeur: true, style: 'principal',
      avantFermeture: async () => {
        const titre = L.nettoyerEspaces(champTitre.value);
        if (Object.keys(P.validerProjet({ titre })).length) { erreur.textContent = 'Le titre est obligatoire.'; champTitre.classList.add('invalide'); champTitre.focus(); return false; }
        try {
          identifiant = await D.creerProjetDepuisAffaire(affaire.id, { titre }, { modeleId: modele.value || null });
          return true;
        } catch (e) {
          console.warn(e);
          erreur.textContent = e?.saisie ? e.message : 'Création impossible, réessaie.';
          return false;
        }
      },
    }],
    auMontage: ({ boite, boutons }) => {
      boite.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.defaultPrevented && e.target.tagName === 'INPUT') { e.preventDefault(); boutons.at(-1).click(); }
      });
    },
  });
  if (r && identifiant) {
    toast('Projet créé', { lien: { libelle: 'Ouvrir le projet', href: cheminProjet(identifiant) }, duree: 5000 });
    return identifiant;
  }
  return null;
}

// ---------------------------------------------------------------- filtres

async function ouvrirFenetreFiltres(depart = criteres, enregistrer = null) {
  const c = P.criteresProjetsComplets(depart);
  const options = (liste) => liste.map((o) => ({ valeur: o.id, libelle: o.libelle }));
  return fenetreFiltres({
    controles: [
      { cle: 'phases', libelle: 'Phase', type: 'cases', options: options(P.phasesActives(cfg())) },
      { cle: 'statuts', libelle: 'Statut', type: 'cases', options: options(P.STATUTS_PROJET) },
      { cle: 'enRetard', libelle: 'En retard', type: 'oui' },
      ...controleTests(D.etat.projets, c.tests),
    ],
    criteres: c,
    effacer: () => P.criteresProjetsComplets({ recherche: c.recherche }),
    enregistrer,
  });
}

/** Pastilles des filtres posés : [{ libelle, retirer() }]. */
function pastillesFiltres() {
  const c = P.criteresProjetsComplets(criteres);
  const sans = (cle, valeur) => P.criteresProjetsComplets({ ...c, [cle]: c[cle].filter((v) => v !== valeur) });
  return [
    ...c.phases.map((v) => ({ libelle: `Phase : ${P.libellePhase(v, cfg())}`, retirer: () => sans('phases', v) })),
    ...c.statuts.map((v) => ({ libelle: `Statut : ${P.libelleStatutProjet(v)}`, retirer: () => sans('statuts', v) })),
    ...(c.enRetard ? [{ libelle: 'En retard', retirer: () => P.criteresProjetsComplets({ ...c, enRetard: false }) }] : []),
    ...(c.tests !== L.FILTRE_TESTS_DEFAUT ? [{ libelle: L.libelleFiltreTests(c.tests), retirer: () => P.criteresProjetsComplets({ ...c, tests: L.FILTRE_TESTS_DEFAUT }) }] : []),
  ];
}

// ---------------------------------------------------------------- Kanban

function carte(p, rafraichir) {
  const o = CRM.organisation(p.organisationId);
  const pers = CRM.personne(p.personneId);
  const sesTaches = D.tachesDe(p.id);
  const enRetard = P.estProjetEnRetard(p, sesTaches, aujourdhui());
  const couleur = P.pastilleProjet(p, sesTaches, aujourdhui());
  const entreesCarte = () => [...entreesDeplacement(p), ...menuProjet(p)];
  const menu = annoncerMenu(h('button', { type: 'button', class: 'bouton-icone carte-menu', 'aria-label': `Actions : ${p.titre}`,
    onclick: (e) => { e.stopPropagation(); ouvrirMenu(e.currentTarget, entreesCarte()); } }, icone('ellipsis', { taille: 16 })), entreesCarte);
  const dates = p.dateDebut || p.dateFin
    ? h('span', { class: 'carte-sous carte-dates' }, icone('calendar', { taille: 12 }), [p.dateDebut ? L.formatJour(p.dateDebut) : '…', p.dateFin ? L.formatJour(p.dateFin) : '…'].join(' → '))
    : null;
  const el = h('article', { class: `carte-projet carte-affaire statut-${P.statutProjetAffiche(p)}`, draggable: 'true', tabindex: '0', dataset: { projet: p.id }, 'aria-label': p.titre, style: { '--couleur': P.couleurPhase(p.phase, cfg()) },
    onclick: (e) => { if (!e.target.closest('a, button')) naviguer(`projets/projets/${p.id}`); },
    onkeydown: (e) => { if (e.key === 'Enter' && e.target === el) naviguer(`projets/projets/${p.id}`); },
    ondragstart: (e) => { enDeplacement = true; e.dataTransfer.setData('text/plain', p.id); e.dataTransfer.effectAllowed = 'move'; el.classList.add('en-deplacement'); },
    ondragend: () => { enDeplacement = false; el.classList.remove('en-deplacement'); document.querySelectorAll('.colonne.cible').forEach((c) => c.classList.remove('cible')); rafraichir(); } },
  h('div', { class: 'carte-ligne' }, h('strong', { class: 'carte-titre' }, p.titre, badgeTest(p)), menu),
  o ? h('span', { class: 'carte-sous' }, icone('building-2', { taille: 12 }), o.nom) : null,
  pers ? h('span', { class: 'carte-sous' }, icone('user', { taille: 12 }), pers.nom) : null,
  dates,
  h('div', { class: 'carte-pied' },
    enRetard ? h('span', { class: 'badge-retard' }, 'En retard') : null,
    p.proprietaire ? h('span', { class: 'carte-proprietaire' }, nomCompte(p.proprietaire)) : null,
    anneauProgression(P.progressionProjet(D.tachesDe(p.id))),
    pastilleActivite(couleur)));
  return el;
}

function colonne(phase, projets, rafraichir) {
  const el = h('section', { class: 'colonne', dataset: { colonne: phase.id }, 'aria-label': phase.libelle, style: { '--couleur': phase.couleur },
    ondragover: (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; el.classList.add('cible'); },
    ondragleave: (e) => { if (!el.contains(e.relatedTarget)) el.classList.remove('cible'); },
    ondrop: (e) => {
      e.preventDefault();
      el.classList.remove('cible');
      enDeplacement = false;
      const p = D.projet(e.dataTransfer.getData('text/plain'));
      if (p) changerPhaseProjet(p, phase.id);
    } },
  h('header', { class: 'colonne-tete' }, h('h2', {}, phase.libelle), h('span', { class: 'colonne-totaux' }, `${projets.length} ${projets.length > 1 ? 'projets' : 'projet'}`)),
  h('div', { class: 'colonne-corps' }, trierProjets(projets).map((p) => carte(p, rafraichir))));
  return el;
}

// ---------------------------------------------------------------- page Projets

export function rendreProjets(conteneur, { archives: surArchives = false } = {}) {
  vue = surArchives ? 'archives' : vueMemorisee();
  const compteur = h('span', { class: 'compteur-liste', 'aria-live': 'polite' });
  const zone = h('div', { class: 'zone-affaires zone-projets' });
  const zoneBascule = h('div', { class: 'zone-bascule' });
  let rafraichir = () => {};

  function contexteFiltres(archives) {
    return { personnes: CRM.etat.personnes, organisations: CRM.etat.organisations, taches: taches(), aujourdhui: aujourdhui(), archives };
  }

  function bascule() {
    return basculeVues({ vues: [['kanban', 'Kanban', 'square-kanban'], ['liste', 'Liste', 'list'], ['archives', 'Archives', 'archive']], courante: vue,
      surChangement: (id) => {
        if (id === 'archives') { naviguer('projets/archives'); return; }
        ecrirePreference('vue.projets', id);
        if (vue === 'archives') { naviguer('projets/projets'); return; }
        vue = id;
        rendre();
      } });
  }

  function majCriteres(nouveaux) {
    criteres = P.criteresProjetsComplets(nouveaux);
    rendre();
  }

  const boutonFiltres_ = boutonFiltresCommun({ auClic: async () => {
    const r = await ouvrirFenetreFiltres(criteres, { ...choix.optionEnregistrer(), estActif: avecFiltre });
    if (r) majCriteres(r);
  } });
  const boutonFiltres = boutonFiltres_.element;
  // Liste « Filtre : <nom> ▾ » (composant commun, 29/11/2026) : remplace le signet sans texte, à côté du menu de tri.
  const avecFiltre = (c) => P.filtresProjetsActifs(c) > 0;
  const choix = choixFiltreEnregistre({
    liste: 'projets', lireCriteres: () => criteres, appliquer: (c) => majCriteres(c), completer: (c) => P.criteresProjetsComplets(c), actifs: (c) => P.criteresProjetsActifs(c),
    ouvrirFenetre: (c, enr) => ouvrirFenetreFiltres(c, { ...enr, estActif: avecFiltre }),
  });
  const zonePastilles = h('div', { class: 'pastilles-actives' });
  const choixTri = selecteurTri({ options: T.optionsMenu('projets', tri.critere), valeur: tri.critere, sens: tri.sens, surChangement: (nouveau) => changerTri(nouveau) });
  const barre = barreListe({ recherche: { placeholder: 'Rechercher un projet', valeur: criteres.recherche, surSaisie: (v) => majCriteres({ ...criteres, recherche: v }) },
    elements: { filtres: boutonFiltres, vues: zoneBascule, pastilles: zonePastilles, choixFiltre: choix.element }, tri: choixTri.element });

  function majFiltres() {
    const actifs = pastillesFiltres();
    boutonFiltres_.majCompte(actifs.length);
    choix.maj();
    remplir(zonePastilles,
      actifs.map((a) => h('span', { class: 'pastille-filtre' }, a.libelle,
        h('button', { type: 'button', class: 'pastille-retrait', 'aria-label': `Retirer le filtre : ${a.libelle}`, onclick: () => majCriteres(a.retirer()) }, icone('x', { taille: 12 })))),
      actifs.length > 1 ? h('button', { type: 'button', class: 'bouton bouton-discret bouton-petit', onclick: () => majCriteres({ recherche: criteres.recherche }) }, 'Tout effacer') : null);
    if (barre.champ.value !== criteres.recherche && document.activeElement !== barre.champ) barre.champ.value = criteres.recherche;
  }

  function changerTri(nouveau) {
    tri = nouveau;
    ecrirePreference('tri.projets', T.texteTri(tri));
    rendre();
  }

  function rendre() {
    remplir(zoneBascule, bascule());
    majFiltres();
    choixTri.maj(T.optionsMenu('projets', tri.critere), tri.critere, tri.sens);
    if (!(D.estPret() && CRM.estPret())) { remplir(zone, chargement({ forme: 'page' })); return; }
    if (vue === 'kanban') rendreKanban();
    else rendreListe(vue === 'archives');
  }

  function rendreKanban() {
    const projets = trierProjets(P.filtrerProjets(D.etat.projets, criteres, contexteFiltres(false)));
    remplir(compteur, `${projets.length} ${projets.length > 1 ? 'projets' : 'projet'}`);
    if (!D.etat.projets.length) {
      remplir(zone, etatVide('Ajoute ton premier projet avec le bouton ci-dessous.', { action: h('button', { type: 'button', class: 'bouton bouton-principal', onclick: () => ouvrirCreationProjet() }, icone('plus', { taille: 16 }), 'Projet') }));
      return;
    }
    remplir(zone, h('div', { class: 'kanban' }, P.phasesActives(cfg()).map((ph) => colonne(ph, P.projetsDePhase(projets, ph.id), rafraichir))));
  }

  // Colonnes de la Liste : l'identifiant est celui du critère de tri (voir tri.js).
  const COLONNES_LISTE = [
    { id: 'titre', libelle: 'Titre' },
    { id: 'personne', libelle: 'Personne' },
    { id: 'organisation', libelle: 'Organisation' },
    { id: 'phase', libelle: 'Phase' },
    { id: 'statut', libelle: 'Statut' },
    { id: 'debut', libelle: 'Début' },
    { id: 'fin', libelle: 'Fin prévue' },
  ];

  function rendreListe(archives) {
    const lignes = trierProjets(P.filtrerProjets(D.etat.projets, criteres, contexteFiltres(archives)));
    remplir(compteur, `${lignes.length} ${lignes.length > 1 ? 'projets' : 'projet'}${archives ? ' archivés' : ''}`);
    if (!lignes.length) { remplir(zone, etatVide(archives ? 'Aucun projet archivé.' : 'Aucun projet ne correspond.')); return; }
    const entete = h('tr', {}, COLONNES_LISTE.map((c) => h('th', { scope: 'col', 'aria-sort': tri.critere === c.id ? (tri.sens === 'asc' ? 'ascending' : 'descending') : 'none' },
      h('button', { type: 'button', class: 'tri', onclick: () => changerTri(T.triApresClicColonne('projets', tri, c.id)) },
        c.libelle, tri.critere === c.id ? icone(tri.sens === 'asc' ? 'arrow-up' : 'arrow-down', { taille: 12 }) : null))), h('th', { class: 'col-actions' }));
    const corps = lignes.map((p) => h('tr', { class: 'ligne-liste', dataset: { id: p.id }, onclick: (e) => { if (!e.target.closest('a, button')) naviguer(`projets/projets/${p.id}`); } },
      h('td', { dataset: { libelle: 'Titre' } }, h('a', { class: 'cellule-nom', href: cheminProjet(p.id) }, h('span', {}, p.titre), badgeTest(p))),
      h('td', { dataset: { libelle: 'Personne' } }, lienPersonne(CRM.personne(p.personneId))),
      h('td', { dataset: { libelle: 'Organisation' } }, lienOrganisation(CRM.organisation(p.organisationId))),
      h('td', { dataset: { libelle: 'Phase' } }, pastillePhase(p.phase)),
      h('td', { dataset: { libelle: 'Statut' } }, pastilleStatutProjet(p), pastilleImpaye(p)),
      h('td', { dataset: { libelle: 'Début' } }, p.dateDebut ? L.formatJour(p.dateDebut) : null),
      h('td', { dataset: { libelle: 'Fin prévue' } }, p.dateFin ? L.formatJour(p.dateFin) : null),
      h('td', { class: 'col-actions' }, annoncerMenu(h('button', { type: 'button', class: 'bouton-icone', 'aria-label': `Actions : ${p.titre}`, onclick: (e) => ouvrirMenu(e.currentTarget, menuProjet(p)) }, icone('ellipsis', { taille: 18 })), () => menuProjet(p)))));
    remplir(zone, h('div', { class: 'zone-tableau' }, h('table', { class: 'tableau tableau-projets' }, h('thead', {}, entete), h('tbody', {}, corps))));
  }

  const entete = enteteListe({ titre: 'Projets', compteur });
  conteneur.append(h('div', { class: 'page page-affaires page-projets' }, entete, barre.element, zone));

  const planifie = planifier(() => { if (enDeplacement) return; rendre(); });
  rafraichir = planifie;
  rendre();
  const arrets = [D.surChangement(planifie), CRM.surChangement(planifie)];
  return () => arrets.forEach((f) => f());
}
