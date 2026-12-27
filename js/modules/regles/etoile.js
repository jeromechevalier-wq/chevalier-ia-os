// Moteur de règles « étoile IA » (A10, 22/12/2026) : LE composant partagé de l'étoile, réutilisable par toutes les règles de métier (décision du 22/12/2026, 2 h 25 :
// « Toute règle […] qui devient automatique doit reprendre cette étoile, pas en inventer une autre »). Aucun mot de métier ici : tous les textes viennent de ./textes.js.
//  - `etoileIA(mode, …)` : le signe seul, trois FORMES (étoile pleine = automatique, étoile en contour = je valide moi-même, cercle barré = sans IA). La couleur (27/12/2026) ne dit QU'UNE chose :
//    `aFaire` = il y a quelque chose à faire ici (orange) ; sinon gris. L'écran le dit au composant ; dans une case, ./liste-choix.js et ./etoile-lien.js le font pour lui ;
//  - `etiquetteEtat(…)` : l'état d'une case en petit gris sous la case (« à valider », « validée automatiquement », « validée par … ») ;
//  - `creerReglageIA(…)` : la ligne « Réglage de <fournisseur> pour : <case> · <réglage> » (variante `ligne`, en tête d'une étape) ou l'encart « Réglages de l'IA » d'une fiche
//    (variante `encart`, dessin 09), avec le cadre de réglage (dessin 03 corrigé) et la fiabilité (dessin 05). Le contrôleur garde SON élément : l'écran qui le montre peut se
//    redessiner autant qu'il veut, il repose le même élément (le cadre ouvert et le message restent).
//    Variante `case` (liste de choix unique, 23/12/2026) : le titre d'une case (« Agence »), l'étoile et le réglage en petit gris ; le cadre s'ouvre dessous. La case elle-même : ./liste-choix.js.
// Le mode AUTOMATIQUE est entier ici (choix, étoile pleine, état « validée automatiquement ») ; il reste grisé tant que `AUTO_DISPONIBLE` est faux : le moteur qui valide seul (serveur) n'est
// pas encore codé, et un choix actif qui ne fait rien n'est jamais proposé. Le jour venu, ce seul mot l'ouvre pour toutes les cases.
// Lecture seule (dessin 08) : étoile + cadenas 🔒, rien ne se change. Réglages absents (base sans la table, Supabase) : étoile en contour + 🔒 et la phrase du dessin 08.
// Les droits sont tenus par la porte (`regles_regler`) : ici, l'écran ne fait que montrer ou cacher.
import { h, icone, valeurManquante, iconeInfo } from '../../os/ui.js';
import { bulleCadenas } from '../achatscommun/cadenas.js';
import { MODES_ETOILE, TEXTES_ETOILE, ETIQUETTES_ETAT, NOMS_CASES, NOMS_CASES_ARTICLE, modeDecrit } from './textes.js';

/** Le moteur sait-il valider seul ? Pas encore : le choix « automatique » est montré grisé, avec sa raison. */
export const AUTO_DISPONIBLE = false;

/** L'aspect (classe CSS) d'un mode : pleine, contour ou interdit. */
export const aspectDe = (mode) => modeDecrit(mode).aspect;

/**
 * L'étoile. `onclick` donné : un bouton (taille des petits boutons du module) ; sinon un simple signe. `mode` inconnu : contour (le défaut de la porte).
 * `aFaire` : une proposition attend, ou la question « Toujours automatiquement ? » est posée ; sans lui, le signe est gris.
 * @param {string} mode auto | manuel | sans_ia
 */
export function etoileIA(mode, { onclick = null, label = null, ouvert = false, desactive = false, aFaire = false } = {}) {
  const aspect = aspectDe(mode);
  const classe = `etoile-ia etoile-ia-${aspect}${aFaire ? ' a-faire' : ''}`;
  const signe = icone(aspect === 'interdit' ? 'ban' : 'star', { taille: 20 });
  if (!onclick) return h('span', { class: classe, role: 'img', 'aria-label': label ?? TEXTES_ETOILE.aria(mode), dataset: { role: 'etoile-ia', aspect } }, signe);
  return h('button', { type: 'button', class: `${classe} etoile-ia-bouton`, 'aria-label': label ?? TEXTES_ETOILE.ariaModifier(mode), 'aria-expanded': String(ouvert), 'aria-haspopup': 'dialog',
    disabled: desactive, dataset: { role: 'etoile-ia', aspect, action: 'regler-ia' }, onclick }, signe);
}

