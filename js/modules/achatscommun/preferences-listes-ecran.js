// Préférences d'une personne pour UNE liste à vues, côté écran (spec vues, listes et onglets, PR P8) : le bouton « Colonnes » et « Enregistrer comme nouvelle vue » des pages à vues
// (Factures, Négociations, Prix et hausses). Un seul code pour les trois écrans : chacun donne son type de liste, ses colonnes, sa fonction `etatValide` et la façon de lire son état.
// LECTURE et ÉCRITURE : seulement par les trois fonctions de la porte posées par la migration 059 (lister_preferences_personnes, enregistrer_preference_personne,
// retirer_preference_personne) ; la personne vient de la porte, jamais de l'écran. La lecture est FACULTATIVE et la liste ne l'attend pas : si elle échoue, les colonnes par défaut
// s'affichent avec un ⓘ (M8) et la liste reste utilisable ; une écriture qui échoue est dite, et le choix reste appliqué sur l'écran.
// Règle de sûreté (relecture de la PR) : on n'écrit JAMAIS sans avoir lu. Tant que la lecture n'a pas réussi, une écriture relit d'abord ; si la relecture échoue, rien n'est écrit
// (sinon une préférence enregistrée que l'écran n'a pas pu lire serait remplacée ou retirée sans que la personne le sache). Une lecture lente ne remplace jamais une écriture plus récente.
import { toast, confirmer } from '../../os/ui.js';
import { clientBase } from '../../os/acces-base.js';
import { boutonColonnes, fenetreColonnes, fenetreNouvelleVue } from '../crm/barre-liste.js';
import {
  GENRE_COLONNES, GENRE_VUE, CLE_COLONNES, TITRE_MES_VUES, BULLE_COLONNES_ILLISIBLES, TEXTES_PREFERENCES, DETAIL_CONTENU_TROP_GROS, colonnesVisibles, contenuColonnes, contenuVue, contenuTropGros,
  deplacerLigne, apresChoixDeVue, colonnesDeVueFournie, defautDeLaVue, etatDeVue, idDeVuePerso, lignesFenetreColonnes, nomPropre, preferencesDeReponse, texteFiltreCache, texteTriCache, verifierNomVue,
} from './preferences-listes.js';

const RESUME_VUE = 'La vue garde les filtres, le tri et les colonnes que tu vois maintenant. La recherche n’est pas gardée.';
const RELECTURES_MAX = 5;

/**
 * `typeListe` : « facture », « negociation », « hausse » ; `colonnes` : [{ id, libelle }] (la première est le nom de la chose) ; `etatValide(etat)` : celle de la liste ;
 * `nomsFournis` : noms des vues fournies ; `lireEtat()` : l'objet d'état O1 de ce qu'on voit ; `raisonIllisible` : bulle d'une vue grisée (M9) ; `client` : le client de la base (se remplace dans les tests) ;
 * `pageDeDepart` : la page rangée dans une vue enregistrée (null, ou 0 pour une liste dont les pages se comptent à partir de 0) ; `colonneTriee()` : l'identifiant de la colonne du tri en cours (ou null).
 *  `vueFournie()` : la vue fournie en cours { id, colonnes? (ses colonnes par défaut) }.
 * `ecouter(f)` : `f(quoi)` est appelée quand l'écran doit se redessiner (`quoi` : 'colonnes', 'vues' ou 'vue-retiree').
 * `colonnesFiltrees()` (facultatif, PR Trésorerie D2) : les identifiants des colonnes qui portent un filtre actif ; la fenêtre « Colonnes » dit alors qu'un filtre sur une colonne cachée reste actif.
 */
