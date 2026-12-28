// Réglages › Achats › « Noms de chantiers lus » (AF5a, 20/12/2026 ; dessin validé le 20/12/2026). La table des écritures de chantier lues sur les bons de
// livraison et RETENUES (migrations 136 et 158) : Écrit sur le bon, Fournisseur (une écriture vaut pour SON fournisseur, L10 du 22/12/2026), Chantier proposé (« (fermé) » s'il l'est), Retenu le, Proposé (N fois), Supprimer.
// PAS d'ajout à la main : une écriture est retenue toute seule, par la base, quand une personne choisit le chantier d'un bon. « Supprimer » archive l'écriture (action de la
// porte `retirer_nom_chantier_lu`) : elle n'est plus proposée, les factures déjà rangées ne changent pas, elle pourra être réapprise.
// Lecture par la vue v_noms_chantiers_lus_fournisseurs ; base sans 158 : v_noms_chantiers_lus, la même table sans la colonne « Fournisseur ». Base sans 136 (ou base Supabase) : pas de section, sans erreur. Compte lecteur : la table, sans « Supprimer ».
// 177 (23/12/2026) : la même table montre TOUS les liens « texte lu → choix » (chantiers et agences, vue v_choix_ia_retenus), l'étoile de chaque lien à droite du choix (cadre de réglage sous la
// ligne ; « automatique » permis depuis 178, avec sa phrase honnête tant que le moteur n'existe pas) et deux compteurs : proposition validée, autre choix. Une ligne contredite au moins 3 fois est orange ET le dit. Rien ne change tout seul.
// Base sans 177 : la table d'avant, inchangée. Montrée à tous les comptes, avec « Supprimer » ; changer l'étoile est réservé au titulaire (le serveur refuse les autres) : pour eux elle est dessinée sans bouton.
// Ce fichier ne fait que MONTRER : le serveur est la barrière.
import { h, icone, confirmer, valeurManquante } from '../../os/ui.js';
import { attendreNomsCourts, nomCourtFournisseur, libelleAvecSurvol } from '../achatscommun/noms-courts.js';
import { feuilleCommune } from '../achatscommun/feuille-commune.js';
import { etoileIA } from '../regles/etoile.js';
import { MODES_ETOILE, TEXTES_ETOILE, TEXTES_LIEN_IA, modeDecrit, MOTS_LIEN_TEXTE_LU, CHOIX_ACTUEL_MENU } from '../regles/textes.js';
import { creerDonneesAffectation } from './affectation-donnees.js';

