// C3-2a (15/12/2026) : le bloc « Notes » d'un article interne (spec du 15/12 : « chaque note avec date et auteur ; visibles dans le rapprochement (bloc « Ranger dans ») et sur la fiche »).
// UN SEUL composant, monté par la fiche de l'article interne (sous le tableau de comparaison) et par « Ranger dans » d'un article interne EXISTANT (fenêtre « Groupe » et sous-onglet
// « Rapprochement »). Il lit lui-même les notes (donnees.js, lireNotesArticle) et AJOUTE une note par le crayon ✎ (actions.js, ajouterNoteArticle : une note n'est jamais réécrite).
// Cas : chargement ; aucune note (« – ⓘ ») ; lecture en panne (« – ⓘ », crayon actif) ; base sans 097 ou Supabase (« – ⓘ », crayon grisé, même raison). Aucun prénom écrit en dur :
// l'auteur vient de la base (« par toi » ou le prénom tiré de l'adresse, qui-quand.js).
import { h, icone, remplir, valeurManquante } from '../../os/ui.js';
import { crayonGrise, gererTouches } from '../achatscommun/crayon.js';
import { lireMoi, lireNotesArticle } from './donnees.js';
import { ajouterNoteArticle } from './actions.js';
import {
  BULLE_AUCUNE_NOTE, BULLE_NOTES_NON_LUES, NOTE_MAX, RAISON_PAS_DISPONIBLE, TITRE_NOTES, compteurNote, controleNote, echecDefinitif, messageEcriture, notesAffichees, rognerNote, suiteNote,
} from './fiche-crayons-logique.js';

/**
 * Le bloc. `refId` : l'article interne ; `surEtat(etat)` : prévenu de l'état de la lecture ('ok' | 'definitif' | 'passager') : la fiche grise aussi le crayon de l'unité sur une base
 * sans 097 ; `surEdition(ouvert)` : prévenu quand la zone de texte s'ouvre ou se ferme (la fiche ne se redessine pas sous une saisie). `lire`, `ajouter`, `moi` se remplacent dans les tests.
 * Rend { element, relire(), enEdition(), arreter() }.
 */
