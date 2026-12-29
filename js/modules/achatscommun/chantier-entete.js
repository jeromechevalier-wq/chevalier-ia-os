// L'en-tête commun aux deux volets de l'onglet d'un chantier, « Fiche chantier » et « Rentabilité » (L6, 25/12/2026) : initiales, nom, statut en vigueur, « Archivé », « Favori »,
// « … », et les stylos du nom et du statut (CL-A, 26/12/2026 : plus de bouton « Modifier »). DOM seulement : les gestes sont donnés par l'écran (chantier-gestes.js).
import { annoncerMenu, h, icone, iconeInfo, ouvrirMenu, remplir } from '../../os/ui.js';
import { initiales } from './fiche-fournisseur-logique.js';
import { actionArchivageChantier, estArchive, libelleStatutChantier, COULEUR_STATUT_CHANTIER, STATUTS_CHANTIER, MESSAGE_ERREUR_PAR_DEFAUT, mentionAJour } from './chantiers-logique.js';
import { crayonGrise } from './crayon.js';
import { LIBELLE_METTRE_FAVORI, LIBELLE_RETIRER_FAVORI } from './favoris.js';

export const MENTION_ARCHIVE = 'Chantier archivé : lecture seule, désarchive-le pour le modifier.'; // Q5 (06/12/2026)
export const BULLE_NOM_LOGICIEL = 'Le nom vient du logiciel de chantier : il se change là-bas.';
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

const STYLOS = { nom: 'Nom du chantier', statut: 'Statut' };

/**
 * Les stylos de l'en-tête (nom et statut). La saisie en cours est gardée ici : elle survit à un nouveau dessin de l'en-tête. `enregistrer(saisie)` reçoit { nom } ou { statut } et lève un refus
 * (message sous le champ). L'écran garde un seul objet pendant toute sa vie. `autreSaisie()` : une autre saisie est ouverte sur l'écran (les stylos du titre et « … » sont grisés) ;
 * `surSaisie()` : appelé après chaque dessin du titre, pour que l'écran grise ses autres stylos.
 */
export function creerStylosEntete(enregistrer, { autreSaisie = () => false, surSaisie = () => {} } = {}) {
  let saisie = null; // { champ, valeur, erreur, occupe }
  let repeindre = () => {};

  /** Le contenu du titre `h2` : le nom et le statut, chacun en lecture avec son stylo, ou en saisie. */
  function monter(h2, c, { menu = null, occupe = false } = {}) {
    const viser = (selecteur) => { h2.querySelector(selecteur)?.focus(); };
    const ouvrir = (champ) => {
      saisie = { champ, valeur: champ === 'nom' ? c.nom ?? '' : c.statut, erreur: null, occupe: false };
      peindre();
      viser(champ === 'nom' ? 'input' : 'select');
      if (champ === 'nom') h2.querySelector('input')?.select();
    };
    const fermer = () => {
      if (!saisie || saisie.occupe) return;
      const { champ } = saisie;
      saisie = null; peindre(); viser(`button[data-champ="${champ}"]`);
    };
    const envoyer = async () => {
      const s = saisie;
      if (!s || s.occupe) return; // double clic : un seul envoi
      s.occupe = true; s.erreur = null; repeindre();
      try { await enregistrer({ [s.champ]: s.valeur.trim() }); if (saisie === s) saisie = null; } catch (e) {
        s.erreur = e instanceof Error && e.message ? e.message : MESSAGE_ERREUR_PAR_DEFAUT;
      }
      s.occupe = false;
      repeindre();
    };
    const touches = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fermer(); } else if (e.key === 'Enter' && !e.isComposing && e.target.tagName !== 'BUTTON') { e.preventDefault(); void envoyer(); }
    };
    const stylo = (champ) => h('button', { type: 'button', class: 'af-crayon af-stylo', 'aria-label': `Modifier : ${STYLOS[champ]}`, title: 'Modifier', disabled: occupe || saisie !== null || autreSaisie(), dataset: { action: 'modifier-champ', champ }, onclick: () => ouvrir(champ) }, icone('pencil', { taille: 14 }));
    const editeur = () => {
      const s = saisie;
      const attrs = { class: 'champ', disabled: s.occupe, 'aria-label': STYLOS[s.champ], dataset: { champ: s.champ }, onkeydown: touches };
      // Un statut inconnu garde son option : sans elle, le menu montrerait le premier choix à la place de la valeur gardée.
      const statuts = STATUTS_CHANTIER.some((x) => x.id === c.statut) ? STATUTS_CHANTIER : [...STATUTS_CHANTIER, { id: c.statut, libelle: libelleStatutChantier(c.statut) }];
      const controle = s.champ === 'nom'
        ? h('input', { ...attrs, type: 'text', autocomplete: 'off', value: s.valeur, oninput: (e) => { s.valeur = e.target.value; } })
        : h('select', { ...attrs, onchange: (e) => { s.valeur = e.target.value; } }, statuts.map((x) => h('option', { value: x.id, selected: x.id === s.valeur }, x.libelle)));
      return h('span', { class: 'ff-saisie', dataset: { role: 'stylo-saisie' } }, controle,
        h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', disabled: s.occupe, dataset: { action: 'annuler-fiche' }, onclick: fermer }, 'Annuler'),
        h('button', { type: 'button', class: 'bouton bouton-principal bouton-petit', disabled: s.occupe, dataset: { action: 'enregistrer-fiche' }, onclick: () => envoyer() }, s.occupe ? 'Envoi…' : 'Enregistrer'),
        s.erreur ? h('span', { class: 'erreur', role: 'alert', dataset: { erreur: s.champ } }, s.erreur) : null);
    };
    function peindre() {
      const pastille = h('span', { class: 'pastille-statut', style: { '--couleur': COULEUR_STATUT_CHANTIER[c.statut] ?? 'var(--texte2)' }, dataset: { role: 'statut-chantier' } }, libelleStatutChantier(c.statut));
      remplir(h2,
        saisie?.champ === 'nom' ? editeur() : [nomDeChantier(c),
          c.nom_de_la_bas ? crayonGrise(BULLE_NOM_LOGICIEL, `Modifier : ${STYLOS.nom}`, { champ: 'nom' }) : stylo('nom')], ' ',
        saisie?.champ === 'statut' ? editeur() : [pastille,
          c.vient_de === 'logiciel' // le statut vient du logiciel : stylo grisé, avec la bulle
            ? crayonGrise(c.archive_la_bas ? BULLE_ARCHIVE_LA_BAS : BULLE_STATUT_LOGICIEL, `Modifier : ${STYLOS.statut}`, { champ: 'statut' })
            : stylo('statut')]);
      if (menu) menu.disabled = occupe || saisie !== null || autreSaisie();
      surSaisie();
    }
    repeindre = peindre;
    peindre();
  }
  return { monter, repeindre: () => repeindre(), enSaisie: () => saisie !== null };
}

