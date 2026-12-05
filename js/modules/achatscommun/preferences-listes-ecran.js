// Préférences d'une personne pour UNE liste à vues, côté écran (spec vues, listes et onglets, PR P8) : le bouton « Colonnes » et « Enregistrer comme nouvelle vue » des pages à vues
// (Factures, Négociations, Prix et hausses). Un seul code pour les trois écrans : chacun donne son type de liste, ses colonnes, sa fonction `etatValide` et la façon de lire son état.
// LECTURE et ÉCRITURE : seulement par les trois fonctions de la porte posées par la migration 059 (lister_preferences_personnes, enregistrer_preference_personne,
// retirer_preference_personne) ; la personne vient de la porte, jamais de l'écran. La lecture est FACULTATIVE et la liste ne l'attend pas : si elle échoue, les colonnes par défaut
// s'affichent avec un ⓘ (M8) et la liste reste utilisable ; une écriture qui échoue est dite, et le choix reste appliqué sur l'écran.
import { toast, confirmer } from '../../os/ui.js';
import { clientBase } from '../../os/acces-base.js';
import { boutonColonnes, fenetreColonnes, fenetreNouvelleVue } from '../crm/barre-liste.js';
import {
  GENRE_COLONNES, GENRE_VUE, CLE_COLONNES, TITRE_MES_VUES, BULLE_COLONNES_ILLISIBLES, TEXTES_PREFERENCES, colonnesVisibles, contenuColonnes, contenuVue, contenuTropGros,
  deplacerLigne, estChoixParDefaut, etatDeVue, idDeVuePerso, idsParDefaut, lignesFenetreColonnes, nomPropre, preferencesDeReponse, verifierNomVue,
} from './preferences-listes.js';

const RESUME_VUE = 'La vue garde les filtres, le tri et les colonnes que tu vois maintenant. La recherche n’est pas gardée.';

/**
 * `typeListe` : « facture », « negociation », « hausse » ; `colonnes` : [{ id, libelle }] (la première est le nom de la chose) ; `etatValide(etat)` : celle de la liste ;
 * `nomsFournis` : noms des vues fournies ; `lireEtat()` : l'objet d'état O1 de ce qu'on voit ; `raisonIllisible` : bulle d'une vue grisée (M9) ; `client` : le client de la base (se remplace dans les tests).
 * `ecouter(f)` : `f(quoi)` est appelée quand l'écran doit se redessiner (`quoi` : 'colonnes', 'vues' ou 'vue-retiree').
 */
export function creerPreferencesListe({ typeListe, colonnes, etatValide, nomsFournis = [], lireEtat, raisonIllisible = '', client = clientBase }) {
  let choixListe = null; // le choix de colonnes de la liste (clé « defaut »), ou null = colonnes par défaut
  let vues = []; // les vues de la personne
  let active = null; // la vue de la personne affichée, ou null (une vue fournie)
  let lecture = 'attente'; // attente | ok | erreur
  let ecouteur = () => {};
  let vivant = true;
  const prevenir = (quoi) => { if (vivant) { try { ecouteur(quoi); } catch (e) { console.warn('Préférences de la liste : écran non redessiné', e?.message); } } };
  const base = () => (typeof client === 'function' ? client() : client);

  const choixCourant = () => (active ? active.choix : choixListe);
  const ids = () => colonnesVisibles(colonnes, choixCourant());
  const bouton = boutonColonnes({ auClic: () => { void ouvrirColonnes(); } });

  /** Lit les préférences (une seule fois ; `forcer` relit). Jamais d'exception : en cas d'échec, colonnes par défaut et ⓘ. */
  async function charger(forcer = false) {
    if (lecture !== 'attente' && !forcer) return;
    lecture = 'lecture';
    try {
      const lu = preferencesDeReponse(await base().appeler('lister_preferences_personnes', { p_type_liste: typeListe }), { typeListe, etatValide });
      if (!vivant) return;
      choixListe = lu.colonnes; vues = lu.vues; lecture = 'ok';
      if (active) active = vues.find((v) => v.nom === active.nom && v.lisible) ?? null;
      bouton.majInfo('');
    } catch (e) {
      if (!vivant) return;
      console.warn('Préférences de la liste : lecture impossible', e?.code ?? e?.message);
      lecture = 'erreur';
      bouton.majInfo(BULLE_COLONNES_ILLISIBLES);
    }
    prevenir('vues');
  }

  async function ouvrirColonnes() {
    const choisies = await fenetreColonnes({ lignes: lignesFenetreColonnes(colonnes, ids()), parDefaut: () => lignesFenetreColonnes(colonnes, idsParDefaut(colonnes)), deplacer: deplacerLigne });
    if (!choisies || !vivant) return;
    const contenu = contenuColonnes(colonnes, choisies);
    const choix = { colonnes: contenu.colonnes, connues: contenu.connues };
    const vue = active;
    // Le choix s'applique tout de suite ; l'enregistrement suit (un échec est dit, le choix reste sur l'écran).
    if (vue) { vue.choix = choix; } else { choixListe = choix; }
    prevenir('colonnes');
    try {
      if (vue) await base().appeler('enregistrer_preference_personne', { p_genre: GENRE_VUE, p_type_liste: typeListe, p_cle: vue.nom, p_contenu: { etat: vue.etat, ...contenu } });
      else if (estChoixParDefaut(colonnes, choisies)) await base().appeler('retirer_preference_personne', { p_genre: GENRE_COLONNES, p_type_liste: typeListe, p_cle: CLE_COLONNES });
      else await base().appeler('enregistrer_preference_personne', { p_genre: GENRE_COLONNES, p_type_liste: typeListe, p_cle: CLE_COLONNES, p_contenu: contenu });
      if (vivant && lecture === 'erreur') { lecture = 'ok'; bouton.majInfo(''); }
    } catch (e) {
      console.warn('Préférences de la liste : colonnes non enregistrées', e?.code ?? e?.message);
      if (vivant) toast(TEXTES_PREFERENCES.colonnesNonEnregistrees, { type: 'erreur', duree: 8000 });
    }
  }

  /** « + Enregistrer comme nouvelle vue… » : le nom, puis l'écriture ; la vue devient la vue affichée. */
  async function enregistrerNouvelle() {
    const etat = etatDeVue(lireEtat());
    const colonnesVues = ids();
    let creee = null;
    const nom = await fenetreNouvelleVue({
      resume: RESUME_VUE,
      verifier: (saisi) => verifierNomVue(saisi, { nomsFournis, nomsPerso: vues.map((v) => v.nom) }),
      enregistrer: async (saisi) => {
        const propre = nomPropre(saisi);
        const contenu = contenuVue({ etat, colonnes, ids: colonnesVues });
        if (contenuTropGros(contenu)) return TEXTES_PREFERENCES.vueTropGrosse;
        try { await base().appeler('enregistrer_preference_personne', { p_genre: GENRE_VUE, p_type_liste: typeListe, p_cle: propre, p_contenu: contenu }); } catch (e) {
          console.warn('Préférences de la liste : vue non enregistrée', e?.code ?? e?.message);
          return TEXTES_PREFERENCES.vueNonEnregistree;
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
    try { await base().appeler('retirer_preference_personne', { p_genre: GENRE_VUE, p_type_liste: typeListe, p_cle: vue.nom }); } catch (e) {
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
    charger, enregistrerNouvelle, retirer,
    arreter: () => { vivant = false; },
  };
}
