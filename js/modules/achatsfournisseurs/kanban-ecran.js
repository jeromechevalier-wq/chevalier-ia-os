// Le dessin du Kanban des négociations : quatre colonnes toujours, une carte par fournisseur et par colonne concernée. Aucun glisser-déposer ; clic ou Entrée = le fournisseur.
import { h, iconeInfo, valeurManquante } from '../../os/ui.js';
import { STATUTS_FOURNISSEUR, LIBELLES_STATUT } from '../achatscommun/statuts-fournisseurs.js';
import { BULLE_SANS_NOUVELLES_ILLISIBLE } from '../achatscommun/negociations.js';
import { TEXTES_SUIVI } from '../achatscommun/negociation-fournisseur-suivi.js';
import { libelleAvecSurvol } from '../achatscommun/noms-courts.js';
import { formater } from '../achatscommun/formats-prix.js';
import { etiquetteTest } from '../achatscommun/essai.js';
import { carteKanban, texteArticles, BULLE_MONTANT, TEXTE_COLONNE_VIDE, TEXTE_COLONNE_CACHEE } from './kanban.js';

const jourMois = (v) => new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', timeZone: 'Europe/Paris' }).format(new Date(v));

/** La ligne « ≈ 100 € par an » : « … » pendant la lecture, « – ⓘ » avec la raison si aucun article n'est calculable. */
function ligneMontant(c, enLecture) {
  if (enLecture) return h('span', { class: 'carte-sous', role: 'status', dataset: { role: 'montant' } }, '…');
  if (c.total === null) return h('span', { class: 'carte-sous', dataset: { role: 'montant' } }, valeurManquante(`${c.raisons.join(' ; ')}.`, '€ par an'));
  const total = Math.round(c.total);
  const bulle = c.sansCalcul ? `${BULLE_MONTANT} ${texteArticles(c.sansCalcul)} sans calcul : ${c.raisons.join(' ; ')}.` : BULLE_MONTANT;
  return h('span', { class: 'carte-sous', dataset: { role: 'montant' } }, `${total ? '≈ ' : ''}${formater(total, 'euros0')} par an${c.sansCalcul ? ` · ${c.sansCalcul} sans calcul` : ''}`, iconeInfo(bulle, '€ par an'));
}

function carte({ f, statut, articles, details, enLecture, essai, surOuverture }) {
  const c = carteKanban(statut, articles, details);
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
  ligneMontant(c, enLecture),
  statut === 'en_negociation' && !enLecture ? h('span', { class: 'carte-sous', dataset: { role: 'contact' } }, 'contacté le ', c.contacteLe ? jourMois(c.contacteLe) : valeurManquante(c.contactIllisible ? BULLE_SANS_NOUVELLES_ILLISIBLE : TEXTES_SUIVI.dateContact, 'Date du contact')) : null,
  c.relancer === true ? h('span', { class: 'carte-relancer', dataset: { role: 'relancer' } }, '⚠ à relancer')
    : c.relancer === null ? h('span', { class: 'carte-sous', dataset: { role: 'relancer-illisible' } }, valeurManquante(BULLE_SANS_NOUVELLES_ILLISIBLE, 'À relancer')) : null);
}

/**
 * `fournisseurs` : ceux affichés, DANS L'ORDRE du tri ; `ligne(f)` : sa ligne de statuts ; `coches` : les statuts cochés ; `details` : undefined (en lecture), null (échec) ou le résultat lu.
 */
export function dessinerKanban({ fournisseurs, ligne, coches, details, essai, surOuverture }) {
  return h('div', { class: 'kanban kanban-negociations' }, STATUTS_FOURNISSEUR.map((statut) => {
    const cachee = coches.length > 0 && !coches.includes(statut);
    const dedans = cachee ? [] : fournisseurs.filter((f) => ligne(f)?.statuts[statut].length);
    return h('section', { class: 'colonne', dataset: { colonne: statut }, 'aria-label': LIBELLES_STATUT[statut] },
      h('header', { class: 'colonne-tete' }, h('h2', {}, LIBELLES_STATUT[statut], cachee ? null : ` · ${dedans.length}`)),
      h('div', { class: 'colonne-corps' }, cachee ? h('p', { class: 'colonne-vide', dataset: { role: 'cachee-par-statut' } }, TEXTE_COLONNE_CACHEE)
        : dedans.length === 0 ? h('p', { class: 'colonne-vide' }, TEXTE_COLONNE_VIDE)
          : dedans.map((f) => carte({ f, statut, articles: ligne(f).statuts[statut], details: details ?? null, enLecture: details === undefined, essai: essai(f), surOuverture }))));
  }));
}
