// Écran Journal (lecture seule), UN journal commun à tous les modules (déplacé de js/modules/crm/ vers la coque le 11/11/2026 : les collections
// du journal et le format des lignes ne changent pas). Les données viennent de journal-donnees.js (même dossier).
// Écran Journal (lecture seule) : ce qui a été créé, modifié ou supprimé, par l'appli ou par le serveur MCP (Claude Code, Hermes).
// Il lit directement Firestore, sans passer par le serveur MCP : il reste utilisable le jour où le MCP est en panne.
// Aucune écriture, aucun bouton de restauration ici : on lit, on comprend, puis on demande la restauration à Claude Code.
import { h, icone, remplir, dialogue } from './ui.js';
import { lireJournal, lireCopieJournal } from './journal-donnees.js';
import { etat as etatCrm, estNoyau } from '../modules/crm/donnees.js';
import * as L from '../modules/crm/logique.js';
import { etatVide } from '../modules/crm/composants.js';
import { boutonFiltres, fenetreFiltres } from '../modules/crm/filtres.js';
import { barreListe, enteteListe } from '../modules/crm/barre-liste.js';
import { estChezClient } from './contexte.js';
import { maisonNeutre } from './identite-maison.js';
import { creerLecteurJournal, sourcesJournal, oublierSourcesJournal } from './sources-journal.js';

/** Textes du client (ChatGPT) : chez un client de la plateforme et dans la maison neutre d'un client ; ceux de Jérôme (Claude Code, Hermes) sinon. */
const textesClient = () => estChezClient() || maisonNeutre();

const TAILLE_PAGE = 200;
const CHEMINS = { crm_personnes: 'personnes', crm_organisations: 'organisations', crm_affaires: 'affaires' };

// Critères posés : mémorisés jusqu'au rechargement de la page (variable de module, pas de stockage navigateur).
// canaux : cases cochées de la fenêtre « Filtres » ('ecran', 'mcp') ; aVerifier : case de la fenêtre ; depuis et texte restent dans la barre.
const CRITERES_VIDES = { canaux: [], aVerifier: false, depuis: '', texte: '' };
let criteres = { ...CRITERES_VIDES };
/** Remet les filtres du Journal à zéro : appelée à la déconnexion, pour qu'un autre compte connecté dans le même onglet ne hérite pas des filtres du précédent. */
export function oublierFiltresJournal() { criteres = { ...CRITERES_VIDES }; oublierSourcesJournal(); } // limite 9 : les sources déclarées par les modules aussi

// Libellés des tables propres à un module (le CRM, Devis et Projets sont connus de logique.js ; un module qui écrit ailleurs déclare les siens).
// La coque ne connaît aucun module : c'est le `demarrer` du module qui appelle declarerLibellesJournal({ nomCollection: [singulier, pluriel] }).
// Sans déclaration : le libellé de logique.js, puis le nom brut de la collection.
const LIBELLES_DECLARES = new Map();
export function declarerLibellesJournal(table) {
  for (const [collection, libelle] of Object.entries(table || {})) {
    if (Array.isArray(libelle) && libelle.length === 2) LIBELLES_DECLARES.set(collection, libelle);
  }
}
const libelleDocument = (collection, pluriel = false) => LIBELLES_DECLARES.get(collection)?.[pluriel ? 1 : 0] ?? L.libelleDocumentJournal(collection, pluriel);
/** Résumé d'une opération : celui de logique.js, refait ici seulement quand l'opération touche une table déclarée par un module. */
function resumeOperation(op) {
  if (!op.lignes.some((l) => LIBELLES_DECLARES.has(l.collection))) return op.resume;
  const parAction = new Map();
  for (const l of op.lignes) {
    const m = parAction.get(l.action) ?? new Map();
    m.set(l.collection, (m.get(l.collection) ?? 0) + 1);
    parAction.set(l.action, m);
  }
  return L.ORDRE_ACTIONS_JOURNAL.filter((a) => parAction.has(a)).map((a) => (
    `${L.libelleActionJournal(a)} de ${[...parAction.get(a)].map(([c, n]) => `${n} ${libelleDocument(c, n > 1)}`).join(', ')}`)).join(' · ') || op.resume;
}

