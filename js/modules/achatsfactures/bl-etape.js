// Rapprochement des bons de livraison, lot 1 (23/12/2026) : l'étape « 2 · Bons de livraison » de la fiche d'une facture (dessin du 23/12, pages 1 à 5 ; choix à valider par le propriétaire).
// 27/12/2026 (tableau unique) : l'étape n'a plus son propre tableau. La facture garde la même tête qu'aux autres étapes (le tableau « Les lignes », comme sur le PDF) ; l'étape y ajoute, sur la ligne
// de chaque bon, son état et ses boutons, et sous une ligne sa liste « BL » (`extension`). Rien n'est jamais lié tout seul ; chaque geste est enregistré tout de suite.
// « Valider les N retrouvés » appelle la porte `valider_lien_bl` bon par bon (un refus arrête la suite et le dit) et ne prend JAMAIS un bon à regarder.
// La barre des étapes (affectation-etape.js) dessine le bouton ; ce fichier garde l'état et dit ce que l'étape ajoute au tableau. Aucune règle de rapprochement ici : voir bl-logique.js.
import { h, icone, iconeInfo, toast, valeurManquante } from '../../os/ui.js';
import { lien } from '../../os/router.js';
import { boutonDeplier } from '../../os/bouton-deplier.js';
import { ouManque } from '../achatscommun/donnee-manquante.js';
import { bonsDe, lectureQuiColle } from './lignes-facture.js';
import { euros, BULLES_FACTURE } from './logique.js';
import { MOTS_SUPPRESSION, demanderSuppression, direSupprime } from './suppression.js';
import { adresseFacture } from './onglets-liens.js';
import { MOTS_BL, GROUPES_BL, rangerBons, etatDuBouton, phraseResteBons, phraseValiderTous, phraseValides, phraseEchecPartiel, detailDuBon, corpsPaire, corpsValider, corpsCorriger, trierSansFacture, dateDuBl, devantLigne, lignesBl, lignesDuBonEntier, bonsSansBl, choixDeBons, numeroCorrespond, numeroBlSaisi, liensDesPasDeBl } from './bl-logique.js';
import { caseChoix, ouvrirListe, fermerListe } from '../regles/liste-choix.js';
import { creerEtoilesLiens } from '../regles/etoile-lien.js';
import { feuilleCommune } from '../achatscommun/feuille-commune.js';
import { TEXTES_VALIDER, MOTS_LIEN_PAS_DE_BL } from '../regles/textes.js';

const DUREE_ANNULER = 8000;

/**
 * `donnees()` : creerDonneesBl ; `redessiner()` : redessine la fiche ; `lecture()` : vrai pour un compte lecteur (aucun geste) ; (le surlignage sur le PDF est fait par le tableau « Les lignes ») ;
 * `voirBl(bl | null)` : montre ce BL à la place de la facture (null : retour à la facture) ; `blVu()` : le BL montré, ou null ;
 * `explique()` : « facturé deux fois ? » a son explication dans les Contrôles ; `apresGeste()` : la fiche relit ce contrôle après un geste.
 */