/**
 * `sousTitre` : « Fiche chantier » ou « Rentabilité · … » ; `barre` : les boutons (Favori) ; `lecteur` : ni stylo ni « … » ; `stylos` : ceux de `creerStylosEntete` (jamais sur un chantier archivé) ; `surArchiver` : le geste du menu.
 */
export function enteteChantier(c, { sousTitre, barre, occupe = false, lecteur = false, surArchiver, stylos = null }) {
  const a = actionArchivageChantier(c);
  const entrees = () => [{ libelle: a.libelle, icone: 'archive', action: surArchiver }];
  const menu = lecteur ? null : annoncerMenu(h('button', { type: 'button', class: 'bouton-icone', 'aria-label': 'Plus d’actions', 'aria-haspopup': 'menu', disabled: occupe, dataset: { action: 'menu-fiche' },
    onclick: (e) => { ouvrirMenu(e.currentTarget, entrees()); } }, icone('ellipsis', { taille: 20 })), entrees);
  const h2 = h('h2', { tabIndex: -1, dataset: { role: 'fiche-titre' } });
  if (stylos && !lecteur && !estArchive(c)) stylos.monter(h2, c, { menu, occupe });
  else remplir(h2, nomDeChantier(c), ' ',
    h('span', { class: 'pastille-statut', style: { '--couleur': COULEUR_STATUT_CHANTIER[c.statut] ?? 'var(--texte2)' }, dataset: { role: 'statut-chantier' } }, libelleStatutChantier(c.statut)),
    infoStatut(c) ? [' ', infoStatut(c)] : null,
    estArchive(c) ? [' ', h('span', { class: 'pastille-etiquette', dataset: { role: 'chantier-archive' } }, 'Archivé')] : null);
  return h('header', { class: 'ff-tete' },
    h('span', { class: 'avatar-initiales avatar-organisation ff-avatar', style: { '--taille': '52px' }, 'aria-hidden': 'true' }, initiales(nomDeChantier(c))),
    h('div', { class: 'ff-titre' },
      h2,
      h('p', { class: 'aide' }, sousTitre, estArchive(c) ? h('span', { dataset: { role: 'mention-archive' } }, ` · ${MENTION_ARCHIVE}`) : null),
      mentionAJour(c) ? h('p', { class: 'aide', dataset: { role: 'a-jour-au' } }, mentionAJour(c)) : null),
    h('div', { class: 'ff-actions' }, barre, menu));
}
