// Code partagé des modules Achats. Réglages > Achats > « Lecture des factures » (07/12/2026) : quelle lecture lit les factures de l'espace, et un bouton pour basculer (action de la porte
// `regler_lecture_factures_moteur`, écran seulement). Montré au seul compte titulaire (comptes_jerome_seul) : ce fichier ne fait que MONTRER, le serveur est la barrière.
// L'état affiché est la lecture EFFECTIVE, lue par la question de « + Facture » (taille 1, empreinte nulle : aucun fichier ne correspond, rien n'est écrit) :
// notre code seulement si l'interrupteur le dit ET que la clé de l'espace est lisible. Base Supabase ou porte sans ce geste : pas de section.
import { h, icone, toast, confirmer, valeurManquante } from '../../os/ui.js';
import { estCompteTitulaire } from '../../os/comptes-maison.js';
import { VUE_REGLAGES_ACHATS, vueAbsente } from './periode-base.js';

export const ID_SECTION_LECTURE = 'reglages-lecture-factures';
export const TITRE_LECTURE = 'Lecture des factures';
export const LIBELLES_LECTURE = Object.freeze({ n8n: 'Ancienne lecture', notre_code: 'Notre lecture' });
export const RAISON_ILLISIBLE = 'L’état n’a pas pu être lu. Recharge la page dans un instant.';
export const TEXTE_PAS_PRETE = 'Réglage enregistré, mais notre lecture n’est pas disponible pour cet espace : l’ancienne lecture reste utilisée.';
const QUESTION = Object.freeze({ taille: 1, empreinte: '0'.repeat(64) });

/** L'interrupteur est arrivé après la période des prix : une base sans la vue de la période (trop ancienne) ne peut pas l'avoir, on n'interroge donc pas la porte. */
async function baseTropAncienne() {
  const a = await import('../../os/acces-base.js');
  await a.connexionPrete();
  try { await a.clientBase().lire(VUE_REGLAGES_ACHATS, { colonnes: ['periode_mois'], tri: ['periode_mois'], pagesMax: 1 }); } catch (e) { return vueAbsente(e); }
  return false;
}

async function actions() {
  const a = await import('../../os/acces-base.js');
  await a.connexionPrete();
  return a.actionsBase();
}

/** Ajoute la section à `page` pour le compte titulaire. Rend la section, ou null. */
export function reglagesLectureFactures(page, { compte } = {}) {
  if (!estCompteTitulaire(compte?.email)) return null;
  const etat = h('p', { dataset: { role: 'lecture-etat' } }, 'Lecture de l’état…');
  const note = h('p', { class: 'aide', dataset: { role: 'lecture-note' }, hidden: true });
  const bouton = h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'basculer-lecture' }, hidden: true });
  const sec = h('section', { class: 'carte-section', id: ID_SECTION_LECTURE },
    h('h2', {}, icone('file-text', { taille: 18 }), TITRE_LECTURE), etat, note, h('div', {}, bouton));
  page.append(sec);
  let cible = null; // le réglage que le bouton posera

  async function lire() {
    try {
      if (await baseTropAncienne()) { sec.remove(); return null; }
      const r = await (await actions()).deposerFacture({ ...QUESTION });
      if (r === null) { sec.remove(); return null; }
      if (!Object.hasOwn(LIBELLES_LECTURE, r.moteur)) throw new Error('réponse sans moteur');
      etat.replaceChildren(LIBELLES_LECTURE[r.moteur]);
      return r.moteur;
    } catch (e) {
      console.warn('Achats : lecture des factures, état illisible', e?.code ?? e?.message);
      etat.replaceChildren(valeurManquante(RAISON_ILLISIBLE, TITRE_LECTURE));
      return null;
    }
  }
  const proposer = (moteur) => {
    cible = moteur;
    bouton.hidden = !moteur;
    bouton.textContent = moteur === 'notre_code' ? 'Passer à notre lecture' : 'Revenir à l’ancienne lecture';
  };
  const autre = (m) => (m === 'n8n' ? 'notre_code' : m === 'notre_code' ? 'n8n' : null);

  bouton.addEventListener('click', async () => {
    const voulu = cible;
    const ok = await confirmer(TITRE_LECTURE, voulu === 'notre_code' ? 'Les prochaines factures seront lues par notre lecture. Continuer ?' : 'Les prochaines factures seront lues par l’ancienne lecture. Continuer ?', { libelleOk: 'Basculer' });
    if (!ok) return;
    bouton.disabled = true;
    note.hidden = true;
    try {
      await (await actions()).appelerActionMetier('regler_lecture_factures_moteur', { moteur: voulu });
      const lu = await lire();
      if (voulu === 'notre_code' && lu === 'n8n') {
        note.textContent = TEXTE_PAS_PRETE;
        note.hidden = false;
        proposer('n8n'); // l'interrupteur est posé : on laisse de quoi l'annuler
      } else {
        proposer(autre(lu));
        if (lu) toast(`Réglage enregistré : ${LIBELLES_LECTURE[lu]}.`);
      }
    } catch (e) {
      toast(e?.message || 'Le réglage n’a pas pu être enregistré. Réessaie dans un instant.', { type: 'erreur' });
    } finally {
      bouton.disabled = false;
    }
  });

  lire().then((m) => proposer(autre(m)));
  return sec;
}
