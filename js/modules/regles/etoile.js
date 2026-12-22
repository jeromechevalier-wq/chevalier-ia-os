// Moteur de règles « étoile IA » (A10, 22/12/2026) : LE composant partagé de l'étoile ✨, réutilisable par toutes les règles de métier (décision du 22/12/2026, 2 h 25 :
// « Toute règle […] qui devient automatique doit reprendre cette étoile, pas en inventer une autre »). Aucun mot de métier ici : tous les textes viennent de ./textes.js.
//  - `etoileIA(mode, …)` : l'étoile seule, trois aspects portés par la FORME (pleine = automatique, pointillés = je valide moi-même, grise = sans IA), jamais par la couleur seule ;
//  - `etiquetteEtat(…)` : l'état d'une case en petit gris sous la case (« à valider », « validée automatiquement », « validée par … ») ;
//  - `creerReglageIA(…)` : la ligne « Réglage de <fournisseur> pour : <case> · <réglage> » (variante `ligne`, en tête d'une étape) ou l'encart « Réglages de l'IA » d'une fiche
//    (variante `encart`, dessin 09), avec le cadre de réglage (dessin 03 corrigé) et la fiabilité (dessin 05). Le contrôleur garde SON élément : l'écran qui le montre peut se
//    redessiner autant qu'il veut, il repose le même élément (le cadre ouvert et le message restent).
// Lecture seule (dessin 08) : étoile + cadenas 🔒, rien ne se change. Réglages absents (base sans la table, Supabase) : étoile en pointillés + 🔒 et la phrase du dessin 08.
// Les droits sont tenus par la porte (`regles_regler`) : ici, l'écran ne fait que montrer ou cacher.
import { h, valeurManquante, iconeInfo } from '../../os/ui.js';
import { bulleCadenas } from '../achatscommun/cadenas.js';
import { phraseFiabilite } from '../achatsfactures/etat-ia.js';
import { ETOILE, MODES_ETOILE, TEXTES_ETOILE, ETIQUETTES_ETAT, NOMS_CASES, modeDecrit } from './textes.js';

/** L'aspect (classe CSS) d'un mode : pleine, pointilles ou grise. */
export const aspectDe = (mode) => modeDecrit(mode).aspect;

/**
 * L'étoile. `onclick` donné : un bouton (taille des petits boutons du module) ; sinon un simple signe. `mode` inconnu : pointillés (le défaut de la porte).
 * @param {string} mode auto | manuel | sans_ia
 */
export function etoileIA(mode, { onclick = null, label = null, ouvert = false, desactive = false } = {}) {
  const aspect = aspectDe(mode);
  const classe = `etoile-ia etoile-ia-${aspect}`;
  if (!onclick) return h('span', { class: classe, role: 'img', 'aria-label': label ?? TEXTES_ETOILE.aria(mode), dataset: { role: 'etoile-ia', aspect } }, ETOILE);
  return h('button', { type: 'button', class: `${classe} etoile-ia-bouton`, 'aria-label': label ?? TEXTES_ETOILE.ariaModifier(mode), 'aria-expanded': String(ouvert), 'aria-haspopup': 'dialog',
    disabled: desactive, dataset: { role: 'etoile-ia', aspect, action: 'regler-ia' }, onclick }, ETOILE);
}

/**
 * L'étiquette d'état d'une case, sous la case, en petit gris. `etat` : 'a_valider' | 'auto' | 'personne' ; `qui` : « par toi », « par <nom> » ; `partie` : la personne n'a plus
 * accès à l'espace (« validée par – ⓘ »).
 */
export function etiquetteEtat(etat, { qui = '', partie = false } = {}) {
  const attrs = { class: 'etiquette-etat-ia', dataset: { role: 'etiquette-etat', etat } };
  if (etat === 'a_valider') return h('small', attrs, ETIQUETTES_ETAT.aValider);
  if (etat === 'auto') return h('small', attrs, ETIQUETTES_ETAT.auto);
  if (partie || !qui) return h('small', attrs, `${ETIQUETTES_ETAT.partie} `, valeurManquante(ETIQUETTES_ETAT.partieBulle, ETIQUETTES_ETAT.partie));
  return h('small', attrs, ETIQUETTES_ETAT.par(qui));
}

