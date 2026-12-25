// L'en-tête commun aux deux volets de l'onglet d'un chantier, « Fiche chantier » et « Rentabilité » (L6, 25/12/2026) : initiales, nom, statut en vigueur, « Archivé », « Favori »,
// « Modifier », « … ». DOM seulement : les gestes sont donnés par l'écran (chantier-gestes.js).
import { h, icone, iconeInfo, ouvrirMenu, remplir } from '../../os/ui.js';
import { initiales } from './fiche-fournisseur-logique.js';
import { actionArchivageChantier, estArchive, libelleStatutChantier, COULEUR_STATUT_CHANTIER } from './chantiers-logique.js';
import { LIBELLE_METTRE_FAVORI, LIBELLE_RETIRER_FAVORI } from './favoris.js';

export const MENTION_ARCHIVE = 'Chantier archivé : lecture seule, désarchive-le pour le modifier.'; // Q5 (06/12/2026)
export const BULLE_STATUT_LOGICIEL = 'Ce statut vient du logiciel de chantier.';
export const BULLE_ARCHIVE_LA_BAS = 'Archivé dans le logiciel de chantier : lu comme terminé.';

/** Le petit ⓘ à côté d'un statut venu du logiciel de chantier (null sinon). */
export const infoStatut = (c) => (c.vient_de === 'logiciel' ? iconeInfo(c.archive_la_bas ? BULLE_ARCHIVE_LA_BAS : BULLE_STATUT_LOGICIEL, 'Statut') : null);

export const nomDeChantier = (c) => (typeof c?.nom === 'string' && c.nom.trim() ? c.nom.trim() : 'Chantier');

/** Le bouton « Favori » : `actif` et `surClic` ; `majBoutonFavori` le remet à jour. */
export function boutonFavori(actif, surClic) {
  const b = h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'basculer-favori' }, onclick: surClic });
  majBoutonFavori(b, actif);
  return b;
}
export function majBoutonFavori(b, actif) {
  b.classList.toggle('est-favori', actif);
  b.setAttribute('aria-pressed', actif ? 'true' : 'false');
  b.title = actif ? LIBELLE_RETIRER_FAVORI : LIBELLE_METTRE_FAVORI;
  remplir(b, icone('star', { taille: 16 }), 'Favori');
}

/**
 * `sousTitre` : « Fiche chantier » ou « Rentabilité · … » ; `barre` : les boutons (Favori, Modifier) ; `lecteur` : ni « Modifier » ni « … » ; `surArchiver` : le geste du menu.
 */
export function enteteChantier(c, { sousTitre, barre, occupe = false, lecteur = false, surArchiver }) {
  const a = actionArchivageChantier(c);
  const menu = lecteur ? null : h('button', { type: 'button', class: 'bouton-icone', 'aria-label': 'Plus d’actions', 'aria-haspopup': 'menu', disabled: occupe, dataset: { action: 'menu-fiche' },
    onclick: (e) => { ouvrirMenu(e.currentTarget, [{ libelle: a.libelle, icone: 'archive', action: surArchiver }]); } }, icone('ellipsis', { taille: 20 }));
  return h('header', { class: 'ff-tete' },
    h('span', { class: 'avatar-initiales avatar-organisation ff-avatar', style: { '--taille': '52px' }, 'aria-hidden': 'true' }, initiales(nomDeChantier(c))),
    h('div', { class: 'ff-titre' },
      h('h2', { tabIndex: -1, dataset: { role: 'fiche-titre' } }, nomDeChantier(c), ' ',
        h('span', { class: 'pastille-statut', style: { '--couleur': COULEUR_STATUT_CHANTIER[c.statut] ?? 'var(--texte2)' }, dataset: { role: 'statut-chantier' } }, libelleStatutChantier(c.statut)),
        infoStatut(c) ? [' ', infoStatut(c)] : null,
        estArchive(c) ? [' ', h('span', { class: 'pastille-etiquette', dataset: { role: 'chantier-archive' } }, 'Archivé')] : null),
      h('p', { class: 'aide' }, sousTitre, estArchive(c) ? h('span', { dataset: { role: 'mention-archive' } }, ` · ${MENTION_ARCHIVE}`) : null)),
    h('div', { class: 'ff-actions' }, barre, menu));
}