/**
 * L'étiquette d'état d'une case, sous la case, en petit gris. `etat` : 'a_valider' | 'auto' (R3) | 'personne' | 'ancien' ; `qui` : « par toi », « par <nom> » ; `partie` : la personne
 * n'est plus dans l'espace (« validée par – ⓘ »).
 */
export function etiquetteEtat(etat, { qui = '', partie = false } = {}) {
  const attrs = { class: 'etiquette-etat-ia', dataset: { role: 'etiquette-etat', etat } };
  if (etat === 'a_valider') return h('small', attrs, ETIQUETTES_ETAT.aValider);
  // Pour R3 (validation automatique) : aucune case ne peut encore être « ia_auto » (la base n'accepte que « personne » ou « cadre_chantier »).
  if (etat === 'auto') return h('small', attrs, ETIQUETTES_ETAT.auto);
  // Comme etiquetteCase (achatsfactures/etat-ia.js) : un auteur sans adresse = « l'ancien circuit » ; « n'est plus dans l'espace » seulement quand on le SAIT (`partie`).
  if (etat === 'ancien') return h('small', attrs, ETIQUETTES_ETAT.ancienCircuit);
  if (partie) return h('small', attrs, `${ETIQUETTES_ETAT.partie} `, valeurManquante(ETIQUETTES_ETAT.partieBulle, ETIQUETTES_ETAT.partie));
  return h('small', attrs, ETIQUETTES_ETAT.par(qui));
}

/** Les phrases de fiabilité (porte R1, dessin 05) : 20 dernières et 5 dernières ; moins de 6 jugées : une phrase ; aucune : « – ⓘ ». Jamais recalculé ici. */
export function blocFiabilite(f) {
  const titre = h('p', { class: 'reglage-ia-fiabilite-titre' }, h('strong', {}, TEXTES_ETOILE.fiabiliteTitre));
  const zone = h('div', { class: 'reglage-ia-fiabilite', dataset: { role: 'fiabilite-ia' } }, titre);
  if (!f || f.etat === 'chargement') { zone.append(h('p', { class: 'aide', role: 'status' }, '…')); return zone; }
  if (f.etat !== 'ok') { zone.append(h('p', {}, valeurManquante(TEXTES_ETOILE.fiabiliteIllisible, TEXTES_ETOILE.fiabiliteTitre))); return zone; }
  const vingt = TEXTES_ETOILE.fiabilitePhrase(f.validees, f.jugees);
  if (!vingt) { zone.append(h('p', { dataset: { role: 'fiabilite-vide' } }, valeurManquante(TEXTES_ETOILE.fiabiliteVide, TEXTES_ETOILE.fiabiliteTitre))); return zone; }
  zone.append(h('p', { dataset: { role: 'fiabilite-phrase' } }, vingt));
  const cinq = f.jugees > 5 ? TEXTES_ETOILE.fiabilitePhrase(f.validees_5, f.jugees_5) : null;
  if (cinq) zone.append(h('p', { dataset: { role: 'fiabilite-phrase' } }, cinq));
  return zone;
}

/**
 * Le contrôleur d'un réglage de l'IA (une case, un fournisseur). `donnees` : () => creerDonneesRegles ; `variante` : 'ligne' (en tête d'une étape, variante B page 4) ou 'encart'
 * (fiche fournisseur, dessin 09) ou 'case' (titre d'une case de choix : `titre` = son nom à l'écran) ; `lectureSeule()` : vrai pour un compte qui ne peut pas changer le réglage ; `surChangement(mode)` : prévient l'écran après chaque lecture ou
 * enregistrement (ex. l'étape cache ses propositions en « sans IA »). Rend { element, pour(fournisseurId, nom), exemple(texte), resume(texte), mode(), etat(), redessiner() }.
 */
