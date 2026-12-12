// Code partagé des modules Achats (plan C8, migration 044, dessin validé par Jérôme le 30/11/2026, point 7) : Réglages > Articles > « Période de comparaison des prix ».
// Une liste « 24 mois / 12 mois » et la phrase « Changer la période recalcule le poids des articles et les hausses à décider. ». Lecture : v_reglages_achats ; écriture : action de la
// porte `regler_periode_achats` (navigateur seulement ; n8n et les assistants sont refusés par la porte, la base refait le contrôle). Sans la vue (base en 043, Supabase) :
// la liste est grisée avec sa raison (« Pas encore possible avec cette base. », ou « Lecture impossible, réessaie… » pour une panne passagère). Une erreur : un message, la liste revient à la valeur d'avant.
import { h, icone, toast } from '../../os/ui.js';
import { PERIODES_ACHATS } from './periode.js';
import { feuilleCommune } from './feuille-commune.js';
import { lirePeriodeAchats, recompterHaussesATraiter, reglerPeriodeAchats } from './periode-base.js';
import { ID_CARTE as ID_CARTE_SAUVEGARDE } from './sauvegarde.js';

export const ID_SECTION_PERIODE = 'reglages-periode-achatsarticles';
export const TITRE_PERIODE = 'Période de comparaison des prix';
export const TEXTE_RECALCUL = 'Changer la période recalcule le poids des articles et les hausses à décider.';
export const TEXTE_PERIODE_INDISPONIBLE = 'Pas encore possible avec cette base.';
export const TEXTE_PERIODE_ILLISIBLE = 'Lecture impossible, réessaie dans un instant.';
export const TEXTE_PERIODE_ERREUR = 'La période n’a pas pu être enregistrée. Réessaie dans un instant.';
const libelle = (m) => `${m} mois`;

/** Ajoute la section à `page`. `lire` et `regler` se remplacent dans les tests. Rend la section. */
export function reglagesPeriodeAchats(page, { lire = lirePeriodeAchats, regler = reglerPeriodeAchats, recompter = recompterHaussesATraiter } = {}) {
  feuilleCommune();
  const choix = h('select', { class: 'champ', 'aria-label': TITRE_PERIODE, disabled: true, dataset: { role: 'periode-achats' } },
    [...PERIODES_ACHATS].sort((a, b) => b - a).map((m) => h('option', { value: String(m) }, libelle(m))));
  const raison = h('p', { class: 'aide', dataset: { role: 'periode-raison' }, hidden: true });
  const sec = h('section', { class: 'carte-section', id: ID_SECTION_PERIODE, dataset: { role: 'reglage-periode' } },
    h('h2', {}, icone('calendar', { taille: 18 }), TITRE_PERIODE),
    h('div', { class: 'reglage-periode-ligne' }, choix), // le titre de la section suffit (le dessin écrit « Période de comparaison des prix : » une seule fois) ; la liste garde son aria-label
    h('p', { class: 'aide', dataset: { role: 'periode-aide' } }, TEXTE_RECALCUL),
    raison);
  // La carte « Sauvegarde complète des achats » reste la première de Réglages > Achats (spec de Jérôme) : la période vient juste après.
  const sauvegarde = [...page.children].find((el) => el.id === ID_CARTE_SAUVEGARDE);
  if (sauvegarde) sauvegarde.after(sec); else page.append(sec);
  let actuelle = null;
  (async () => {
    const r = await lire();
    actuelle = r.mois;
    choix.value = String(r.mois);
    choix.disabled = !r.lue;
    raison.hidden = r.lue;
    // Relecture Fable (mineur 5) : une panne passagère n'est pas une base sans la vue.
    raison.textContent = r.lue ? '' : r.panne ? TEXTE_PERIODE_ILLISIBLE : TEXTE_PERIODE_INDISPONIBLE;
  })();
  choix.addEventListener('change', async () => {
    const voulue = Number(choix.value);
    if (voulue === actuelle) return;
    choix.disabled = true;
    try {
      await regler(voulue);
      actuelle = voulue;
      toast(`Période enregistrée : ${libelle(voulue)}.`);
      recompter(); // relecture Fable (mineur 4) : le nombre « Hausses de prix » du menu suit la nouvelle période
    } catch (e) {
      console.warn('Achats : période non enregistrée', e?.code ?? e?.message);
      choix.value = String(actuelle);
      toast(e?.message || TEXTE_PERIODE_ERREUR, { type: 'erreur' });
    } finally {
      choix.disabled = false;
    }
  });
  return sec;
}
