// Après une création lancée par « + Nouveau » (25/12/2026) : le message d'aujourd'hui, avec « Voir la liste » quand on n'est pas sur la liste de ce qui vient d'être créé.
import { toast } from './ui.js';
import { lien, routeCourante } from './router.js';

/** `route` : la liste (« tresorerie/tableau »). Sur la liste : rien à ajouter (elle s'est relue). Ailleurs : `message` avec le lien (un message identique déjà affiché est remplacé). */
export function direAjout(message, route) {
  const ici = String(routeCourante() ?? '').split('?')[0];
  if (ici === route || ici.startsWith(`${route}/`)) return false;
  toast(message, { lien: { libelle: 'Voir la liste', href: lien(route) }, duree: 5000 });
  return true;
}
