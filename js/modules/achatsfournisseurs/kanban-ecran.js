// Le dessin du Kanban des négociations : quatre colonnes toujours, UNE carte par fournisseur (N4, 11/12/2026), dans la colonne de son étape la plus avancée encore ouverte. Aucun glisser-déposer ; clic ou Entrée = le fournisseur.
import { h, iconeInfo, valeurManquante } from '../../os/ui.js';
import { STATUTS_FOURNISSEUR, LIBELLES_STATUT } from '../achatscommun/statuts-fournisseurs.js';
import { BULLE_SANS_NOUVELLES_ILLISIBLE } from '../achatscommun/negociations.js';
import { TEXTES_SUIVI } from '../achatscommun/negociation-fournisseur-suivi.js';
import { libelleAvecSurvol } from '../achatscommun/noms-courts.js';
import { texteHausse, raisonHausse, bulleHausse } from '../achatscommun/hausse-an.js';
import { etiquetteTest } from '../achatscommun/essai.js';
import { carteKanban, texteArticles, TEXTE_COLONNE_VIDE, TEXTE_COLONNE_CACHEE } from './kanban.js';
import { BULLES_FERMETURE } from './logique.js';

const jourMois = (v) => new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', timeZone: 'Europe/Paris' }).format(new Date(v));

const LIBELLE_PAR_AN = 'Par an';

/** La ligne « ≈ 100 € par an » (dessin validé) : « … » pendant la lecture, « Par an : – ⓘ » avec la raison si aucun article n'est calculable. */
function ligneMontant(c, enLecture) {
  if (enLecture) return h('span', { class: 'carte-sous', role: 'status', dataset: { role: 'montant' } }, `${LIBELLE_PAR_AN} : …`);
  if (c.total === null) return h('span', { class: 'carte-sous', dataset: { role: 'montant' } }, `${LIBELLE_PAR_AN} : `, valeurManquante(raisonHausse(c), LIBELLE_PAR_AN));
  return h('span', { class: 'carte-sous', dataset: { role: 'montant' } }, `${texteHausse(c.total)} par an${c.sansCalcul ? ` · ${c.sansCalcul} sans calcul` : ''}`, iconeInfo(bulleHausse(c), 'Hausse sur un an', { garderLignes: true }));
}

const TEXTES_PASTILLE = Object.freeze({ a_decider: (n) => `${n} à décider`, a_negocier: (n) => `${n} à négocier`, en_negociation: (n) => `${n} en négociation` });

function carte({ f, ligne, details, enLecture, essai, surOuverture }) {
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
  statut === 'termine' ? null : ligneMontant(c, enLecture), // dessin validé (étape 2) : une carte « Terminé » dit seulement « fermé le jj/mm » ; le montant reste dans la liste
  statut === 'en_negociation' && !enLecture ? h('span', { class: 'carte-sous', dataset: { role: 'contact' } }, 'contacté le ', c.contacteLe ? jourMois(c.contacteLe) : valeurManquante(c.contactIllisible ? BULLE_SANS_NOUVELLES_ILLISIBLE : TEXTES_SUIVI.dateContact, 'Date du contact')) : null,
  statut === 'termine' ? h('span', { class: 'carte-sous', dataset: { role: 'ferme' } }, 'fermé le ', c.fermeLe ? jourMois(c.fermeLe) : valeurManquante(BULLES_FERMETURE.inconnue, 'Date de fermeture')) : null,
  c.autres.length ? h('span', { class: 'carte-pastilles', dataset: { role: 'autres-statuts' } }, c.autres.map((a) => h('span', { class: 'carte-pastille', dataset: { statut: a.statut } }, TEXTES_PASTILLE[a.statut](a.nombre)))) : null,
  c.relancer === true ? h('span', { class: 'carte-relancer', dataset: { role: 'relancer' } }, `⚠ à relancer (${c.jours} j)`)
    : c.relancer === null ? h('span', { class: 'carte-sous', dataset: { role: 'relancer-illisible' } }, 'Sans nouvelles depuis : ', valeurManquante(BULLE_SANS_NOUVELLES_ILLISIBLE, 'À relancer')) : null);
}

/**
 * `fournisseurs` : ceux affichés, DANS L'ORDRE du tri ; `ligne(f)` : sa ligne de statuts ; `coches` : les statuts cochés ; `details` : undefined (en lecture), null (échec) ou le résultat lu.
 */
export function dessinerKanban({ fournisseurs, ligne, coches, details, essai, surOuverture }) {
  return h('div', { class: 'kanban kanban-negociations' }, STATUTS_FOURNISSEUR.map((statut) => {
    const cachee = coches.length > 0 && !coches.includes(statut);
    let dedans = cachee ? [] : fournisseurs.filter((f) => ligne(f)?.colonne === statut);
    // « Terminé » : la fermeture la plus récente d'abord (le tri est stable : à date égale, l'ordre de la liste).
    if (statut === 'termine') dedans = dedans.map((f, i) => ({ f, i, d: ligne(f).fermeLe ?? '' })).sort((a, b) => b.d.localeCompare(a.d) || a.i - b.i).map((x) => x.f);
    return h('section', { class: 'colonne', dataset: { colonne: statut }, 'aria-label': LIBELLES_STATUT[statut] },
      h('header', { class: 'colonne-tete' }, h('h2', {}, LIBELLES_STATUT[statut], cachee ? null : ` · ${dedans.length}`)),
      h('div', { class: 'colonne-corps' }, cachee ? h('p', { class: 'colonne-vide', dataset: { role: 'cachee-par-statut' } }, TEXTE_COLONNE_CACHEE)
        : dedans.length === 0 ? h('p', { class: 'colonne-vide' }, TEXTE_COLONNE_VIDE)
          : dedans.map((f) => carte({ f, ligne: ligne(f), details: details ?? null, enLecture: details === undefined, essai: essai(f), surOuverture }))));
  }));
}