const TEXTES_STATUT = { averifier: 'À vérifier', echec: 'Échec' };

function pastilleStatut(statut) {
  return statut === 'succes' ? null : h('span', { class: `pastille-journal ${statut}` }, TEXTES_STATUT[statut]);
}

// ---------------------------------------------------------------- détail d'une opération

/** Tableau champ par champ : ce qui a changé entre la copie « avant » et la copie « après ». */
function tableauDifferences(copie) {
  const diffs = L.differencesJournal(copie.avant, copie.apres);
  if (!diffs.length) return h('p', { class: 'aide' }, 'Aucun champ ne diffère.');
  const documents = diffs.find((d) => d.champ === 'documents');
  const phrases = documents ? L.changementsDocumentsJournal(documents.avant, documents.apres) : [];
  const resume = phrases.length ? h('ul', { class: 'liste-simple journal-documents' }, phrases.map((t) => h('li', {}, t))) : null;
  const tableau = h('table', { class: 'tableau tableau-differences' },
    h('thead', {}, h('tr', {}, ['Champ', 'Avant', 'Après'].map((t) => h('th', { scope: 'col' }, h('span', { class: 'tri' }, t))))),
    h('tbody', {}, diffs.map((d) => h('tr', {},
      h('td', { class: 'diff-champ' }, d.champ),
      h('td', { class: 'diff-avant', dataset: { libelle: 'Avant' } }, L.formaterValeurJournal(d.avant)),
      h('td', { class: 'diff-apres', dataset: { libelle: 'Après' } }, L.formaterValeurJournal(d.apres))))));
  return resume ? h('div', { class: 'pile' }, resume, tableau) : tableau;
}

function blocLigne(ligne, ouvert) {
  const corps = h('div', { class: 'journal-copie' });
  const fiche = !estNoyau() && CHEMINS[ligne.collection] && etatCrm[CHEMINS[ligne.collection]]?.some((x) => x.id === ligne.docId)
    ? h('a', { class: 'lien-fiche', href: `#/crm/${CHEMINS[ligne.collection]}/${ligne.docId}` }, 'Ouvrir la fiche') : null;
  let charge = false;
  async function charger() {
    if (charge || ligne.action === 'echec') return; // une ligne « échec » n'a pas de copie : son message suffit
    charge = true;
    // Limite 9 : une ligne d'une autre source (journal du catalogue de la base) porte déjà sa copie : aucune lecture de la copie dans Firestore.
    if (ligne.copie) { remplir(corps, tableauDifferences(ligne.copie)); return; }
    remplir(corps, h('p', { class: 'aide' }, 'Chargement de la copie…'));
    try {
      const copie = await lireCopieJournal(ligne.id);
      remplir(corps, copie ? tableauDifferences(copie)
        : h('p', { class: 'aide' }, 'Pas de copie « avant / après » pour cette ligne.'));
    } catch (e) {
      console.warn(e);
      charge = false;
      remplir(corps, h('p', { class: 'message-refus', role: 'alert' }, 'Copie illisible pour le moment.'));
    }
  }
  const el = h('details', { class: 'journal-ligne', open: ouvert, dataset: { docId: ligne.docId } },
    h('summary', {}, h('strong', {}, L.libelleActionJournal(ligne.action)), ` · ${libelleDocument(ligne.collection)} `, h('code', {}, ligne.docId), ' ', pastilleStatut(L.statutOperationJournal([ligne]))),
    ligne.erreur ? h('p', { class: 'message-refus' }, ligne.erreur) : null,
    (ligne.champsModifies || []).length ? h('p', { class: 'aide' }, `Champs touchés : ${ligne.champsModifies.join(', ')}`) : null,
    fiche, corps);
  el.addEventListener('toggle', () => { if (el.open) charger(); });
  if (ouvert) charger();
  return el;
}

