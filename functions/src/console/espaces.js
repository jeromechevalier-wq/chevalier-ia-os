// Liste unique des espaces (registre de la Console, décisions de Jérôme du 28/11/2026) : champ `espaces` de la fiche privée reglages_maison/registre_console
// de la base du CRM de Jérôme. Une entrée par espace (CRM « os », immeuble, maisons, appartements), retirés compris : un identifiant n'est jamais réutilisé.
// Sans dépendance (seulement registre.js et ../securite/nom-espace.js, eux-mêmes sans dépendance) : les scripts du Mac l'importent tels quels.
// Dépôt public : aucun identifiant réel ici. Un motif ne contient jamais une valeur lue (seulement un rang et une raison).
import { estNouvelIdValide, nomSansTirets, MOTIF_ID_ANCIEN, ESPACE_OS, ESPACE_IMMEUBLE } from '../securite/nom-espace.js';
import { validerRegistre, validerProjets, estObjet, texteBorne, MOTIF_PROJET } from './registre.js';


export const GENRES_ESPACE = Object.freeze(['os', 'immeuble', 'maison', 'appartement']);
export const ETATS_ESPACE = Object.freeze(['en_service', 'en_construction', 'a_venir', 'retire']);
export const MAX_ESPACES = 200;
/** Une entrée créée ce jour-là ou après doit avoir un identifiant de la nouvelle règle (MOTIF_ESPACE ou « os »). */
export const DATE_REGLE_ESPACES = '2026-11-29';
/** Mêmes motifs que la configuration de la porte d'une maison (functions/src/base/porte-base.js : INSTANCE et NOM_PG). */
export const MOTIF_INSTANCE = /^[a-z][a-z0-9-]{4,61}[a-z0-9]:[a-z]+-[a-z]+[0-9]+:[a-z][a-z0-9-]{0,97}$/;
export const MOTIF_NOM_BASE = /^[a-z_][a-z0-9_]{0,62}$/;

/** Date AAAA-MM-JJ qui existe vraiment, sinon null. */
export function dateValide(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v ? v : null;
}

/** Le bâtiment attendu pour un genre : « os » pour le CRM, « immeuble » pour l'immeuble et ses appartements, l'identifiant de la maison pour une maison. */
export const batimentAttendu = (genre, id) => (genre === 'os' ? ESPACE_OS : genre === 'maison' ? id : ESPACE_IMMEUBLE);

const vide = (v) => v === undefined || v === null || v === '';

/**
 * Lit la liste unique des espaces de la fiche du registre. Ne lève jamais ; un motif ne contient jamais une valeur lue (rang et raison seulement).
 * Si la fiche a un champ `espaces`, il fait foi. Sinon (ancienne forme), chaque bâtiment valide (passé par validerRegistre) devient une maison créée avant la règle.
 * Rend { espaces: [{ id, nom_sans_tirets, genre, nom, etat, batiment, cree_le, retire_le, (maisons :) projets, lecture_projet, base }], motifs }.
 */