export const ID_SECTION_NOMS_LUS = 'reglages-noms-chantiers-lus';
export const TITRE_NOMS_LUS = 'Noms de chantiers lus';
export const TEXTES_NOMS_LUS = Object.freeze({
  aide: 'Les noms de chantiers tels qu’ils sont écrits sur les bons de livraison, fournisseur par fournisseur. Quand un bon de ce fournisseur porte cette écriture, son chantier est proposé.',
  aideSansFournisseur: 'Les noms de chantiers tels qu’ils sont écrits sur les bons de livraison. Quand un bon porte une de ces écritures, son chantier est proposé.',
  vide: 'Aucune écriture retenue pour l’instant. Elles arrivent ici quand un chantier est choisi sur un bon de livraison.',
  chargement: 'Lecture des écritures…',
  illisible: 'La liste n’a pas pu être lue. Recharge la page dans un instant.',
  colEcrit: 'Écrit sur le bon',
  colFournisseur: 'Fournisseur',
  fournisseurInconnu: 'Fournisseur non retrouvé : cette écriture n’est plus proposée. Tu peux la supprimer.',
  colChantier: 'Chantier proposé',
  colRetenu: 'Retenu le',
  colPropose: 'Proposé',
  ferme: '(fermé)',
  supprimer: 'Supprimer',
  titreConfirmation: 'Supprimer cette écriture ?',
  confirmation: 'Elle ne sera plus proposée. Les factures déjà rangées ne changent pas. Elle pourra être retenue de nouveau au prochain choix d’un chantier sur un bon.',
  echec: 'L’écriture n’a pas pu être supprimée. Réessaie.',
});
/** 177 : les textes de la table des liens (chantiers et agences). */
export const TEXTES_LIENS = Object.freeze({
  titre: 'Textes lus et choix proposés',
  aide: 'Ce qui est écrit sur les factures et les bons, fournisseur par fournisseur, et le choix proposé quand le même texte revient. Rien ne change tout seul : supprime une ligne pour qu’elle soit réapprise.',
  aideOrange: 'Ligne orange : au moins 3 fois, un autre choix a été fait à la place de celui proposé.',
  vide: 'Aucun texte retenu pour l’instant. Ils arrivent ici quand un chantier ou une agence est choisi sur une facture.',
  colEcrit: 'Texte lu',
  colPour: 'Pour',
  colChoix: 'Choix proposé',
  colValide: 'Validé',
  colAutre: 'Autre choix',
  pour: Object.freeze({ chantier: 'Chantier', agence: 'Agence', personne: 'personne' }),
  personnesIllisibles: 'Les liens avec des personnes n’ont pas pu être lus. Recharge la page dans un instant.',
  personneSansNom: 'Cette personne n’est plus dans les heures. Tu peux supprimer la ligne.',
  pasCompte: 'Pas compté pour une personne.',
  pasDAuto: 'Pas encore : tu valides à chaque fois.',
  fermes: Object.freeze({ chantier: '(fermé)', agence: '(plus active)' }),
  contredite: 'Contredit au moins 3 fois : un autre choix a été fait',
  reglage: (texte) => `Quand « ${texte} » est lu :`,
  confirmation: 'Ce choix ne sera plus proposé pour ce texte. Les factures déjà rangées ne changent pas. Il pourra être retenu de nouveau au prochain choix.',
  titreConfirmation: 'Supprimer cette ligne ?',
});
/** Une ligne est orange à partir de 3 « autre choix » (décision du 23/12/2026 ; le dernier choix de chaque facture ou bon fait foi, compté par la base). */
export const SEUIL_CONTREDIT = 3;
export const lienContredit = (n) => Number(n?.nb_autres) >= SEUIL_CONTREDIT;
/** « 3 fois », « 1 fois », « 0 fois ». */
export const phraseFois = (n) => `${Number.isFinite(Number(n)) ? Number(n) : 0} fois`;
/** La date du jour où l'écriture a été retenue, JJ/MM/AAAA (rien si elle est illisible). */
export function jourRetenu(v) {
  const d = new Date(v);
  return v && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : null;
}

async function accesParDefaut() {
  const a = await import('../../os/acces-base.js');
  await a.connexionPrete();
  const client = a.clientBase();
  return { ...creerDonneesAffectation({ client, actions: a.actionsBase() }), lireNomsCourts: () => attendreNomsCourts(client) };
}

