// Gabarit « Historique » COMMUN (H1, 17/12/2026, décision 2 de Jérôme : « un gabarit réutilisable historique entre tous les modules », dessins historique-3 et historique-5 validés).
// Il ne connaît AUCUN module : chaque module lui donne sa source (`lire`), ses mots (`enMots`, `qui`, `objet`), ses filtres et, s'il le veut, son « Défaire » (une porte qui existe).
// Forme reprise du Journal des modifications (js/os/journal.js) : en-tête avec compteur et « Actualiser », barre commune (recherche, « Filtres », « Période »), tableau, pied « plus anciens ».
// Colonnes : Quand · Qui · Sur quoi · Ce qui s'est passé · (action). Le serveur décide « défaisable » : l'écran ne fait que lire `defaisable`.
// Ordinateur seulement (décision du 01/12/2026) : aucune règle pour le téléphone. La logique pure est dans historique-gabarit-logique.js (testée sans navigateur).
import { h, icone, remplir, confirmer, toast, iconeInfo, valeurManquante, dialogue } from './ui.js';
import { listeACases, enListeDeroulante } from './liste-a-cases.js';
import { barreListe, enteteListe, boutonFiltres } from '../modules/crm/barre-liste.js';
import { menuPeriodes, calculerPeriode, jourTexte, PERSONNALISE } from './periodes.js';
import * as G from './historique-gabarit-logique.js';

/** Textes du gabarit (un module peut en remplacer par `textes`). */
export const TEXTES_HISTORIQUE = Object.freeze({
  actualiser: 'Actualiser',
  colonnes: Object.freeze(['Quand', 'Qui', 'Sur quoi', 'Ce qui s’est passé']),
  actions: 'Actions',
  defaire: 'Défaire',
  defait: 'défait',
  titreConfirmer: 'Défaire ce changement ?',
  defaitOk: 'Changement défait',
  plusAnciens: 'Charger les changements plus anciens',
  videAujourdhui: 'Rien n’a été changé aujourd’hui.',
  voirSemaine: 'Voir la semaine courante',
  videPeriode: 'Rien n’a été changé sur cette période.',
  videFiltre: 'Rien à afficher avec ces filtres. Décoche un filtre.',
  toutEffacer: 'Tout effacer',
  erreur: 'L’historique n’a pas pu être lu. Vérifie ta connexion, puis clique sur « Réessayer ».',
  reessayer: 'Réessayer',
  personneAbsente: 'Fait par le logiciel, pas par une personne.',
  du: 'Du',
  au: 'Au',
  datesInvalides: `Choisis une date « Du » puis une date « Au » (${G.JOURS_MAX_HISTORIQUE} jours d’écart au plus).`,
});
export const TAILLE_PAGE_HISTORIQUE = 100;