export function blocNotesArticle({ refId, surEtat = null, surEdition = null, lire = lireNotesArticle, ajouter = ajouterNoteArticle, moi = lireMoi, role = 'notes-article' }) {
  const id = String(refId);
  let vivant = true;
  let etat = 'chargement'; // chargement | ok | definitif | passager
  let notes = [];
  let adresse = '';
  let edition = false;
  let numero = 0;
  const titre = h('span', { class: 'etiquette fa-notes-titre' }, TITRE_NOTES);
  const crayonZone = h('span', { class: 'fa-notes-crayon' });
  const corps = h('div', { class: 'fa-notes-corps', dataset: { role: 'notes-corps' } });
  const element = h('section', { class: 'fa-notes', 'aria-label': TITRE_NOTES, dataset: { role, etat } }, h('div', { class: 'fa-notes-tete' }, titre, crayonZone), corps);

  const annoncer = () => { try { surEtat?.(etat); } catch { /* l'écran se corrigera à la prochaine lecture */ } };
  const changerEdition = (v) => { edition = v; try { surEdition?.(v); } catch { /* idem */ } };

  function crayon() {
    if (etat === 'definitif') return crayonGrise(RAISON_PAS_DISPONIBLE, 'Notes', { action: 'ajouter-note' });
    return h('button', { type: 'button', class: 'af-crayon', 'aria-label': 'Ajouter une note', title: 'Ajouter une note', disabled: etat === 'chargement' || edition, dataset: { action: 'ajouter-note' }, onclick: ouvrir }, icone('pencil', { taille: 14 }));
  }

  function liste() {
    if (etat === 'chargement') return h('p', { class: 'aide', role: 'status', dataset: { role: 'notes-chargement' } }, 'Chargement des notes…');
    if (etat === 'definitif') return h('p', { class: 'fa-notes-vide', dataset: { role: 'notes-indisponibles' } }, valeurManquante(RAISON_PAS_DISPONIBLE, 'Notes'));
    if (etat === 'passager') return h('p', { class: 'fa-notes-vide', dataset: { role: 'notes-non-lues' } }, valeurManquante(BULLE_NOTES_NON_LUES, 'Notes'));
    const affichees = notesAffichees(notes, adresse);
    if (!affichees.length) return h('p', { class: 'fa-notes-vide', dataset: { role: 'notes-vides' } }, valeurManquante(BULLE_AUCUNE_NOTE, 'Notes'));
    return h('ul', { class: 'fa-notes-liste', dataset: { role: 'notes-liste' } }, affichees.map((n) => h('li', { class: 'fa-note', dataset: { note: n.id } },
      h('span', { class: 'fa-note-texte' }, n.texte), h('span', { class: 'aide fa-note-suite', dataset: { role: 'note-suite' } }, ` · ${suiteNote(n)}`))));
  }

  function dessiner() {
    if (!vivant) return;
    element.dataset.etat = etat;
    remplir(crayonZone, crayon());
    if (!edition) remplir(corps, liste());
  }

  async function relire() {
    const n = ++numero;
    const [r, m] = await Promise.all([lire(id), adresse ? Promise.resolve(adresse) : moi()]);
    if (!vivant || n !== numero) return;
    adresse = m || adresse;
    etat = r?.etat === 'ok' ? 'ok' : r?.etat === 'definitif' ? 'definitif' : 'passager';
    notes = r?.notes ?? [];
    annoncer();
    dessiner();
  }

  /** ✎ : la zone de texte pour AJOUTER une note (Ctrl/Cmd + Entrée enregistre, Échap annule) ; la liste reste dessous. */
  function ouvrir() {
    if (edition || etat === 'definitif' || etat === 'chargement') return;
    changerEdition(true);
    const zone = h('textarea', { class: 'champ fa-note-saisie', rows: 3, maxLength: NOTE_MAX * 2, 'aria-label': 'Nouvelle note', placeholder: 'Ce qui a été fait sur ce regroupement (une hypothèse, une dimension à confirmer)', dataset: { champ: 'note' } });
    const compteur = h('span', { class: 'aide fa-note-compteur', 'aria-live': 'polite', dataset: { role: 'compteur-note' } }, compteurNote(''));
    const erreur = h('p', { class: 'erreur', role: 'alert', hidden: true, dataset: { erreur: 'note' } });
    const annuler = () => { if (occupe) return; changerEdition(false); dessiner(); };
    let occupe = false;
    const enregistrer = async () => {
      if (occupe) return;
      const probleme = controleNote(zone.value);
      if (probleme) { erreur.textContent = probleme; erreur.hidden = false; zone.focus(); return; }
      occupe = true; zone.disabled = true; erreur.hidden = true; boutonOk.disabled = true; boutonNon.disabled = true;
      try {
        await ajouter(id, rognerNote(zone.value));
        if (!vivant) return;
        changerEdition(false);
        etat = 'chargement'; dessiner();
        await relire();
      } catch (e) {
        if (!vivant) return;
        occupe = false; zone.disabled = false; boutonOk.disabled = false; boutonNon.disabled = false;
        if (echecDefinitif(e)) { changerEdition(false); etat = 'definitif'; annoncer(); dessiner(); return; }
        erreur.textContent = messageEcriture(e); erreur.hidden = false;
      }
    };
    zone.addEventListener('input', () => { compteur.textContent = compteurNote(zone.value); });
    zone.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); annuler(); return; }
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) gererTouches(e, { enregistrer, annuler });
    });
    const boutonNon = h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'annuler-note' }, onclick: annuler }, 'Annuler');
    const boutonOk = h('button', { type: 'button', class: 'bouton bouton-principal bouton-petit', dataset: { action: 'enregistrer-note' }, onclick: () => { void enregistrer(); } }, 'Ajouter la note');
    remplir(crayonZone, crayon());
    remplir(corps, h('div', { class: 'fa-note-edition', dataset: { role: 'note-edition' } }, zone,
      h('div', { class: 'fa-note-pied' }, compteur, h('span', { class: 'aide' }, 'Ctrl + Entrée pour ajouter, Échap pour annuler.'), h('span', { class: 'groupe-boutons' }, boutonNon, boutonOk)),
      erreur, liste()));
    zone.focus();
  }

  dessiner();
  void relire();
  return {
    element,
    relire: () => relire(),
    enEdition: () => edition,
    arreter: () => { vivant = false; },
  };
}
