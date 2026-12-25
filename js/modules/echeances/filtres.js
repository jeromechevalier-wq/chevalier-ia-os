// Module Échéances : la fenêtre « Filtres » (un groupe par colonne, puis « Tests »).
import { h, dialogue } from '../../os/ui.js';
import { groupeContient, groupeIntervalle, groupeOuiNon, amenerGroupe } from '../../os/filtres-colonnes.js';
import { FILTRES_VIDES, A_FAIRE } from './logique.js';

const cases = (cle, libelle, options, choisis, surChange) => h('fieldset', { class: 'bloc-champ groupe-cases', dataset: { groupe: cle, type: 'valeurs' } }, h('legend', { class: 'etiquette' }, libelle),
  h('div', { class: 'cases' }, options.length ? options.map(([v, t]) => h('label', { class: 'case' }, h('input', { type: 'checkbox', checked: choisis().includes(v), dataset: { cle, valeur: v },
    onchange: (e) => surChange(e.target.checked ? [...choisis(), v] : choisis().filter((x) => x !== v)) }), t)) : h('span', { class: 'aide' }, 'Aucune pour l’instant.')));

export async function fenetreFiltres(filtres, { familles = [], groupe = null } = {}) {
  let b = { ...FILTRES_VIDES, ...filtres, famille: [...(filtres.famille ?? [])], aFaire: [...(filtres.aFaire ?? [])] };
  const poser = (c) => { b = { ...b, ...c }; };
  const corps = h('div', { class: 'pile filtres-corps' },
    groupeContient({ cle: 'echeance', libelle: 'Échéance', valeur: b.echeance, surChange: (v) => poser({ echeance: v }) }),
    cases('famille', 'Famille', familles.map((f) => [f, f]), () => b.famille, (v) => poser({ famille: v })),
    groupeContient({ cle: 'concerne', libelle: 'Concerne', valeur: b.concerne, surChange: (v) => poser({ concerne: v }) }),
    groupeIntervalle({ type: 'date', texte: true, cle: 'date_fin', libelle: 'Date de fin', de: b.dateDe, a: b.dateA, cles: { de: 'dateDe', a: 'dateA' }, surChange: ({ de, a }) => poser({ dateDe: de, dateA: a }) }),
    cases('afaire', 'À faire', Object.entries(A_FAIRE), () => b.aFaire, (v) => poser({ aFaire: v })),
    groupeOuiNon({ cle: 'fichiers', libelle: 'Fichiers', valeur: b.fichiers, choix: [['', 'Tous'], ['oui', 'Avec fichier'], ['non', 'Aucun']], surChange: (v) => poser({ fichiers: v }) }),
    groupeOuiNon({ cle: 'tests', libelle: 'Tests', valeur: b.tests, choix: [['', 'Tous'], ['sans', 'Sans les tests'], ['seulement', 'Les tests seulement']], surChange: (v) => poser({ tests: v }) }));
  const r = await dialogue({ titre: 'Filtres', classe: 'dialogue-formulaire dialogue-filtres', contenu: corps,
    boutons: [{ libelle: 'Tout effacer', valeur: 'effacer' }, { libelle: 'Appliquer', valeur: 'appliquer', style: 'principal' }],
    auMontage: groupe ? () => amenerGroupe(corps, groupe) : undefined });
  if (r === 'effacer') return { ...FILTRES_VIDES };
  return r === 'appliquer' ? b : null;
}
