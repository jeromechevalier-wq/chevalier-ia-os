// Module « Visites » : la fenêtre « Filtres » (un groupe par colonne).
import { h, dialogue } from '../../os/ui.js';
import { groupeContient, groupeIntervalle, groupeOuiNon, amenerGroupe } from '../../os/filtres-colonnes.js';
import { FILTRES_VIDES, ETATS, bornesDe, periodeDeDates } from './logique.js';

const cases = (cle, libelle, options, choisis, surChange) => h('fieldset', { class: 'bloc-champ groupe-cases', dataset: { groupe: cle, type: 'valeurs' } }, h('legend', { class: 'etiquette' }, libelle),
  h('div', { class: 'cases' }, options.length ? options.map(([v, t]) => h('label', { class: 'case' }, h('input', { type: 'checkbox', checked: choisis().includes(v), dataset: { cle, valeur: v },
    onchange: (e) => surChange(e.target.checked ? [...choisis(), v] : choisis().filter((x) => x !== v)) }), t)) : h('span', { class: 'aide' }, 'Aucune pour l’instant.')));

/** Rend les filtres choisis, ou null si la fenêtre est fermée sans appliquer. `auteurs` : les noms « Faite par » de la liste lue. */
export async function fenetreFiltres(filtres, { auteurs = [], groupe = null } = {}) {
  let b = { ...filtres, faitePar: [...filtres.faitePar], etat: [...filtres.etat] };
  const depart = bornesDe(filtres);
  let dates = { ...depart };
  const poser = (c) => { b = { ...b, ...c }; };
  const corps = h('div', { class: 'pile filtres-corps' },
    groupeIntervalle({ type: 'date', texte: true, cle: 'jour', libelle: 'Date', de: depart.du, a: depart.au, cles: { de: 'du', a: 'au' }, surChange: ({ de, a }) => { dates = { du: de, au: a }; } }),
    groupeContient({ cle: 'client', libelle: 'Client', valeur: b.client, surChange: (v) => poser({ client: v }) }),
    groupeContient({ cle: 'adresse', libelle: 'Adresse', valeur: b.adresse, surChange: (v) => poser({ adresse: v }) }),
    groupeContient({ cle: 'numero', libelle: 'Visite (numéro)', valeur: b.numero, surChange: (v) => poser({ numero: v }) }),
    cases('faite_par', 'Faite par', [...new Set([...auteurs, ...b.faitePar])].sort((x, y) => x.localeCompare(y, 'fr')).map((n) => [n, n]), () => b.faitePar, (v) => poser({ faitePar: v })),
    groupeOuiNon({ cle: 'contenu', libelle: 'Contenu', valeur: b.photos, choix: [['', 'Tous'], ['oui', 'Avec photos'], ['non', 'Sans photo']], surChange: (v) => poser({ photos: v }) }),
    cases('etat', 'État', Object.entries(ETATS), () => b.etat, (v) => poser({ etat: v })));
  const r = await dialogue({ titre: 'Filtres', classe: 'dialogue-formulaire dialogue-filtres', contenu: corps,
    boutons: [{ libelle: 'Tout effacer', valeur: 'effacer' }, { libelle: 'Appliquer', valeur: 'appliquer', style: 'principal' }],
    auMontage: groupe ? () => amenerGroupe(corps, groupe) : undefined });
  if (r === 'effacer') return { ...FILTRES_VIDES };
  if (r !== 'appliquer') return null;
  return dates.du === depart.du && dates.au === depart.au ? b : { ...b, ...periodeDeDates(dates.du, dates.au) };
}