/** Ajoute la section à `page`. `lecture` : compte lecteur (aucun bouton). Rend la section (retirée d'elle-même si la base n'a pas la migration 136). */
export function reglagesNomsChantiersLus(page, { lecture = false, compte = null } = {}, { acces = accesParDefaut, demander = confirmer } = {}) {
  const corps = h('div', { dataset: { role: 'noms-lus-corps' } }, h('p', { class: 'aide', role: 'status' }, TEXTES_NOMS_LUS.chargement));
  const erreur = h('p', { class: 'erreur', role: 'alert', dataset: { role: 'noms-lus-erreur' }, hidden: true });
  // Cachée tant que la base n'a pas répondu : sur une base sans 136, la section n'apparaît pas, même un instant.
  // Un bloc `div` (et non `section`) : PAS de raccourci en haut de la page. Avec un cinquième raccourci, les pastilles ne tiennent plus sur une ligne à 1280 px (test AL.1).
  const sec = h('div', { class: 'carte-section', id: ID_SECTION_NOMS_LUS, hidden: true, role: 'region', 'aria-label': TITRE_NOMS_LUS },
    h('h2', {}, icone('file-text', { taille: 18 }), TITRE_NOMS_LUS), h('p', { class: 'aide' }, TEXTES_NOMS_LUS.aide), erreur, corps);
  page.append(sec);
  const aide = sec.querySelector('p.aide');

  const dire = (texte) => { erreur.textContent = texte ?? ''; erreur.hidden = !texte; };
  let parFournisseur = false; // vrai : la base dit le fournisseur de chaque écriture (158)
  let avecCompteurs = false; // vrai : la base a la mémoire commune (177)
  let ouvert = null; // l'identifiant du lien dont le cadre de réglage est ouvert
  let nomsCourts = null;
  let courants = []; // les écritures affichées : après « Supprimer », la ligne part sans relire toute la vue (relecture Fable de la PR 1285, point 3)

  async function supprimer(nom) {
    const mots = avecCompteurs ? TEXTES_LIENS : TEXTES_NOMS_LUS;
    if (!(await demander(mots.titreConfirmation, mots.confirmation, { libelleOk: TEXTES_NOMS_LUS.supprimer, danger: true }))) return;
    dire(null);
    try { await (await acces()).retirerNomLu(nom.id); } catch (e) {
      console.warn('Achats : écriture de chantier non supprimée', e?.code ?? e?.message);
      dire(e?.message || TEXTES_NOMS_LUS.echec);
      return;
    }
    courants = courants.filter((x) => x.id !== nom.id);
    dessiner(courants);
  }

  const libelleFournisseur = (n) => libelleAvecSurvol(nomCourtFournisseur(n.fournisseur_id, nomsCourts), n.fournisseur_nom);
  function caseFournisseur(n) {
    const { texte, titre } = libelleFournisseur(n);
    return h('td', { dataset: { role: 'nom-lu-fournisseur' } }, texte ? h('span', titre ? { title: titre } : {}, texte) : valeurManquante(TEXTES_NOMS_LUS.fournisseurInconnu, TEXTES_NOMS_LUS.colFournisseur));
  }
  const etiquetteSupprimer = (n) => [`${TEXTES_NOMS_LUS.supprimer} : ${n.ecrit ?? ''}`, avecCompteurs ? pourQui(n) : '', parFournisseur ? libelleFournisseur(n).texte : ''].filter(Boolean).join(', ');

  const boutonSupprimer = (n) => h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', 'aria-label': etiquetteSupprimer(n),
    dataset: { action: 'supprimer-nom-lu' }, onclick: () => supprimer(n) }, TEXTES_NOMS_LUS.supprimer);

  // ------------------------------------------------------------ 177 : la table des liens
  const reglable = !lecture; // une étoile par lien, pour tout l'espace : tout compte qui écrit la change
  const pourQui = (n) => TEXTES_LIENS.pour[n.case_code] ?? '';
  const etoileDe = (id) => corps.querySelector(`[data-role="nom-lu"][data-id="${id}"] [data-action="regler-ia"]`);
  const nombre = (v) => String(Number(v) || 0);
  /** L'étoile du lien, à droite du choix ; le réglage en mots au survol (et pour un lecteur d'écran). */
  function etoileDuLien(n) {
    const e = etoileIA(n.mode_ia, !reglable ? {} : { onclick: () => basculer(n), ouvert: ouvert === n.id, label: `${n.ecrit ?? ''}. ${TEXTES_ETOILE.ariaModifier(n.mode_ia)}` });
    e.title = modeDecrit(n.mode_ia).long;
    return e;
  }
  function basculer(n) { ouvert = ouvert === n.id ? null : n.id; dessiner(courants); etoileDe(n.id)?.focus(); }

  /** Le cadre d'une étoile : les trois réglages, puis « Enregistrer ». */
  function cadreReglage(n) {
    let choix = n.mode_ia;
    const message = h('p', { class: 'erreur', role: 'alert', hidden: true, dataset: { role: 'message-reglage-ia' } });
    // 28/12/2026 : les mêmes phrases que le menu de l'étoile sur une facture ; sans nom de fournisseur, celles d'avant.
    const nom = parFournisseur ? libelleFournisseur(n).texte : '';
    const clair = nom ? MOTS_LIEN_TEXTE_LU[n.case_code]?.clair({ texte_lu: n.ecrit ?? '', valeur: n.choix_nom ?? null, sansAuto: n.case_code === 'personne', mots: { choix: { auto: TEXTES_LIENS.pasDAuto } } }, nom) ?? null : null;
    const titre = clair?.menuTitre ?? TEXTES_LIENS.reglage(n.ecrit ?? '');
    const enregistrer = async () => {
      if (choix === n.mode_ia) { basculer(n); return; }
      bouton.disabled = true; bouton.setAttribute('aria-busy', 'true'); message.hidden = true;
      try { await (await acces()).reglerModeLien(n.id, choix, n.mode_ia); } catch (e) {
        console.warn('Achats : étoile non enregistrée', e?.code ?? e?.message);
        message.textContent = e?.message || TEXTES_ETOILE.echec; message.hidden = false;
        bouton.disabled = false; bouton.removeAttribute('aria-busy');
        return;
      }
      courants = courants.map((x) => (x.id === n.id ? { ...x, mode_ia: choix } : x));
      ouvert = null; dessiner(courants); etoileDe(n.id)?.focus();
    };
    const bouton = h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'enregistrer-reglage-ia' }, onclick: enregistrer }, TEXTES_ETOILE.enregistrer);
    return h('div', { class: 'reglage-ia-cadre', role: 'dialog', 'aria-label': titre, dataset: { role: 'cadre-reglage' }, onkeydown: (e) => { if (e.key === 'Escape') { e.stopPropagation(); basculer(n); } } },
      h('p', {}, h('strong', {}, titre)),
      h('div', { class: 'reglage-ia-choix', role: 'radiogroup', 'aria-label': titre }, MODES_ETOILE.map((m) => {
        const id = `lien-ia-${n.id}-${m.mode}`;
        return h('div', { class: 'reglage-ia-option', dataset: { role: 'choix-reglage', mode: m.mode } },
          h('div', { class: 'reglage-ia-option-ligne' },
            h('input', { type: 'radio', id, name: `lien-ia-${n.id}`, value: m.mode, checked: m.mode === n.mode_ia, disabled: m.mode === 'auto' && n.case_code === 'personne', onchange: () => { choix = m.mode; } }),
            h('label', { for: id }, etoileIA(m.mode), ' ', m.libelle, m.mode === n.mode_ia ? [' ', h('small', { class: 'aide', dataset: { role: 'choix-actuel' } }, CHOIX_ACTUEL_MENU)] : null)),
          h('small', { class: 'aide reglage-ia-explication' }, clair?.choix[m.mode] ?? (m.mode === 'auto' ? (n.case_code === 'personne' ? TEXTES_LIENS.pasDAuto : TEXTES_LIEN_IA.choix.auto) : `${m.explication}.`)));
      })), bouton, message);
  }

  function dessinerLiens(noms) {
    const col = (texte, classe = null) => h('th', { scope: 'col', ...(classe ? { class: classe } : {}) }, texte);
    const colonnes = lecture ? 8 : 9;
    const tete = h('tr', {}, col(TEXTES_LIENS.colEcrit), col(TEXTES_NOMS_LUS.colFournisseur), col(TEXTES_LIENS.colPour), col(TEXTES_LIENS.colChoix), col(TEXTES_NOMS_LUS.colRetenu),
      col(TEXTES_NOMS_LUS.colPropose, 'nombre'), col(TEXTES_LIENS.colValide, 'nombre'), col(TEXTES_LIENS.colAutre, 'nombre'), lecture ? null : col(h('span', { class: 'sr-only' }, TEXTES_NOMS_LUS.supprimer)));
    const rangs = noms.flatMap((n) => {
      const contredit = lienContredit(n);
      return [h('tr', { class: contredit ? 'lien-contredit' : '', dataset: { role: 'nom-lu', id: n.id, contredit: contredit ? 'oui' : 'non' } },
        h('td', { dataset: { role: 'nom-lu-ecrit' } }, n.ecrit ?? ''),
        caseFournisseur(n),
        h('td', { dataset: { role: 'nom-lu-pour' } }, n.case_code === 'personne' ? h('span', { class: 'lien-pastille-personne' }, pourQui(n)) : pourQui(n)),
        h('td', { dataset: { role: 'nom-lu-choix' } }, h('span', { class: 'lien-choix' }, h('span', {}, n.choix_nom ?? (n.case_code === 'personne' ? valeurManquante(TEXTES_LIENS.personneSansNom, TEXTES_LIENS.colChoix) : ''), n.choix_ferme ? [' ', h('span', { class: 'aide', dataset: { role: 'nom-lu-ferme' } }, TEXTES_LIENS.fermes[n.case_code] ?? TEXTES_NOMS_LUS.ferme)] : null),
          etoileDuLien(n))),
        h('td', {}, jourRetenu(n.retenu_le) ?? valeurManquante('Date non enregistrée.', TEXTES_NOMS_LUS.colRetenu)),
        h('td', { class: 'nombre', dataset: { role: 'nom-lu-fois' } }, n.case_code === 'personne' ? valeurManquante(TEXTES_LIENS.pasCompte, TEXTES_NOMS_LUS.colPropose) : nombre(n.nb_proposes)),
        h('td', { class: 'nombre', dataset: { role: 'nom-lu-valides' } }, nombre(n.nb_valides)),
        h('td', { class: 'nombre', dataset: { role: 'nom-lu-autres' } }, contredit ? h('strong', { title: TEXTES_LIENS.contredite }, nombre(n.nb_autres)) : nombre(n.nb_autres),
          contredit ? h('span', { class: 'sr-only' }, ` ${TEXTES_LIENS.contredite}`) : null),
        lecture ? null : h('td', {}, boutonSupprimer(n))),
      ouvert === n.id && reglable ? h('tr', { dataset: { role: 'rang-reglage' } }, h('td', { colspan: String(colonnes) }, cadreReglage(n))) : null].filter(Boolean);
    });
    corps.replaceChildren(...[h('table', { class: 'noms-lus-table liens-ia-table', dataset: { role: 'noms-lus-table' } }, h('thead', {}, tete), h('tbody', {}, ...rangs)),
      noms.some(lienContredit) ? h('p', { class: 'aide', dataset: { role: 'aide-orange' } }, TEXTES_LIENS.aideOrange) : null].filter(Boolean));
  }

  function dessiner(noms) {
    if (avecCompteurs && noms.length) { dessinerLiens(noms); return; }
    if (!noms.length) { corps.replaceChildren(h('p', { class: 'aide', dataset: { role: 'noms-lus-vide' } }, avecCompteurs ? TEXTES_LIENS.vide : TEXTES_NOMS_LUS.vide)); return; }
    const tete = h('tr', {}, h('th', { scope: 'col' }, TEXTES_NOMS_LUS.colEcrit), parFournisseur ? h('th', { scope: 'col' }, TEXTES_NOMS_LUS.colFournisseur) : null,
      h('th', { scope: 'col' }, TEXTES_NOMS_LUS.colChantier), h('th', { scope: 'col' }, TEXTES_NOMS_LUS.colRetenu),
      h('th', { scope: 'col', class: 'nombre' }, TEXTES_NOMS_LUS.colPropose), lecture ? null : h('th', { scope: 'col' }, h('span', { class: 'sr-only' }, TEXTES_NOMS_LUS.supprimer)));
    const rangs = noms.map((n) => h('tr', { dataset: { role: 'nom-lu', id: n.id } },
      h('td', { dataset: { role: 'nom-lu-ecrit' } }, n.ecrit ?? ''),
      parFournisseur ? caseFournisseur(n) : null,
      h('td', { dataset: { role: 'nom-lu-chantier' } }, n.chantier_nom ?? '', n.chantier_ferme ? [' ', h('span', { class: 'aide', dataset: { role: 'nom-lu-ferme' } }, TEXTES_NOMS_LUS.ferme)] : null),
      h('td', {}, jourRetenu(n.retenu_le) ?? valeurManquante('Date non enregistrée.', TEXTES_NOMS_LUS.colRetenu)),
      h('td', { class: 'nombre', dataset: { role: 'nom-lu-fois' } }, phraseFois(n.nb_proposes)),
      lecture ? null : h('td', {}, boutonSupprimer(n))));
    corps.replaceChildren(h('table', { class: 'noms-lus-table', dataset: { role: 'noms-lus-table' } }, h('thead', {}, tete), h('tbody', {}, ...rangs)));
  }

  async function lire() {
    try {
      const a = await acces();
      // 220 : les liens « texte → personne » sont lus à part, par la porte (réservés au module des heures) : une panne ne cache pas le reste de la table.
      let personnesEnPanne = false;
      const [r, courts, personnes] = await Promise.all([a.lireNomsLus(), a.lireNomsCourts?.() ?? null,
        a.lirePersonnesRetenues?.().catch((e) => { console.warn('Achats : liens des personnes illisibles', e?.code ?? e?.message); personnesEnPanne = true; return null; }) ?? null]);
      if (r.absente) { sec.remove(); return; }
      nomsCourts = courts;
      parFournisseur = Boolean(r.parFournisseur);
      avecCompteurs = Boolean(r.avecCompteurs);
      if (avecCompteurs) {
        feuilleCommune(); // l'étoile et son cadre
        sec.querySelector('h2').lastChild.textContent = TEXTES_LIENS.titre;
        sec.setAttribute('aria-label', TEXTES_LIENS.titre);
      }
      aide.textContent = avecCompteurs ? TEXTES_LIENS.aide : parFournisseur ? TEXTES_NOMS_LUS.aide : TEXTES_NOMS_LUS.aideSansFournisseur;
      courants = r.noms;
      if (avecCompteurs && personnes?.liens?.length) {
        const liens = personnes.liens.map((l) => ({ ...l, case_code: 'personne', choix_nom: l.personne?.nom ?? null, choix_ferme: false }));
        courants = [...courants, ...liens].sort((x, y) => String(x.ecrit ?? '').localeCompare(String(y.ecrit ?? ''), 'fr'));
      }
      sec.querySelector('[data-role="personnes-illisibles"]')?.remove(); // jamais deux fois le même message
      if (personnesEnPanne) corps.before(h('p', { class: 'aide', dataset: { role: 'personnes-illisibles' } }, valeurManquante(TEXTES_LIENS.personnesIllisibles, 'Personnes')));
      dessiner(courants);
      sec.hidden = false;
    } catch (e) {
      console.warn('Achats : noms de chantiers lus illisibles', e?.code ?? e?.message);
      corps.replaceChildren(h('p', {}, valeurManquante(TEXTES_NOMS_LUS.illisible, TITRE_NOMS_LUS)));
      sec.hidden = false;
    }
  }
  void lire(); // sans-occupe : lecture de départ de la section, aucun bouton ne l'attend
  return sec;
}
