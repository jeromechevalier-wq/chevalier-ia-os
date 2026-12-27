// Module témoin : la fenêtre « Filtres » (un groupe par colonne, dans l'ordre des colonnes), avec les groupes communs de js/os/filtres-colonnes.js.
import { h, dialogue } from '../../os/ui.js';
import { groupeContient, groupeIntervalle, groupeOuiNon, amenerGroupe } from '../../os/filtres-colonnes.js';
import { FILTRES_VIDES, ETATS } from './logique.js';

/** Rend les filtres choisis, ou null si la fenêtre est fermée sans appliquer. `groupe` : la colonne à amener en vue (clic sur son entonnoir). */
export async function fenetreFiltres(filtres, { groupe = null } = {}) {
  let b = { ...FILTRES_VIDES, ...filtres };
  const poser = (c) => { b = { ...b, ...c }; };
  const corps = h('div', { class: 'pile filtres-corps' },
    groupeContient({ cle: 'nom', libelle: 'Nom', valeur: b.nom, surChange: (v) => poser({ nom: v }) }),
    groupeIntervalle({ type: 'date', texte: true, cle: 'jour', libelle: 'Date', de: b.du, a: b.au, cles: { de: 'du', a: 'au' }, surChange: ({ de, a }) => poser({ du: de, au: a }) }),
    groupeOuiNon({ cle: 'etat', libelle: 'État', valeur: b.etat, choix: [['', 'Tous'], ...Object.entries(ETATS)], surChange: (v) => poser({ etat: v }) }));
  const r = await dialogue({ titre: 'Filtres', classe: 'dialogue-formulaire dialogue-filtres', contenu: corps,
    boutons: [{ libelle: 'Tout effacer', valeur: 'effacer' }, { libelle: 'Appliquer', valeur: 'appliquer', style: 'principal' }],
    auMontage: groupe ? () => amenerGroupe(corps, groupe) : undefined });
  if (r === 'effacer') return { ...FILTRES_VIDES };
  return r === 'appliquer' ? b : null;
}
