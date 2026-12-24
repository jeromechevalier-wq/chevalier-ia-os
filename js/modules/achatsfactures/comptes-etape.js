// L'étape « 5 · Comptes » de la fiche d'une facture (maquette « Comptes » validée le 23/12/2026) : un compte pour toute la facture, un autre sur une ligne seulement si elle diffère. Chaque case est la
// liste de choix unique (../regles/liste-choix.js) ; chaque ligne porte l'étoile de son article (../regles/etoile-lien.js), la même que « Agence » et « Chantiers ». Toute la facture porte celle du
// lien « ce fournisseur → ce compte » (24/12/2026, migration 186 ; grise et sans menu sans elle). Quel compte est proposé se décide dans la base (181) ; ici on montre et on envoie le geste d'une personne, un par un. Choisir vaut validation.
// Montée par affectation-etape.js, qui garde la barre des étapes. Lue à part : une panne ici ne touche aucune autre étape.
import { h } from '../../os/ui.js';
import { creerEtoilesLiens } from '../regles/etoile-lien.js';
import { caseChoix, etatDeChoix, ouvrirListe, fermerListe } from '../regles/liste-choix.js';
import { AUTEUR_AUTO } from '../regles/textes.js';
import { euros } from './logique.js';
import { MOTS_COMPTES as M, libelleCompte, sousTitreCompte, marqueProposition, rangeeFacture, rangeesLignes, propositionsComptes, resteComptes, phraseResteComptes, liensDesComptes, comptesDuMenu,
  corpsCompte, motEtatCompte, phraseDHabitude } from './comptes-logique.js';

