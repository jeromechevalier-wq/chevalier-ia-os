// M16 (11/12/2026) : les morceaux d'écran de la correction à la main, posés sur la page « Examiner » : un crayon par champ, la saisie à la place de la valeur (Entrée
// enregistre, Échap annule), la valeur lue proposée quand on efface, « + Ajouter une ligne », les avertissements (jamais bloquants) et l'historique replié en bas.
// Aucune marque « corrigé » sur une ligne ni sur un champ ; aucun bouton « retirer » (on efface la désignation et on met les montants à 0).
// La logique est dans corrections-logique.js ; les lectures et les gestes (par la porte) dans corrections-donnees.js. Après chaque écriture, la fiche est relue.
import { TEXTES_SANS_VALIDATION } from '../achatscommun/sans-validation.js';
import { h, icone, iconeInfo, valeurManquante, confirmer, toast } from '../../os/ui.js';
import { lien } from '../../os/router.js';
import { DUREE_MESSAGE } from './logique.js';
import {
  CHAMPS_ENTETE, CHAMPS_LIGNE, afficherValeur, versSaisie, lireSaisie, inchange, demandeReouverture, correctionEnVigueur, lectureDeLigne,
  avertissements, phraseErreur, lignesHistorique, PHRASE_BASE_PAS_A_JOUR, PHRASE_SOUCI, phraseRouvrir, PHRASE_ROUVRIR_AJOUT, phraseAnnulerRejet, PHRASE_ANNULER_REJET_AJOUT, ajoutDeLignePossible, PHRASE_ACCEPTEE, TITRE_CONFIRMATION_COMPTE, TEXTE_CONFIRMATION_COMPTE, PHRASE_HISTORIQUE_ABSENT,
  PHRASE_HISTORIQUE_PANNE, BULLE_NON_CONSERVE, BULLE_AJOUTEE, BULLE_NON_LU, BULLE_NEGOCIATION,
} from './corrections-logique.js';
import { ligneBloquee, permisSurLigneBloquee } from '../achatscommun/correction-suivis.js';
import { boutonCrayon, crayonGrise, gererTouches, morceauxValeurLue } from '../achatscommun/crayon.js';
import { phraseSansEtiquette, phraseRapprochee, PHRASE_CHOIX_FOURNISSEUR, MESSAGE_ETIQUETTE_POSEE, MESSAGE_ETIQUETTE_RETIREE, phraseRefusEtiquette, BULLE_ETIQUETTES_PANNE,
  BULLE_ETIQUETTES_ABSENTES, BULLE_LIGNE_NON_RELIEE } from '../achatscommun/nature-ligne.js';
/** Plafond de la relecture « occupée » qui suit une correction (relecture Fable de la PR 1311) : au-delà, la page est rendue avec « Réessayer ». */
export const DELAI_RELECTURE_MAX_MS = 30000;

const VIDES = new Set(['', '–', '-', '—']);

// LF-a : un refus de la case « Article » dit sa phrase ; une panne technique dit le repli (`phraseRefusEtiquette`, partagée avec la liste Articles depuis LF-c).

/**
 * `page` (donnée par l'Examiner) : { d(), occupe(), poserOccupe(v), vivant(), redessiner(), relire(), rouvrir(), gestes(), choisirNature(articleId, nature), surSirenCorrige(),
 *   rangeeDoublon(autreId) (A21 : les trois boutons sous l'alerte « porte déjà ce numéro », ou null) }.
 */