/** Les phrases de fiabilité (porte R1) : 20 dernières et 5 dernières ; moins de 6 jugées : une phrase ; aucune : « – ⓘ ». Jamais recalculé ici. */
export function blocFiabilite(f) {
  const titre = h('p', { class: 'reglage-ia-fiabilite-titre' }, h('strong', {}, TEXTES_ETOILE.fiabiliteTitre));
  const zone = h('div', { class: 'reglage-ia-fiabilite', dataset: { role: 'fiabilite-ia' } }, titre);
  if (!f || f.etat === 'chargement') { zone.append(h('p', { class: 'aide', role: 'status' }, '…')); return zone; }
  if (f.etat !== 'ok') { zone.append(h('p', {}, valeurManquante(TEXTES_ETOILE.fiabiliteIllisible, TEXTES_ETOILE.fiabiliteTitre))); return zone; }
  const vingt = phraseFiabilite({ validees: f.validees, jugees: f.jugees });
  if (!vingt) { zone.append(h('p', { dataset: { role: 'fiabilite-vide' } }, valeurManquante(TEXTES_ETOILE.fiabiliteVide, TEXTES_ETOILE.fiabiliteTitre))); return zone; }
  const cinq = f.jugees > 5 ? phraseFiabilite({ validees: f.validees_5, jugees: f.jugees_5 }) : null;
  zone.append(h('p', { dataset: { role: 'fiabilite-phrase' } }, f.jugees > 5 ? TEXTES_ETOILE.fiabiliteVingt(vingt) : vingt));
  if (cinq) zone.append(h('p', { dataset: { role: 'fiabilite-phrase' } }, TEXTES_ETOILE.fiabiliteCinq(cinq)));
  return zone;
}

/**
 * Le contrôleur d'un réglage de l'IA (une case, un fournisseur). `donnees` : creerDonneesRegles ; `variante` : 'ligne' (en tête d'une étape) ou 'encart' (fiche fournisseur) ;
 * `lectureSeule()` : vrai pour un compte qui ne peut pas changer le réglage ; `surChangement(mode)` : prévient l'écran (ex. l'étape cache ses propositions en « sans IA »).
 * Rend { element, pour(fournisseurId, nom), mode(), etat() }.
 */