/** `donnees()` : creerDonneesComptes ; `redessiner()` ; `lecture()` : compte lecteur ; `moi()` : l'adresse de la personne ; `repere(ligne lue)` : { classe, attributs } pour surligner la ligne sur le PDF. */
export function creerEtapeComptes({ donnees, redessiner, lecture = () => false, moi = () => '', repere = () => ({ classe: '', attributs: {} }) }) {
  let etat = 'chargement'; // chargement | ok | absente | erreur
  let comptes = [];
  let rangees = [];
  let factureId = null;
  let numero = 0;
  let sansVue = false;
  let enCours = null; // l'endroit qui s'enregistre, ou « propositions »
  let erreur = '';
  let lignesDeLaFiche = [];
  const etoiles = creerEtoilesLiens({ regler: (id, mode, modeVu) => donnees().reglerModeCompte(id, mode, modeVu), redessiner: () => redessiner(), lecture: () => lecture(), surChangement: () => relire() });

  const compte = (id) => comptes.find((c) => c.id === id) ?? null;
  const auteur = (r) => (r.origine === 'automatique' ? AUTEUR_AUTO : r.choisi_par);

  /** `discret` : relecture demandée par une autre étape : la fiche n'est redessinée que si quelque chose a changé (une liste ouverte ne se ferme pas pour rien). */
  async function charger(id, { discret = false } = {}) {
    if (sansVue || !donnees()) return; // base sans la migration 181 : une seule question par fiche ouverte
    const n = ++numero;
    const avant = JSON.stringify([factureId === id ? etat : 'chargement', rangees]);
    if (id !== factureId) { factureId = id; etat = 'chargement'; comptes = []; rangees = []; erreur = ''; etoiles.mettre(null, { nouvelle: true }); }
    try {
      const r = await donnees().lireComptesFacture(id);
      if (n !== numero) return;
      sansVue = r.absente; comptes = r.comptes; rangees = r.rangees;
      etat = comptes.length && rangees.length ? 'ok' : 'absente';
      etoiles.mettre(etat === 'ok' ? liensDesComptes(rangees) : null);
    } catch (e) {
      if (n !== numero) return;
      console.warn('Facture : comptes illisibles', e?.code ?? e?.message);
      etat = 'erreur';
    }
    if (discret && (etat === 'absente' && sansVue || JSON.stringify([etat, rangees]) === avant)) return;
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
      aChoisir: r.reponse === 'compte' ? () => poser(r, { reponse: 'a_choisir' }) : null,
      entrees: (saisie) => {
        const m = comptesDuMenu(comptes, { saisie, proposeId: r.etat === 'propose' ? r.compte_id : null, tous });
        return [m.propose ? entree(m.propose, 'entree-proposee', { marque: marqueProposition(r.source) }) : null,
          r.ligne_id && r.etat !== 'herite' && !saisie.trim() ? { texte: M.commeFacture, role: 'entree-comme-facture', fixe: true, choisir: () => poser(r, { reponse: 'comme_au_dessus' }) } : null,
          ...m.utiles.map((c) => entree(c, 'entree-compte')),
          m.autres.length && (m.utiles.length || m.propose) ? { separation: true, role: 'autres-comptes' } : null, ...m.autres.map((c) => entree(c, 'entree-compte'))];
      },
    });
  }

  function carte(r, { bloque, questions }) {
    const ligne = Boolean(r.ligne_id);
    const c = compte(r.compte_id);
    const etatCase = r.etat === 'propose' ? 'propose' : r.etat === 'valide' ? etatDeChoix({ valeur: r.compte_id, auteur: auteur(r) }) : 'a_choisir';
    const suit = r.etat === 'herite' || r.etat === 'par_ligne';
    const texte = r.etat === 'par_ligne' ? M.parLigne : r.compte_id ? libelleCompte(c) : r.etat === 'herite' ? M.commeFacture : M.aChoisir;
    const fige = bloque || lecture();
    const R = ligne ? repere(lignesDeLaFiche.find((l) => String(l.id) === String(r.ligne_id)) ?? null) : { classe: '', attributs: {} };
    // Une question à la fois dans l'étape (celle de la facture, dessinée d'abord, passe devant) : sur une longue facture, elles ne s'empilent pas. Une ligne attend d'être choisie ; la facture
    // demande dès que la case montre le compte du lien, proposé ou choisi (dessin du 24/12).
    const dessous = etoiles.sous(r.endroit, { valeurId: r.confirme || (!ligne && r.etat === 'propose') ? r.compte_id : null, bloque: fige || questions.size > 0, deja: questions });
    const habitude = phraseDHabitude(r, comptes);
    return h('div', { class: `compte-carte${R.classe}`, dataset: { role: ligne ? 'compte-ligne' : 'compte-facture', etat: r.etat, endroit: r.endroit }, ...R.attributs },
      h('div', { class: 'compte-tete' }, h('b', {}, ligne ? r.designation || M.sansNom : M.compteFacture), ligne ? h('span', {}, r.montant_ht === null ? '—' : euros(Number(r.montant_ht))) : null),
      h('div', { class: 'compte-tete aide' }, h('span', { dataset: { role: 'compte-categorie' } }, sousTitreCompte(r) ?? ''), h('span', { dataset: { role: 'compte-etat' } }, motEtatCompte(r, comptes, moi()))),
      h('div', { class: 'compte-choix' }, caseChoix({ ...(suit ? { style: 'dessus' } : { etat: etatCase }), texte, role: 'case-compte', cle: r.endroit, nom: ligne ? r.designation || M.sansNom : M.compteFacture,
        desactive: fige || enCours !== null, enCours: enCours === r.endroit, surOuvrir: (zone) => ouvrir(zone, r),
        coche: r.etat === 'propose' && !fige ? { valeur: texte, desactive: enCours !== null, enCours: enCours === r.endroit, onclick: () => poser(r, { reponse: 'compte', compteId: r.compte_id }) } : null,
        etoile: etoiles.etoile(r.endroit, { bloque: fige }) })),
      habitude ? h('small', { class: 'aide sous-case-ia', dataset: { role: 'compte-habitude' } }, habitude) : null,
      ...dessous);
  }

  return {
    charger, etat: () => etat, rangees: () => rangees,
    /** Liste des comptes vide : la vue existe, le rond reste gris et dit pourquoi. */
    listeVide: () => etat === 'absente' && !sansVue && !comptes.length,
    arreter: () => { numero += 1; fermerListe(); },
    /** L'étape ouverte. `bloque` : la phrase qui dit pourquoi rien ne se change (facture rejetée), ou null. */
    bloc({ bloque = null, lignes: lues = [] } = {}) {
      lignesDeLaFiche = lues;
      fermerListe();
      const sec = h('section', { class: 'carte-section examiner-bloc etape-comptes', dataset: { bloc: 'etape-comptes' } }, h('h2', {}, M.titre));
      if (etat === 'chargement') { sec.append(h('p', { class: 'aide', role: 'status' }, M.chargement)); return sec; }
      if (etat !== 'ok') { sec.append(h('p', { class: 'erreur', role: 'alert' }, M.erreur)); return sec; }
      const reste = resteComptes(rangees);
      const n = propositionsComptes(rangees).length;
      const lignes = rangeesLignes(rangees);
      const questions = new Set();
      const ex = (style, texte, phrase) => h('p', {}, h('span', { class: `etape-case etape-case-${style} exemple` }, texte), h('span', {}, phrase));
      sec.append(...[
        bloque ? h('p', { class: 'aide etape-bloque', role: 'status' }, bloque) : null,
        erreur ? h('p', { class: 'erreur', role: 'alert', dataset: { role: 'erreur-compte' } }, erreur) : null,
        h('div', { class: 'compte-barre' }, h('span', { class: reste ? null : 'etape-fini', dataset: { role: 'reste-comptes' } }, phraseResteComptes(reste)),
          n && !bloque && !lecture() ? h('button', { type: 'button', class: 'bouton bouton-principal bouton-petit', disabled: enCours !== null, 'aria-busy': String(enCours === 'propositions'), delaiOccupe: 120000,
            dataset: { action: 'valider-comptes' }, onclick: () => validerTout() }, enCours === 'propositions' ? M.enCours : M.valider(n)) : null),
        h('h3', {}, M.toute), carte(rangeeFacture(rangees), { bloque: Boolean(bloque), questions }),
        lignes.length ? h('h3', {}, M.lignes) : null, ...lignes.map((r) => carte(r, { bloque: Boolean(bloque), questions })),
        h('div', { class: 'compte-legende aide', dataset: { role: 'legende-comptes' } }, ex('proposee', 'Compte', M.legendePropose), ex('afaire', M.aChoisir, M.legendeAChoisir), ex('ici', 'Compte', M.legendeValide),
          ex('dessus', '↳ Compte', M.legendeHerite)),
      ].filter(Boolean));
      return sec;
    },
  };
}
