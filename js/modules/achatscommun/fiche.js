// Fiche à deux colonnes du volet de « l'application Factures » (27/11/2026, règle de la maquette v3) : les libellés à gauche, les valeurs à droite.
// RÈGLE : en mode « Modifier », LA MISE EN PAGE NE BOUGE PAS. La colonne des libellés reste exactement à sa place ; chaque valeur modifiable devient un champ SUR PLACE,
// dans la même case (même largeur, même hauteur de ligne : la valeur lue et le champ ont la même boîte, voir css/achatsfactures-appli.css, `.af-valeur` et `.af-champ-fiche`).
// D'abord en lecture ; « Modifier » ; puis « Enregistrer » / « Annuler ». « Annuler » jette la saisie et rend les valeurs d'origine. Aucun appel réseau ici : `surEnregistrer` est donné.
// A53 (29/11/2026) : DÉPLACÉE telle quelle de js/modules/achatsfactures/fiche.js vers achatscommun, pour servir aussi à la fiche fournisseur de l'écran Fournisseurs.
import { h, icone, iconeInfo, remplir, champIntelligent, valeurManquante } from '../../os/ui.js';
import { bulleCadenas } from '../achatscommun/cadenas.js';
import { crayonGrise } from './crayon.js';
import { valeurVide } from './cles-metier.js';
import { creerBlocRepliable } from '../../os/bloc-repliable.js';

/** Le cadenas d'une ligne : le composant commun des Achats (bulle d'explication avec un cadenas à la place du « i »). */
/** Petit texte gris sous un libellé (ex. le nom de l'agence sous « SIRET »), pour que le libellé reste court dans la colonne étroite. */
const libelleSuite = (l) => (l.libelleSuite ? h('small', { class: 'af-libelle-suite', dataset: { role: 'libelle-suite' } }, l.libelleSuite) : null);
const cadenasDe = (l) => bulleCadenas(l.cadenas, l.libelle, l.cle);

const MESSAGE_PAR_DEFAUT = 'Une erreur est survenue, réessaie dans un instant.';

/**
 * `lignes` : [{ cle, libelle, valeur (texte montré), saisie? (texte du champ ; défaut : valeur), modifiable?, placeholder?, classe?, cadenas? (phrase du mode d'emploi de la base),
 *   suggestions? (A42 : `fournir` du champ intelligent commun ; le champ propose alors des valeurs existantes, la saisie libre reste possible) }].
 * `surEnregistrer(valeurs)` : reçoit { cle: texte } des lignes modifiables ; renvoie false pour rester en modification sans message (l'utilisateur a renoncé),
 * lève une erreur (message français) pour l'afficher sous la fiche. Après un succès, l'appelant redessine la fiche avec les nouvelles données.
 * `mode` : 'lecture' (défaut) ou 'creation' (tout de suite en saisie : « Annuler » appelle `surAnnuler`).
 * `actionsLecture` : boutons montrés en bas de la fiche en lecture, avant « Modifier » (par exemple « Le fournisseur a changé d'IBAN »).
 * `modifierBloque` (PR A18) : une phrase ; « Modifier » est alors GRISÉ, suivi de la bulle qui dit pourquoi (ex. « Pas encore possible avec cette base. »). Rien ne s'ouvre.
 * Clavier : « Modifier » pose le focus dans le premier champ ; « Annuler » le rend au bouton « Modifier ».
 * `disposition` (05/12/2026, fiche fournisseur harmonisée sur la fiche Organisation ; dessins validés) : sans elle, la fiche est celle d'avant (un tableau, la rangée de boutons dessous).
 *   Avec elle, la fiche est tout le gabarit à deux colonnes : { ecran, groupes: [{ cle, titre, lignes: [clés des lignes] }] (blocs repliables ouverts au départ, le premier porte la note),
 *   entete(barre) (le nœud du haut : titre et boutons ; `barre` est la rangée « boutons de lecture + Modifier » ou « Annuler / Enregistrer », à poser en haut à droite),
 *   bandeau (nœud sous le titre, pleine largeur), gauche (nœuds sous les blocs de lignes), droite (nœuds de la colonne de droite) }.
 *   `uneColonne: true` (NG2, 17/12/2026, fiche fournisseur seulement) : une seule colonne à toute largeur : `haut` (nœuds), la rangée des blocs `groupes` (repliés au départ, côte à côte ; `resume` de chaque groupe =
 *   le rappel gris du bloc replié), puis `bas` (nœuds). `droite` n'est pas lu dans ce mode. `ouverts: true` : ces blocs sont ouverts au départ (fiche d'une échéance).
 *   La fiche garde son `data-role="fiche"` et son `data-mode` : c'est elle qui contient tout, boutons compris.
 * `stylos: true` (règle commune de modification des fiches, validée par Jérôme le 20/12/2026 ; fiche fournisseur) : plus de gros bouton « Modifier » en haut à droite. Chaque ligne modifiable porte
 *   un petit stylo ; le clic met CETTE ligne seule en saisie, sur place, avec « Annuler » et « Enregistrer » sous le champ (Entrée enregistre, Échap annule) ; `surEnregistrer` ne reçoit que
 *   le champ saisi. `modifierBloque` (ou `desactive` d'une ligne) : le stylo est grisé, avec la bulle qui dit pourquoi. Des champs liés gardent chacun leur stylo et sont contrôlés ensemble par `surEnregistrer` (fiche chantier : début et fin prévue).
 *   `surDessin` : appelé après chaque dessin (entrée et sortie de saisie comprises).
 *   `type: 'date'` sur une ligne : la saisie est un champ de date (`saisie` au format AAAA-MM-JJ).
 * `editeur` (ligne, stylos) : `() => ({ element, focus, valeur })`, une saisie propre à l'écran (ex. la case d'un client) ; `ouvrir` : `async () => bool`, lu AVANT d'ouvrir la saisie (faux : rien ne s'ouvre) ;
 *   `sansStylo` : la ligne ne s'ouvre que par `modifierChamp` ; `aideSaisie` : une phrase sous la saisie ; `pied` (groupe) : un nœud sous les lignes du bloc.
 * Renvoie { element, modifier(), modifierChamp(cle) (vrai si la saisie s'est ouverte), montrerErreur(phrase) (sous la saisie), enModification() (vrai aussi pendant la lecture d'ouverture) }.
 */
