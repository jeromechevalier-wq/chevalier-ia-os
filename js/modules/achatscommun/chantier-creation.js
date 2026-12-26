// « + Nouveau » → « Chantier » (L6, 25/12/2026) : la grande fenêtre d'un chantier, la même que le bouton du milieu des deux vues vides. Chargé au clic seulement.
import { toast } from '../../os/ui.js';
import { naviguer, routeCourante } from '../../os/router.js';
import { clientBase, actionsBase, verifierAcces } from '../../os/acces-base.js';
import { texteAcces } from './etat.js';
import { DUREE_MESSAGE } from './dates.js';
import { creerDonnees } from './chantiers-donnees.js';
import { ouvrirFenetreChantier } from './chantier-gestes.js';
import { adresseRentabiliteChantier } from './onglet-chantier-liens.js';
import { lireModeChantier, PHRASE_RELIE_CHANTIERS } from './vendu-chantier.js';
import { chantiersMontes, rentabiliteMontee } from './module-voisin.js';

/** Annonce aux listes de chantiers qu'un chantier vient d'être créé (elles se relisent). */
export const EVENEMENT_CHANTIERS = 'chantiers-changes';

let enCours = false;

export async function creerDepuisLeMenu() {
  if (enCours) return;
  enCours = true;
  try {
    const acces = (await verifierAcces(false)).etat;
    if (acces !== 'connecte') { toast(texteAcces(acces), { type: 'erreur' }); return; }
    if (rentabiliteMontee() && (await lireModeChantier(clientBase)) === 'relie') { toast(PHRASE_RELIE_CHANTIERS, { duree: DUREE_MESSAGE }); return; }
    let chantiers = [];
    try { chantiers = (await creerDonnees({ client: clientBase(), actions: actionsBase() }).chargerChantiers()).chantiers; } catch (e) { console.warn('Chantiers non lus : pas de clients proposés', e?.code ?? e?.message); }
    const r = await ouvrirFenetreChantier({ client: clientBase, actions: actionsBase, chantiers });
    if (!r.ecrit) return;
    toast(r.message, { duree: DUREE_MESSAGE });
    const route = String(routeCourante() ?? '').split('?')[0];
    if ((route.startsWith('rentabilite') || r.venduRefuse || !chantiersMontes()) && r.id !== null) naviguer(adresseRentabiliteChantier(r.id));
    else if (route.startsWith('achatschantiers/liste')) window.dispatchEvent(new CustomEvent(EVENEMENT_CHANTIERS));
    else naviguer('achatschantiers/liste');
  } finally { enCours = false; }
}