export function creerReglageIA({ donnees, caseCode = 'chantier', variante = 'ligne', titre = null, autoDisponible = AUTO_DISPONIBLE, lectureSeule = () => false, surChangement = () => {} }) {
  const element = h('div', { class: `reglage-ia reglage-ia-${variante}`, dataset: { role: variante === 'encart' ? 'encart-reglages-ia' : 'ligne-reglage-ia', case: caseCode } });
  let cible = { id: null, nom: '' };
  let reglage = { etat: 'chargement' };
  let fiabilite = null;
  let ouvert = false;
  let choix = null;
  let message = null; // { type: 'ok' | 'erreur', texte, suite }
  let enCours = false;
  let numero = 0;
  // L'exemple du jour (« aujourd'hui : … »), donné par l'écran ; la ligne « 6 bons · 3 propositions » (étape).
  let exemple = null;
  let resume = null;
  let complement = null; // variante « case » : ce qui suit le nom de la case (l'étiquette « obligatoire »)
  let aFaire = false; // l'écran a une proposition à faire valider dans cette case
  const nomCase = NOMS_CASES[caseCode] ?? caseCode;
  const caseArticle = NOMS_CASES_ARTICLE[caseCode] ?? nomCase;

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
    const fini = (mode) => ({ type: 'ok', texte: TEXTES_ETOILE.enregistre, suite: TEXTES_ETOILE.suiteEnregistre(mode, cible.nom, caseArticle) });
    if (choix === avant) { message = fini(avant); dessiner(); return; }
    enCours = true; message = null; dessiner();
    try {
      await donnees().regler(cible.id, caseCode, choix, avant);
      reglage = { etat: 'ok', mode: choix, parDefaut: false };
      message = fini(choix);
      enCours = false;
      dessiner();
      surChangement(choix);
    } catch (e) {
      enCours = false;
      message = { type: 'erreur', texte: e?.message || TEXTES_ETOILE.echec };
      // Quelqu'un d'autre a changé le réglage entre-temps : on relit (le cadre reste ouvert, avec le message, sur le réglage du moment).
      if (e?.code === 'a_change') { void charger(); return; }
      dessiner();
    }
  }

  /** Un choix coché : le choix et le message changent SUR PLACE (pas de redessin : le focus du clavier reste sur le bouton rond). */
  function cocher(mode) {
    choix = mode;
    if (message) { message = null; element.querySelector('[data-role="message-reglage-ia"]')?.remove(); }
  }

  /** Les trois choix (dessin 03 corrigé). « Automatique » est visible mais grisé (Q4 : la validation automatique n'existe pas encore), sauf s'il est déjà le réglage en base. */
  function choixDuCadre() {
    const nomGroupe = `reglage-ia-${caseCode}-${String(cible.id ?? '').replace(/[^\w-]/g, '_')}-${variante}`;
    return h('div', { class: 'reglage-ia-choix', role: 'radiogroup', 'aria-label': TEXTES_ETOILE.pourProchaines(cible.nom) }, MODES_ETOILE.map((m) => {
      const id = `${nomGroupe}-${m.mode}`;
      const autoGrise = m.mode === 'auto' && !autoDisponible && modeCourant() !== 'auto';
      const actuel = m.mode === modeCourant();
      return h('div', { class: 'reglage-ia-option', dataset: { role: 'choix-reglage', mode: m.mode } },
        h('div', { class: 'reglage-ia-option-ligne' },
          h('input', { type: 'radio', id, name: nomGroupe, value: m.mode, checked: choix === m.mode, disabled: !modifiable() || enCours || autoGrise,
            onchange: () => cocher(m.mode) }),
          h('label', { for: id }, etoileIA(m.mode), ' ', m.libelle, actuel ? [' ', h('small', { class: 'aide', dataset: { role: 'choix-actuel' } }, TEXTES_ETOILE.choixActuel)] : null),
          autoGrise ? iconeInfo(TEXTES_ETOILE.autoPasEncore, m.libelle) : null),
        h('small', { class: 'aide reglage-ia-explication', dataset: { role: 'explication-choix' } }, TEXTES_ETOILE.explication(m.mode, { exemple })));
    }));
  }

  function cadre() {
    const lecture = lectureSeule();
    return h('div', { class: 'reglage-ia-cadre', role: 'dialog', 'aria-label': TEXTES_ETOILE.titre(cible.nom, caseArticle), dataset: { role: 'cadre-reglage' } },
      h('p', { class: 'reglage-ia-cadre-titre' }, h('strong', {}, TEXTES_ETOILE.titre(cible.nom, caseArticle))),
      blocFiabilite(fiabilite),
      h('p', { class: 'reglage-ia-prochaines', dataset: { role: 'pour-prochaines' } }, TEXTES_ETOILE.pourProchaines(cible.nom)),
      choixDuCadre(),
      lecture ? h('p', { class: 'aide', dataset: { role: 'lecture-seule' } }, iconeInfo(TEXTES_ETOILE.lectureSeule, nomCase), ' ', TEXTES_ETOILE.lectureSeule)
        : h('div', { class: 'ligne-boutons' },
          h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', disabled: enCours, 'aria-busy': enCours ? 'true' : 'false', dataset: { action: 'enregistrer-reglage-ia' }, onclick: () => { void enregistrer(); } },
            enCours ? TEXTES_ETOILE.enCours : TEXTES_ETOILE.enregistrer)),
      message ? h('p', { class: message.type === 'ok' ? 'reglage-ia-message' : 'erreur', role: message.type === 'ok' ? 'status' : 'alert', dataset: { role: 'message-reglage-ia' } },
        message.type === 'ok' ? [h('span', { class: 'reglage-ia-ok' }, message.texte), message.suite ? ` ${message.suite}` : null] : message.texte) : null);
  }

  /** Ce qui s'écrit à la place du réglage quand il ne se lit pas : l'étoile en pointillés, le cadenas et la raison (dessin 08), ou « – ⓘ ». */
  function sansReglage() {
    if (reglage.etat === 'chargement') return [h('span', { class: 'aide', role: 'status' }, TEXTES_ETOILE.chargement)];
    if (reglage.etat === 'non_installe') return [h('span', { class: 'aide', dataset: { role: 'reglages-absents' } }, TEXTES_ETOILE.nonInstalle)];
    return [valeurManquante(reglage.etat === 'sans_fournisseur' ? TEXTES_ETOILE.fournisseurInconnu : TEXTES_ETOILE.illisible, nomCase)];
  }
  /** L'étoile (et le cadenas) : à droite de la ligne (variante B page 4, dessin 08). Orange seulement si l'écran dit qu'il y a à faire. */
  function etoileEtCadenas() {
    if (reglage.etat === 'ok') {
      // Lecture seule (dessin 08) : l'étoile ouvre quand même le cadre, pour VOIR le réglage et la fiabilité (choix grisés, sans « Enregistrer ») ; le cadenas dit pourquoi.
      return [etoileIA(modeCourant(), { onclick: () => { void ouvrirCadre(); }, ouvert, aFaire: aFaire && modeCourant() !== 'sans_ia' }), lectureSeule() ? [' ', bulleCadenas(TEXTES_ETOILE.lectureSeule, nomCase, 'reglage-ia')] : null];
    }
    if (reglage.etat === 'non_installe') return [etoileIA('manuel'), ' ', bulleCadenas(TEXTES_ETOILE.nonInstalle, nomCase, 'reglage-ia-absent')];
    return reglage.etat === 'chargement' ? null : [etoileIA('manuel')];
  }

  function dessiner() {
    const mode = modeCourant();
    if (variante === 'encart') {
      // Dessin 09 : la case (libellé), l'étoile et le réglage en mots (libellé long), « Modifier » en lien à droite ; lecture seule : le cadenas à sa place.
      const droite = reglage.etat !== 'ok' ? null
        : lectureSeule() ? bulleCadenas(TEXTES_ETOILE.lectureSeule, nomCase, 'reglage-ia')
          : h('button', { type: 'button', class: 'reglage-ia-modifier', 'aria-expanded': String(ouvert), dataset: { action: 'modifier-reglage-ia' }, onclick: () => { void ouvrirCadre(); } }, TEXTES_ETOILE.modifier);
      const ligne = h('div', { class: 'reglage-ia-encart-ligne', dataset: { role: 'ligne-encart', case: caseCode } },
        h('span', { class: 'reglage-ia-encart-case' }, nomCase),
        reglage.etat === 'ok' ? h('span', { class: 'reglage-ia-encart-valeur' }, etoileIA(mode), ' ', h('span', { dataset: { role: 'reglage-court' } }, modeDecrit(mode).long))
          : h('span', { class: 'reglage-ia-encart-valeur' }, etoileIA('manuel'), ' ', sansReglage()),
        h('span', { class: 'reglage-ia-encart-droite' }, droite));
      element.replaceChildren(...[ligne, ouvert && reglage.etat === 'ok' ? cadre() : null,
        h('p', { class: 'aide', dataset: { role: 'phrase-encart' } }, TEXTES_ETOILE.encartPhrase(cible.nom))].filter(Boolean));
      return;
    }
    if (variante === 'case') {
      // Sur un fournisseur pas reconnu ou un réglage illisible : l'étoile en pointillés et « – ⓘ » (la raison), comme la ligne d'une étape.
      const court = reglage.etat === 'ok' ? h('small', { class: 'aide', dataset: { role: 'reglage-court' } }, modeDecrit(mode).court) : reglage.etat === 'non_installe' ? null : h('small', { class: 'aide' }, sansReglage());
      element.replaceChildren(...[h('div', { class: 'reglage-ia-case-titre' }, h('span', { class: 'etiquette' }, titre ?? nomCase, complement ? [' ', complement] : null), etoileEtCadenas(), court),
        ouvert && reglage.etat === 'ok' ? cadre() : null].filter(Boolean));
      return;
    }
    // Variante B page 4 : « Réglage de <fournisseur> pour : Chantier » en gras, le réglage en petit gris, l'étoile à droite ; dessous « 6 bons · 3 propositions ».
    const texte = h('span', { class: 'reglage-ia-ligne-titre' }, h('strong', {}, TEXTES_ETOILE.titre(cible.nom, nomCase)), ' ',
      reglage.etat === 'ok' ? h('span', { class: 'aide', dataset: { role: 'reglage-court' } }, `· ${modeDecrit(mode).court}`) : h('span', { class: 'aide' }, '· ', sansReglage()));
    const tete = h('div', { class: 'reglage-ia-ligne-texte' }, texte, h('span', { class: 'reglage-ia-ligne-etoile' }, etoileEtCadenas()));
    element.replaceChildren(...[tete, resume ? h('p', { class: 'aide reglage-ia-resume', dataset: { role: 'resume-propositions' } }, resume) : null,
      ouvert && reglage.etat === 'ok' ? cadre() : null].filter(Boolean));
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
    /** L'exemple du jour écrit sous les deux premiers choix (« aujourd'hui : « … » ») ; null : pas d'exemple. */
    exemple(texte) { exemple = texte ? String(texte) : null; },
    /** La ligne de résumé sous la ligne de réglage (« 6 bons · 3 propositions ») ; null : rien. */
    resume(texte) { resume = texte ? String(texte) : null; },
    /** Y a-t-il quelque chose à faire valider dans cette case ? (la couleur de l'étoile). */
    aFaire(oui) { const v = Boolean(oui); if (v !== aFaire) { aFaire = v; dessiner(); } },
    /** Variante `case` : un nœud après le nom de la case ; null : rien. */
    complement(noeud) { complement = noeud ?? null; },
    mode: () => (reglage.etat === 'ok' ? reglage.mode : null),
    etat: () => reglage.etat,
    /** Redessine (le compte a pu devenir lecteur, l'exemple ou le résumé ont changé). Le cadre ouvert ne se redessine pas tant qu'un choix est en cours (focus gardé). */
    redessiner: () => dessiner(),
  };
}
