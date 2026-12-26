// « + Nouveau › Fournisseur » : la fenêtre « Nouveau fournisseur », le même geste depuis le menu et depuis la liste (bouton du milieu, quand elle est vide).
import { toast } from '../../os/ui.js';
import { naviguer, routeCourante } from '../../os/router.js';
import { fenetreNouveauFournisseur } from '../achatscommun/fenetre-fournisseur.js';
import { messageCree } from '../achatscommun/nouveau-fournisseur.js';
import { feuilleCommune } from '../achatscommun/feuille-commune.js';
import { RAISON_SUPABASE, noterBaseSupabase } from '../achatscommun/base-supabase.js';
import { memoireFournisseurs } from './memoire.js';
import { gestesFournisseur } from './donnees.js';

let ecouteurs = [];
/** La liste affichée s'abonne : un fournisseur créé la relit. Rend la fonction pour se désabonner. */
export function surFournisseurCree(f, ouvrirExistant = null) {
  ecouteurs = [...ecouteurs, f];
  ouvrirDeLaListe = ouvrirExistant; // « Ouvrir sa fiche » fait comme sur la liste affichée, d'où que vienne la création
  return () => { ecouteurs = ecouteurs.filter((x) => x !== f); if (ouvrirDeLaListe === ouvrirExistant) ouvrirDeLaListe = null; };
}
let ouvrirDeLaListe = null;

let ouverte = false; // jamais deux fenêtres à la fois
/** `gestes` : ceux de la liste (sinon lus ici, après la connexion). `ouvrirExistant(id)` : « Ouvrir sa fiche » quand le SIREN est déjà connu. Rend vrai si créé. */
export async function creerFournisseur({ gestes = null, ouvrirExistant = null } = {}) {
  if (ouverte) return false;
  ouverte = true;
  try {
    let g = gestes;
    try { g ??= await gestesFournisseur(); } catch { toast('Impossible de joindre la base de l’espace. Réessaie.', { type: 'erreur' }); return false; }
    noterBaseSupabase(g.supabase === true);
    if (g.supabase) { toast(RAISON_SUPABASE, { type: 'erreur' }); return false; }
    feuilleCommune();
    let existant = null;
    const ouvrir = ouvrirExistant ?? ouvrirDeLaListe ?? ((id) => naviguer(`achatsfournisseurs/liste/${encodeURIComponent(String(id))}`));
    const r = await fenetreNouveauFournisseur({ gestes: g, ouvrirExistant: (id) => { existant = id; ouvrir(id); } });
    if (!r || existant) return false;
    memoireFournisseurs.vider();
    const nom = String(r.saisie?.nom ?? '').trim();
    const ici = String(routeCourante() ?? '').split('?')[0];
    // La fiche existe : « Ouvrir sa fiche » depuis un autre écran ; sur la liste, elle se relit.
    if (ici.startsWith('achatsfournisseurs/liste') || !r.id) toast(messageCree(nom));
    else toast(messageCree(nom), { action: { libelle: 'Ouvrir', surClic: () => naviguer(`achatsfournisseurs/liste/${encodeURIComponent(String(r.id))}`) }, duree: 5000 });
    for (const f of ecouteurs) f();
    return true;
  } finally { ouverte = false; }
}