export function creerFiche({ lignes, surEnregistrer = null, surAnnuler = null, mode = 'lecture', note = null, libelleEnregistrer = 'Enregistrer', actionsLecture = [], modifierBloque = null, disposition = null, stylos = false, surDessin = null }) {
  const creation = mode === 'creation';
  let modification = creation;
  let enEdition = null; // `stylos` : la clé de la ligne en saisie (null : toute la fiche est en lecture)
  let occupe = false;
  const modifiables = lignes.filter((l) => l.modifiable);
  const dl = h('dl', { class: 'af-fiche-dl' });
  const erreur = h('p', { class: 'erreur', role: 'alert', hidden: true, dataset: { erreur: 'fiche' } });
  const bas = h('div', { class: 'af-fiche-bas' });
  // Disposition à deux colonnes : une liste `dl` par groupe (Résumé, Détails), chacune dans son bloc repliable ; sans disposition, la liste unique d'avant.
  const groupes = disposition ? disposition.groupes.map((g, i) => {
    const liste = h('dl', { class: 'af-fiche-dl' });
    const bloc = creerBlocRepliable({ ecran: disposition.ecran, cle: g.cle, titre: g.titre, ouvertParDefaut: !disposition.uneColonne || disposition.ouverts === true, role: `fiche-bloc-${g.cle}`, classe: 'ff-bloc' });
    bloc.mettre({ corps: [liste, i === 0 && note ? h('p', { class: 'aide af-fiche-note ff-note' }, note) : null, g.pied ?? null], ...(g.resume ? { resume: g.resume } : {}) });
    return { ...g, liste, bloc };
  }) : null;
  const listes = groupes ? groupes.map((g) => g.liste) : [dl];
  // NG2 (17/12/2026, fiche fournisseur) : « une colonne » = `haut` (nœuds à toute largeur), puis les blocs des groupes côte à côte sur une ligne (repliés au départ), puis `bas`.
  const element = disposition?.uneColonne
    ? h('div', { class: 'af-fiche ff ff-une-colonne', dataset: { role: 'fiche', mode: modification ? 'modification' : 'lecture' } },
      disposition.entete(bas), disposition.bandeau ?? null,
      h('div', { class: 'ff-colonne' }, erreur, ...(disposition.haut ?? []),
        h('div', { class: 'ff-rangee-blocs', dataset: { role: 'fiche-rangee-blocs' } }, ...groupes.map((g) => g.bloc.element)),
        ...(disposition.gauche ?? []), ...(disposition.bas ?? [])))
    : disposition
    ? h('div', { class: 'af-fiche ff', dataset: { role: 'fiche', mode: modification ? 'modification' : 'lecture' } },
      disposition.entete(bas), disposition.bandeau ?? null,
      h('div', { class: 'ff-grille' },
        h('div', { class: 'ff-gauche' }, erreur, ...groupes.map((g) => g.bloc.element), ...(disposition.gauche ?? [])),
        h('div', { class: 'ff-droite' }, ...(disposition.droite ?? []))))
    : h('div', { class: 'af-fiche', dataset: { role: 'fiche', mode: modification ? 'modification' : 'lecture' } }, dl, note ? h('p', { class: 'aide af-fiche-note' }, note) : null, erreur, bas);
  let champs = new Map();

  /** La valeur lue tient-elle sur plusieurs lignes ? On mesure le TEXTE (pas la boîte, qui garde la hauteur d'un champ même pour 2 lignes courtes sur téléphone). */
  const surPlusieursLignes = (e) => {
    const r = document.createRange(); r.selectNodeContents(e);
    const interligne = parseFloat(getComputedStyle(e).lineHeight) || 0;
    return interligne > 0 && r.getBoundingClientRect().height > interligne * 1.5;
  };
  const montrerErreur = (message) => { erreur.textContent = message ?? ''; erreur.hidden = !message; };

  /** Stylos : « Annuler » et « Enregistrer » sous le champ saisi (plus de rangée de boutons en haut à droite) ; le refus ou la panne se lit SOUS le champ (la saisie est gardée). */
  const saisieStylo = (controle) => h('span', { class: 'af-stylo-saisie', dataset: { role: 'stylo-saisie' } }, controle, h('span', { class: 'af-stylo-boutons' },
    h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', disabled: occupe, dataset: { action: 'annuler-fiche' }, onclick: annuler }, 'Annuler'),
    h('button', { type: 'button', class: 'bouton bouton-principal bouton-petit', disabled: occupe, dataset: { action: 'enregistrer-fiche' }, onclick: () => enregistrer() }, occupe ? 'Envoi…' : libelleEnregistrer)),
    erreur);

  function dessiner() {
    // Texte long (règle commune du 27/11/2026) : une valeur lue qui tient sur plusieurs lignes devient, en modification, un champ sur plusieurs lignes de la MÊME hauteur
    // (la mise en page ne bouge pas) ; une valeur sur une ligne garde le champ d'une ligne. Hauteurs mesurées juste avant de passer en modification.
    const longues = new Map(modification ? listes.flatMap((l) => [...l.querySelectorAll('.af-valeur[data-valeur]')]).filter(surPlusieursLignes).map((e) => [e.dataset.valeur, e.getBoundingClientRect().height]) : []);
    element.dataset.mode = modification ? 'modification' : 'lecture';
    champs = new Map();
    const construireLigne = (l) => {
      let case_;
      if (stylos && l.editeur && enEdition === l.cle && l.modifiable) {
        const e = l.editeur();
        e.element.addEventListener('keydown', (ev) => {
          if (ev.defaultPrevented) return;
          if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); annuler(); } else if (ev.key === 'Enter' && !ev.isComposing && ev.target.tagName !== 'BUTTON') { ev.preventDefault(); void enregistrer(); }
        });
        champs.set(l.cle, { editeur: e, focus: e.focus });
        case_ = saisieStylo(e.element);
      } else if ((stylos ? enEdition === l.cle : modification) && l.modifiable) {
        const hauteur = longues.get(l.cle) ?? 0;
        const long = hauteur > 0;
        if (l.suggestions && !long) { // A42 : champ qui propose des valeurs existantes (champ intelligent commun, texte libre) ; même boîte que les autres champs de la fiche
          const ci = champIntelligent({ etiquette: l.libelle, placeholder: l.placeholder ?? '', libre: true, texteInitial: l.saisie ?? (l.valeur === '—' ? '' : l.valeur), fournir: l.suggestions });
          ci.entree.className = `af-champ-fiche champ-intelligent-saisie${l.classe ? ` ${l.classe}` : ''}`;
          ci.entree.dataset.champ = l.cle;
          ci.entree.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing && !e.defaultPrevented) { e.preventDefault(); void enregistrer(); } }); // Entrée sur une suggestion la choisit ; sinon elle enregistre
          ci.entree.addEventListener('keydown', (e) => { if (stylos && e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); e.stopPropagation(); annuler(); } });
          champs.set(l.cle, ci.entree);
          if (!stylos) return h('div', { class: 'af-fiche-ligne', dataset: { ligne: l.cle } }, h('dt', {}, l.libelle, libelleSuite(l)), h('dd', { class: l.cadenas ? 'af-avec-cadenas' : null }, ci.element, l.cadenas ? cadenasDe(l) : null));
          return h('div', { class: 'af-fiche-ligne', dataset: { ligne: l.cle } }, h('dt', {}, l.libelle, libelleSuite(l)), h('dd', {}, saisieStylo(ci.element)));
        }
        const champ = h(long ? 'textarea' : 'input', { type: long ? null : l.type ?? 'text', class: `af-champ-fiche${long ? ' af-champ-long' : ''}${l.classe ? ` ${l.classe}` : ''}`, value: l.saisie ?? (l.valeur === '—' ? '' : l.valeur), placeholder: l.placeholder ?? '', 'aria-label': l.libelle, autocomplete: 'off', spellcheck: false, dataset: { champ: l.cle },
          style: long ? { height: `${hauteur}px` } : null,
          onkeydown: (e) => {
            if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); void enregistrer(); } // Entrée enregistre, même dans le champ sur plusieurs lignes (il ne garde aucun retour à la ligne)
            else if (stylos && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); annuler(); } // stylos : Échap annule la saisie de ce champ (et ne ferme rien d'autre)
          } });
        // 062 (nom court) : un champ peut porter une longueur maximale (`maxlength`) avec son compteur « N / max » DANS le champ, une aide, un avertissement non bloquant
        // (`avertir(texte)` : une phrase ou rien) et être grisé avec sa raison (`desactive`) : un champ grisé n'est jamais envoyé.
        if (l.desactive) {
          champ.disabled = true; champ.placeholder = l.placeholder ?? '';
          case_ = h('span', { class: 'af-champ-groupe' }, champ, h('small', { class: 'aide af-champ-aide', dataset: { role: `raison-${l.cle}` } }, l.desactive));
        } else if (l.maxlength && !long) {
          champ.maxLength = l.maxlength;
          const compteur = h('span', { class: 'af-champ-compteur', 'aria-hidden': 'true', dataset: { role: `compteur-${l.cle}` } });
          const avertissement = h('small', { class: 'af-champ-avertissement', role: 'status', hidden: true, dataset: { role: `avertissement-${l.cle}` } });
          const majCompteur = () => {
            compteur.textContent = `${[...champ.value].length} / ${l.maxlength}`;
            const mot = l.avertir ? l.avertir(champ.value) : null;
            avertissement.textContent = mot ? `Attention : ${mot.charAt(0).toLowerCase()}${mot.slice(1)}` : '';
            avertissement.hidden = !mot;
          };
          champ.addEventListener('input', majCompteur); majCompteur();
          champs.set(l.cle, champ);
          case_ = h('span', { class: 'af-champ-groupe' }, h('span', { class: 'af-champ-avec-compteur' }, champ, compteur),
            l.aide ? h('small', { class: 'aide af-champ-aide', dataset: { role: `aide-${l.cle}` } }, l.aide) : null, avertissement);
        } else { champs.set(l.cle, champ); case_ = champ; }
        if (stylos) case_ = saisieStylo(case_);
        if (stylos && l.aideSaisie) case_ = h('span', { class: 'af-champ-groupe' }, case_, h('small', { class: 'aide af-champ-aide', dataset: { role: `aide-${l.cle}` } }, l.aideSaisie));
      } else {
        // Règle du 02/12/2026 (« – » suivi d'un ⓘ) : une ligne qui ne se modifie pas ici et dont la valeur manque (`l.manque` : le texte de la bulle) montre « – ⓘ ».
        // Cas 9 tranché par Jérôme : un champ MODIFIABLE vide est un champ à remplir, pas une donnée manquante : son affichage ne change pas. La valeur de la ligne
        // (« — », sentinelle « champ vide » lue par cles-metier.js et fiche-fournisseur-logique.js) n'est pas touchée : seul le rendu change.
        const manque = l.manque && !l.modifiable && valeurVide(l.valeur);
        case_ = h('span', { class: `af-valeur${l.classe ? ` ${l.classe}` : ''}`, dataset: { valeur: l.cle } }, manque ? valeurManquante(l.manque, l.libelle) : l.valeur); // texte entier, jamais coupé : pas d'infobulle
        // Stylos : un petit stylo après la valeur de chaque ligne modifiable ; grisé avec sa raison quand la ligne ne peut pas se modifier ici.
        if (stylos && l.modifiable && !l.sansStylo && (surEnregistrer || modifierBloque)) {
          const raison = modifierBloque ?? l.desactive ?? null;
          const stylo = raison ? crayonGrise(raison, `Modifier : ${l.libelle}`, { champ: l.cle })
            : h('button', { type: 'button', class: 'af-crayon af-stylo', 'aria-label': `Modifier : ${l.libelle}`, title: 'Modifier', disabled: occupe || enEdition !== null, dataset: { action: 'modifier-champ', champ: l.cle }, onclick: () => modifierChamp(l.cle) }, icone('pencil', { taille: 14 }));
          case_ = h('span', { class: 'af-valeur-stylo' }, case_, stylo);
        }
      }
      // Champ cadenassé par le mode d'emploi de la base (PR 2b) : un cadenas après la valeur ; sa phrase s'affiche comme toute explication (composant commun bulleCadenas : survol, focus, toucher).
      const cadenas = l.cadenas ? cadenasDe(l) : null;
      return h('div', { class: 'af-fiche-ligne', dataset: { ligne: l.cle } }, h('dt', {}, l.libelle, libelleSuite(l)), h('dd', { class: cadenas ? 'af-avec-cadenas' : null }, case_, cadenas));
    };
    if (groupes) for (const g of groupes) remplir(g.liste, lignes.filter((l) => g.lignes.includes(l.cle)).map(construireLigne));
    else remplir(dl, lignes.map(construireLigne));
    if (stylos) remplir(bas, actionsLecture);
    else if (modification) {
      remplir(bas,
        h('button', { type: 'button', class: 'bouton bouton-secondaire', disabled: occupe, dataset: { action: 'annuler-fiche' }, onclick: annuler }, 'Annuler'),
        h('button', { type: 'button', class: 'bouton bouton-principal', disabled: occupe, dataset: { action: 'enregistrer-fiche' }, onclick: () => enregistrer() }, occupe ? 'Envoi…' : libelleEnregistrer));
    } else {
      const bloque = modifiables.length && modifierBloque
        ? h('span', { class: 'af-modifier-bloque', dataset: { role: 'modifier-bloque' } },
          h('button', { type: 'button', class: 'bouton bouton-principal', disabled: true, dataset: { action: 'modifier-fiche' } }, icone('pencil', { taille: 16 }), 'Modifier'),
          iconeInfo(modifierBloque, 'Modifier'))
        : null;
      remplir(bas, actionsLecture, bloque ?? (modifiables.length && surEnregistrer
        ? h('button', { type: 'button', class: 'bouton bouton-principal', dataset: { action: 'modifier-fiche' }, onclick: modifier }, icone('pencil', { taille: 16 }), 'Modifier')
        : null));
    }
    surDessin?.();
  }

  /** Stylos : met la ligne `cle` seule en saisie (une ligne à la fois). */
  let ouverture = false;
  async function modifierChamp(cle) {
    const l = modifiables.find((x) => x.cle === cle);
    if (!stylos || modification || occupe || !l || modifierBloque || l.desactive || !surEnregistrer) return false;
    if (l.ouvrir) { // une lecture avant la saisie : ratée, rien ne s'ouvre (l'écran dit pourquoi)
      occupe = true; ouverture = true; surDessin?.(); // une seule saisie : les autres stylos sont grisés pendant la lecture
      let ok = false;
      try { ok = await l.ouvrir(); } finally { occupe = false; ouverture = false; }
      if (!ok || !element.isConnected) { surDessin?.(); return false; }
    }
    enEdition = cle; modification = true; montrerErreur(null); dessiner();
    const champ = champs.get(cle);
    champ?.focus?.(); champ?.select?.();
    return true;
  }

  function modifier() {
    if (stylos) { void modifierChamp(modifiables.find((l) => !l.desactive && !l.sansStylo)?.cle); return; }
    if (modification || !modifiables.length || modifierBloque) return;
    modification = true; montrerErreur(null); dessiner();
    // Un bloc replié qui porte un champ à modifier s'ouvre : jamais de champs cachés (relecture du 05/12/2026).
    // Une colonne (NG2) : « Modifier » ouvre pour cet affichage seulement (`retenir: false`) : l'état retenu par la personne ne devient pas « ouvert pour toujours » ; son propre clic sur le titre, lui, se retient.
    if (groupes) for (const g of groupes) if (lignes.some((l) => l.modifiable && g.lignes.includes(l.cle))) g.bloc.ouvrir(disposition.uneColonne ? { retenir: false } : undefined);
    champs.values().next().value?.focus();
  }

  function annuler() {
    if (occupe) return;
    montrerErreur(null);
    if (creation) { surAnnuler?.(); return; }
    const quittee = enEdition;
    modification = false; enEdition = null; dessiner(); // la saisie est jetée : les champs repartent des valeurs d'origine au prochain « Modifier »
    if (stylos) element.querySelector(`[data-action="modifier-champ"][data-champ="${quittee}"]`)?.focus(); // le focus revient au stylo de la ligne quittée
    else bas.querySelector('[data-action="modifier-fiche"]')?.focus();
    surAnnuler?.();
  }

  async function enregistrer() {
    if (occupe || !modification || !surEnregistrer) return; // double clic : un seul envoi
    // Une date tapée à moitié se lit comme vide : elle ne doit jamais effacer la date enregistrée.
    if ([...champs.values()].some((c) => c.validity?.badInput)) { montrerErreur('Écris la date en entier (jour, mois, année).'); return; }
    const valeurs = Object.fromEntries([...champs].map(([cle, c]) => [cle, c.editeur ? c.editeur.valeur() : c.value.replace(/\s*[\r\n]+\s*/g, ' ').trim()])); // un texte collé sur plusieurs lignes devient une seule ligne
    occupe = true; montrerErreur(null);
    const boutons = () => (stylos ? element.querySelectorAll('.af-stylo-boutons button') : bas.querySelectorAll('button'));
    for (const b of boutons()) b.disabled = true;
    for (const c of champs.values()) c.disabled = true;
    let reste = false;
    try { reste = (await surEnregistrer(valeurs)) === false; } catch (e) { reste = true; montrerErreur(e instanceof Error && e.message ? e.message : MESSAGE_PAR_DEFAUT); }
    occupe = false;
    if (!element.isConnected) return; // l'appelant a déjà redessiné la fiche avec les nouvelles données
    if (reste) { // on reste en modification, la saisie est gardée
      for (const b of boutons()) b.disabled = false;
      for (const c of champs.values()) c.disabled = false;
      return;
    }
    if (!creation) { modification = false; enEdition = null; dessiner(); }
  }

  /** Stylos : la saisie en cours (ligne, texte tapé, phrase d'un refus, curseur), ou null. À lire AVANT que l'appelant remplace la fiche par une neuve. */
  function saisieEnCours() {
    const c = stylos && enEdition !== null ? champs.get(enEdition) : null;
    if (!c || c.editeur) return null; // une saisie propre à un écran (`editeur`) ne se recopie pas d'ici
    return { cle: enEdition, valeur: c.value, refus: erreur.textContent, avaitLeFocus: document.activeElement === c, debut: c.selectionStart, fin: c.selectionEnd };
  }
  /** Sur la fiche neuve : remet la ligne en saisie avec le texte tapé. Le focus revient après le redessin de l'écran (qui le pose sur le titre). */
  function reprendreSaisie(s) {
    if (!s || modification) return;
    void modifierChamp(s.cle); // sans lecture préalable (`ouvrir`), le champ est posé tout de suite
    const c = enEdition === s.cle ? champs.get(s.cle) : null;
    if (!c) return;
    c.value = s.valeur;
    c.dispatchEvent(new Event('input')); // le compteur et l'avertissement suivent le texte remis
    montrerErreur(s.refus);
    if (s.avaitLeFocus) queueMicrotask(() => { c.focus(); c.setSelectionRange?.(s.debut, s.fin); });
  }

  dessiner();
  return { element, modifier, modifierChamp, montrerErreur, saisieEnCours, reprendreSaisie, enModification: () => modification || ouverture };
}