export function creerEtapeBons({ donnees, redessiner, lecture = () => false, voirBl = () => {}, blVu = () => null, explique = () => false, apresGeste = async () => {} }) {
  let etat = 'chargement'; // chargement | ok | absente | erreur
  let compte = null;
  let rangees = [];
  let endroits = null; // 222 : une rangée par ligne ; null : base sans 222, l'étape d'avant
  let recus = null; // les BL reçus sans facture, lus à l'ouverture d'une liste
  let habitudes = null; // 225 : « Aucun BL » proposé ou « première fois » ; null : base sans 225
  let automatique = null; // 227 : la base pose « Aucun BL » seule et accepte un numéro tapé à la main (null : pas encore demandé ; une fois par session, à la première lecture d'une facture)
  let automatiqueDemandee = false;
  let factureLue = null;
  let numero = 0;
  let enCours = null; // la clé du bon (ou 'groupe') qui s'enregistre
  let erreur = null; // { cle, texte } : sous le bon concerné, ou 'groupe'
  let deplies = new Set(); // les bons « Dépliés » (clé « bon:<numéro> ») : la liste « BL » de chacune de leurs lignes est montrée
  let montrees = new Set(); // les lignes cliquées : leur liste « BL » est montrée jusqu'au second clic
  let forcer = null; // la clé du bon dont « Lier quand même ? » est ouvert
  let recherche = null; // { cle, etat: 'chargement' | 'ok' | 'erreur', liste, choisi } : « Chercher… » ouvert sous un bon
  let ouvertureBl = null; // l'identifiant du BL en cours d'ouverture

  // 225 : l'étoile d'un article (la même que les catégories).
  const etoiles = creerEtoilesLiens({ regler: (id, mode, modeVu) => donnees().reglerModePasDeBl(id, mode, modeVu), surChangement: () => charger(derniere), redessiner: () => redessiner(), lecture: () => lecture(), fournisseur: () => nomFournisseur });
  let nomFournisseur = ''; // pour le menu de l'étoile
  let derniere = null; // la facture de la dernière lecture

  function oublier() { compte = null; rangees = []; endroits = null; habitudes = null; recus = null; enCours = null; erreur = null; deplies = new Set(); montrees = new Set(); forcer = null; recherche = null; ouvertureBl = null; }

  /** Lit les bons de la facture `f` ; la fiche ne l'attend jamais. Une relecture garde l'affichage. */
  async function charger(f) {
    const n = ++numero;
    const nouvelle = factureLue !== f.id;
    if (nouvelle) { oublier(); etat = 'chargement'; }
    factureLue = f.id;
    derniere = f;
    try {
      const r = await donnees().lireBons(f.id);
      if (n !== numero) return;
      etat = r.absente ? 'absente' : 'ok';
      compte = r.compte; rangees = r.rangees; endroits = r.endroits ?? null; recus = null;
      habitudes = r.habitudes ?? null;
      if (habitudes) feuilleCommune(); // l'étoile et son menu
      etoiles.mettre(liensDesPasDeBl(habitudes, { automatique: automatique === true }), { nouvelle });
      if (habitudes) demanderAutomatique(); // sinon à l'ouverture de l'étape (`extension`) : rien de plus à lire tant qu'elle reste fermée
    } catch (e) {
      if (n !== numero) return;
      console.warn('Facture : bons de livraison illisibles', e?.code ?? e?.message);
      etat = 'erreur';
    }
    redessiner();
  }

  /** 227 : lu à part (comme les catégories), pour ne rien ajouter aux lectures de la page. */
  function demanderAutomatique() {
    const source = donnees();
    if (automatiqueDemandee || !source?.lirePasDeBlAutomatique) return;
    automatiqueDemandee = true;
    void source.lirePasDeBlAutomatique().then((oui) => {
      automatique = oui === true;
      if (automatique && habitudes) etoiles.mettre(liensDesPasDeBl(habitudes, { automatique }));
      redessiner();
    });
  }

  function groupes(d) {
    const lignes = Array.isArray(d.toutesLignes) ? d.toutesLignes : [];
    const lues = lignes.filter((l) => !l.ajoutee_a_la_main);
    const lu = lectureQuiColle(d.f.extraction, lignes);
    return rangerBons(rangees, lu ? bonsDe(lu, lues.length) : [], lues, { avoir: d.f.type_document === 'avoir', explique: explique(), endroits });
  }
  const bouton = (d) => etatDuBouton(compte, groupes(d), endroits);
  /** Ni compte lecteur, ni facture rejetée, archivée ou de test (la vue des comptes ne les rend pas). */
  const peutChoisir = () => !lecture() && compte !== null;

  // ------------------------------------------------------------ les gestes
  /** Un geste sur un bon : `faire()` écrit ; un refus est dit sous le bon ; l'étape est relue dans tous les cas (un refus dit souvent que l'écran n'est plus à jour). */
  async function geste(d, cle, faire) {
    if (enCours !== null || lecture()) return;
    enCours = cle; erreur = null; redessiner();
    try { await faire(); forcer = null; recherche = null; } catch (e) {
      console.warn('Facture : geste sur un bon de livraison refusé', e?.code ?? e?.message);
      erreur = { cle, texte: e?.message || MOTS_BL.geste };
    }
    enCours = null;
    await relire(d);
  }
  const relire = async (d) => {
    if (factureLue !== d.f.id) return;
    await apresGeste(); // le contrôle d'abord : la relecture de l'étape redessine tout avec les deux à jour
    await charger(d.f);
  };

  async function validerTous(d, liste) {
    if (enCours !== null || lecture()) return;
    enCours = 'groupe'; erreur = null; redessiner();
    const faits = [];
    for (const x of liste) {
      try {
        const r = await donnees().valider(corpsValider(d.f.id, x.rangee));
        // « déjà fait » : une autre personne l'avait validé ; « Annuler » ne défait que ce que ce clic a écrit.
        if (r?.resultat !== 'deja_fait') faits.push({ ...x.rangee, ordre_vu: r?.ordre ?? null });
      } catch (e) {
        console.warn('Facture : bon non validé', e?.code ?? e?.message);
        erreur = { cle: 'groupe', texte: `${faits.length ? `${phraseEchecPartiel(faits.length, liste.length)} ` : ''}${x.titre} : ${e?.message || MOTS_BL.geste}` };
        break;
      }
    }
    enCours = null;
    if (faits.length) toast(phraseValides(faits.length), { duree: DUREE_ANNULER, action: { libelle: MOTS_BL.annuler, surClic: () => annulerTous(d, faits) } });
    await relire(d);
  }
  /** « Annuler » : défait les mêmes liens, un par un (la porte refuse si quelqu'un les a changés depuis). */
  async function annulerTous(d, faits) {
    let refus = null;
    for (const r of faits) { try { await donnees().defaire(corpsPaire(d.f.id, r)); } catch (e) { refus = e?.message || MOTS_BL.geste; break; } }
    if (refus) toast(refus, { type: 'erreur' });
    await relire(d);
  }

  /** « Corriger et lier » : deux gestes. Le numéro d'abord ; puis la base redit ce qu'elle pense du bon : elle le propose (on lie), ou elle a un doute (le bon passe dans « À regarder »). */
  const corrigerEtLier = (d, x, bl) => geste(d, x.cle, async () => {
    if (String(bl.numero ?? '') !== x.numero) await donnees().corrigerNumero(corpsCorriger(bl, x.numero));
    try {
      const neuves = await donnees().lireBons(d.f.id);
      const r = neuves.rangees.find((y) => String(y.bon_numero) === x.numero && y.bl_recu_id === bl.bl_recu_id);
      if (!r) throw new Error('');
      if (r.sens !== 'lie') await donnees().valider(corpsValider(d.f.id, r));
    } catch (e) { throw Object.assign(new Error(`${MOTS_BL.numeroCorrige} ${e?.message ?? ''}`.trim()), { code: e?.code }); }
  });

  async function ouvrirRecherche(d, x) {
    if (recherche?.cle === x.cle) { recherche = null; redessiner(); return; }
    const r = { cle: x.cle, etat: 'chargement', liste: [], choisi: null };
    recherche = r; erreur = null; redessiner();
    try {
      r.liste = trierSansFacture(await donnees().lireSansFacture(), [d.f.fiche_fournisseur?.nom, d.f.nom_court_fournisseur, d.f.fournisseur]);
      r.etat = 'ok';
    } catch (e) { console.warn('Facture : BL sans facture illisibles', e?.code ?? e?.message); r.etat = 'erreur'; }
    if (recherche === r) redessiner();
  }
  /** « C'est lui » : relit le BL (son numéro d'ordre à renvoyer), puis demande confirmation. */
  async function choisir(r, blId) {
    r.choisi = null; erreur = null;
    try {
      const bl = await donnees().lireBl(blId);
      if (!bl) throw new Error('introuvable');
      r.choisi = bl;
    } catch (e) { console.warn('Facture : BL illisible', e?.code ?? e?.message); erreur = { cle: r.cle, texte: MOTS_BL.blIllisible }; }
    if (recherche === r) redessiner();
  }

  async function ouvrirBl(cle, blId) {
    if (ouvertureBl) return;
    const pour = factureLue;
    ouvertureBl = blId; erreur = null; redessiner();
    let bl = null;
    try { bl = await donnees().lireBl(blId); } catch (e) { console.warn('Facture : BL illisible', e?.code ?? e?.message); }
    if (factureLue !== pour) return;
    ouvertureBl = null;
    const supprimable = bl && !lecture() ? (await donnees().suppressionPossible?.()) === true : false;
    if (factureLue !== pour) return;
    if (bl) voirBl({ ...bl, supprimable }); else { erreur = { cle, texte: MOTS_BL.blIllisible }; redessiner(); }
  }

  /** 206 : supprimer le BL montré (avec une trace) ; ses liens validés sont défaits par la base. */
  async function supprimerBl(d, bl) {
    if (enCours !== null || lecture()) return;
    const corps = await demanderSuppression('bl', bl.numero ? `BL ${bl.numero}` : bl.nom_fichier || 'Bon de livraison');
    if (!corps || factureLue !== d.f.id) return;
    enCours = 'groupe'; erreur = null; redessiner();
    try { await donnees().supprimer(bl.bl_recu_id, corps); } catch (e) {
      erreur = { cle: 'groupe', texte: e?.message || MOTS_BL.geste }; enCours = null; await relire(d); return;
    }
    enCours = null; recherche = null; voirBl(null);
    await relire(d);
    direSupprime('bl', async () => { await donnees().remettre(bl.bl_recu_id); await relire(d); });
  }

  // ------------------------------------------------------------ le dessin
  const occupe = () => enCours !== null;
  const bt = (action, texte, onclick, { principal = false, ic = null, ...reste } = {}) => h('button', { type: 'button', class: `bouton ${principal ? 'bouton-principal' : 'bouton-secondaire'} bouton-petit`, disabled: occupe(), dataset: { action }, onclick, ...reste },
    ic ? icone(ic, { taille: 14 }) : null, texte);
  const btVoir = (cle, blId, titre) => bt('voir-bl', MOTS_BL.voir, () => ouvrirBl(cle, blId), { disabled: occupe() || ouvertureBl !== null, 'aria-label': `${MOTS_BL.voir} : ${titre}`, 'aria-pressed': String(blVu()?.bl_recu_id === blId) });
  const phraseErreur = (cle) => (erreur?.cle === cle ? h('p', { class: 'erreur', role: 'alert', dataset: { role: 'erreur-bl' } }, erreur.texte) : null);

  function blocRecherche(d, x) {
    const r = recherche;
    if (r?.cle !== x.cle) return null;
    const dedans = r.etat === 'chargement' ? h('p', { class: 'aide', role: 'status' }, MOTS_BL.sansFactureChargement)
      : r.etat === 'erreur' ? h('p', { class: 'erreur', role: 'alert' }, MOTS_BL.sansFactureErreur)
        : !r.liste.length ? h('p', { class: 'aide', dataset: { etat: 'sans-facture-vide' } }, MOTS_BL.sansFactureVide)
          : [h('p', {}, MOTS_BL.sansFactureTitre), h('ul', { class: 'bl-sans-facture' }, r.liste.map((bl) => {
            const nom = bl.numero_bl ? `BL ${bl.numero_bl}` : null;
            const choisi = r.choisi?.bl_recu_id === bl.bl_recu_id ? r.choisi : null;
            return h('li', { dataset: { role: 'bl-sans-facture', bl: bl.bl_recu_id } },
              h('div', { class: 'bl-rang' },
                h('div', {}, h('b', {}, nom ?? ['BL ', valeurManquante(bl.raison_texte || MOTS_BL.numeroNonLu, 'Numéro du BL')]),
                  h('small', { class: 'aide bl-detail' }, [MOTS_BL.types[bl.type_bl], bl.fournisseur_bl, dateDuBl(bl.date_bon), dateDuBl(bl.recu_le) ? `reçu le ${dateDuBl(bl.recu_le)}` : null].filter(Boolean).join(' · '))),
                h('div', { class: 'bl-actions' }, btVoir(x.cle, bl.bl_recu_id, nom ?? 'sans numéro lu'), bt('cest-lui', MOTS_BL.cestLui, () => choisir(r, bl.bl_recu_id)))),
              choisi ? h('div', { class: 'bl-confirmation', role: 'group', dataset: { role: 'confirmer-correction' } },
                h('p', {}, choisi.numero ? `Le BL porte le numéro ${choisi.numero}, la facture ${x.numero}. ` : 'Aucun numéro n’a été lu sur ce BL. ',
                  h('b', {}, `Écrire le numéro ${x.numero} sur ce BL et le lier ?`)),
                h('small', { class: 'aide' }, MOTS_BL.lectureIa),
                h('div', { class: 'bl-actions' }, bt('annuler-correction', MOTS_BL.annuler, () => { r.choisi = null; redessiner(); }), bt('corriger-et-lier', enCours === x.cle ? MOTS_BL.enCours : MOTS_BL.corrigerOui, () => corrigerEtLier(d, x, choisi), { principal: true }))) : null);
          }))];
    return h('div', { class: 'bl-recherche', dataset: { role: 'recherche-bl' } }, dedans);
  }

  function actionsDuBon(d, x, groupe) {
    const r = x.rangee;
    const peut = !lecture();
    const voir = r.bl_recu_id ? btVoir(x.cle, r.bl_recu_id, x.titre) : null;
    const paire = (quoi) => () => geste(d, x.cle, () => donnees()[quoi](corpsPaire(d.f.id, r)));
    if (groupe === 'attendus') {
      return [voir,
        peut && r.geste_vu === 'refuse' && r.bl_recu_id ? bt('reprendre-bl', MOTS_BL.reprendre, paire('reprendre')) : null,
        peutChoisir() && endroits && lignesDuBonEntier(endroits, x.numero).nb ? bt('pas-de-bl-bon', MOTS_BL.pasDeBl, () => choisirBon(d, x.cle, x.numero, 'pas_de_bl')) : null,
        peut ? bt('chercher-bl', recherche?.cle === x.cle ? MOTS_BL.fermer : MOTS_BL.chercher, () => ouvrirRecherche(d, x), { 'aria-expanded': String(recherche?.cle === x.cle) }) : null];
    }
    if (r.sens === 'lie') return [voir, peut ? bt('defaire-bl', MOTS_BL.defaire, paire('defaire')) : null];
    if (r.sens === 'propose') {
      return [voir, peut ? bt('valider-bl', MOTS_BL.valider, () => geste(d, x.cle, () => donnees().valider(corpsValider(d.f.id, r))), { ic: 'check' }) : null, peut ? bt('refuser-bl', MOTS_BL.refuser, paire('refuser')) : null];
    }
    return [voir, peut ? bt('forcer-bl', MOTS_BL.forcer, () => { forcer = forcer === x.cle ? null : x.cle; redessiner(); }, { 'aria-expanded': String(forcer === x.cle) }) : null];
  }

  function avertissement(d, x) {
    const r = x.rangee;
    const explication = r.sens === 'lie' && r.alerte && x.explique;
    if ((groupeSansAvis(r) || (explication && !r.raison)) && !x.avis) return null;
    return h('div', { class: 'bl-avertissement', dataset: { role: 'avertissement-bl' } },
      [r.alerte && !explication ? r.alerte_texte : null, r.raison ? r.raison_texte : null, x.avis].filter(Boolean).map((t) => h('p', {}, icone('triangle-alert', { taille: 14 }), ' ', h('b', {}, t))),
      r.raison === 'fournisseur_different' ? h('small', { class: 'aide' }, `Facture : ${d.f.fiche_fournisseur?.nom || d.f.fournisseur || 'fournisseur non lu'} · BL : ${r.fournisseur_bl || 'fournisseur non lu'}`) : null,
      r.alerte && !explication && r.sens === 'lie' ? h('small', { class: 'aide', dataset: { role: 'a-expliquer' } }, MOTS_BL.aExpliquer) : null,
      r.alerte && r.autre_facture_id ? h('a', { href: lien(adresseFacture(r.autre_facture_id)), dataset: { role: 'autre-facture' } }, `Ouvrir la facture ${r.autre_facture_numero || 'déjà liée'}`) : null,
      forcer === x.cle && !lecture() ? h('div', { class: 'bl-confirmation', role: 'group', dataset: { role: 'confirmer-forcer' } }, h('p', {}, h('b', {}, MOTS_BL.forcerTitre)),
        h('div', { class: 'bl-actions' }, bt('annuler-forcer', MOTS_BL.annuler, () => { forcer = null; redessiner(); }),
          bt('forcer-bl-oui', MOTS_BL.forcerOui, () => geste(d, x.cle, () => donnees().valider(corpsValider(d.f.id, r, true)))))) : null);
  }
  const groupeSansAvis = (r) => !r.alerte && (r.sens === 'cite_sans_recu' ? r.raison === 'pas_encore_recu' : !r.raison);

  /** T57 : ce qui est écrit au stylo sur le BL (une ligne par texte). Le chantier se choisit à l'étape « Chantiers ». */
  const ecrits = (r) => (r.ecritures ?? []).map((e) => h('small', { class: 'aide bl-detail', dataset: { role: 'ecrit-a-la-main' } }, icone('pencil', { taille: 12 }), ` ${MOTS_BL.ecrit} : « ${e.texte} »${devantLigne(e) ? ` · ${devantLigne(e)}` : ''}`));

  // ------------------------------------------------------------ 222 : la liste « BL » de chaque ligne
  const ordreDe = (v) => (v === null ? {} : { ordre_vu: v });
  const corpsLigne = (d, x, choix, numeroBl = null) => ({ facture_id: d.f.id, endroit: x.rangee, ...(x.ligneId ? { ligne_id: x.ligneId } : {}), choix, ...(numeroBl ? { bon_numero: numeroBl } : {}), ...ordreDe(x.ordre) });
  async function choisirLigne(d, x, choix, numeroBl = null) {
    await geste(d, x.cle, () => donnees().choisir(corpsLigne(d, x, choix, numeroBl)));
    // 225 : un réglage d'étoile choisi avant le premier « Aucun BL » s'applique au lien qui vient de naître.
    if (choix === 'pas_de_bl' && !erreur && await etoiles.apresChoix([{ endroit: x.cle, choixId: 'pas_de_bl' }])) await relire(d);
  }
  /** 225 : « Valider les propositions (n) » : ligne par ligne ; un refus arrête la suite et le dit. */
  async function validerPropositions(d, liste) {
    if (enCours !== null || lecture()) return;
    enCours = 'groupe'; erreur = null; redessiner();
    const faites = [];
    for (const x of liste) {
      try { await donnees().choisir(corpsLigne(d, x, 'pas_de_bl')); faites.push(x); } catch (e) {
        console.warn('Facture : « Aucun BL » non validé', e?.code ?? e?.message);
        erreur = { cle: 'groupe', texte: `${faites.length ? `${TEXTES_VALIDER.echecPartiel(faites.length, liste.length)} ` : ''}${e?.message || MOTS_BL.geste}` };
        break;
      }
    }
    enCours = null;
    await relire(d);
    if (await etoiles.apresChoix(faites.map((x) => ({ endroit: x.cle, choixId: 'pas_de_bl' })))) await relire(d);
  }
  const choisirBon = (d, cle, numeroBon, choix) => geste(d, cle, () => donnees().choisirBon({ facture_id: d.f.id, bon_numero: numeroBon, choix, ...ordreDe(lignesDuBonEntier(endroits, numeroBon).ordre) }));

  function ouvrirBls(d, x, zone) {
    const noms = [d.f.fiche_fournisseur?.nom, d.f.nom_court_fournisseur, d.f.fournisseur];
    const sirens = [d.f.fiche_fournisseur?.siren, d.f.fournisseur_siren];
    let lecturePanne = false;
    const unBon = (numeroBl, recuLe = null) => ({ texte: `BL ${numeroBl}`, role: 'entree-bl', sousTitre: recuLe && dateDuBl(recuLe) ? `reçu le ${dateDuBl(recuLe)}` : null,
      choisir: () => (numeroBl === x.bonLu ? (x.choix ? choisirLigne(d, x, 'defaut') : undefined) : choisirLigne(d, x, 'bl', numeroBl)) });
    const entrees = (saisie) => {
      const c = choixDeBons({ endroits, rangees, recus }, { noms, sirens });
      const groupesDeChoix = [c.facture.map((n) => unBon(n)), c.meme.map((b) => unBon(b.numero, b.recuLe)), c.nonLu.map((b) => unBon(b.numero, b.recuLe))]
        .map((l) => l.filter((e) => numeroCorrespond(e.texte.slice(3), saisie))).filter((l) => l.length);
      // 227 : un numéro tapé qui n'est pas proposé se pose quand même (seulement quand la base l'accepte).
      const main = automatique === true ? numeroBlSaisi(saisie, [...c.facture, ...c.meme.map((b) => b.numero), ...c.nonLu.map((b) => b.numero)]) : null;
      return [!saisie.trim() ? { texte: MOTS_BL.pasDeBl, role: 'entree-pas-de-bl', choisir: () => choisirLigne(d, x, 'pas_de_bl') } : null,
        ...groupesDeChoix.flatMap((l, i) => [i > 0 || !saisie.trim() ? { separation: true } : null, ...l]),
        main ? { separation: true } : null,
        main ? { texte: `${MOTS_BL.utiliser} ${main}`, role: 'entree-bl-main', choisir: () => choisirLigne(d, x, 'bl', main) } : null,
        recus === null ? { titre: lecturePanne ? MOTS_BL.recusErreur : MOTS_BL.recusChargement, role: 'bl-recus' } : null,
        x.choix && !saisie.trim() ? { separation: true } : null,
        x.choix && !saisie.trim() ? { texte: x.bonLu ? `${MOTS_BL.revenirLu} (BL ${x.bonLu})` : MOTS_BL.enleverChoix, role: 'entree-revenir', choisir: () => choisirLigne(d, x, 'defaut') } : null];
    };
    const liste = ouvrirListe(zone, { libelle: MOTS_BL.caseNom, recherche: { texte: MOTS_BL.chercherBl, role: 'chercher-bl-ligne' }, entrees, aucun: MOTS_BL.aucunTrouve });
    if (recus !== null) return;
    const pour = factureLue;
    void donnees().lireRecusPourListe().then((l) => { if (factureLue === pour) recus = l; }, (e) => { console.warn('Facture : BL sans facture illisibles', e?.code ?? e?.message); lecturePanne = true; })
      .then(() => liste.relister());
  }

  function caseBl(d, x, deja) {
    const texte = x.choix === 'pas_de_bl' ? MOTS_BL.pasDeBl : x.numero ? `BL ${x.numero}` : MOTS_BL.aChoisir;
    if (!peutChoisir()) return h('span', { dataset: { role: 'bl-de-la-ligne' } }, texte);
    const commun = { role: 'case-bl', cle: x.cle, nom: MOTS_BL.caseNom, desactive: occupe(), enCours: enCours === x.cle, surOuvrir: (zone) => ouvrirBls(d, x, zone), etoile: x.retenable ? etoiles.etoile(x.cle) : null };
    const laCase = x.propose
      ? caseChoix({ ...commun, etat: 'propose', texte: MOTS_BL.pasDeBl, coche: { valeur: MOTS_BL.pasDeBl, enCours: enCours === x.cle, onclick: () => choisirLigne(d, x, 'pas_de_bl') } })
      // 227 : posé par la règle : ✨, bord plein (comme une catégorie), et le mot sous la case ; la liste permet de l'enlever.
      : caseChoix({ ...commun, ...(x.posee ? { etat: 'auto' } : { style: x.choix === 'pas_de_bl' || x.numero ? 'ici' : 'afaire' }), texte });
    const posee = x.posee ? h('small', { class: 'aide sous-case-ia', dataset: { role: 'bl-automatique' } }, MOTS_BL.automatique) : null;
    // Base sans 227 : « automatique » est rangé mais la pose sans clic n'existe pas ; on le dit sous la case, après « Oui » comme après un réglage à l'étoile.
    const pasEncore = automatique === false && x.automatique && (x.propose || x.choix === 'pas_de_bl') ? h('small', { class: 'aide sous-case-ia', dataset: { role: 'auto-pas-encore' } }, MOTS_LIEN_PAS_DE_BL.pasEncore) : null;
    return x.retenable ? [laCase, posee, pasEncore, ...etoiles.sous(x.cle, { valeurId: x.choix, deja })].filter(Boolean) : posee ? [laCase, posee] : laCase;
  }

  // ------------------------------------------------------------ ce que l'étape ajoute au tableau « Les lignes » (27/12/2026 : UN seul tableau, le même à toutes les étapes ; contrat : examiner.js, blocLignes)
  /** L'état d'un bon, écrit à droite de sa ligne « BL n° … » : les titres de groupes ne rangent plus les bons, chacun reste à sa place du PDF et dit son état. */
  function etatDuBon(x, groupe) {
    if (enCours === x.cle) return h('small', { class: 'aide', role: 'status' }, MOTS_BL.enCours);
    const valide = h('span', { class: 'bl-pastille bl-ok', dataset: { role: 'etat-bon', etat: 'valide' } }, icone('check', { taille: 12 }), MOTS_BL.valide);
    if (groupe === 'attendus') return [h('span', { class: 'bl-pastille bl-manque', dataset: { role: 'pas-recu' } }, MOTS_BL.pasRecu), iconeInfo(x.rangee.raison_texte || '', x.titre)];
    if (groupe === 'valides') return valide;
    if (groupe === 'valider') return h('span', { class: 'bl-pastille bl-etat-attention', dataset: { role: 'etat-bon', etat: 'a-valider' } }, MOTS_BL.aValider);
    return [h('span', { class: 'bl-pastille bl-etat-attention', dataset: { role: 'etat-bon', etat: 'a-regarder' } }, icone('triangle-alert', { taille: 12 }), MOTS_BL.aRegarder), x.rangee.sens === 'lie' ? valide : null];
  }
  /** Ce qui se lit sous le titre d'un bon : la ligne grise d'avant, ce qui est écrit à la main sur le BL, l'avertissement, « Chercher… », le refus d'un geste. */
  const sousLeBon = (d, x) => [h('small', { class: 'aide bl-detail', dataset: { role: 'detail-bon' } }, detailDuBon(x)), ecrits(x.rangee), avertissement(d, x), blocRecherche(d, x), phraseErreur(x.cle)].flat().filter(Boolean);
  const montantDuBon = (x) => (x.rangee.bon_cite === false ? null : h('span', { class: 'bl-montant-bon', dataset: { role: 'montant-bon' } }, ' · ', ouManque(x.montant === null ? '—' : euros(x.montant), MOTS_BL.montantNonLu, 'Montant du bon')));
  const boutonDetail = (cle, numero) => boutonDeplier({ ouvert: deplies.has(cle), quoi: `BL ${numero}`, desactive: occupe(), dataset: { action: 'detailler', role: 'detailler' },
    surClic: () => { deplies = basculerDans(deplies, cle); fermerListe(); redessiner(); } });
  const basculerDans = (ensemble, cle) => new Set(ensemble.has(cle) ? [...ensemble].filter((v) => v !== cle) : [...ensemble, cle]);
  const droiteDuBon = (d, x, groupe) => h('div', { class: 'bl-actions' }, etatDuBon(x, groupe), actionsDuBon(d, x, groupe));
  /** « Aucun BL » pour tout le bon : le bon a quitté les groupes, le geste se défait au même endroit. */
  const droiteSansBl = (d, n) => h('div', { class: 'bl-actions', dataset: { role: 'bon-sans-bl', bon: n } }, enCours === `bon:${n}` ? h('small', { class: 'aide', role: 'status' }, MOTS_BL.enCours) : h('span', { class: 'bl-pastille', dataset: { role: 'etat-bon', etat: 'aucun-bl' } }, MOTS_BL.pasDeBl),
    peutChoisir() ? bt('defaire-pas-de-bl', MOTS_BL.defaire, () => choisirBon(d, `bon:${n}`, n, 'defaut')) : null);

  /** La liste « BL » d'une ligne (ou d'une rangée hors des lignes), avec ce qui se lit à côté. L'état du bon n'est pas répété sur ses lignes : il n'est dit que si la ligne n'est pas sous CE bon. */
  function caseDeLigne(d, x, deja, { sousSonBon = false, titre = false } = {}) {
    const montant = x.montant === null ? ouManque(null, MOTS_BL.montantLigneNonLu, 'Total HT') : euros(x.montant);
    const mots = [titre ? h('b', {}, x.titre ?? ouManque(null, BULLES_FACTURE.nonLu, 'Désignation')) : null, titre ? h('span', { class: 'aide' }, ' · ', montant) : null,
      x.premiere ? h('span', { class: 'aide', dataset: { role: 'premiere-fois' } }, MOTS_BL.premiereFois) : null,
      x.etat && !sousSonBon ? h('span', { class: `bl-etat bl-etat-${x.etat.ton}`, dataset: { role: 'etat-bl' } }, x.etat.texte) : null].filter(Boolean);
    return h('div', { class: 'etape-rangee bl-ligne', dataset: { role: 'ligne-bl', ligne: x.cle } },
      h('div', { class: 'etape-rangee-mots bl-ligne-mots' }, mots, phraseErreur(x.cle)),
      h('div', { class: 'etape-rangee-case bl-case' }, caseBl(d, x, deja)));
  }

  /**
   * Ce que l'étape ajoute au tableau « Les lignes ». Au-dessus : le refus d'un geste d'ensemble, « la lecture des bons n'est pas sûre », les boutons jaunes ; sur la ligne de chaque bon : son état et
   * ses boutons (« Voir le BL », « Valider », « Refuser », « Aucun BL », « Chercher… », « Défaire »…) ; sous une ligne : sa liste « BL » ; au-dessous : ce que le tableau ne peut pas porter
   * (« Hors des lignes », « Autres bons de cette facture ») et « Ce qui a été lu sur le BL ».
   */
  function extension(d) {
    nomFournisseur = d.f.nom_court_fournisseur || d.f.fiche_fournisseur?.nom || d.f.fournisseur || '';
    const ext = { bloc: 'etape-bons', titre: MOTS_BL.titre, classe: 'etape-bons', avant: [], apres: [] };
    if (etat === 'chargement') { ext.avant.push(h('p', { class: 'aide', role: 'status' }, MOTS_BL.chargement)); return ext; }
    demanderAutomatique(); // dans TOUS les cas, étape ouverte : « Utiliser BL <numéro> » existe aussi sur une facture sans habitude (toutes les lignes ont un numéro lu, fournisseur non reconnu)
    fermerListe(); // une liste restée ouverte appartient à l'ancien dessin
    const g = groupes(d);
    const vu = blVu();
    const groupeDe = new Map(GROUPES_BL.flatMap((nom) => g[nom].map((x) => [x.numero, { x, groupe: nom }])));
    const sansBl = endroits ? bonsSansBl(endroits, rangees) : [];
    const lignes = endroits ? lignesBl(endroits, rangees, Array.isArray(d.toutesLignes) ? d.toutesLignes : [], habitudes) : [];
    const parLigne = new Map(lignes.filter((x) => x.ligne).map((x) => [x.ligne, x]));
    const deja = new Set(); // la question d'un article n'est posée qu'une fois
    // Le bon dont le titre est au-dessus de chaque ligne, comme le tableau le dessine : au rang, dans TOUTES les lignes (celles ajoutées à la main comprises) ; null : « Autres lignes », ou facture sans bon.
    const lues = (Array.isArray(d.toutesLignes) ? d.toutesLignes : []).filter((l) => !l.ajoutee_a_la_main);
    const lu = lectureQuiColle(d.f.extraction, Array.isArray(d.toutesLignes) ? d.toutesLignes : []);
    const titres = lu ? bonsDe(lu, lues.length) : [];
    const titreDe = new Map();
    for (const b of titres) for (const l of (d.toutesLignes ?? []).slice(b.premiere_ligne - 1, b.derniere_ligne)) if (!titreDe.has(l)) titreDe.set(l, String(b.numero));
    const dansLeTableau = new Set(); // les bons qui ont leur ligne de titre : ils portent leur état et leurs boutons, une seule fois
    const proposees = peutChoisir() ? lignes.filter((x) => x.propose) : [];
    ext.avant.push(...[
      phraseErreur('groupe'),
      // La facture cite des bons mal lus : la raison reste écrite, au-dessus du tableau.
      compte?.raison === 'bons_non_surs' && compte.raison_texte ? h('p', { class: 'bl-etat-attention', dataset: { role: 'bons-non-surs' } }, icone('triangle-alert', { taille: 14 }), ' ', compte.raison_texte) : null,
      g.valider.length && !lecture() ? h('p', { class: 'bl-actions bl-ensemble', dataset: { role: 'valider-retrouves' } },
        bt('valider-tous-bl', enCours === 'groupe' ? MOTS_BL.enCours : phraseValiderTous(g.valider.length), () => validerTous(d, g.valider), { principal: true, ic: 'check', 'aria-busy': String(enCours === 'groupe'), delaiOccupe: 120000 })) : null,
      proposees.length ? h('p', { class: 'bl-actions bl-ensemble', dataset: { role: 'propositions-bl' } }, h('small', { class: 'aide' }, TEXTES_VALIDER.phrase),
        bt('valider-propositions-bl', enCours === 'groupe' ? TEXTES_VALIDER.enCours : TEXTES_VALIDER.bouton(proposees.length), () => validerPropositions(d, proposees), { principal: true, 'aria-busy': String(enCours === 'groupe'), delaiOccupe: 120000 })) : null,
    ].filter(Boolean));
    ext.bon = (bon) => {
      const numero = String(bon.numero);
      const premier = !dansLeTableau.has(numero);
      dansLeTableau.add(numero);
      const trouve = groupeDe.get(numero) ?? null;
      const aDesLignes = endroits !== null && [...titreDe.values()].includes(numero);
      const deplier = aDesLignes ? [' ', boutonDetail(`bon:${numero}`, numero)] : null;
      const montrer = () => { if (blVu()) voirBl(null); };
      if (trouve) {
        const { x, groupe } = trouve;
        const montre = vu?.bl_recu_id && vu.bl_recu_id === x.rangee.bl_recu_id;
        // Le même numéro écrit deux fois sur la facture : l'état et les boutons sur sa première ligne de titre, l'état seul sur la seconde.
        return { classe: `etape-rang-bon bl-bon${montre ? ' bl-vu' : ''}`, dataset: { bl: 'bon', bon: numero, groupe }, titre: [montantDuBon(x), deplier], gauche: premier ? sousLeBon(d, x) : null,
          droite: premier ? droiteDuBon(d, x, groupe) : h('div', { class: 'bl-actions' }, etatDuBon(x, groupe)), surClic: montrer };
      }
      if (sansBl.includes(numero)) return { classe: 'etape-rang-bon bl-bon', dataset: { bl: 'bon', bon: numero, groupe: 'sans-bl' }, titre: deplier, gauche: premier ? [phraseErreur(`bon:${numero}`)].filter(Boolean) : null, droite: premier ? droiteSansBl(d, numero) : null, surClic: montrer };
      // Un BL est montré à la place de la facture : un clic sur n'importe quel titre du tableau ramène la facture.
      return aDesLignes ? { classe: 'etape-rang-bon', dataset: { bon: numero }, titre: deplier, surClic: montrer } : vu ? { surClic: montrer } : null;
    };
    ext.autres = () => (vu ? { surClic: () => { if (blVu()) voirBl(null); } } : null);
    ext.ligne = (l) => {
      const x = parLigne.get(l) ?? null;
      // Base sans la vue par ligne (222), ou ligne que la base ne rend pas : rien à choisir ici ; un clic ramène quand même la facture quand un BL est montré à sa place.
      if (!x) return vu ? { surClic: () => { if (blVu()) voirBl(null); } } : null;
      const titre = titreDe.get(l) ?? null;
      // La ligne suit le bon écrit au-dessus d'elle : même numéro, sans choix à elle ; ou le bon ENTIER est en « Aucun BL » (le bon le dit, avec « Défaire »).
      const sousSonBon = titre !== null && ((x.numero !== null && String(x.numero) === titre && !x.choix) || (x.choix === 'pas_de_bl' && !x.posee && String(x.bonLu) === titre && sansBl.includes(titre)));
      // Toujours montrée : sans bon au-dessus, BL autre que celui de son bon, « Aucun BL » (choisi, proposé ou posé seul). Sinon : au clic, ou par « Déplier ».
      const montree = !sousSonBon || montrees.has(x.cle) || deplies.has(`bon:${titre}`);
      const refus = montree ? null : phraseErreur(x.cle);
      return { classe: 'etape-ligne', dataset: { blLigne: x.cle }, datasetSous: { blLigne: x.cle }, sous: montree ? [caseDeLigne(d, x, deja, { sousSonBon })] : [refus].filter(Boolean),
        surClic: () => { if (blVu()) voirBl(null); if (sousSonBon) montrees = basculerDans(montrees, x.cle); fermerListe(); } };
    };
    // Ce que le tableau ne peut pas porter : les rangées qui ne sont pas des lignes du PDF, et les bons sans ligne de titre (calculés après les lignes de titre : le gabarit les demande au dessin).
    const hors = lignes.filter((x) => !x.ligne);
    const apres = () => {
      const autres = [...GROUPES_BL.flatMap((nom) => g[nom].map((x) => ({ x, groupe: nom }))).filter(({ x }) => !dansLeTableau.has(x.numero)), ...sansBl.filter((n) => !dansLeTableau.has(n)).map((n) => ({ sans: n }))];
      return [
        hors.length ? h('div', { class: 'bl-hors etape-cases', dataset: { role: 'hors-des-lignes' } }, h('h3', {}, MOTS_BL.horsLignes), hors.map((x) => caseDeLigne(d, x, deja, { titre: true }))) : null,
        autres.length ? h('div', { class: 'bl-hors', dataset: { role: 'autres-bons' } }, h('h3', {}, MOTS_BL.autresBons), autres.map((a) => (a.sans
          ? h('div', { class: 'bl-autre-bon', dataset: { bl: 'bon', bon: a.sans, groupe: 'sans-bl' } }, h('div', { class: 'bl-rang' }, h('div', {}, h('b', {}, `BL ${a.sans}`), phraseErreur(`bon:${a.sans}`)), droiteSansBl(d, a.sans)))
          : h('div', { class: `bl-autre-bon bl-bon${vu?.bl_recu_id && vu.bl_recu_id === a.x.rangee.bl_recu_id ? ' bl-vu' : ''}`, dataset: { bl: 'bon', bon: a.x.numero, groupe: a.groupe } },
            h('div', { class: 'bl-rang' }, h('div', {}, h('b', {}, a.x.titre), montantDuBon(a.x)), droiteDuBon(d, a.x, a.groupe)), sousLeBon(d, a.x))))) : null,
        vu ? h('div', { class: 'bl-lu', dataset: { role: 'lu-sur-le-bl' } }, h('h3', {}, MOTS_BL.lu), h('dl', {},
          [[MOTS_BL.luNumero, vu.numero], [MOTS_BL.luFournisseur, vu.fournisseur], [MOTS_BL.luDate, dateDuBl(vu.date_bon)], [MOTS_BL.luType, MOTS_BL.types[vu.type_bl]]].map(([nom, v]) => h('div', {}, h('dt', {}, nom), h('dd', {}, v || valeurManquante((nom !== MOTS_BL.luType && vu.raison_texte) || MOTS_BL.nonLu, nom))))), ecrits(vu),
          vu.supprimable ? h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', disabled: occupe(), dataset: { action: 'supprimer-bl' }, onclick: () => supprimerBl(d, vu) }, icone('trash-2', { taille: 14 }), MOTS_SUPPRESSION.supprimer) : null) : null,
      ].filter(Boolean);
    };
    ext.apres = apres;
    return ext;
  }

  return {
    charger, extension, bouton,
    etat: () => etat,
    /** L'étape peut s'ouvrir : lue, et la facture cite au moins un bon. */
    /** Avec la vue par ligne (222), toujours : une facture sans bon cité se range aussi, et une facture rejetée se lit. */
    ouvrable: () => etat === 'ok' && (endroits !== null || Number(compte?.cites) > 0),
    phraseReste: (d) => {
      if (etat !== 'ok' || compte === null || !(endroits || Number(compte.cites) > 0)) return null;
      return phraseResteBons(groupes(d), (endroits ?? []).filter((e) => !e.fait && !e.numero).length);
    },
    /** T57 : les textes au stylo du BL LIÉ à ce bon (une personne a validé le lien) ; sinon rien : un BL seulement proposé n'indique encore aucun chantier. */
    ecrituresDuBon: (numeroBon) => (etat === 'ok' ? rangees.filter((r) => r.sens === 'lie' && String(r.bon_numero) === String(numeroBon)).flatMap((r) => r.ecritures ?? []) : []),
    arreter: () => { numero += 1; factureLue = null; },
  };
}
