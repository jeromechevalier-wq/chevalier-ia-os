// L'étape « 4 · Comptes » de la fiche d'une facture (maquette « Comptes » validée le 23/12/2026) : un compte pour toute la facture, un autre sur une ligne seulement si elle diffère. Chaque case est la
// liste de choix unique (../regles/liste-choix.js) ; chaque ligne porte l'étoile de son article (../regles/etoile-lien.js), la même que « Agence » et « Chantiers ». Toute la facture porte celle du
// lien « ce fournisseur → ce compte » (24/12/2026, migration 186 ; grise et sans menu sans elle). Quel compte est proposé se décide dans la base (181) ; ici on montre et on envoie le geste d'une personne, un par un. Choisir vaut validation.
// Montée par affectation-etape.js, qui garde la barre des étapes. Lue à part : une panne ici ne touche aucune autre étape.
import { h } from '../../os/ui.js';
import { boutonDeplier } from '../../os/bouton-deplier.js';
import { creerEtoilesLiens } from '../regles/etoile-lien.js';
import { caseChoix, etatDeChoix, ouvrirListe, fermerListe } from '../regles/liste-choix.js';
import { AUTEUR_AUTO } from '../regles/textes.js';
import { MOTS_COMPTES as M, libelleCompte, sousTitreCompte, marqueProposition, rangeeFacture, rangeesLignes, propositionsComptes, resteComptes, phraseResteComptes, liensDesComptes, comptesDuMenu,
  corpsCompte, motEtatCompte, phraseDHabitude } from './comptes-logique.js';

