// Code partagé des modules Achats (machine à calculer les hausses, étape 3) : la fenêtre « Ouvrir la négociation », la MÊME pour tous les boutons (dessins MH3 validés le 22/12/2026). Elle propose la
// facture, la date et le prix de référence ; un clic confirme ce qui est affiché. Rien n'est écrit avant ce clic. Aucun réseau ici : `suggerer` et `ouvrir` sont donnés par la page.
import { h } from '../../os/ui.js';
import { fenetreAction } from './fenetre-action.js';
import { champsReference } from './champs-reference.js';
import { corpsReference, peutConfirmer, convenuDansLUnite } from './reference-negociation.js';

export const TEXTES_OUVRIR = Object.freeze({
  titre: 'Ouvrir la négociation',
  terminee: 'Une négociation est déjà terminée sur cet article : elle reste dans l’historique. Tu en crées une nouvelle.',
  ouverte: 'Négociation ouverte.',
  dejaOuverte: 'Cet article est déjà dans les négociations.',
  pasEncore: 'Pas encore possible : le prix n’a pas changé depuis la dernière négociation.',
});
/** Refus qui disent que l'écran n'est plus à jour : la fenêtre se ferme et l'écran est relu (les mêmes que la carte et la page d'une facture). */
export const CODES_ECRAN_PERIME = Object.freeze(['prix_change', 'pas_en_hausse', 'aucun_achat', 'pas_de_depassement', 'ligne_introuvable']);

/**
 * `cible` : ce que la personne a VU, envoyé tel quel (article + date et prix du dernier achat ; ou ligne + prix facturé) ; `articleId` : l'article de la proposition ; `nom`, `fournisseur` : l'en-tête ;
 * `prixConvenu` : { prix, le, plafond } (bandeau d'une facture, prixConvenuDuBandeau) : proposé à la place du prix de la base, s'il est dans l'unité de la facture ;
 * `terminee` : une négociation est déjà finie sur cet article ; `ouverte` : la page qui a ouvert est-elle encore là ?
 * Rend, sans jamais lever après l'ouverture de la fenêtre :
 *  - { sansFenetre: true } : la base n'a pas encore la proposition complète (156, puis la migration de l'étape 3) : l'appelant fait le geste d'avant ;
 *  - null : fermée sans rien écrire ; { ok: true, resultat } ; { ok: false, erreur } : l'écran n'est plus à jour.
 * La première lecture peut lever (panne, refus) : l'appelant le dit, comme avant.
 */
export async function fenetreOuvrirNegociation({ articleId, cible, factureId = null, nom = '', fournisseur = '', terminee = false, prixConvenu = null, suggerer, ouvrir, vivant = () => true }) {
  let proposition;
  let convenu = prixConvenu;
  const demande = { article_fournisseur_id: articleId, ...(factureId ? { facture_id: factureId } : {}) };
  try {
    proposition = await suggerer({ ...demande, ...(convenu ? { prix_reference: convenu.prix, origine_prix: 'prix_convenu' } : {}) });
    if (convenu && Object.hasOwn(proposition ?? {}, 'facture_numero') && !convenuDansLUnite(proposition, convenu)) { convenu = null; proposition = await suggerer(demande); }
  } catch (e) {
    if (e?.code === 'pas_installe') return { sansFenetre: true };
    throw e;
  }
  if (!proposition || !Object.hasOwn(proposition, 'facture_numero')) return { sansFenetre: true };
  if (!vivant()) return null;
  let etat = null;
  let perime = null;
  const r = await fenetreAction({
    titre: TEXTES_OUVRIR.titre, classe: 'dialogue-formulaire dialogue-ouvrir-negociation', libelle: TEXTES_OUVRIR.titre, pret: () => Boolean(etat) && peutConfirmer(etat),
    contenu: (majBouton, dire) => {
      const champs = champsReference({ articleId, proposition, prixConvenu: convenu, suggerer, surEtat: (e) => { etat = e; dire(null); majBouton(); } });
      return h('div', { class: 'pile' },
        h('p', { dataset: { role: 'ouvrir-article' } }, h('strong', {}, nom || 'Article fournisseur sans nom'), fournisseur ? ` · ${fournisseur}` : ''),
        terminee ? h('p', { dataset: { role: 'deja-terminee' } }, TEXTES_OUVRIR.terminee) : null, champs.racine);
    },
    executer: () => ouvrir({ ...cible, ...corpsReference(etat) }),
    messageErreur: (e, fermer) => { if (CODES_ECRAN_PERIME.includes(e?.code)) { perime = e; fermer(); } return undefined; },
  });
  return perime ? { ok: false, erreur: perime } : r;
}
/** Le message après une ouverture réussie : jamais « ouverte » si elle l'était déjà. */
export const messageOuverture = (resultat) => (resultat?.deja_ouverte === true ? TEXTES_OUVRIR.dejaOuverte : TEXTES_OUVRIR.ouverte);
