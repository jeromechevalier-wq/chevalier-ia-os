// Le dessin du Kanban des négociations : quatre colonnes toujours, UNE carte par fournisseur (N4, 11/12/2026), dans la colonne de son étape la plus avancée encore ouverte. Aucun glisser-déposer ; clic ou Entrée = le fournisseur.
import { h, iconeInfo, valeurManquante } from '../../os/ui.js';
import { STATUTS_FOURNISSEUR, LIBELLES_STATUT } from '../achatscommun/statuts-fournisseurs.js';
import { BULLE_SANS_NOUVELLES_ILLISIBLE } from '../achatscommun/negociations.js';
import { TEXTES_SUIVI } from '../achatscommun/negociation-fournisseur-suivi.js';
import { libelleAvecSurvol } from '../achatscommun/noms-courts.js';
import { ANNEE_COUT_DEFAUT, infoCoutFournisseur, libelleCout } from '../achatscommun/cout-hausses-liste.js';
import { celluleCout } from '../achatscommun/cout-hausses-liste-vue.js';
import { etiquetteTest } from '../achatscommun/essai.js';
import { carteKanban, texteArticles, TEXTE_COLONNE_VIDE, TEXTE_COLONNE_CACHEE } from './kanban.js';
import { BULLES_FERMETURE } from './logique.js';

const jourMois = (v) => new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', timeZone: 'Europe/Paris' }).format(new Date(v));

/** « Coût de la hausse depuis le 01/01/.. : 220 € · +10 % » (décision 9) : la case de la liste, avec son nom devant ; « … » pendant la lecture, « – ⓘ » avec la raison sans montant. */
const ligneCout = (cout) => h('span', { class: 'carte-sous', dataset: { role: 'montant' } }, `${libelleCout(ANNEE_COUT_DEFAUT)} : `, celluleCout(cout, ANNEE_COUT_DEFAUT),
  cout.etat === 'montant' && !cout.raison ? [' ', iconeInfo(infoCoutFournisseur(ANNEE_COUT_DEFAUT), libelleCout(ANNEE_COUT_DEFAUT))] : null); // une seule bulle : ce qu'est le montant, ou ce qui lui manque

const TEXTES_PASTILLE = Object.freeze({ a_decider: (n) => `${n} à décider`, a_negocier: (n) => `${n} à négocier`, en_negociation: (n) => `${n} en négociation` });

function carte({ f, ligne, cout, details, enLecture, essai, surOuverture }) {
  const c = carteKanban(ligne, details);
  const statut = c.statut;
  const nom = f.nomCourt || (f.nom ?? '—');
  const ouvrir = (e) => {
    if (e.target.closest('button, a, [data-role="donnee-manquante"], .info-aide')) return;
    if (e.type === 'keydown') { if (e.key !== 'Enter') return; e.preventDefault(); }
    surOuverture(f, statut);
  };
  return h('article', {
    class: 'carte-affaire carte-negociation', tabIndex: 0, dataset: { action: 'ouvrir-fiche', fournisseur: f.fournisseurId },
    'aria-label': `Ouvrir la fiche de ${f.nom ?? 'ce fournisseur'}`, onclick: ouvrir, onkeydown: ouvrir,
  },
  h('div', { class: 'carte-ligne' }, h('strong', { class: 'carte-titre carte-nom', title: libelleAvecSurvol(f.nomCourt, f.nom ?? '').titre || f.nom || null }, nom), essai ? etiquetteTest() : null),
  h('span', { class: 'carte-nombre', dataset: { role: 'nombre' } }, texteArticles(c.nombre)),
  statut === 'termine' ? null : ligneCout(cout), // dessin validé (étape 2) : une carte « Terminé » dit seulement « fermé le jj/mm » ; le montant reste dans la liste
  statut === 'en_negociation' && !enLecture ? h('span', { class: 'carte-sous', dataset: { role: 'contact' } }, 'contacté le ', c.contacteLe ? jourMois(c.contacteLe) : valeurManquante(c.contactIllisible ? BULLE_SANS_NOUVELLES_ILLISIBLE : TEXTES_SUIVI.dateContact, 'Date du contact')) : null,
  statut === 'termine' ? h('span', { class: 'carte-sous', dataset: { role: 'ferme' } }, 'fermé le ', c.fermeLe ? jourMois(c.fermeLe) : valeurManquante(BULLES_FERMETURE.inconnue, 'Date de fermeture')) : null,
  c.autres.length ? h('span', { class: 'carte-pastilles', dataset: { role: 'autres-statuts' } }, c.autres.map((a) => h('span', { class: 'carte-pastille', dataset: { statut: a.statut } }, TEXTES_PASTILLE[a.statut](a.nombre)))) : null,
  c.relancer === true ? h('span', { class: 'carte-relancer', dataset: { role: 'relancer' } }, `⚠ à relancer (${c.jours} j)`)
    : c.relancer === null ? h('span', { class: 'carte-sous', dataset: { role: 'relancer-illisible' } }, 'Sans nouvelles depuis : ', valeurManquante(BULLE_SANS_NOUVELLES_ILLISIBLE, 'À relancer')) : null);
}

/**
 * `fournisseurs` : ceux affichés, DANS L'ORDRE du tri ; `ligne(f)` : sa ligne de statuts ; `coches` : les statuts cochés ; `coutDe(f)` : la case « Coût de la hausse » du fournisseur ;
 * `details` (dates de contact) : undefined (en lecture), null (échec) ou le résultat lu.
 */
export function dessinerKanban({ fournisseurs, ligne, coches, coutDe, details, essai, surOuverture }) {
  return h('div', { class: 'kanban kanban-negociations' }, STATUTS_FOURNISSEUR.map((statut) => {
    const cachee = coches.length > 0 && !coches.includes(statut);
    let dedans = cachee ? [] : fournisseurs.filter((f) => ligne(f)?.colonne === statut);
    // « Terminé » : la fermeture la plus récente d'abord (le tri est stable : à date égale, l'ordre de la liste).
    if (statut === 'termine') dedans = dedans.map((f, i) => ({ f, i, d: ligne(f).fermeLe ?? '' })).sort((a, b) => b.d.localeCompare(a.d) || a.i - b.i).map((x) => x.f);
    return h('section', { class: 'colonne', dataset: { colonne: statut }, 'aria-label': LIBELLES_STATUT[statut] },
      h('header', { class: 'colonne-tete' }, h('h2', {}, LIBELLES_STATUT[statut], cachee ? null : ` · ${dedans.length}`)),
      h('div', { class: 'colonne-corps' }, cachee ? h('p', { class: 'colonne-vide', dataset: { role: 'cachee-par-statut' } }, TEXTE_COLONNE_CACHEE)
        : dedans.length === 0 ? h('p', { class: 'colonne-vide' }, TEXTE_COLONNE_VIDE)
          : dedans.map((f) => carte({ f, ligne: ligne(f), cout: coutDe(f), details: details ?? null, enLecture: details === undefined, essai: essai(f), surOuverture }))));
  }));
}
