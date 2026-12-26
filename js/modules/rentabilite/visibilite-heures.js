// La ligne de menu « Heures de la semaine » (K16, 25/12/2026) : la même règle que l'onglet de la liste (liste.js) : mode « autonome » et aucun chantier relié. Mode relié,
// illisible ou pas encore lu : pas de ligne (jamais une ligne qui mène à un refus).
import { clientBase, actionsBase, verifierAcces } from '../../os/acces-base.js';
import { annoncerVisibiliteMenu } from '../../os/badges.js';
import { noterModeRelie } from '../achatscommun/module-voisin.js';
import { creerDonnees, vueAbsenteDeLaBase } from './donnees.js';

const CLE = 'heures-semaine';
const donnees = () => creerDonnees({ client: clientBase, actions: actionsBase });

/** Aucun chantier relié (la même liste que l'écran) ? Toute lecture en échec : pas de ligne. */
async function aucunRelie() {
  try {
    if ((await verifierAcces(false)).etat !== 'connecte') return false;
    return !(await donnees().lireChantiers()).lignes.some((c) => c.mode === 'relie');
  } catch (e) {
    if (!vueAbsenteDeLaBase(e)) console.warn('Menu : chantiers reliés non lus', e?.code ?? e?.message);
    return false;
  }
}

/** Les écrans qui lisent eux-mêmes le mode l'annoncent au menu : pas de seconde lecture pendant qu'ils s'ouvrent. */
const ecranQuiAnnonce = () => /^#\/(rentabilite\/liste|reglages\/rentabilite)\b/.test(globalThis.location?.hash ?? '');

export async function lireHeuresVisibles() {
  if (ecranQuiAnnonce()) return undefined;
  try {
    if ((await verifierAcces(false)).etat !== 'connecte') return false;
    const mode = await donnees().lireMode();
    noterModeRelie(mode === 'relie');
    if (mode !== 'autonome') return false;
  } catch (e) {
    console.info('Menu : ligne des heures non montrée', e?.statut ?? '');
    return false;
  }
  return aucunRelie();
}

/** Un écran vient d'apprendre le mode : le menu suit. `relie` : déjà connu par la liste ; sans lui (réglages), on lit les seuls chantiers. */
export async function annoncerHeures(mode, relie) {
  if (mode === 'autonome' || mode === 'relie' || relie === true) noterModeRelie(mode === 'relie' || relie === true);
  annoncerVisibiliteMenu(CLE, mode === 'autonome' && !(relie ?? !(await aucunRelie())));
}