export function creerReglageIA({ donnees, caseCode = 'chantier', variante = 'ligne', lectureSeule = () => false, surChangement = () => {} }) {
  const element = h('div', { class: `reglage-ia reglage-ia-${variante}`, dataset: { role: variante === 'encart' ? 'encart-reglages-ia' : 'ligne-reglage-ia', case: caseCode } });
  let cible = { id: null, nom: '' };
  let reglage = { etat: 'chargement' };
  let fiabilite = null;
  let ouvert = false;
  let choix = null;
  let message = null; // { type: 'ok' | 'erreur', texte }
  let enCours = false;
  let numero = 0;
  const nomCase = NOMS_CASES[caseCode] ?? caseCode;

  async function charger() {
    const n = ++numero;
    reglage = { etat: 'chargement' };
    dessiner();
    const r = await donnees().lireReglage(cible.id, caseCode);
    if (n !== numero) return;
    reglage = r;
    dessiner();
    surChangement(modeCourant());
  }
  /** Le réglage qui s'applique : le mode lu, sinon « je valide moi-même » (défaut de la porte, et seul choix quand les réglages ne sont pas lisibles). */
  const modeCourant = () => (reglage.etat === 'ok' ? reglage.mode : 'manuel');
  const modifiable = () => reglage.etat === 'ok' && !lectureSeule();

  async function ouvrirCadre() {
    if (reglage.etat !== 'ok') return;
    ouvert = !ouvert;
    choix = modeCourant();
    message = null;
    dessiner();
    if (!ouvert) return;
    fiabilite = { etat: 'chargement' };
    dessiner();
    const n = numero;
    const f = await donnees().lireFiabilite(cible.id, caseCode);
    if (n !== numero || !ouvert) return;
    fiabilite = f;
    dessiner();
  }

  async function enregistrer() {
    if (!modifiable() || enCours || !choix) return;
    const avant = modeCourant();
    if (choix === avant) { message = { type: 'ok', texte: TEXTES_ETOILE.enregistre }; dessiner(); return; }
    enCours = true; message = null; dessiner();
    try {
      await donnees().regler(cible.id, caseCode, choix, avant);
      reglage = { etat: 'ok', mode: choix, parDefaut: false };
      message = { type: 'ok', texte: TEXTES_ETOILE.enregistre };
      surChangement(choix);
    } catch (e) {
      message = { type: 'erreur', texte: e?.message || TEXTES_ETOILE.echec };
    }
    enCours = false;
    dessiner();
  }

  /** Les trois choix (dessin 03). « Automatique » est visible mais grisé (Q4 : la validation automatique n'existe pas encore), sauf s'il est déjà le réglage en base. */
  function choixDuCadre() {
    const nomGroupe = `reglage-ia-${caseCode}-${String(cible.id ?? '').replace(/[^\w-]/g, '_')}-${variante}`;
    return h('div', { class: 'reglage-ia-choix', role: 'radiogroup', 'aria-label': TEXTES_ETOILE.titre(cible.nom, nomCase) }, MODES_ETOILE.map((m) => {
      const id = `${nomGroupe}-${m.mode}`;
      const autoGrise = m.mode === 'auto' && modeCourant() !== 'auto';
      const actuel = m.mode === modeCourant();
      return h('div', { class: 'reglage-ia-option', dataset: { role: 'choix-reglage', mode: m.mode } },
        h('input', { type: 'radio', id, name: nomGroupe, value: m.mode, checked: choix === m.mode, disabled: !modifiable() || enCours || autoGrise,
          onchange: () => { choix = m.mode; message = null; dessiner(); } }),
        h('label', { for: id }, etoileIA(m.mode), ' ', m.libelle, actuel ? [' ', h('small', { class: 'aide', dataset: { role: 'choix-actuel' } }, TEXTES_ETOILE.choixActuel)] : null),
        autoGrise ? iconeInfo(TEXTES_ETOILE.autoPasEncore, m.libelle) : null);
    }));
  }

  function cadre() {
    const lecture = lectureSeule();
    return h('div', { class: 'reglage-ia-cadre', role: 'dialog', 'aria-label': TEXTES_ETOILE.titre(cible.nom, nomCase), dataset: { role: 'cadre-reglage' } },
      h('p', { class: 'reglage-ia-cadre-titre' }, h('strong', {}, TEXTES_ETOILE.titre(cible.nom, nomCase))),
      blocFiabilite(fiabilite),
      choixDuCadre(),
      lecture ? h('p', { class: 'aide', dataset: { role: 'lecture-seule' } }, bulleCadenas(TEXTES_ETOILE.lectureSeule, nomCase, 'reglage-ia'), ' ', TEXTES_ETOILE.lectureSeule)
        : h('p', { class: 'aide' }, TEXTES_ETOILE.aide),
      h('div', { class: 'ligne-boutons' },
        lecture ? null : h('button', { type: 'button', class: 'bouton bouton-principal bouton-petit', disabled: enCours, 'aria-busy': enCours ? 'true' : 'false', dataset: { action: 'enregistrer-reglage-ia' }, onclick: () => { void enregistrer(); } },
          enCours ? TEXTES_ETOILE.enCours : TEXTES_ETOILE.enregistrer),
        h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'fermer-reglage-ia' }, onclick: () => { ouvert = false; message = null; dessiner(); } }, TEXTES_ETOILE.fermer)),
      message ? h('p', { class: message.type === 'ok' ? 'reglage-ia-ok' : 'erreur', role: message.type === 'ok' ? 'status' : 'alert', dataset: { role: 'message-reglage-ia' } }, message.texte) : null);
  }

  /** Ce qui s'écrit à la place du réglage quand il ne se lit pas : l'étoile en pointillés, le cadenas et la raison (dessin 08), ou « – ⓘ ». */
  function sansReglage() {
    if (reglage.etat === 'chargement') return [etoileIA('manuel'), ' ', h('span', { class: 'aide', role: 'status' }, TEXTES_ETOILE.chargement)];
    if (reglage.etat === 'non_installe') return [etoileIA('manuel'), ' ', bulleCadenas(TEXTES_ETOILE.nonInstalle, nomCase, 'reglage-ia-absent'), ' ', h('span', { class: 'aide', dataset: { role: 'reglages-absents' } }, TEXTES_ETOILE.nonInstalle)];
    return [etoileIA('manuel'), ' ', valeurManquante(reglage.etat === 'sans_fournisseur' ? TEXTES_ETOILE.fournisseurInconnu : TEXTES_ETOILE.illisible, nomCase)];
  }

  function dessiner() {
    const mode = modeCourant();
    const etoile = reglage.etat === 'ok'
      // Lecture seule (dessin 08) : l'étoile ouvre quand même le cadre, pour VOIR le réglage et la fiabilité (choix grisés, sans « Enregistrer ») ; le cadenas dit pourquoi.
      ? [etoileIA(mode, { onclick: () => { void ouvrirCadre(); }, ouvert }), lectureSeule() ? [' ', bulleCadenas(TEXTES_ETOILE.lectureSeule, nomCase, 'reglage-ia')] : null]
      : null;
    if (variante === 'encart') {
      const ligne = h('div', { class: 'reglage-ia-encart-ligne', dataset: { role: 'ligne-encart', case: caseCode } },
        h('span', { class: 'reglage-ia-encart-case' }, nomCase),
        reglage.etat === 'ok' ? [h('span', {}, etoile, ' ', h('span', { dataset: { role: 'reglage-court' } }, modeDecrit(mode).court)),
          lectureSeule() ? null : h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', 'aria-expanded': String(ouvert), dataset: { action: 'modifier-reglage-ia' }, onclick: () => { void ouvrirCadre(); } }, TEXTES_ETOILE.modifier)]
          : h('span', {}, sansReglage()));
      // Le titre « Réglages de l'IA » est celui du bloc qui porte l'encart (bloc repliable de la fiche).
      element.replaceChildren(...[ligne, ouvert && reglage.etat === 'ok' ? cadre() : null,
        h('p', { class: 'aide', dataset: { role: 'phrase-encart' } }, TEXTES_ETOILE.encartPhrase(cible.nom))].filter(Boolean));
      return;
    }
    const tete = h('p', { class: 'reglage-ia-ligne-texte' },
      reglage.etat === 'ok' ? [etoile, ' ', h('span', {}, `${TEXTES_ETOILE.titre(cible.nom, nomCase)} · `), h('span', { dataset: { role: 'reglage-court' } }, modeDecrit(mode).court)]
        : [h('span', {}, `${TEXTES_ETOILE.titre(cible.nom, nomCase)} · `), ...sansReglage()]);
    element.replaceChildren(...[tete, ouvert && reglage.etat === 'ok' ? cadre() : null].filter(Boolean));
  }

  return {
    element,
    /** Le fournisseur montré ; un autre que le précédent relit son réglage (le cadre se ferme). Le même : rien n'est relu. */
    pour(id, nom) {
      const cle = id ?? null;
      const changeNom = String(nom ?? '') !== cible.nom;
      if (cle === cible.id && reglage.etat !== 'chargement' && numero > 0) { if (changeNom) { cible = { id: cle, nom: String(nom ?? '') }; dessiner(); } return; }
      if (cle === cible.id && numero > 0) return;
      cible = { id: cle, nom: String(nom ?? '') };
      ouvert = false; message = null; fiabilite = null;
      void charger();
    },
    mode: () => (reglage.etat === 'ok' ? reglage.mode : null),
    etat: () => reglage.etat,
    /** Redessine (le compte a pu devenir lecteur). */
    redessiner: () => dessiner(),
  };
}