export function listerEspaces(brut, { projetCourant = null, projetImmeuble = null } = {}) {
  const motifs = [];
  const espaces = [];
  if (brut === undefined || brut === null) return { espaces, motifs };
  if (!estObjet(brut)) { motifs.push('registre ignoré (ce n\'est pas une fiche)'); return { espaces, motifs }; }

  if (brut.espaces === undefined) {
    // Transition : l'ancienne forme (bâtiments seuls) donne des maisons existantes.
    const v = validerRegistre(brut, { projetCourant, projetImmeuble });
    motifs.push(...v.motifs);
    const noms = new Set();
    v.batiments.forEach((b, i) => {
      const nom_sans_tirets = nomSansTirets(b.cle);
      if (!nom_sans_tirets) { motifs.push(`bâtiment ${i + 1} ignoré (pas de nom sans tirets)`); return; }
      if (noms.has(nom_sans_tirets)) { motifs.push(`bâtiment ${i + 1} ignoré (nom sans tirets déjà pris)`); return; }
      noms.add(nom_sans_tirets);
      espaces.push({ id: b.cle, nom_sans_tirets, genre: 'maison', nom: b.nom, etat: b.etat, batiment: b.cle, cree_le: null, retire_le: null, projets: b.projets, lecture_projet: b.lecture_projet });
    });
    return { espaces, motifs };
  }

  if (!Array.isArray(brut.espaces)) { motifs.push('espaces ignorés (ce n\'est pas une liste)'); return { espaces, motifs }; }
  const ids = new Set();
  const noms = new Set();
  const projetsLus = new Set();
  brut.espaces.forEach((e, i) => {
    const ou = `espace ${i + 1}`;
    if (i >= MAX_ESPACES) { motifs.push(`${ou} ignoré (au-delà de ${MAX_ESPACES})`); return; }
    if (!estObjet(e)) { motifs.push(`${ou} ignoré (forme invalide)`); return; }
    const id = e.id;
    if (typeof id !== 'string' || !(estNouvelIdValide(id) || MOTIF_ID_ANCIEN.test(id))) { motifs.push(`${ou} ignoré (identifiant invalide)`); return; }
    let cree_le = null;
    if (!vide(e.cree_le)) {
      cree_le = dateValide(e.cree_le);
      if (!cree_le) { motifs.push(`${ou} ignoré (date de création invalide)`); return; }
      if (cree_le >= DATE_REGLE_ESPACES && !estNouvelIdValide(id)) { motifs.push(`${ou} ignoré (identifiant ancien pour un espace créé après la règle)`); return; }
    }
    if (!GENRES_ESPACE.includes(e.genre)) { motifs.push(`${ou} ignoré (genre invalide)`); return; }
    if ((id === ESPACE_OS) !== (e.genre === 'os')) { motifs.push(`${ou} ignoré (« os » est réservé au CRM, et le CRM s'appelle « os »)`); return; }
    if ((id === ESPACE_IMMEUBLE) !== (e.genre === 'immeuble')) { motifs.push(`${ou} ignoré (« immeuble » est réservé à l'immeuble, et l'immeuble s'appelle « immeuble »)`); return; }
    const nom_sans_tirets = nomSansTirets(id);
    if (!nom_sans_tirets) { motifs.push(`${ou} ignoré (pas de nom sans tirets)`); return; }
    if (!vide(e.nom_sans_tirets) && e.nom_sans_tirets !== nom_sans_tirets) { motifs.push(`${ou} ignoré (nom sans tirets différent du calcul)`); return; }
    if (ids.has(id)) { motifs.push(`${ou} ignoré (identifiant en double)`); return; }
    if (noms.has(nom_sans_tirets)) { motifs.push(`${ou} ignoré (nom sans tirets déjà pris par un autre espace)`); return; }
    const nom = texteBorne(e.nom);
    if (!nom) { motifs.push(`${ou} ignoré (nom invalide)`); return; }
    if (!ETATS_ESPACE.includes(e.etat)) { motifs.push(`${ou} ignoré (état invalide)`); return; }
    let retire_le = null;
    if (e.etat === 'retire') {
      retire_le = dateValide(e.retire_le);
      if (!retire_le) { motifs.push(`${ou} ignoré (retiré sans date de retrait valide)`); return; }
    } else if (!vide(e.retire_le)) { motifs.push(`${ou} ignoré (date de retrait sur un espace non retiré)`); return; }
    const batiment = batimentAttendu(e.genre, id);
    if (!vide(e.batiment) && e.batiment !== batiment) { motifs.push(`${ou} ignoré (bâtiment incohérent avec le genre)`); return; }
    const entree = { id, nom_sans_tirets, genre: e.genre, nom, etat: e.etat, batiment, cree_le, retire_le };
    if (e.genre === 'maison') {
      let lecture_projet = null;
      if (!vide(e.lecture_projet)) {
        if (typeof e.lecture_projet !== 'string' || !MOTIF_PROJET.test(e.lecture_projet)) { motifs.push(`${ou} ignoré (projet à lire invalide)`); return; }
        if (projetCourant && e.lecture_projet === projetCourant) { motifs.push(`${ou} ignoré (le projet à lire est celui de Chevalier IA OS)`); return; }
        if (projetImmeuble && e.lecture_projet === projetImmeuble) { motifs.push(`${ou} ignoré (le projet à lire est celui de l'immeuble)`); return; }
        if (projetsLus.has(e.lecture_projet)) { motifs.push(`${ou} ignoré (projet à lire déjà pris par une autre maison)`); return; }
        lecture_projet = e.lecture_projet;
      }
      let base = null;
      if (!vide(e.base)) {
        const b = e.base;
        if (!estObjet(b) || typeof b.instance !== 'string' || !MOTIF_INSTANCE.test(b.instance) || typeof b.nom !== 'string' || !MOTIF_NOM_BASE.test(b.nom)) { motifs.push(`${ou} ignoré (base invalide)`); return; }
        if (b.instance.split(':')[0] !== lecture_projet) { motifs.push(`${ou} ignoré (le projet de la base n'est pas le projet à lire)`); return; }
        base = { instance: b.instance, nom: b.nom };
      }
      entree.projets = validerProjets(e.projets, ou, motifs);
      entree.lecture_projet = lecture_projet;
      if (base) entree.base = base;
      if (lecture_projet) projetsLus.add(lecture_projet);
    }
    ids.add(id);
    noms.add(nom_sans_tirets);
    espaces.push(entree);
  });
  return { espaces, motifs };
}

/** Les bâtiments (ancienne forme, lue par validerRegistre, consoleBatiments, consoleReleve) recalculés depuis la liste des espaces : les maisons non retirées. */
export function batimentsDepuisEspaces(espaces) {
  return espaces.filter((e) => e.genre === 'maison' && e.etat !== 'retire').map((e) => ({
    cle: e.id, nom: e.nom, genre: 'maison', etat: e.etat, projets: e.projets ?? [], ...(e.lecture_projet ? { lecture_projet: e.lecture_projet } : {}),
  }));
}