export function creerCorrections(page) {
  let edition = null; // { genre: 'entete' | 'ligne' | 'rouvrir', champ, ligneId, saisies, initiales, erreurs, erreur, semblables, appliquer, focus }
  let codes = []; // avertissements rendus par la porte à la dernière écriture
  let autreFacture = null;
  let lot = null; // { lotId, nombre } : « 4 lignes mises à jour · Annuler pour ces 4 lignes »
  let erreurLignes = '';
  let ajoutIndisponible = false;
  let historiqueOuvert = false;

  const corr = () => page.d()?.correction ?? null;
  const facture = () => page.d().f;
  const raisonIndisponible = (etat) => (etat === 'ok' ? null : etat === 'panne' ? PHRASE_SOUCI : PHRASE_BASE_PAS_A_JOUR);
  const raisonEntete = () => raisonIndisponible(corr()?.disponible ?? 'absente');
  const raisonLignes = () => raisonEntete() ?? raisonIndisponible(corr()?.lignesEtat ?? 'absente');

  // ---------------------------------------------------------------- petits morceaux
  // Le crayon et sa version grisée viennent du commun (achatscommun/crayon.js), partagés avec le Prévisionnel.
  const crayon = (nom, onclick, donnees) => boutonCrayon(nom, onclick, donnees, { occupe: page.occupe() });
  // Facture REJETÉE : le bouton est « Annuler le rejet » (la page ouvre la fenêtre de l'annulation), jamais « Rouvrir » (l'ancienne porte vide l'agence et le chantier).
  const rejetee = () => facture()?.statut === 'refusee';
  const phraseA = (...libelles) => (rejetee() ? phraseAnnulerRejet(...libelles) : phraseRouvrir(...libelles));
  // PR B2 : interrupteur « sans validation » allumé : la réouverture n'existe plus (la porte la refuse) ; la case le dit, sans bouton (correction de la référence et de l'unité : PR B1b).
  const sansRouvrir = () => !rejetee() && page.sansValidation?.() === true;
  const blocRouvrir = (phrase, phraseSans = null) => sansRouvrir() ? h('div', { class: 'corr-rouvrir', role: 'note', dataset: { role: 'pas-modifiable' } }, h('span', {}, phraseSans ?? phrase)) : h('div', { class: 'corr-rouvrir', role: 'note', dataset: { role: 'a-rouvrir' } }, h('span', {}, phrase),
    h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', disabled: page.occupe(), dataset: { action: 'rouvrir-pour-corriger' }, onclick: () => { edition = null; page.rouvrir(); } }, rejetee() ? 'Annuler le rejet' : 'Rouvrir'));

  const fermer = () => { edition = null; page.redessiner(); };
  const touches = (e, enregistrer) => gererTouches(e, { enregistrer, annuler: fermer });

  /**
   * Facture qui compte : la personne confirme AVANT l'écriture. A4 « fiche sans Rouvrir » (22/12/2026, dessin page 05) : l'avertissement est AUSSI écrit dans la case ouverte
   * (`avertissementCompte`). Décision prise seul : la fenêtre de confirmation d'avant est gardée (aucun geste retiré ; le dessin ne la montre pas : écart signalé dans la PR).
   */
  async function confirme() {
    if (facture().statut !== 'acceptee') return true;
    return confirmer(TITRE_CONFIRMATION_COMPTE, TEXTE_CONFIRMATION_COMPTE, { libelleOk: 'Oui, corriger' }); // relecture Fable PR 1340 : la phrase n'est dite qu'une fois (dans la case)
  }
  /** A4 : « Cette facture compte déjà : les hausses et le suivi du chantier seront recalculés. » dans une case ouverte d'une facture qui compte (sinon rien). */
  const avertissementCompte = () => (facture().statut === 'acceptee' ? h('p', { class: 'corr-avertissement-compte', role: 'note', dataset: { role: 'avertissement-compte' } }, icone('triangle-alert', { taille: 16 }), ' ', PHRASE_ACCEPTEE) : null);

  /** Après une écriture réussie : on garde ses avertissements, puis la fiche est relue. */
  async function apres(reponse, { siren = false } = {}) {
    codes = Array.isArray(reponse?.avertissements) ? reponse.avertissements : [];
    autreFacture = reponse?.autre_facture_id ?? null;
    erreurLignes = '';
    if (siren) page.surSirenCorrige();
    await relireOccupe();
  }

  /**
   * 22/12/2026 : la fiche est relue page « occupée » (crayons et boutons grisés, dessinés tout de suite), jusqu'à la fin de la DERNIÈRE lecture (`page.relire`).
   * Sinon un crayon ouvert juste après « Enregistrer » se remplissait avec l'ANCIENNE valeur (facture pas encore relue), et la réenregistrer annulait la correction.
   * Plafond (relecture Fable de la PR 1311) : au-delà de `DELAI_RELECTURE_MAX_MS`, la page est rendue (jamais éteinte sans fin) avec une phrase et « Réessayer » ;
   * ce qui a été enregistré l'est déjà, rien n'est perdu.
   */
  async function relireOccupe() {
    page.poserOccupe(true);
    if (page.vivant()) page.redessiner();
    let fini = false;
    let minuteur = null;
    const plafond = new Promise((r) => { minuteur = setTimeout(() => r(false), page.delaiRelectureMax?.() ?? DELAI_RELECTURE_MAX_MS); });
    try { fini = await Promise.race([Promise.resolve(page.relire()).then(() => true), plafond]); } finally {
      clearTimeout(minuteur);
      page.poserOccupe(false);
      if (!fini && page.vivant()) page.relectureTropLongue?.();
      if (page.vivant()) page.redessiner();
    }
  }

  /** Un geste hors saisie (remettre la valeur lue, annuler un lot) : `surErreur(phrase)` si la porte refuse. */
  async function geste(action, surErreur, options = {}) {
    if (page.occupe() || !(await confirme()) || !page.vivant()) return;
    page.poserOccupe(true);
    let r;
    try { r = await action(); } catch (e) {
      page.poserOccupe(false);
      if (!page.vivant()) return;
      surErreur(phraseErreur(e)); page.redessiner();
      return;
    }
    page.poserOccupe(false);
    edition = null; lot = null;
    if (!page.vivant()) return;
    await apres(r, options);
    if (page.vivant()) toast(options.message ?? 'Valeur lue remise', { duree: DUREE_MESSAGE });
  }

  /** « Remettre cette valeur » dans la saisie d'une ligne : seul ce champ revient à la valeur lue ; la saisie reste ouverte avec tout ce qui a été tapé ailleurs. */
  async function remettreDansLaLigne(champ, lue, ligneId) {
    const moi = edition;
    if (page.occupe() || !(await confirme()) || !page.vivant() || edition !== moi) return;
    page.poserOccupe(true); delete moi.erreurs[champ]; page.redessiner();
    let r;
    try { r = await page.gestes().revenirChamp(facture().id, champ, ligneId); } catch (e) {
      page.poserOccupe(false);
      if (!page.vivant()) return;
      moi.erreurs[champ] = phraseErreur(e); page.redessiner();
      return;
    }
    page.poserOccupe(false);
    moi.saisies[champ] = versSaisie(champ, lue);
    moi.initiales[champ] = moi.saisies[champ];
    moi.remises.add(champ);
    lot = null;
    if (!page.vivant()) return;
    await apres(r);
    if (page.vivant()) toast('Valeur lue remise', { duree: DUREE_MESSAGE });
  }

  /**
   * Sous un champ en saisie : champ effacé, la valeur lue est proposée ; champ déjà corrigé, la valeur lue est rappelée AVEC « Remettre cette valeur »
   * (22/12/2026 : plus de « Remettre » dans l'historique ; comme le crayon d'une case du Prévisionnel). Sans valeur lue : pas de bouton.
   * Champ non corrigé : rien n'est écrit tant qu'on ne valide pas.
   */
  function suggestion(champ, { corrigee, lue }, ligneId) {
    const zone = h('span', { class: 'corr-suggestion', dataset: { role: 'suggestion', pour: champ } });
    const texteLu = () => (afficherValeur(champ, lue) === null ? valeurManquante(BULLE_NON_LU, 'Lu sur la facture') : h('b', {}, afficherValeur(champ, lue)));
    const maj = () => {
      const saisie = String(edition?.saisies?.[champ] ?? '').trim();
      const effacee = champ === 'ligne_designation' ? VIDES.has(saisie) : saisie === '';
      if (effacee || corrigee) {
        const remettre = afficherValeur(champ, lue) !== null
          ? { onclick: () => {
            if (corrigee && ligneId) { void remettreDansLaLigne(champ, lue, ligneId); return; }
            if (corrigee) { void geste(() => page.gestes().revenirChamp(facture().id, champ, ligneId), (m) => { if (edition) edition.erreur = m; }, { siren: champ === 'siren' }); return; }
            // Rien n'avait été corrigé : la valeur revient simplement dans la case, sans écriture.
            edition.saisies[champ] = versSaisie(champ, lue);
            const entree = zone.parentElement?.querySelector(`[data-saisie="${champ}"]`);
            if (entree) { entree.value = edition.saisies[champ]; entree.focus(); }
            maj();
          } } : null;
        zone.replaceChildren(...morceauxValeurLue({ source: 'la facture', lu: texteLu(), remettre }));
      } else zone.replaceChildren();
    };
    maj();
    return { element: zone, maj };
  }

  function entreeDe(champ, libelle, surSaisie, { desactive = false } = {}) {
    const commun = { class: 'champ corr-saisie', 'aria-label': libelle, disabled: desactive || page.occupe(), dataset: { saisie: champ }, onfocus: () => { if (edition) edition.focus = champ; } };
    if (champ === 'type_document') {
      const s = h('select', { ...commun, onchange: (e) => { edition.saisies[champ] = e.target.value; surSaisie(); } }, h('option', { value: 'facture' }, 'Facture'), h('option', { value: 'avoir' }, 'Avoir'));
      s.value = edition.saisies[champ] ?? 'facture';
      return s;
    }
    const m = CHAMPS_LIGNE[champ] ?? CHAMPS_ENTETE[champ];
    const i = h('input', { ...commun, type: 'text', autocomplete: 'off', inputmode: ['total', 'nombre', 'pourcent'].includes(m.sorte) ? 'decimal' : null,
      placeholder: m.sorte === 'date' ? 'JJ/MM/AAAA' : null, oninput: (e) => { edition.saisies[champ] = e.target.value; surSaisie(); } });
    i.value = edition.saisies[champ] ?? '';
    return i;
  }

  const boutonsSaisie = (enregistrer) => h('div', { class: 'corr-boutons' },
    h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', disabled: page.occupe(), dataset: { action: 'enregistrer-correction' }, onclick: () => enregistrer() }, 'Enregistrer'),
    h('button', { type: 'button', class: 'bouton bouton-discret bouton-petit', disabled: page.occupe(), dataset: { action: 'annuler-correction' }, onclick: fermer }, 'Annuler'));

  // ---------------------------------------------------------------- en-tête
  /** La valeur courante d'un champ d'en-tête (le SIREN / SIRET : corrigé, sinon lu). */
  function valeurEntete(champ) {
    const f = facture();
    if (champ === 'siren') {
      const fiche = corr()?.fiche;
      return fiche ? fiche.fournisseur_siret_affiche ?? fiche.fournisseur_siren_affiche ?? null : f.extraction?.fournisseur?.siret ?? null;
    }
    if (champ === 'type_document') return f.type_document === 'avoir' ? 'avoir' : 'facture';
    // Fournisseur jamais corrigé : la page montre le nom de la fiche rattachée, le crayon ouvre ce même nom. Une fois corrigé : le nom corrigé.
    if (champ === 'fournisseur' && !correctionEnVigueur(corr()?.historique, champ)) return f.fiche_fournisseur?.nom ?? f.fournisseur ?? null;
    return f[champ] ?? null;
  }

  async function enregistrerEntete() {
    if (!edition || page.occupe()) return;
    const champ = edition.champ;
    const lu = lireSaisie(champ, edition.saisies[champ]);
    if (lu.erreur) { edition.erreur = lu.erreur; page.redessiner(); return; }
    // Relecture Fable de la PR 1314 : rien de changé DANS LA CASE depuis son ouverture = rien à écrire, même si la facture a été relue entre-temps
    // (sinon, après le plafond de relecture, Entrée renverrait l'ancienne valeur et annulerait la correction qui vient d'être faite).
    if (edition.saisies[champ] === edition.initiale) { fermer(); return; }
    if (inchange(champ, lu.valeur, valeurEntete(champ))) { fermer(); return; }
    if (!(await confirme()) || !page.vivant() || !edition) return;
    page.poserOccupe(true); edition.erreur = ''; page.redessiner();
    const envoye = champ === 'siren' ? (lu.valeur?.length === 9 ? 'siren' : 'siret') : champ;
    let r;
    try { r = await page.gestes().corrigerChamp(facture().id, envoye, lu.valeur); } catch (e) {
      page.poserOccupe(false);
      if (!page.vivant()) return;
      if (edition) edition.erreur = phraseErreur(e);
      page.redessiner();
      return;
    }
    page.poserOccupe(false);
    edition = null; lot = null;
    if (page.vivant()) await apres(r, { siren: champ === 'siren' });
  }

  /**
   * Un champ d'en-tête : { cle (data-champ de la page), champ (nom pour la porte), libelle, valeur (nœud ou texte affiché), clic (CAD, facultatif : ce qui rend la case cliquable, { actif, nom, onclick, onkeydown }) }.
   * Une case dont le crayon est ouvert (saisie, ou confirmation de réouverture) ne se clique pas.
   * Rend la case entière : la valeur et son crayon, ou la saisie à sa place.
   */
  function champEntete({ cle, champ, libelle, valeur, clic = null }) {
    const cliquable = clic && !(edition && (edition.genre === 'entete' || edition.genre === 'rouvrir') && edition.champ === champ);
    const boite = (...contenu) => h('div', { class: `champ-lu${cliquable ? ` champ-reperable${clic.actif ? ' repere-actif' : ''}` : ''}`, dataset: { champ: cle },
      ...(cliquable ? { role: 'group', tabIndex: 0, 'aria-label': clic.nom, 'aria-current': clic.actif ? 'true' : null, onclick: clic.onclick, onkeydown: clic.onkeydown } : {}) }, h('span', { class: 'etiquette' }, libelle), ...contenu);
    const raison = raisonEntete();
    const c = correctionEnVigueur(corr()?.historique, champ);
    if (!raison && edition?.genre === 'entete' && edition.champ === champ) {
      const sug = suggestion(champ, { corrigee: Boolean(c), lue: c ? c.valeur_lue : champ === 'fournisseur' ? facture().fournisseur : valeurEntete(champ) }, null);
      const caseSaisie = boite(entreeDe(champ, libelle, () => sug?.maj()), sug?.element ?? null,
        edition.erreur ? h('p', { class: 'erreur', role: 'alert', dataset: { erreur: 'correction' } }, edition.erreur) : null, boutonsSaisie(enregistrerEntete), avertissementCompte());
      caseSaisie.classList.add('en-saisie');
      caseSaisie.addEventListener('keydown', (e) => touches(e, enregistrerEntete));
      return caseSaisie;
    }
    const donnees = { champCorrige: champ };
    const bouton = raison ? crayonGrise(raison, libelle, donnees) : crayon(libelle, () => {
      edition = demandeReouverture(facture(), champ) ? { genre: 'rouvrir', champ }
        : { genre: 'entete', champ, saisies: { [champ]: versSaisie(champ, valeurEntete(champ)) }, initiale: versSaisie(champ, valeurEntete(champ)), erreur: '', focus: champ };
      page.redessiner();
    }, donnees);
    // La valeur lue sur la facture reste visible à côté d'un champ d'en-tête corrigé (jamais sur les lignes).
    const lue = c && !raison ? h('small', { class: 'aide', dataset: { role: 'valeur-lue-sur-la-facture' } }, 'Lu sur la facture : ', afficherValeur(champ, c.valeur_lue) ?? valeurManquante(c.par_ou ? BULLE_NON_LU : BULLE_NON_CONSERVE, 'Lu sur la facture')) : null;
    return boite(h('span', { class: 'corr-valeur' }, h('span', { class: 'valeur-lue' }, valeur), bouton), lue,
      edition?.genre === 'rouvrir' && edition.champ === champ ? blocRouvrir(phraseA(libelle), TEXTES_SANS_VALIDATION.pasDeCorrection(libelle)) : null);
  }

  // ---------------------------------------------------------------- lignes
  const lignesDetail = () => corr()?.lignes ?? [];

  /** LF-a : l'étiquette « Article » de la ligne (lue par l'Examiner) : { etat, n } où n = { articleId, article: true | false | null, origine, raison, rapproche } ou null. */
  const natureDe = (l) => {
    const natures = page.d()?.natures ?? { etat: 'absente', parLigne: new Map() };
    return { etat: natures.etat, n: l?.id ? natures.parLigne?.get(l.id) ?? null : null };
  };
  /** La case « Article » se change-t-elle ? Non si la ligne n'est reliée à aucun article, ou si l'article (coché) est rangé dans un article interne (A-9). */
  const etiquetteModifiable = (n) => Boolean(n?.articleId) && (n.article === true || n.article === false) && !(n.article === true && n.rapproche);

  function ouvrirLigne(l) {
    const saisies = {};
    for (const [champ, m] of Object.entries(CHAMPS_LIGNE)) saisies[champ] = versSaisie(champ, l[m.colonne]);
    const { n } = natureDe(l);
    edition = { genre: 'ligne', ligneId: l.id, saisies, initiales: { ...saisies }, remises: new Set(), erreurs: {}, erreur: '', semblables: null, appliquer: false, focus: 'ligne_designation',
      // LF-a : la case « Article » (null : inconnue, pas de case).
      etiquette: n && (n.article === true || n.article === false) ? { initiale: n.article, saisie: n.article, articleId: n.articleId, erreur: '' } : null };
    const moi = edition;
    // Combien d'autres lignes sont semblables : c'est la base qui le dit, jamais la page. Un échec : la case n'apparaît pas.
    void page.gestes().lignesSemblables(l.id).then((r) => { moi.semblables = r; if (edition === moi) moi.majSemblables?.(); }).catch((e) => console.warn('Facture : lignes semblables', e?.code ?? e?.message));
    page.redessiner();
  }

  /** « Appliquer cette désignation aux autres lignes » n'a pas de sens si le code change dans la même saisie, ou si la désignation est vide. */
  const raisonPasDeLot = (moi) => (moi.saisies.ligne_reference.trim() !== moi.initiales.ligne_reference.trim() ? 'Le code change dans cette saisie : enregistre-le d’abord.'
    : VIDES.has(moi.saisies.ligne_designation.trim()) ? 'La désignation est vide.' : null);

  /**
   * LF-a (A-4, A-5) : la case « Article » part SEULE et en premier (UN appel à la porte, sans « Corriger une facture acceptée » ni « Rouvrir »). Rend
   * 'rien' (case inchangée), 'fait' ou 'refus' (phrase rouge sous la rangée, saisie gardée, rien d'autre n'est envoyé).
   */
  async function enregistrerEtiquette(moi) {
    const e = moi.etiquette;
    const { n } = natureDe(lignesTableau().find((x) => x.id === moi.ligneId));
    if (!e || e.saisie === e.initiale || !etiquetteModifiable(n ?? { articleId: e.articleId, article: e.initiale })) return 'rien';
    page.poserOccupe(true); e.erreur = ''; page.redessiner();
    try { await page.choisirNature(e.articleId, e.saisie ? 'article' : 'frais'); } catch (err) {
      page.poserOccupe(false);
      if (!page.vivant()) return 'refus';
      e.erreur = phraseRefusEtiquette(err); page.redessiner();
      return 'refus';
    }
    page.poserOccupe(false);
    e.initiale = e.saisie;
    return 'fait';
  }
  const lignesTableau = () => page.d()?.toutesLignes ?? [];

  async function enregistrerLigne() {
    if (edition?.genre !== 'ligne' || page.occupe()) return;
    const moi = edition;
    moi.erreurs = {}; moi.erreur = '';
    if (moi.etiquette) moi.etiquette.erreur = '';
    const envois = [];
    for (const champ of Object.keys(CHAMPS_LIGNE)) {
      const memeCode = champ === 'ligne_designation' && moi.appliquer && !raisonPasDeLot(moi);
      if (moi.saisies[champ] === moi.initiales[champ] && !memeCode) continue;
      const lu = lireSaisie(champ, moi.saisies[champ]);
      if (lu.erreur) moi.erreurs[champ] = lu.erreur;
      else if (memeCode || !inchange(champ, lu.valeur, lireSaisie(champ, moi.initiales[champ]).valeur)) envois.push({ champ, valeur: lu.valeur, memeCode });
    }
    // Une erreur de format : rien n'est envoyé, la saisie reste.
    if (Object.keys(moi.erreurs).length) { page.redessiner(); return; }
    const etiquette = await enregistrerEtiquette(moi);
    if (etiquette === 'refus' || !page.vivant() || edition !== moi) return;
    const message = etiquette === 'fait' ? (moi.etiquette.saisie ? MESSAGE_ETIQUETTE_POSEE : MESSAGE_ETIQUETTE_RETIREE) : null;
    if (!envois.length) {
      if (!message) { fermer(); return; }
      edition = null; lot = null;
      await apres(null);
      if (page.vivant()) toast(message, { duree: DUREE_MESSAGE });
      return;
    }
    if (message) toast(message, { duree: DUREE_MESSAGE });
    // L'étiquette est enregistrée ; si la personne renonce aux corrections, la page est relue (la saisie reste ouverte).
    if (!(await confirme()) || !page.vivant() || edition !== moi) { if (message && page.vivant()) await relireOccupe(); return; }
    // La désignation en dernier : les avertissements rendus parlent alors de la ligne complète.
    envois.sort((a, b) => Number(a.champ === 'ligne_designation') - Number(b.champ === 'ligne_designation'));
    page.poserOccupe(true); page.redessiner();
    let r = null;
    let nouveauLot = null;
    const vus = new Set();
    for (const e of envois) {
      try { r = await page.gestes().corrigerLigne(moi.ligneId, e.champ, e.valeur, e.memeCode); } catch (err) {
        page.poserOccupe(false);
        if (!page.vivant()) return;
        moi.erreurs[e.champ] = phraseErreur(err);
        // Les champs déjà enregistrés (et l'étiquette, si elle vient d'être écrite) sont relus ; la saisie reste ouverte sur le reste.
        if (r) await apres(r); else if (message) await relireOccupe(); else page.redessiner();
        return;
      }
      moi.initiales[e.champ] = moi.saisies[e.champ];
      for (const c of r.avertissements ?? []) if (c === 'lignes_ignorees') vus.add(c);
      if (e.memeCode && r.lot_id && r.lignes_touchees > 1) nouveauLot = { lotId: r.lot_id, nombre: r.lignes_touchees };
    }
    page.poserOccupe(false);
    edition = null; lot = nouveauLot;
    if (page.vivant()) await apres({ ...r, avertissements: [...new Set([...(r.avertissements ?? []), ...vus])] });
  }

  /** La case en fin de ligne : le crayon (grisé avec sa raison si la base ne le permet pas). */
  function celluleCrayon(l) {
    const raison = raisonLignes();
    const nom = `ligne ${l.position}`;
    return h('td', { class: 'corr-cellule' }, raison ? crayonGrise(raison, nom, { ligneCorrigee: String(l.position) }) : crayon(nom, () => ouvrirLigne(l), { ligneCorrigee: String(l.position) }));
  }

  /** La saisie d'une ligne, sur toute la largeur du tableau, à la place de la ligne. Rend null si cette ligne n'est pas en saisie. */
  function rangSaisie(l, nbColonnes) {
    if (raisonLignes() || edition?.genre !== 'ligne' || edition.ligneId !== l.id) return null;
    const moi = edition;
    const suivi = ligneBloquee(l, lignesDetail(), corr()?.suivis);
    const aRouvrir = [];
    const zoneMemeCode = h('div', { class: 'corr-meme-code', dataset: { role: 'meme-code' } });
    moi.majSemblables = () => {
      const s = moi.semblables;
      if (!s || !(s.nombre > 0)) { zoneMemeCode.replaceChildren(); return; }
      const n = s.nombre;
      const autres = n === 1 ? 'à l’autre ligne' : `aux ${n} autres lignes`;
      const texte = s.critere === 'code' ? `Appliquer cette désignation ${autres} du code ${s.cle}`
        : `Appliquer cette désignation ${autres} qui ${n === 1 ? 'porte' : 'portent'} la même désignation lue`;
      const raison = raisonPasDeLot(moi);
      const coche = h('input', { type: 'checkbox', disabled: Boolean(raison) || page.occupe(), onchange: (e) => { moi.appliquer = e.target.checked; } });
      coche.checked = moi.appliquer && !raison;
      zoneMemeCode.replaceChildren(h('label', {}, coche, ' ', texte), ...(raison ? [iconeInfo(raison, 'Appliquer aux autres lignes')] : []));
    };
    const cases = Object.entries(CHAMPS_LIGNE).map(([champ, m]) => {
      const bloque = suivi && !permisSurLigneBloquee(l, champ);
      const decidee = !bloque && demandeReouverture(facture(), champ);
      if (decidee) aRouvrir.push(m.libelle);
      // Ligne ajoutée à la main : rien n'a été lu, on le dit une seule fois en haut de la saisie.
      const sug = bloque || decidee || l.ajoutee_a_la_main ? null : suggestion(champ, lectureDeLigne(l, champ), l.id);
      const raison = bloque ? BULLE_NEGOCIATION : decidee ? phraseA(m.libelle) : null;
      const surSaisie = () => { sug?.maj(); if (champ === 'ligne_designation' || champ === 'ligne_reference') moi.majSemblables(); };
      return h('div', { class: `corr-case${champ === 'ligne_designation' ? ' corr-large' : ''}`, dataset: { caseLigne: champ } },
        h('span', { class: 'etiquette' }, m.libelle, raison ? iconeInfo(raison, m.libelle) : null),
        entreeDe(champ, m.libelle, surSaisie, { desactive: Boolean(raison) }), sug?.element ?? null,
        moi.erreurs[champ] ? h('p', { class: 'erreur', role: 'alert', dataset: { erreur: champ } }, moi.erreurs[champ]) : null,
        champ === 'ligne_designation' ? zoneMemeCode : null);
    });
    moi.majSemblables();
    const contenu = h('div', { class: 'corr-ligne', dataset: { role: 'saisie-ligne' } },
      l.ajoutee_a_la_main ? h('p', { class: 'aide', dataset: { role: 'saisie-ajoutee' } }, BULLE_AJOUTEE) : null,
      h('div', { class: 'corr-grille' }, cases), rangeeEtiquette(l, moi),
      aRouvrir.length ? blocRouvrir(phraseA(...aRouvrir), TEXTES_SANS_VALIDATION.pasDeCorrection(aRouvrir.join(', '))) : null, boutonsSaisie(enregistrerLigne), avertissementCompte());
    contenu.addEventListener('keydown', (e) => touches(e, enregistrerLigne));
    return h('tr', { class: 'rang-saisie', dataset: { ligne: String(l.position) } }, h('td', { colspan: String(nbColonnes) }, contenu));
  }

  /**
   * LF-a (A-3, A-9) : la rangée « Étiquette » sous la grille : case + pilule « Article », puis en gris la raison (case décochée) et « Le choix vaut… ».
   * Ligne reliée à aucun article : « – ⓘ » sans case. Article rangé dans un article interne : case cochée grisée, avec la phrase qui dit quoi faire.
   * Toujours active, même quand les 8 cases sont grisées (« Rouvrir », négociation).
   */
  function rangeeEtiquette(l, moi) {
    if (l.ajoutee_a_la_main) return null; // rien n'a été lu sur cette ligne (dit une seule fois en haut de la saisie) : pas d'étiquette à poser
    const { etat, n } = natureDe(l);
    const e = moi.etiquette;
    const titre = h('span', { class: 'etiquette' }, 'Étiquette');
    if (!e) {
      const bulle = etat === 'panne' ? BULLE_ETIQUETTES_PANNE : etat === 'absente' ? BULLE_ETIQUETTES_ABSENTES : BULLE_LIGNE_NON_RELIEE;
      return h('div', { class: 'corr-etiquette', dataset: { role: 'rangee-etiquette' } }, titre, h('div', { class: 'corr-etiquette-choix' }, valeurManquante(bulle, 'Étiquette « Article »')));
    }
    const grisee = e.initiale === true && Boolean(n?.rapproche);
    const phrases = h('div', { class: 'corr-etiquette-phrases' });
    const majPhrases = () => {
      const raison = !e.saisie ? phraseSansEtiquette({ origine: n?.origine, raison: n?.raison }) : null;
      phrases.replaceChildren(...[
        grisee ? h('p', { class: 'aide', dataset: { role: 'etiquette-rapprochee' } }, phraseRapprochee(n.rapproche.nom)) : null,
        raison ? h('p', { class: 'aide', dataset: { role: 'raison-sans-etiquette' } }, raison) : null,
        h('p', { class: 'aide', dataset: { role: 'etiquette-portee' } }, PHRASE_CHOIX_FOURNISSEUR)].filter(Boolean));
    };
    majPhrases();
    const coche = h('input', { type: 'checkbox', disabled: grisee || page.occupe(), 'aria-label': 'Étiquette « Article »', dataset: { role: 'saisie-etiquette' },
      onchange: (ev) => { e.saisie = ev.target.checked; majPhrases(); } });
    coche.checked = e.saisie === true;
    return h('div', { class: 'corr-etiquette', dataset: { role: 'rangee-etiquette' } }, titre,
      h('div', { class: 'corr-etiquette-choix' }, h('label', { class: 'corr-etiquette-case' }, coche, h('span', { class: 'etiquette-article' }, 'Article')), phrases,
        e.erreur ? h('p', { class: 'erreur', role: 'alert', dataset: { erreur: 'etiquette' } }, e.erreur) : null));
  }

  async function ajouterLigne() {
    if (page.occupe()) return;
    if (demandeReouverture(facture(), 'ligne_reference')) { edition = { genre: 'rouvrir', champ: 'ajout' }; page.redessiner(); return; }
    page.poserOccupe(true); erreurLignes = ''; page.redessiner();
    let r;
    try { r = await page.gestes().ajouterLigne(facture().id); } catch (e) {
      page.poserOccupe(false);
      if (!page.vivant()) return;
      if (e?.code === 'pas_installe') ajoutIndisponible = true;
      erreurLignes = phraseErreur(e, { ajout: true }); page.redessiner();
      return;
    }
    page.poserOccupe(false);
    lot = null; edition = null;
    if (!page.vivant()) return;
    await apres(r);
    const nouvelle = lignesDetail().find((x) => x.id === r.ligne_id);
    if (page.vivant() && nouvelle) ouvrirLigne(nouvelle);
  }

  /** Sous le tableau : le compte rendu d'un lot (avec « Annuler »), et « + Ajouter une ligne » (caché tant que la base ne sait pas le faire). */
  function sousLeTableau() {
    const raison = raisonLignes();
    // La base ne sait pas encore ajouter une ligne : le bouton reste, grisé, et la phrase le dit (on ne le sait qu'après un premier essai).
    const bloque = Boolean(raison) || ajoutIndisponible;
    const ajouter = h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', disabled: page.occupe(), 'aria-disabled': bloque ? 'true' : null,
      dataset: { action: 'ajouter-ligne' }, onclick: () => (bloque ? undefined : ajouterLigne()) }, icone('plus', { taille: 14 }), 'Ajouter une ligne');
    const avecAjout = ajoutDeLignePossible();
    if (!avecAjout && !lot && !erreurLignes) return null;
    return h('div', { class: 'corr-sous-tableau' },
      lot ? h('p', { class: 'corr-lot', role: 'status', dataset: { role: 'lot' } }, `${lot.nombre} lignes mises à jour · `,
        h('button', { type: 'button', class: 'bouton bouton-discret bouton-petit', disabled: page.occupe(), dataset: { action: 'annuler-lot' },
          onclick: () => { const l = lot; return geste(() => page.gestes().revenirLot(facture().id, l.lotId), (m) => { erreurLignes = m; }, { message: `Modification annulée sur les ${l.nombre} lignes` }); } }, `Annuler pour ces ${lot.nombre} lignes`)) : null,
      erreurLignes ? h('p', { class: 'erreur', role: 'alert', dataset: { erreur: 'lignes' } }, erreurLignes) : null,
      avecAjout ? h('div', { class: 'corr-ajout' }, ajouter, raison ? iconeInfo(raison, 'Ajouter une ligne') : null) : null,
      edition?.genre === 'rouvrir' && edition.champ === 'ajout' ? blocRouvrir(rejetee() ? PHRASE_ANNULER_REJET_AJOUT : PHRASE_ROUVRIR_AJOUT, TEXTES_SANS_VALIDATION.ajoutLigne) : null);
  }

  // ---------------------------------------------------------------- avertissements
  const listeAvertissements = () => (corr()?.disponible === 'ok'
    ? avertissements({ f: facture(), fiche: corr().fiche, doublons: corr().doublons, codes, autreFacture, lignes: lignesDetail() }) : []);

  function bandeau() {
    const liste = listeAvertissements();
    if (!liste.length) return null;
    // A21 (dessin v3) : sous la ligne « porte déjà ce numéro » qui désigne l'autre facture, les trois boutons (« Garder » et « Rejeter » seulement ici ; « Comparer » aussi dans « Nos contrôles »).
    return h('div', { class: 'corr-attention', role: 'status', dataset: { role: 'avertissements-correction' } }, liste.map((a) => [h('p', { dataset: { avertissement: a.code } },
      icone('triangle-alert', { taille: 16 }), h('span', {}, h('b', {}, 'Attention : '), a.texte,
        a.autre ? [' ', h('a', { href: lien(`achatsfactures/examiner/${a.autre}`), dataset: { role: 'autre-facture' } }, 'Ouvrir l’autre facture')] : null)),
    a.code === 'doublon_possible' && a.autre ? page.rangeeDoublon?.(a.autre) ?? null : null]));
  }

  /** Les lignes ajoutées à « Nos contrôles » (hors de la synthèse : elles n'empêchent ni ne conditionnent l'acceptation). */
  function controlesEnPlus() {
    const fiche = corr()?.fiche;
    const item = (id, etat, nomIcone, titre, phrase) => h('li', { class: `controle controle-${etat}`, dataset: { controle: id, etat } },
      h('span', { class: 'controle-icone', 'aria-hidden': 'true' }, icone(nomIcone, { taille: 18 })), h('span', { class: 'controle-texte' }, h('b', {}, titre), h('span', { class: 'controle-phrase' }, phrase)));
    const numero = fiche?.fournisseur_siret_affiche ?? fiche?.fournisseur_siren_affiche;
    return [
      fiche?.siren_saisi_a_la_main ? item('siren-saisi', 'indisponible', 'info', 'SIREN / SIRET saisi à la main', numero ? `Les contrôles utilisent ${numero}.` : 'Le numéro a été effacé à la main.') : null,
      ...listeAvertissements().map((a) => item(`correction-${a.code}`, 'alerte', 'triangle-alert', 'Attention', a.texte)),
    ].filter(Boolean);
  }

  // ---------------------------------------------------------------- historique
  function historique() {
    const c = corr();
    const etat = c?.historiqueEtat ?? 'absente';
    const rangs = etat === 'ok' ? lignesHistorique(c.historique, c.lignes) : [];
    const manque = (valeur, bulle, nom) => valeur ?? valeurManquante(bulle, nom);
    const corps = etat !== 'ok' ? h('p', { class: 'aide', dataset: { etat: 'historique-illisible' } }, etat === 'panne' ? PHRASE_HISTORIQUE_PANNE : PHRASE_HISTORIQUE_ABSENT)
      : !rangs.length ? h('p', { class: 'aide', dataset: { etat: 'historique-vide' } }, 'Aucune correction sur cette facture.')
        : h('div', { class: 'zone-tableau' }, h('table', { class: 'tableau corr-tableau-historique' },
          h('thead', {}, h('tr', {}, ['Quand', 'Qui', 'Champ', 'Lu sur la facture', 'Corrigé en', 'Par où'].map((t) => h('th', { scope: 'col' }, t)))),
          h('tbody', {}, rangs.map((r) => {
            // 22/12/2026 (décision du propriétaire) : plus de « Remettre la valeur lue » ni « Annuler pour ces N lignes » dans cet historique ; on le fait dans la saisie de la facture.
            return h('tr', { dataset: { correction: r.id } },
              h('td', {}, manque(r.quand, BULLE_NON_CONSERVE, 'Quand')), h('td', {}, manque(r.qui, BULLE_NON_CONSERVE, 'Qui')), h('td', {}, r.champ),
              h('td', {}, manque(r.lue, r.lueManque, 'Lu sur la facture')),
              h('td', {}, r.nouvelle, r.remise ? h('small', { class: 'aide' }, ' (remis à la valeur lue)') : null),
              h('td', {}, manque(r.parOu, BULLE_NON_CONSERVE, 'Par où')));
          }))));
    const bloc = h('details', { class: 'carte-section examiner-bloc corr-historique', dataset: { bloc: 'historique' }, ontoggle: (e) => { historiqueOuvert = e.target.open; } },
      h('summary', {}, etat === 'ok' ? `Corrections (${rangs.length})` : 'Corrections'),
      corps);
    bloc.open = historiqueOuvert;
    return bloc;
  }

  /** Après un redessin pendant une saisie : le curseur revient où il était. */
  function apresDessin(racine) {
    const nom = edition?.focus;
    if (!nom) return;
    queueMicrotask(() => {
      const doc = racine.ownerDocument;
      if (doc.activeElement && doc.activeElement !== doc.body) return;
      racine.querySelector(`[data-saisie="${nom}"]:not([disabled])`)?.focus({ preventScroll: true });
    });
  }

  /** Une saisie est-elle ouverte ? (on ne quitte pas la facture et on ne la redessine pas toute seule) */
  const enSaisie = () => edition?.genre === 'entete' || edition?.genre === 'ligne';

  return { champEntete, celluleCrayon, rangSaisie, sousLeTableau, bandeau, controlesEnPlus, historique, apresDessin, enSaisie, raisonEntete };
}