export function creerPreferencesListe({ typeListe, colonnes, etatValide, nomsFournis = [], lireEtat, raisonIllisible = '', client = clientBase, pageDeDepart = null, colonneTriee = () => null, colonnesFiltrees = () => [], vueFournie, depart = null }) {
  // PERF1 · P1 : `depart` = les préférences déjà lues à la visite d'avant (instantané de l'écran) : les colonnes et « Mes vues » s'affichent tout de suite ; la lecture
  // (`charger`) a quand même lieu et remplace ces valeurs. Une écriture attend toujours une lecture réussie de CETTE visite (règle de sûreté ci-dessus).
  const dep = depart && typeof depart === 'object' ? depart : null;
  let choixListe = dep?.choixListe ?? null; // l'ancien choix de colonnes commun à toutes les vues (clé « defaut »), ou null
  let parVue = dep?.parVue ?? {}; // les choix de colonnes de chaque vue fournie (même clé « defaut »)
  let brut = dep?.brut ?? null; // le contenu de la clé « defaut » tel que lu (recopié à l'écriture)
  let vues = Array.isArray(dep?.vues) ? dep.vues : []; // les vues de la personne
  let active = null; // la vue de la personne affichée, ou null (une vue fournie)
  let lecture = 'attente'; // attente | lecture | ok | erreur
  let lectureEnCours = null; // la promesse de la lecture en cours (une seule à la fois)
  let ecritures = 0; // compte les écritures commencées et finies : une lecture qui en a croisé une est refaite
  let ecouteur = () => {};
  let vivant = true;
  const prevenir = (quoi) => { if (vivant) { try { ecouteur(quoi); } catch (e) { console.warn('Préférences de la liste : écran non redessiné', e?.message); } } };
  const base = () => (typeof client === 'function' ? client() : client);
  /** Une écriture par la porte : comptée au départ et à l'arrivée (réussie ou non), pour qu'une lecture qui la croise soit refaite. */
  let ecritureEnCours = Promise.resolve();
  function ecrire(fonction, args) {
    ecritures += 1;
    const p = (async () => { try { return await base().appeler(fonction, args); } finally { ecritures += 1; } })();
    ecritureEnCours = p.catch(() => {});
    return p;
  }
  const tropGros = (e) => e?.detail === DETAIL_CONTENU_TROP_GROS;

  const ids = () => {
    if (!active) return colonnesDeVueFournie(colonnes, { choixListe, parVue }, vueFournie());
    return active.choix ? colonnesVisibles(colonnes, active.choix, vueFournie()) : defautDeLaVue(colonnes, vueFournie());
  };
  const bouton = boutonColonnes({ auClic: () => { void ouvrirColonnes(); } });

  /**
   * Lit les préférences (une seule fois ; `forcer` relit). Jamais d'exception : en cas d'échec, colonnes par défaut et ⓘ. Rend vrai si les préférences sont lues.
   * Une réponse qui a croisé une écriture (partie ou finie pendant la lecture) est ancienne : elle n'est pas appliquée, la lecture est refaite.
   */
  function charger(forcer = false) {
    if (lectureEnCours) return lectureEnCours;
    if (lecture !== 'attente' && !forcer) return Promise.resolve(lecture === 'ok');
    lecture = 'lecture';
    lectureEnCours = (async () => {
      let reussi = false;
      try {
        let reponse = null;
        for (let tour = 0; tour < RELECTURES_MAX; tour += 1) {
          const avant = ecritures;
          reponse = await base().appeler('lister_preferences_personnes', { p_type_liste: typeListe });
          if (avant === ecritures && ecritures % 2 === 0) break; // aucune écriture croisée, aucune en cours
          reponse = null;
          await ecritureEnCours; // la lecture repart après l'écriture qu'elle a croisée
        }
        if (reponse === null) throw new Error('lecture croisée par des écritures');
        if (!vivant) return false;
        const lu = preferencesDeReponse(reponse, { typeListe, etatValide });
        choixListe = lu.colonnes; parVue = lu.parVue ?? {}; brut = lu.brut ?? null; vues = lu.vues; lecture = 'ok'; reussi = true;
        if (active) active = vues.find((v) => v.nom === active.nom && v.lisible) ?? null;
        bouton.majInfo('');
      } catch (e) {
        if (!vivant) return false;
        console.warn('Préférences de la liste : lecture impossible', e?.code ?? e?.message);
        lecture = 'erreur';
        bouton.majInfo(BULLE_COLONNES_ILLISIBLES);
      } finally { lectureEnCours = null; }
      prevenir('vues');
      return reussi;
    })();
    return lectureEnCours;
  }
  /** Avant toute écriture : les préférences doivent avoir été lues (sinon on relit ; faux si la relecture échoue : rien ne sera écrit). */
  const luesAvantEcriture = async () => (lecture === 'ok' && !lectureEnCours ? true : charger(true));

  async function ouvrirColonnes() {
    const triee = colonneTriee();
    const colonneDuTri = colonnes.find((c) => c.id === triee) ?? null;
    const fournie = vueFournie(); // la vue affichée à l'ouverture de la fenêtre
    const filtrees = colonnes.filter((c) => (colonnesFiltrees() ?? []).includes(c.id));
    const choisies = await fenetreColonnes({
      lignes: lignesFenetreColonnes(colonnes, ids()), parDefaut: () => lignesFenetreColonnes(colonnes, defautDeLaVue(colonnes, fournie)), deplacer: deplacerLigne,
      avertir: (visibles) => {
        const cachees = filtrees.filter((c) => !visibles.includes(c.id)).map((c) => c.libelle);
        return [colonneDuTri && !visibles.includes(colonneDuTri.id) ? texteTriCache(colonneDuTri.libelle) : '', cachees.length ? texteFiltreCache(cachees) : ''].filter(Boolean).join(' ');
      },
    });
    if (!choisies || !vivant) return;
    const contenu = contenuColonnes(colonnes, choisies);
    // Jamais d'écriture sans lecture réussie : on relit d'abord (ce qui est lu peut remplacer l'affichage) ; le choix de la personne s'applique ensuite, par-dessus.
    // Vue fournie : la ligne « defaut » est commune à toutes les vues, on la relit TOUJOURS avant d'écrire (un autre écran a pu y ranger le choix d'une autre vue).
    // Le choix s'affiche tout de suite, sans attendre cette relecture.
    if (!active && lecture === 'ok') { parVue = apresChoixDeVue(colonnes, { choixListe, parVue }, fournie, choisies).parVue; prevenir('colonnes'); }
    const lues = await (active ? luesAvantEcriture() : charger(true));
    if (!vivant) return;
    const vue = active;
    const suite = vue ? null : apresChoixDeVue(colonnes, { choixListe, parVue, brut }, fournie, choisies); // après la relecture : les choix des autres vues sont gardés
    const poser = () => { if (vue) vue.choix = contenu; else { parVue = suite.parVue; brut = suite.contenu; } prevenir('colonnes'); };
    if (!lues) { poser(); toast(TEXTES_PREFERENCES.colonnesNonEnregistrees, { type: 'erreur', duree: 8000 }); return; }
    const contenuDeLaVue = vue ? { etat: vue.etat, ...contenu } : null;
    if (vue && contenuTropGros(contenuDeLaVue)) { poser(); toast(TEXTES_PREFERENCES.vueTropGrosse, { type: 'erreur', duree: 8000 }); return; }
    if (suite?.contenu && contenuTropGros(suite.contenu)) { poser(); toast(TEXTES_PREFERENCES.colonnesNonEnregistrees, { type: 'erreur', duree: 8000 }); return; }
    poser();
    try {
      if (vue) await ecrire('enregistrer_preference_personne', { p_genre: GENRE_VUE, p_type_liste: typeListe, p_cle: vue.nom, p_contenu: contenuDeLaVue });
      else if (!suite.contenu) await ecrire('retirer_preference_personne', { p_genre: GENRE_COLONNES, p_type_liste: typeListe, p_cle: CLE_COLONNES });
      else await ecrire('enregistrer_preference_personne', { p_genre: GENRE_COLONNES, p_type_liste: typeListe, p_cle: CLE_COLONNES, p_contenu: suite.contenu });
    } catch (e) {
      console.warn('Préférences de la liste : colonnes non enregistrées', e?.code ?? e?.message);
      if (vivant) toast(vue && tropGros(e) ? TEXTES_PREFERENCES.vueTropGrosse : TEXTES_PREFERENCES.colonnesNonEnregistrees, { type: 'erreur', duree: 8000 });
    }
  }

  /** « + Enregistrer comme nouvelle vue… » : le nom, puis l'écriture ; la vue devient la vue affichée. */
  async function enregistrerNouvelle() {
    const etat = etatDeVue(lireEtat(), { pageDeDepart });
    const colonnesVues = ids();
    const refusDuNom = (saisi) => verifierNomVue(saisi, { nomsFournis, nomsPerso: vues.map((v) => v.nom) });
    let creee = null;
    const nom = await fenetreNouvelleVue({
      resume: RESUME_VUE,
      verifier: refusDuNom,
      enregistrer: async (saisi) => {
        // Jamais d'écriture sans lecture réussie : une de mes vues, non lue, pourrait porter ce nom et serait remplacée.
        if (!(await luesAvantEcriture())) return TEXTES_PREFERENCES.vuesNonLues;
        const refus = refusDuNom(saisi); // « Mes vues » vient peut-être d'être relue : le nom est revérifié
        if (refus) return refus;
        const propre = nomPropre(saisi);
        const contenu = contenuVue({ etat, colonnes, ids: colonnesVues, pageDeDepart });
        if (contenuTropGros(contenu)) return TEXTES_PREFERENCES.vueTropGrosse;
        try { await ecrire('enregistrer_preference_personne', { p_genre: GENRE_VUE, p_type_liste: typeListe, p_cle: propre, p_contenu: contenu }); } catch (e) {
          console.warn('Préférences de la liste : vue non enregistrée', e?.code ?? e?.message);
          return tropGros(e) ? TEXTES_PREFERENCES.vueTropGrosse : TEXTES_PREFERENCES.vueNonEnregistree;
        }
        creee = { id: idDeVuePerso(propre), nom: propre, etat: contenu.etat, choix: { colonnes: contenu.colonnes, connues: contenu.connues }, lisible: true };
        return null;
      },
    });
    if (!nom || !creee || !vivant) return;
    vues = [...vues.filter((v) => v.nom !== creee.nom), creee];
    active = creee;
    toast(TEXTES_PREFERENCES.vueEnregistree);
    prevenir('vues');
  }

  /** La corbeille d'une vue de « Mes vues » : confirmation, puis la vue est retirée (archivée dans la base). */
  async function retirer(id) {
    const vue = vues.find((v) => v.id === id);
    if (!vue) return;
    if (!(await confirmer('Retirer cette vue ?', `La vue « ${vue.nom} » ne sera plus dans « Mes vues ». Les lignes de la liste ne changent pas.`, { libelleOk: 'Retirer' })) || !vivant) return;
    try { await ecrire('retirer_preference_personne', { p_genre: GENRE_VUE, p_type_liste: typeListe, p_cle: vue.nom }); } catch (e) {
      console.warn('Préférences de la liste : vue non retirée', e?.code ?? e?.message);
      if (vivant) toast(TEXTES_PREFERENCES.vueNonRetiree, { type: 'erreur', duree: 8000 });
      return;
    }
    if (!vivant) return;
    vues = vues.filter((v) => v.id !== id);
    const etaitActive = active?.id === id;
    if (etaitActive) active = null;
    toast(TEXTES_PREFERENCES.vueRetiree);
    prevenir(etaitActive ? 'vue-retiree' : 'vues');
  }

  return {
    /** L'élément du bouton « Colonnes » (avec son ⓘ quand les préférences sont illisibles). */
    bouton: bouton.element,
    /** Les identifiants des colonnes à afficher, dans l'ordre. */
    ids,
    /** Le groupe « Mes vues » du bouton « Vue ▾ » (vide = non montré). */
    groupeMesVues: () => ({ titre: TITRE_MES_VUES, vues: vues.map((v) => ({ id: v.id, nom: v.nom, lisible: v.lisible, raison: raisonIllisible, retirable: true })) }),
    /** La vue de la personne d'un identifiant (lisible seulement), ou null. */
    vuePerso: (id) => vues.find((v) => v.id === id && v.lisible) ?? null,
    /** La vue de la personne affichée, ou null. */
    active: () => active,
    /** Pose (ou retire, avec null) la vue de la personne affichée. */
    activer: (vue) => { active = vue ?? null; },
    ecouter: (f) => { ecouteur = typeof f === 'function' ? f : () => {}; },
    /** Lance la lecture ; rend sa promesse (jamais rejetée : vrai si lue), qu'un écran peut attendre un court moment avant son premier dessin (PR Trésorerie D2). */
    charger: (forcer = false) => charger(forcer), enregistrerNouvelle, retirer,
    arreter: () => { vivant = false; },
    /** PERF1 · P1 : ce qui a été lu (pour l'instantané de l'écran), ou null tant que la lecture n'a pas réussi. */
    instantane: () => (lecture === 'ok' ? { choixListe, parVue, brut, vues } : null),
  };
}