/** La feuille du gabarit, chargée au premier affichage (comme feuille-excel.js) : index.html ne change pas. */
export function ajouterFeuilleHistorique() {
  if (document.querySelector('link[data-feuille-historique]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = new URL('../../css/historique-gabarit.css', import.meta.url).href;
  l.dataset.feuilleHistorique = 'historique';
  document.head.append(l);
}

const neud = (x) => (x instanceof Node ? x : document.createTextNode(String(x ?? '')));
/** Des morceaux (texte ou nœud) séparés par « · ». */
const joindre = (morceaux) => morceaux.flatMap((m, i) => (i ? [' · ', neud(m)] : [neud(m)]));

/**
 * Monte l'écran dans `conteneur` et rend la fonction d'arrêt.
 * Options : titre, rechercheAide, lire({ du, au, avant, limite }) → { entrees, curseur, fini }, enMots(e) → { phrase, barre }, qui(e) → { personne, canal },
 * objet(e) → { nom, details, ouvrir }, texteRecherche(e), defaire(e) (facultatif : sans lui, pas de colonne d'action), phraseDefaire(e), bulleNonDefaisable(e), refusDefaire(erreur),
 * demanderDefaire(e) (facultatif, H2 : REMPLACE la confirmation simple quand il existe ; rend false = abandon, true = confirmé (le gabarit appelle `defaire`), 'fait' = le module a déjà
 * tout fait lui-même (une fenêtre qui reste ouverte sur un refus de la porte) : le gabarit relit seulement),
 * `enMots(e)` peut aussi rendre `apres` : des morceaux (texte ou nœud) posés APRÈS la phrase, jamais barrés (H2 : « valeur lue : – ⓘ »),
 * filtres [{ cle, libelle, options(entreesChargees), garde(e, cochees) }], textes, erreurSpeciale(erreur) → null | { texte, reessayer, acces }, surAcces() (l'écran d'accès du module,
 * appelé quand `erreurSpeciale` dit `acces`), memoire { lire, ecrire }, maintenant.
 */
export function creerEcranHistorique(conteneur, {
  titre = 'Historique', rechercheAide = 'Rechercher', lire, enMots, qui, objet, texteRecherche = () => '', defaire = null, phraseDefaire = () => '', bulleNonDefaisable = () => null,
  refusDefaire = () => '', demanderDefaire = null, filtres = [], textes = {}, erreurSpeciale = () => null, surAcces = null, memoire = null, maintenant = () => new Date(),
}) {
  ajouterFeuilleHistorique();
  const T = { ...TEXTES_HISTORIQUE, ...textes };
  let vivant = true;
  let numero = 0;
  let enCours = false;
  let enDefaire = false;
  let entrees = [];
  let curseur = null;
  let fini = false;
  let etat = 'chargement';   // chargement | pret | erreur | special
  let special = null;
  let erreurSuite = false;   // la page suivante n'a pas pu être lue (les entrées déjà là restent)

  // Les critères : relus de la mémoire de la session ; une période toute faite est recalculée (« Aujourd'hui » reste aujourd'hui).
  const lu = memoire?.lire?.() ?? null;
  const criteres = { periode: 'aujourdhui', du: '', au: '', recherche: '', choix: G.choixVides(filtres) };
  if (lu && typeof lu === 'object') {
    criteres.recherche = typeof lu.recherche === 'string' ? lu.recherche : '';
    for (const f of filtres) criteres.choix[f.cle] = Array.isArray(lu.choix?.[f.cle]) ? [...lu.choix[f.cle]] : [];
    // H2 (décision 12, 92 jours) : « 12 derniers mois », « Année courante » et des dates de plus de 92 jours gardées d'avant sont IGNORÉES : retour à « Aujourd'hui ».
    if (lu.periode === PERSONNALISE && G.plageValide(lu.du, lu.au)) Object.assign(criteres, { periode: PERSONNALISE, du: lu.du, au: lu.au });
    else if (typeof lu.periode === 'string' && G.periodeGardeePermise(lu.periode) && calculerPeriode(lu.periode, maintenant())) criteres.periode = lu.periode;
  }
  // H2 (constat F3 de la relecture Fable de H1) : une période toute faite est RECALCULÉE à chaque lecture depuis le début, jamais figée au montage ; `jourDuPoste` = le jour qui a servi à la calculer.
  let jourDuPoste = '';
  const recalculerPeriode = (date = maintenant()) => {
    if (criteres.periode === PERSONNALISE) return;
    Object.assign(criteres, calculerPeriode(criteres.periode, date));
    jourDuPoste = jourTexte(date);
  };
  recalculerPeriode();
  const memoriser = () => memoire?.ecrire?.({ periode: criteres.periode, du: criteres.du, au: criteres.au, recherche: criteres.recherche, choix: { ...criteres.choix } });

  // ————— l'en-tête et la barre (construits une fois : la recherche garde le focus) —————
  const compteur = h('span', { class: 'historique-compteur', 'aria-live': 'polite', dataset: { role: 'compteur' } });
  const boutonActualiser = h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'actualiser-historique' }, onclick: () => charger(true) }, icone('refresh-cw', { taille: 16 }), T.actualiser);
  const entete = enteteListe({ titre, compteur, actions: [boutonActualiser] });
  entete.classList.add('historique-tete');
  const bouton = boutonFiltres({ auClic: ouvrirFiltres });

  const champDu = h('input', { type: 'date', class: 'champ champ-petit', 'aria-label': T.du, value: criteres.du, dataset: { role: 'historique-du' }, onchange: datesTapees });
  const champAu = h('input', { type: 'date', class: 'champ champ-petit', 'aria-label': T.au, value: criteres.au, dataset: { role: 'historique-au' }, onchange: datesTapees });
  const dates = h('span', { class: 'historique-dates', dataset: { role: 'historique-dates' } },
    h('label', { class: 'bloc-champ' }, h('span', { class: 'etiquette-borne' }, T.du), champDu),
    h('label', { class: 'bloc-champ' }, h('span', { class: 'etiquette-borne' }, T.au), champAu));
  const aideDates = h('p', { class: 'aide historique-aide-dates', role: 'status', hidden: true, dataset: { role: 'historique-dates-invalides' } }, T.datesInvalides);
  const menu = menuPeriodes({ de: criteres.du, a: criteres.au, maintenant, exclure: G.PERIODES_EXCLUES, ecrire: (du, au) => changerPeriode(menu.choix.value, du, au) });
  menu.choix.value = criteres.periode;
  menu.choix.addEventListener('change', () => {
    if (menu.choix.value !== PERSONNALISE) return;   // une période toute faite passe par `ecrire` (relit la liste)
    criteres.periode = PERSONNALISE;
    champDu.value = criteres.du;
    champAu.value = criteres.au;
    majDates();
    memoriser();
  });
  const zonePastilles = h('div', { class: 'pastilles-actives', dataset: { role: 'pastilles' } });
  const barre = barreListe({
    recherche: { placeholder: rechercheAide, libelleAria: rechercheAide, valeur: criteres.recherche, surSaisie: (v) => { criteres.recherche = v; memoriser(); rendre(); } },
    elements: { filtres: [bouton.element, menu.element, dates], pastilles: zonePastilles },
  });
  const zone = h('div', { class: 'historique-zone', dataset: { role: 'historique-zone' } });
  const pied = h('div', { class: 'historique-pied', dataset: { role: 'historique-pied' } });
  remplir(conteneur, entete, barre.element, aideDates, zone, pied);
  majDates();

  function majDates() { dates.hidden = criteres.periode !== PERSONNALISE; }
  function changerPeriode(periode, du, au) {
    Object.assign(criteres, { periode, du, au });
    champDu.value = du;
    champAu.value = au;
    aideDates.hidden = true;
    majDates();
    memoriser();
    charger(true);
  }
  function datesTapees() {
    if (!G.plageValide(champDu.value, champAu.value)) { aideDates.hidden = false; return; }
    aideDates.hidden = true;
    Object.assign(criteres, { periode: PERSONNALISE, du: champDu.value, au: champAu.value });
    memoriser();
    charger(true);
  }
  function toutEffacer() {
    criteres.recherche = '';
    criteres.choix = G.choixVides(filtres);
    barre.champ.value = '';
    memoriser();
    rendre();
  }

  async function ouvrirFiltres() {
    // La fenêtre « Filtres » : même balisage, mêmes boutons et même liste à cases que la fenêtre commune (js/modules/crm/filtres.js, partie « cases »), construite ici avec les
    // briques de js/os : un module qui se sert du gabarit ne doit importer aucun fichier du CRM hors de la barre commune (verrou « C13 » de ses tests).
    const c = Object.fromEntries(filtres.map((f) => [f.cle, [...(criteres.choix[f.cle] ?? [])]]));
    const corps = h('div', { class: 'pile filtres-corps' });
    for (const f of filtres) {
      const options = f.options(entrees);
      if (!options.length) continue;
      const titre = h('legend', { class: 'etiquette' }, f.libelle);
      if (enListeDeroulante(options.length)) {
        const liste = listeACases({ libelle: f.libelle, cle: f.cle, options, choisis: c[f.cle], surChange: (valeurs) => { c[f.cle] = valeurs; } });
        corps.append(h('fieldset', { class: 'groupe-cases', dataset: { groupe: f.cle } }, titre, liste.element));
        continue;
      }
      corps.append(h('fieldset', { class: 'groupe-cases', dataset: { groupe: f.cle } }, titre, h('div', { class: 'cases' }, options.map((o) => h('label', { class: 'case' },
        h('input', { type: 'checkbox', checked: c[f.cle].includes(o.valeur), dataset: { cle: f.cle, valeur: o.valeur },
          onchange: (e) => { c[f.cle] = e.target.checked ? [...c[f.cle], o.valeur] : c[f.cle].filter((v) => v !== o.valeur); } }), o.libelle)))));
    }
    const r = await dialogue({ titre: 'Filtres', classe: 'dialogue-formulaire dialogue-filtres', contenu: corps,
      boutons: [{ libelle: T.toutEffacer, valeur: 'effacer' }, { libelle: 'Appliquer', valeur: 'appliquer', style: 'principal' }] });
    if (!vivant || (r !== 'effacer' && r !== 'appliquer')) return;
    criteres.choix = r === 'effacer' ? G.choixVides(filtres) : c;
    memoriser();
    rendre();
  }

  // ————— la lecture —————
  async function charger(depuisLeDebut, { corrige = false } = {}) {
    const n = ++numero;
    enCours = true;
    erreurSuite = false;
    if (depuisLeDebut) {
      entrees = []; curseur = null; fini = false; etat = 'chargement'; special = null;
      if (!corrige && criteres.periode !== PERSONNALISE) { recalculerPeriode(); champDu.value = criteres.du; champAu.value = criteres.au; }   // « Actualiser » après minuit : le jour réel
    }
    rendre();
    try {
      const r = await lire({ du: criteres.du, au: criteres.au, avant: depuisLeDebut ? null : curseur, limite: TAILLE_PAGE_HISTORIQUE });
      if (!vivant || n !== numero) return;
      // H2 (F3) : la réponse porte le jour du SERVEUR ; si l'horloge du poste en diffère, la période toute faite est recalculée avec le jour du serveur et la liste relue UNE fois (jamais deux).
      const jourServeur = typeof r?.aujourdhui === 'string' ? r.aujourdhui : '';
      if (depuisLeDebut && !corrige && criteres.periode !== PERSONNALISE && jourServeur && jourServeur !== jourDuPoste && G.dateDuJour(jourServeur)) {
        recalculerPeriode(G.dateDuJour(jourServeur));
        champDu.value = criteres.du; champAu.value = criteres.au;
        memoriser();
        return charger(true, { corrige: true });
      }
      entrees = G.fusionnerPages(depuisLeDebut ? [] : entrees, Array.isArray(r?.entrees) ? r.entrees : []);
      curseur = typeof r?.curseur === 'string' && r.curseur ? r.curseur : null;
      fini = r?.fini === true || curseur === null;
      etat = 'pret';
    } catch (err) {
      if (!vivant || n !== numero) return;
      const sp = erreurSpeciale(err) ?? null;
      enCours = false;
      if (sp?.acces && typeof surAcces === 'function') { vivant = false; surAcces(); return; }
      if (depuisLeDebut || etat !== 'pret') { etat = sp ? 'special' : 'erreur'; special = sp; } else erreurSuite = true;
    }
    if (n === numero) enCours = false;
    rendre();
  }

  async function lancerDefaire(e, b) {
    if (enDefaire) return;
    enDefaire = true;   // verrou posé AVANT la confirmation : deux clics rapprochés n'ouvrent qu'une fenêtre (relecture Opus du 17/12)
    b.disabled = true;
    const oui = demanderDefaire ? await demanderDefaire(e) : await confirmer(T.titreConfirmer, phraseDefaire(e), { libelleOk: T.defaire });
    if (!oui || !vivant) { enDefaire = false; b.disabled = false; return; }
    try {
      if (oui !== 'fait') {   // 'fait' : le module a déjà écrit lui-même (sa fenêtre et son message) ; le gabarit relit seulement
        await defaire(e);
        toast(T.defaitOk, { type: 'succes' });
      }
    } catch (err) {
      toast(refusDefaire(err), { type: 'erreur' });
    } finally {
      enDefaire = false;
    }
    if (vivant) charger(true);   // relue dans les deux cas : la base a pu changer entre la lecture et le clic
  }

  // ————— le dessin —————
  function ligneEntree(e) {
    const mots = enMots(e) ?? { phrase: '', barre: false };
    const q = qui(e) ?? {};
    const o = objet(e) ?? {};
    const nom = typeof o.nom === 'string' && typeof o.ouvrir === 'function'
      ? h('button', { type: 'button', class: 'historique-lien', dataset: { role: 'ouvrir' }, onclick: () => o.ouvrir() }, o.nom)
      : neud(o.nom ?? '');
    const details = Array.isArray(o.details) ? o.details.filter((x) => x !== null && x !== undefined && x !== '') : [];
    const phrase = mots.barre
      ? [h('s', {}, mots.phrase), ' ', h('span', { class: 'historique-defait', dataset: { role: 'defait' } }, T.defait)]
      : [mots.phrase];
    if (Array.isArray(mots.apres) && mots.apres.length) phrase.push(...mots.apres.map(neud));
    let action = null;
    if (defaire) {
      if (e.defaisable === true) {
        const b = h('button', { type: 'button', class: 'bouton bouton-petit bouton-secondaire', dataset: { role: 'defaire' } }, icone('undo-2', { taille: 14 }), T.defaire);
        b.addEventListener('click', () => lancerDefaire(e, b));
        action = b;
      } else if (e.defait !== true) action = iconeInfo(bulleNonDefaisable(e), T.defaire);
    }
    return h('tr', { class: 'historique-ligne', dataset: { historique: e.id } },
      h('td', { class: 'historique-quand', dataset: { libelle: T.colonnes[0], role: 'quand' } }, G.heureDe(e.quand)),
      h('td', { class: 'historique-qui', dataset: { libelle: T.colonnes[1], role: 'qui' } },
        h('div', { dataset: { role: 'personne' } }, q.personne ? q.personne : valeurManquante(T.personneAbsente, T.colonnes[1])),
        q.canal ? h('div', { class: 'historique-canal', dataset: { role: 'canal' } }, q.canal) : null),
      h('td', { class: 'historique-sur-quoi', dataset: { libelle: T.colonnes[2], role: 'sur-quoi' } },
        h('div', { class: 'historique-nom', dataset: { role: 'nom' } }, nom),
        details.length ? h('div', { class: 'historique-details', dataset: { role: 'details' } }, ...joindre(details)) : null),
      h('td', { class: 'historique-phrase', dataset: { libelle: T.colonnes[3], role: 'phrase' } }, ...phrase),
      defaire ? h('td', { class: 'historique-action', dataset: { role: 'action' } }, action) : null);
  }

  function blocVide(texte, boutonLibelle = null, auClic = null, alerte = false) {
    return h('div', { class: 'etat-vide historique-vide', role: alerte ? 'alert' : 'status', dataset: { etat: alerte ? 'erreur' : 'vide' } },
      h('p', {}, ...(alerte ? [icone('triangle-alert', { taille: 18 }), ' '] : []), texte),
      boutonLibelle ? h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'historique-vide' }, onclick: auClic }, ...(alerte ? [icone('refresh-cw', { taille: 16 })] : []), boutonLibelle) : null);
  }

  function rendre() {
    if (!vivant) return;
    bouton.majCompte(G.nbCasesCochees(criteres.choix));
    const pastilles = G.pastillesActives(filtres, criteres.choix, entrees);
    remplir(zonePastilles,
      ...pastilles.map((p) => h('span', { class: 'pastille-filtre', dataset: { cle: p.cle, valeur: p.valeur } }, p.libelle,
        h('button', { type: 'button', class: 'pastille-retrait', 'aria-label': `Retirer le filtre : ${p.libelle}`, onclick: () => { criteres.choix = G.retirerCase(criteres.choix, p.cle, p.valeur); memoriser(); rendre(); } }, icone('x', { taille: 12 })))),
      pastilles.length > 1 || (pastilles.length && criteres.recherche) ? h('button', { type: 'button', class: 'bouton bouton-discret bouton-petit', dataset: { action: 'tout-effacer' }, onclick: toutEffacer }, T.toutEffacer) : null);

    if (etat === 'chargement') {
      remplir(compteur, '');
      remplir(zone, h('div', { class: 'chargement-bloc', role: 'status', dataset: { etat: 'chargement' } }, h('span', { class: 'rond-chargement' })));
      remplir(pied);
      return;
    }
    if (etat === 'erreur' || etat === 'special') {
      remplir(compteur, '');
      const texte = etat === 'special' ? special.texte : T.erreur;
      const reessayer = etat === 'erreur' || special?.reessayer === true;
      remplir(zone, blocVide(texte, reessayer ? T.reessayer : null, () => charger(true), true));
      remplir(pied);
      return;
    }
    const filtre = G.filtreActif(criteres);
    const visibles = G.filtrerEntrees(entrees, criteres, { texteRecherche, filtres });
    remplir(compteur, G.texteCompteur(visibles.length, entrees.length, filtre));
    if (!visibles.length) {
      const cas = G.casVide({ filtre, periode: criteres.periode });
      remplir(zone, cas === 'filtre' ? blocVide(T.videFiltre, T.toutEffacer, toutEffacer)
        : cas === 'aujourdhui' ? blocVide(T.videAujourdhui, T.voirSemaine, () => { menu.choix.value = 'semaine'; const p = calculerPeriode('semaine', maintenant()); changerPeriode('semaine', p.du, p.au); })
          : blocVide(T.videPeriode));
    } else {
      const largeur = defaire ? 5 : 4;
      const corps = [];
      for (const g of G.grouperParJour(visibles)) {
        corps.push(h('tr', { class: 'historique-jour', dataset: { jour: g.jour } }, h('th', { scope: 'colgroup', colSpan: largeur }, g.titre)));
        for (const e of g.entrees) corps.push(ligneEntree(e));
      }
      remplir(zone, h('table', { class: 'tableau tableau-historique' },
        h('thead', {}, h('tr', {}, ...T.colonnes.map((t) => h('th', { scope: 'col' }, h('span', { class: 'tri' }, t))),
          defaire ? h('th', { scope: 'col', class: 'historique-action' }, h('span', { class: 'sr-only' }, T.actions)) : null)),
        h('tbody', {}, ...corps)));
    }
    if (!entrees.length) { remplir(pied); return; }
    if (erreurSuite) {
      remplir(pied, blocVide(T.erreur, T.reessayer, () => charger(false), true));
      return;
    }
    remplir(pied, fini ? h('p', { class: 'aide', dataset: { role: 'tout-charge' } }, G.texteToutCharge(entrees.length))
      : h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'historique-plus' }, disabled: enCours, onclick: () => charger(false) }, T.plusAnciens));
  }

  charger(true);
  return () => { vivant = false; };
}