/** `donnees()` : creerDonneesComptes ; `redessiner()` ; `lecture()` : compte lecteur ; `moi()` : l'adresse de la personne. Le clic qui surligne une ligne sur le PDF est celui du tableau « Les lignes ». */
export function creerEtapeComptes({ donnees, redessiner, lecture = () => false, moi = () => '' }) {
  let etat = 'chargement'; // chargement | ok | absente | erreur
  let comptes = [];
  let rangees = [];
  let revenir = null; // 248 : les endroits où la liste propose « Revenir à la proposition » ; null : base sans la vue, la liste garde « À choisir »
  let factureId = null;
  let numero = 0;
  let sansVue = false;
  let enCours = null; // l'endroit qui s'enregistre, ou « propositions »
  let erreur = '';
  let deplie = false; // « Déplier » : le compte de chaque ligne est montré
  let montrees = new Set(); // les lignes cliquées : leur compte est montré sous elles
  const etoiles = creerEtoilesLiens({ regler: (id, mode, modeVu) => donnees().reglerModeCompte(id, mode, modeVu), redessiner: () => redessiner(), lecture: () => lecture(), surChangement: () => relire(), fournisseur: () => nomFournisseur });
  let nomFournisseur = ''; // pour le menu de l'étoile

  const compte = (id) => comptes.find((c) => c.id === id) ?? null;
  const auteur = (r) => (r.origine === 'automatique' ? AUTEUR_AUTO : r.choisi_par);

  /** `discret` : relecture demandée par une autre étape : la fiche n'est redessinée que si quelque chose a changé (une liste ouverte ne se ferme pas pour rien). */
  async function charger(id, { discret = false } = {}) {
    if (sansVue || !donnees()) return; // base sans la migration 181 : une seule question par fiche ouverte
    const n = ++numero;
    const avant = JSON.stringify([factureId === id ? etat : 'chargement', rangees, revenir]);
    if (id !== factureId) { factureId = id; etat = 'chargement'; comptes = []; rangees = []; revenir = null; erreur = ''; deplie = false; montrees = new Set(); etoiles.mettre(null, { nouvelle: true }); }
    try {
      const r = await donnees().lireComptesFacture(id);
      if (n !== numero) return;
      sansVue = r.absente; comptes = r.comptes; rangees = r.rangees; revenir = r.revenir ?? null;
      etat = comptes.length && rangees.length ? 'ok' : 'absente';
      etoiles.mettre(etat === 'ok' ? liensDesComptes(rangees, comptes) : null);
    } catch (e) {
      if (n !== numero) return;
      console.warn('Facture : comptes illisibles', e?.code ?? e?.message);
      etat = 'erreur';
    }
    if (discret && (etat === 'absente' && sansVue || JSON.stringify([etat, rangees, revenir]) === avant)) return;
    redessiner();
  }
  const relire = () => (factureId === null ? null : charger(factureId));

  /** Un geste. Rend vrai s'il est enregistré ; un refus s'écrit en haut de l'étape, avec la phrase de la porte. */
  async function envoyer(r, choix) {
    try { await donnees().affecterCompte(corpsCompte(factureId, r, choix)); return true; } catch (e) {
      console.warn('Facture : compte non enregistré', e?.code ?? e?.message);
      erreur = e?.message || M.echec;
      return false;
    }
  }
  async function poser(r, choix) {
    if (enCours !== null || lecture()) return;
    enCours = r.endroit; erreur = ''; redessiner();
    const ok = await envoyer(r, choix);
    enCours = null;
    await relire();
    if (ok && choix.compteId && await etoiles.apresChoix([{ endroit: r.endroit, choixId: choix.compteId }])) await relire();
  }
  /** Toutes les propositions, la facture d'abord ; le premier refus arrête la suite (ce qui est enregistré le reste, et se voit). */
  async function validerTout() {
    if (enCours !== null || lecture()) return;
    enCours = 'propositions'; erreur = ''; redessiner();
    const faits = [];
    for (const r of propositionsComptes(rangees)) {
      if (!(await envoyer(r, { reponse: 'compte', compteId: r.compte_id }))) break;
      faits.push({ endroit: r.endroit, choixId: r.compte_id });
    }
    enCours = null;
    await relire();
    if (await etoiles.apresChoix(faits)) await relire(); // une étoile réglée avant ce premier choix
  }

  // ------------------------------------------------------------ la liste d'une case
  function ouvrir(zone, r) {
    let tous = false;
    const entree = (c, role, plus = {}) => ({ texte: libelleCompte(c), role, choisir: () => poser(r, { reponse: 'compte', compteId: c.id }), ...plus });
    const bouton = h('button', { type: 'button', class: 'etape-menu-entree compte-tous', 'aria-expanded': 'false', dataset: { action: 'tous-les-comptes' }, onclick: () => {
      tous = !tous; bouton.textContent = tous ? M.moins : M.tous; bouton.setAttribute('aria-expanded', String(tous)); liste.relister();
    } }, M.tous);
    const liste = ouvrirListe(zone, {
      libelle: r.ligne_id ? `Compte : ${r.designation || M.sansNom}` : M.compteFacture, recherche: { texte: M.chercher, role: 'chercher-compte' }, aucun: M.aucun,
      pied: comptes.some((c) => !c.utile && !c.archive) ? bouton : null,
      // 248 : « Revenir à la proposition » remplace « À choisir » (même place), là où la base dit qu'il y a quelque chose à oublier.
      ...(revenir === null ? { aChoisir: r.reponse === 'compte' ? () => poser(r, { reponse: 'a_choisir' }) : null }
        : { aChoisir: revenir.includes(r.endroit) ? () => poser(r, { reponse: 'revenir' }) : null, entreeVider: { texte: M.revenir, role: 'entree-revenir' } }),
      entrees: (saisie) => {
        const m = comptesDuMenu(comptes, { saisie, proposeId: r.etat === 'propose' ? r.compte_id : null, tous });
        return [m.propose ? entree(m.propose, 'entree-proposee', { marque: marqueProposition(r.source) }) : null,
          r.ligne_id && r.etat !== 'herite' && !saisie.trim() ? { texte: M.commeFacture, role: 'entree-comme-facture', fixe: true, choisir: () => poser(r, { reponse: 'comme_au_dessus' }) } : null,
          ...m.utiles.map((c) => entree(c, 'entree-compte')),
          m.autres.length && (m.utiles.length || m.propose) ? { separation: true, role: 'autres-comptes' } : null, ...m.autres.map((c) => entree(c, 'entree-compte'))];
      },
    });
  }

  /**
   * La case « Compte » d'un endroit (toute la facture, ou une ligne), avec sa catégorie, son état, son habitude et ce que son étoile écrit. La désignation et le montant d'une ligne ne sont pas
   * répétés : ils sont sur la ligne du tableau, juste au-dessus.
   */
  function carte(r, { bloque, questions, tete = null }) {
    const ligne = Boolean(r.ligne_id);
    const c = compte(r.compte_id);
    const etatCase = r.etat === 'propose' ? 'propose' : r.etat === 'valide' ? etatDeChoix({ valeur: r.compte_id, auteur: auteur(r) }) : 'a_choisir';
    const suit = r.etat === 'herite' || r.etat === 'par_ligne';
    const texte = r.etat === 'par_ligne' ? M.parLigne : r.compte_id ? libelleCompte(c) : r.etat === 'herite' ? M.commeFacture : M.aChoisir;
    const fige = bloque || lecture();
    // Une question à la fois dans l'étape (celle de la facture, dessinée d'abord, passe devant) : sur une longue facture, elles ne s'empilent pas. Une ligne attend d'être choisie ; la facture
    // demande dès que la case montre le compte du lien, proposé ou choisi (dessin du 24/12).
    const dessous = etoiles.sous(r.endroit, { valeurId: r.confirme || (!ligne && r.etat === 'propose') ? r.compte_id : null, bloque: fige || questions.size > 0, deja: questions });
    const habitude = phraseDHabitude(r, comptes);
    return h('div', { class: `compte-carte${ligne ? ' compte-carte-ligne' : ''}`, dataset: { role: ligne ? 'compte-ligne' : 'compte-facture', etat: r.etat, endroit: r.endroit } },
      h('div', { class: 'compte-gauche' }, tete,
        h('div', { class: 'compte-tete aide' }, h('span', { dataset: { role: 'compte-categorie' } }, sousTitreCompte(r) ?? ''), h('span', { dataset: { role: 'compte-etat' } }, motEtatCompte(r, comptes, moi())))),
      h('div', { class: 'compte-droite etape-cases' },
        h('div', { class: 'compte-choix' }, caseChoix({ ...(suit ? { style: 'dessus' } : { etat: etatCase }), texte, role: 'case-compte', cle: r.endroit, nom: ligne ? r.designation || M.sansNom : M.compteFacture,
          desactive: fige || enCours !== null, enCours: enCours === r.endroit, surOuvrir: (zone) => ouvrir(zone, r),
          coche: r.etat === 'propose' && !fige ? { valeur: texte, desactive: enCours !== null, enCours: enCours === r.endroit, onclick: () => poser(r, { reponse: 'compte', compteId: r.compte_id }) } : null,
          etoile: etoiles.etoile(r.endroit, { bloque: fige }) })),
        habitude ? h('small', { class: 'aide sous-case-ia', dataset: { role: 'compte-habitude' } }, habitude) : null,
        ...dessous));
  }

  return {
    charger, etat: () => etat, rangees: () => rangees,
    /** Liste des comptes vide : la vue existe, le rond reste gris et dit pourquoi. */
    listeVide: () => etat === 'absente' && !sansVue && !comptes.length,
    arreter: () => { numero += 1; fermerListe(); },
    /**
     * Ce que l'étape ajoute au tableau « Les lignes » (27/12/2026 : UN seul tableau, le même à toutes les étapes ; contrat du gabarit : examiner.js, blocLignes). Au-dessus : ce qui reste, le bouton
     * des propositions et le compte de la facture ; sous une ligne : son compte, quand il diffère de celui de la facture, qu'il est proposé ou à choisir, qu'on a cliqué la ligne, ou que tout est
     * déplié. Rien sur la ligne d'un bon : un compte ne se choisit pas par bon. `bloque` : la phrase qui dit pourquoi rien ne se change (facture rejetée), ou null.
     */
    extension({ bloque = null, fournisseur = '' } = {}) {
      nomFournisseur = fournisseur;
      fermerListe();
      const ext = { bloc: 'etape-comptes', titre: M.titre, classe: 'etape-comptes', avant: [], apres: [] };
      if (etat === 'chargement') { ext.avant.push(h('p', { class: 'aide', role: 'status' }, M.chargement)); return ext; }
      if (etat !== 'ok') { ext.avant.push(h('p', { class: 'erreur', role: 'alert' }, M.erreur)); return ext; }
      const reste = resteComptes(rangees);
      const n = propositionsComptes(rangees).length;
      const lignes = rangeesLignes(rangees);
      const questions = new Set();
      const ex = (style, texte, phrase) => h('p', {}, h('span', { class: `etape-case etape-case-${style} exemple` }, texte), h('span', {}, phrase));
      const bouton = lignes.length ? boutonDeplier({ ouvert: deplie, quoi: M.compteFacture, desactive: enCours !== null, dataset: { action: 'detailler', role: 'detailler' },
        surClic: () => { deplie = !deplie; fermerListe(); redessiner(); } }) : null;
      ext.avant.push(...[
        bloque ? h('p', { class: 'aide etape-bloque', role: 'status' }, bloque) : null,
        erreur ? h('p', { class: 'erreur', role: 'alert', dataset: { role: 'erreur-compte' } }, erreur) : null,
        h('div', { class: 'compte-barre' }, h('span', { class: reste ? null : 'etape-fini', dataset: { role: 'reste-comptes' } }, phraseResteComptes(reste)),
          n && !bloque && !lecture() ? h('button', { type: 'button', class: 'bouton bouton-principal bouton-petit', disabled: enCours !== null, 'aria-busy': String(enCours === 'propositions'), delaiOccupe: 120000,
            dataset: { action: 'valider-comptes' }, onclick: () => validerTout() }, enCours === 'propositions' ? M.enCours : M.valider(n)) : null),
        carte(rangeeFacture(rangees), { bloque: Boolean(bloque), questions, tete: h('div', { class: 'compte-tete' }, h('b', {}, M.compteFacture), bouton) }),
      ].filter(Boolean));
      // Les cases des lignes, dans l'ordre de l'écran (une seule question d'étoile à la fois) ; le gabarit les demande ensuite ligne par ligne.
      const plus = new Map();
      for (const r of lignes) {
        // Une ligne qui suit la facture ne montre rien d'elle-même ; les autres (compte propre, proposé, à choisir) se montrent toujours.
        const montre = deplie || montrees.has(r.endroit) || r.etat !== 'herite';
        plus.set(String(r.ligne_id), { classe: 'etape-ligne', dataset: { compteEndroit: r.endroit }, datasetSous: { compteEndroit: r.endroit }, sous: montre ? [carte(r, { bloque: Boolean(bloque), questions })] : [],
          surClic: () => { montrees = new Set(montrees.has(r.endroit) ? [...montrees].filter((x) => x !== r.endroit) : [...montrees, r.endroit]); fermerListe(); } });
      }
      ext.ligne = (l) => (l?.id ? plus.get(String(l.id)) ?? null : null);
      ext.apres.push(h('div', { class: 'compte-legende aide', dataset: { role: 'legende-comptes' } }, ex('proposee', 'Compte', M.legendePropose), ex('afaire', M.aChoisir, M.legendeAChoisir), ex('ici', 'Compte', M.legendeValide),
        ex('dessus', '↳ Compte', M.legendeHerite)));
      return ext;
    },
  };
}