function ouvrirOperation(op) {
  const entete = h('dl', { class: 'journal-entete' },
    h('div', {}, h('dt', {}, 'Quand'), h('dd', {}, L.formatDateHeure(op.date))),
    h('div', {}, h('dt', {}, 'Qui'), h('dd', {}, `${op.acteur} (${op.canal})`)),
    h('div', {}, h('dt', {}, 'Action'), h('dd', {}, op.outil)),
    h('div', {}, h('dt', {}, 'Opération'), h('dd', {}, h('code', {}, op.operationId))));
  return dialogue({
    titre: resumeOperation(op),
    classe: 'dialogue-journal',
    contenu: h('div', { class: 'journal-detail' }, entete, op.lignes.map((l) => blocLigne(l, op.lignes.length <= 3))),
    boutons: [{ libelle: 'Fermer', valeur: true, style: 'principal' }],
  });
}

// ---------------------------------------------------------------- écran

export function rendreJournal(conteneur) {
  // Limite 9 : Firestore + les sources déclarées par les modules (catalogue de la base), fusionnées par date (sources-journal.js). Sans source : comme avant.
  const autres = sourcesJournal();
  for (const s of autres) if (s.libelles) declarerLibellesJournal(s.libelles);
  const lecteur = creerLecteurJournal({ lireFirestore: ({ curseur, taille }) => lireJournal({ taille, apres: curseur }), autres, taille: TAILLE_PAGE });
  let lignes = [];
  let fini = false;
  let avis = [];
  let etat = 'chargement'; // chargement | pret | erreur
  let enCours = false;
  let vivant = true;

  const compteur = h('span', { class: 'compteur-liste', 'aria-live': 'polite' });
  const zone = h('div', { class: 'zone-tableau' });
  const pied = h('div', { class: 'journal-pied' });

  const choixDate = h('input', { class: 'champ champ-petit', type: 'date', 'aria-label': 'Depuis le', value: criteres.depuis, dataset: { role: 'filtre-depuis' },
    onchange: (e) => { criteres = { ...criteres, depuis: e.target.value }; rendre(); } });
  const bouton = boutonFiltres({ auClic: ouvrirFiltres });
  const nbFiltres = () => criteres.canaux.length + (criteres.aVerifier ? 1 : 0);

  async function ouvrirFiltres() {
    // Toujours proposés (même journal vide, en chargement ou en erreur) : les deux canaux et la case « À vérifier seulement ».
    const libelleMcp = textesClient() ? 'ChatGPT (MCP)' : 'MCP (Claude Code, Hermes)';
    const controles = [
      { cle: 'canaux', libelle: 'Canal', type: 'cases', options: [{ valeur: 'ecran', libelle: 'Appli' }, { valeur: 'mcp', libelle: libelleMcp }] },
      { cle: 'aVerifier', libelle: 'À vérifier seulement', type: 'oui' },
    ];
    const r = await fenetreFiltres({ controles, criteres: { canaux: criteres.canaux, aVerifier: criteres.aVerifier },
      effacer: () => ({ canaux: [], aVerifier: false }) });
    if (!r) return;
    criteres = { ...criteres, canaux: r.canaux || [], aVerifier: !!r.aVerifier };
    rendre();
  }

  const boutonActualiser = h('button', { type: 'button', class: 'bouton bouton-secondaire', 'data-action': 'actualiser-journal', onclick: () => charger(true) },
    icone('refresh-cw', { taille: 16 }), 'Actualiser');

  async function charger(depuisLeDebut) {
    if (enCours) return;
    enCours = true;
    if (depuisLeDebut) { lignes = []; fini = false; avis = []; etat = 'chargement'; rendre(); }
    try {
      await lecteur.charger(depuisLeDebut);
      if (!vivant) return;
      lignes = lecteur.lignes();
      fini = lecteur.fini();
      avis = lecteur.avis();
      etat = 'pret';
    } catch (e) {
      console.warn(e);
      if (!vivant) return;
      etat = 'erreur';
    } finally {
      enCours = false;
    }
    rendre();
  }

  function rendre() {
    bouton.majCompte(nbFiltres());
    if (etat === 'chargement') {
      remplir(compteur, '');
      remplir(zone, h('div', { class: 'chargement', role: 'status' }, h('span', { class: 'rond-chargement' })));
      remplir(pied);
      return;
    }
    if (etat === 'erreur') {
      remplir(compteur, '');
      remplir(zone, etatVide('Le journal n’a pas pu être lu. Vérifie ta connexion, puis clique sur « Actualiser ».'));
      remplir(pied);
      return;
    }
    const toutes = L.grouperJournal(lignes);
    const avisSources = avis.map((t) => h('p', { class: 'message-refus', role: 'alert', dataset: { role: 'avis-source-journal' } }, t));
    const operations = L.filtrerJournal(toutes, criteres);
    remplir(compteur, `${operations.length} ${operations.length > 1 ? 'opérations' : 'opération'}${operations.length !== toutes.length ? ` sur ${toutes.length} chargées` : ''}`);
    if (!operations.length) {
      remplir(zone, ...avisSources, etatVide(toutes.length ? 'Rien à afficher avec ces filtres. Décoche un filtre.' : 'Le journal est vide : rien n’a encore été écrit.'));
    } else {
      const entete = h('tr', {}, ['Quand', 'Qui', 'Canal', 'Ce qui s’est passé', 'État'].map((t) => h('th', { scope: 'col' }, h('span', { class: 'tri' }, t))));
      const corps = operations.map((o) => h('tr', { class: 'ligne-liste', tabindex: '0', dataset: { operation: o.operationId },
        onclick: () => ouvrirOperation(o),
        onkeydown: (e) => { if (e.key === 'Enter') ouvrirOperation(o); } },
      h('td', { dataset: { libelle: 'Quand' } }, L.formatDateHeure(o.date)),
      h('td', { dataset: { libelle: 'Qui' } }, o.acteur),
      h('td', { dataset: { libelle: 'Canal' } }, o.canal),
      h('td', { dataset: { libelle: 'Ce qui s’est passé' } }, h('div', {}, resumeOperation(o)), h('div', { class: 'journal-outil' }, o.outil)),
      h('td', { dataset: { libelle: 'État' } }, pastilleStatut(o.statut))));
      remplir(zone, ...avisSources, h('table', { class: 'tableau tableau-journal' }, h('thead', {}, entete), h('tbody', {}, corps)));
    }
    remplir(pied, fini ? h('p', { class: 'aide' }, `Tout le journal est chargé (${lecteur.total()} lignes).`)
      : h('button', { type: 'button', class: 'bouton bouton-secondaire', 'data-action': 'journal-plus', disabled: enCours, onclick: () => charger(false) }, 'Charger les lignes plus anciennes'));
  }

  // Décision prise seul : le champ « Depuis le » suit le bouton « Filtres » dans la ligne ; « Lecture seule » reste dans le créneau `retour` (au-dessus du titre).
  const barre = barreListe({
    recherche: { placeholder: 'Rechercher (qui, outil, identifiant…)', libelleAria: 'Rechercher dans le journal', valeur: criteres.texte,
      surSaisie: (v) => { criteres = { ...criteres, texte: v }; rendre(); } },
    elements: { filtres: [bouton.element, choixDate] },
  }).element;
  const entete = enteteListe({ titre: 'Journal des modifications', compteur, retour: h('p', { class: 'etiquette' }, 'Lecture seule'), actions: [boutonActualiser] });
  conteneur.append(h('div', { class: 'page page-liste page-journal' }, entete,
    h('p', { class: 'aide' }, textesClient()
      ? 'Chaque création, modification ou suppression faite dans l’appli ou par ChatGPT laisse une ligne ici, avec une copie du document avant et après (gardée sans limite de durée).'
      : 'Chaque création, modification ou suppression faite dans l’appli ou par Claude Code laisse une ligne ici, avec une copie du document avant et après (gardée sans limite de durée). Pour défaire une opération, demande-le à Claude Code (restaurer_depuis_audit).'),
    ...autres.filter((s) => typeof s.aide === 'function').map((s) => h('p', { class: 'aide', dataset: { role: 'aide-source-journal' } }, s.aide(textesClient()))),
    barre, zone, pied));
  rendre();
  charger(false);
  return () => { vivant = false; };
}
