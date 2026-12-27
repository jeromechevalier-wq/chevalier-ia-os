// Rapprochement des bons de livraison, lot 1 (23/12/2026) : l'étape « 2 · Bons de livraison » de la fiche d'une facture (dessin du 23/12, pages 1 à 5 ; choix à valider par le propriétaire).
// Quatre groupes : « À regarder », « Retrouvés, à valider », « Pas encore reçus », puis « Validés » repliés. Rien n'est jamais lié tout seul ; chaque geste est enregistré tout de suite.
// « Valider les N retrouvés » appelle la porte `valider_lien_bl` bon par bon (un refus arrête la suite et le dit) et ne prend JAMAIS un bon à regarder.
// La barre des étapes (affectation-etape.js) dessine le bouton ; ce fichier garde l'état et dessine le bloc. Aucune règle de rapprochement ici : voir bl-logique.js.
import { h, icone, iconeInfo, toast, valeurManquante } from '../../os/ui.js';
import { lien } from '../../os/router.js';
import { ouManque } from '../achatscommun/donnee-manquante.js';
import { bonsDe, lectureQuiColle } from './lignes-facture.js';
import { euros, BULLES_FACTURE } from './logique.js';
import { MOTS_SUPPRESSION, demanderSuppression, direSupprime } from './suppression.js';
import { adresseFacture } from './onglets-liens.js';
import { TEXTES_REPERES } from './reperes-facture.js';
import { MOTS_BL, GROUPES_BL, rangerBons, etatDuBouton, phraseResteBons, phraseValiderTous, phraseValides, phraseEchecPartiel, detailDuBon, corpsPaire, corpsValider, corpsCorriger, trierSansFacture, dateDuBl, devantLigne, lignesBl, lignesDuBonEntier, bonsSansBl, choixDeBons, numeroCorrespond, numeroBlSaisi, liensDesPasDeBl } from './bl-logique.js';
import { caseChoix, ouvrirListe, fermerListe } from '../regles/liste-choix.js';
import { creerEtoilesLiens } from '../regles/etoile-lien.js';
import { feuilleCommune } from '../achatscommun/feuille-commune.js';
import { TEXTES_VALIDER, MOTS_LIEN_PAS_DE_BL } from '../regles/textes.js';

const DUREE_ANNULER = 8000;

/**
 * `donnees()` : creerDonneesBl ; `redessiner()` : redessine la fiche ; `lecture()` : vrai pour un compte lecteur (aucun geste) ; `repere()` : les rappels du surlignage de la fiche ;
 * `voirBl(bl | null)` : montre ce BL à la place de la facture (null : retour à la facture) ; `blVu()` : le BL montré, ou null ;
 * `explique()` : « facturé deux fois ? » a son explication dans les Contrôles ; `apresGeste()` : la fiche relit ce contrôle après un geste.
 */
export function creerEtapeBons({ donnees, redessiner, lecture = () => false, repere = () => null, voirBl = () => {}, blVu = () => null, explique = () => false, apresGeste = async () => {} }) {
  let etat = 'chargement'; // chargement | ok | absente | erreur
  let compte = null;
  let rangees = [];
  let endroits = null; // 222 : une rangée par ligne ; null : base sans 222, l'étape d'avant
  let recus = null; // les BL reçus sans facture, lus à l'ouverture d'une liste
  let habitudes = null; // 225 : « Aucun BL » proposé ou « première fois » ; null : base sans 225
  let automatique = null; // 227 : la base pose « Aucun BL » seule (null : pas encore demandé ; une fois par session, et seulement quand une étoile se dessine)
  let automatiqueDemandee = false;
  let factureLue = null;
  let numero = 0;
  let enCours = null; // la clé du bon (ou 'groupe') qui s'enregistre
  let erreur = null; // { cle, texte } : sous le bon concerné, ou 'groupe'
  let valides = false; // « Validés » déplié
  let forcer = null; // la clé du bon dont « Lier quand même ? » est ouvert
  let recherche = null; // { cle, etat: 'chargement' | 'ok' | 'erreur', liste, choisi } : « Chercher… » ouvert sous un bon
  let ouvertureBl = null; // l'identifiant du BL en cours d'ouverture

  // 225 : l'étoile d'un article (la même que les catégories).
  const etoiles = creerEtoilesLiens({ regler: (id, mode, modeVu) => donnees().reglerModePasDeBl(id, mode, modeVu), surChangement: () => charger(derniere), redessiner: () => redessiner(), lecture: () => lecture() });
  let derniere = null; // la facture de la dernière lecture

  function oublier() { compte = null; rangees = []; endroits = null; habitudes = null; recus = null; enCours = null; erreur = null; valides = false; forcer = null; recherche = null; ouvertureBl = null; }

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
      if (habitudes) demanderAutomatique();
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
      if (automatique) etoiles.mettre(liensDesPasDeBl(habitudes, { automatique }));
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
      return [h('span', { class: 'bl-pastille bl-manque', dataset: { role: 'pas-recu' } }, MOTS_BL.pasRecu), iconeInfo(r.raison_texte || '', x.titre), voir,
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

  /** Un bon : une rangée du tableau. Un clic (hors boutons) surligne son numéro sur la facture ; si un BL est montré, la facture revient d'abord. */
  function rang(d, x, groupe) {
    const R = repere();
    const choix = x.bon ? R?.choixBon?.(x.bon) ?? null : null;
    const montrer = () => { if (blVu()) voirBl(null); R.voir(choix); };
    const vu = blVu()?.bl_recu_id && blVu().bl_recu_id === x.rangee.bl_recu_id;
    return h('tr', { class: `bl-bon${vu ? ' bl-vu' : ''}${choix ? ` ligne-reperable${R.actif(choix) ? ' repere-actif' : ''}` : ''}`, dataset: { role: 'bon-de-livraison', bon: x.numero, groupe, ...(choix ? { bonLigneId: choix.ligneId } : {}) },
      ...(choix ? { tabIndex: 0, 'aria-label': TEXTES_REPERES.voirBon, 'aria-current': R.actif(choix) ? 'true' : null, onclick: (e) => { if (!R.cliquable(e) && !e.target?.closest?.('.bl-confirmation, .bl-recherche')) montrer(); },
        onkeydown: (e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); montrer(); } } } : {}) },
    h('td', {}, h('div', { class: 'bl-rang' },
      h('div', {}, h('b', {}, x.titre), x.rangee.bon_cite === false ? null : [' · ', ouManque(x.montant === null ? '—' : euros(x.montant), MOTS_BL.montantNonLu, 'Montant du bon')],
        groupe === 'regarder' && x.rangee.sens === 'lie' ? [' ', h('span', { class: 'bl-pastille bl-ok' }, icone('check', { taille: 12 }), MOTS_BL.valide)] : null,
        h('small', { class: 'aide bl-detail' }, detailDuBon(x)), ecrits(x.rangee)),
      h('div', { class: 'bl-actions' }, enCours === x.cle ? h('small', { class: 'aide', role: 'status' }, MOTS_BL.enCours) : null, actionsDuBon(d, x, groupe))),
    avertissement(d, x), blocRecherche(d, x), phraseErreur(x.cle)));
  }

  function groupe(d, nom, liste) {
    if (!liste.length) return null;
    const titre = `${MOTS_BL.groupes[nom]} (${liste.length})`;
    const replie = nom === 'valides';
    const tete = h('tr', { class: `bl-groupe bl-groupe-${nom}` }, h('th', { scope: 'colgroup' }, h('div', { class: 'bl-rang' },
      replie ? h('button', { type: 'button', class: 'bl-replier', 'aria-expanded': String(valides), dataset: { action: 'replier-valides' }, onclick: () => { valides = !valides; redessiner(); } }, icone('check', { taille: 14 }), titre, icone(valides ? 'chevron-down' : 'chevron-right', { taille: 14 }))
        : h('span', {}, nom === 'regarder' ? icone('triangle-alert', { taille: 14 }) : nom === 'attendus' ? icone('x', { taille: 14 }) : null, ' ', titre),
      nom === 'valider' && !lecture() ? bt('valider-tous-bl', enCours === 'groupe' ? MOTS_BL.enCours : phraseValiderTous(liste.length), () => validerTous(d, liste), { principal: true, ic: 'check', 'aria-busy': String(enCours === 'groupe'), delaiOccupe: 120000 }) : null)));
    return h('tbody', { dataset: { role: 'groupe-bl', groupe: nom } }, tete, replie && !valides ? null : liste.map((x) => rang(d, x, nom)));
  }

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

  /** Une ligne de la facture ; un clic (hors case) la surligne sur le PDF, comme aux autres étapes. */
  function rangLigne(d, x, deja) {
    const R = repere();
    const choix = x.ligne ? R?.choixLigne?.(x.ligne) ?? null : null;
    const voir = () => { if (blVu()) voirBl(null); R.voir(choix); };
    const montant = x.montant === null ? ouManque(null, MOTS_BL.montantLigneNonLu, 'Total HT') : euros(x.montant);
    return h('tr', { class: `bl-ligne${choix ? ` ligne-reperable${R.actif(choix) ? ' repere-actif' : ''}` : ''}`, dataset: { role: 'ligne-bl', ligne: x.cle },
      ...(choix ? { tabIndex: 0, 'aria-label': TEXTES_REPERES.voirLigne, 'aria-current': R.actif(choix) ? 'true' : null, onclick: (e) => { if (!R.cliquable(e) && !e.target?.closest?.('.bl-case')) voir(); },
        onkeydown: (e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); voir(); } } } : {}) },
    h('td', {}, h('b', {}, x.titre ?? ouManque(null, BULLES_FACTURE.nonLu, 'Désignation')),
      h('small', { class: 'aide bl-detail' }, montant, x.premiere ? [' · ', h('span', { dataset: { role: 'premiere-fois' } }, MOTS_BL.premiereFois)] : null, x.etat ? [' · ', h('span', { class: `bl-etat bl-etat-${x.etat.ton}`, dataset: { role: 'etat-bl' } }, x.etat.texte)] : null),
      phraseErreur(x.cle)),
    h('td', { class: 'bl-case' }, caseBl(d, x, deja)));
  }

  function tableauLignes(d) {
    if (!endroits) return null;
    const lignes = lignesBl(endroits, rangees, Array.isArray(d.toutesLignes) ? d.toutesLignes : [], habitudes);
    const deja = new Set(); // la question d'un article n'est posée qu'une fois
    const proposees = peutChoisir() ? lignes.filter((x) => x.propose) : [];
    return h('div', { class: 'zone-tableau' }, h('table', { class: 'tableau tableau-bl', dataset: { role: 'lignes-bl' } },
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, MOTS_BL.colLigne), h('th', { scope: 'col', class: 'bl-case' }, MOTS_BL.colBl))),
      h('tbody', {}, lignes.map((x) => rangLigne(d, x, deja)))),
    proposees.length ? h('p', { class: 'bl-actions', dataset: { role: 'propositions-bl' } }, bt('valider-propositions-bl', enCours === 'groupe' ? TEXTES_VALIDER.enCours : TEXTES_VALIDER.bouton(proposees.length), () => validerPropositions(d, proposees), { principal: true, 'aria-busy': String(enCours === 'groupe'), delaiOccupe: 120000 }),
      h('small', { class: 'aide' }, TEXTES_VALIDER.phrase)) : null);
  }

  /** « BL n : Aucun BL · Défaire » : le bon a quitté les groupes, le geste se défait au même endroit. */
  function rangsSansBl(d) {
    const liste = bonsSansBl(endroits, rangees);
    if (!liste.length) return null;
    return h('tbody', { dataset: { role: 'bons-sans-bl' } }, liste.map((n) => h('tr', { dataset: { role: 'bon-sans-bl', bon: n } }, h('td', {},
      h('div', { class: 'bl-rang' }, h('div', {}, `BL ${n} : ${MOTS_BL.pasDeBl}`),
        h('div', { class: 'bl-actions' }, peutChoisir() ? bt('defaire-pas-de-bl', MOTS_BL.defaire, () => choisirBon(d, `bon:${n}`, n, 'defaut')) : null)),
      phraseErreur(`bon:${n}`)))));
  }

  /** Le bloc de l'étape, à la place du tableau « Les lignes ». */
  function bloc(d) {
    const zone = h('section', { class: 'carte-section examiner-bloc etape-bons', dataset: { bloc: 'etape-bons' } }, h('h2', {}, MOTS_BL.titre));
    if (etat === 'chargement') { zone.append(h('p', { class: 'aide', role: 'status' }, MOTS_BL.chargement)); return zone; }
    const g = groupes(d);
    const vu = blVu();
    fermerListe(); // une liste restée ouverte appartient à l'ancien dessin
    zone.append(...[
      phraseErreur('groupe'),
      // La facture cite des bons mal lus : la raison reste écrite, au-dessus du tableau.
      compte?.raison === 'bons_non_surs' && compte.raison_texte ? h('p', { class: 'bl-etat-attention', dataset: { role: 'bons-non-surs' } }, icone('triangle-alert', { taille: 14 }), ' ', compte.raison_texte) : null,
      tableauLignes(d),
      // 222 : sans aucun bon, le tableau des groupes n'est pas dessiné.
      !endroits || GROUPES_BL.some((nom) => g[nom].length) || bonsSansBl(endroits, rangees).length
        ? h('div', { class: 'zone-tableau' }, h('table', { class: 'tableau tableau-bons' }, GROUPES_BL.flatMap((nom) => [groupe(d, nom, g[nom]), nom === 'attendus' ? rangsSansBl(d) : null]))) : null,
      repere()?.phrase?.() ?? null,
      vu ? h('div', { class: 'bl-lu', dataset: { role: 'lu-sur-le-bl' } }, h('h3', {}, MOTS_BL.lu), h('dl', {},
        [[MOTS_BL.luNumero, vu.numero], [MOTS_BL.luFournisseur, vu.fournisseur], [MOTS_BL.luDate, dateDuBl(vu.date_bon)], [MOTS_BL.luType, MOTS_BL.types[vu.type_bl]]].map(([nom, v]) => h('div', {}, h('dt', {}, nom), h('dd', {}, v || valeurManquante((nom !== MOTS_BL.luType && vu.raison_texte) || MOTS_BL.nonLu, nom))))), ecrits(vu),
        vu.supprimable ? h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', disabled: occupe(), dataset: { action: 'supprimer-bl' }, onclick: () => supprimerBl(d, vu) }, icone('trash-2', { taille: 14 }), MOTS_SUPPRESSION.supprimer) : null) : null,
    ].filter(Boolean));
    return zone;
  }

  return {
    charger, bloc, bouton,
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
