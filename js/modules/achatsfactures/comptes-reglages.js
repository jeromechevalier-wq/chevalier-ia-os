// Réglages › Achats (23/12/2026, migration 181) : LE CARNET DES COMPTES (chez ce fournisseur, cet article, ou toute la facture (186, 24/12/2026), va dans ce compte ; l'étoile de chaque lien ; « Supprimer »), et LE TABLEAU À TÉLÉCHARGER pour le
// comptable. Le carnet se remplit tout seul quand une personne choisit un compte sur une facture : pas d'ajout ici. Même forme que « Textes lus et choix proposés » : tous les comptes le voient ;
// ceux qui écrivent suppriment un lien et règlent son étoile (elle vaut pour tout l'espace). Base sans 181, ou aucun compte chargé : rien ne s'affiche. Ce fichier ne fait que MONTRER.
import { h, icone, confirmer, toast, valeurManquante } from '../../os/ui.js';
import { attendreNomsCourts, nomCourtFournisseur, libelleAvecSurvol } from '../achatscommun/noms-courts.js';
import { feuilleCommune } from '../achatscommun/feuille-commune.js';
import { correspondSaisie, exact } from '../crm/recherche-texte.js';
import { creerEtoilesLiens } from '../regles/etoile-lien.js';
import { MOTS_LIEN_COMPTE_ARTICLE } from '../regles/textes.js';
import { creerDonneesComptes } from './comptes-donnees.js';
import { comptesCsv, lignesComptes, phraseIncomplet, carnetRange, LIEN_FACTURE, MOTS_COMPTES } from './comptes-logique.js';
import { telechargerTexte } from './composants.js';

export const ID_CARNET = 'reglages-carnet-comptes';
export const ID_TABLEAU_COMPTES = 'reglages-tableau-comptes';
export const TEXTES_CARNET = Object.freeze({
  titre: 'Carnet des comptes',
  aide: 'Chez un fournisseur, chaque article et le compte proposé quand il revient. Le carnet se remplit quand tu choisis un compte sur une facture ; pour un article, le dernier choix prend la place du précédent. Le lien « Toute la facture » d’un fournisseur ne change jamais tout seul : supprime-le, ton prochain choix sera retenu.',
  vide: 'Le carnet est vide pour l’instant. Il se remplit quand un compte est choisi sur une facture.',
  illisible: 'Le carnet n’a pas pu être lu. Recharge la page dans un instant.',
  chercher: 'Chercher un article, un fournisseur ou un compte',
  aucun: 'Aucun article trouvé.',
  supprimer: 'Supprimer',
  titreConfirmation: 'Supprimer ce lien du carnet ?',
  confirmation: 'Ce compte ne sera plus proposé pour cet article. Les factures déjà faites ne changent pas. Le prochain choix sera retenu de nouveau.',
  confirmationFacture: 'Ce compte ne sera plus proposé pour toutes les factures de ce fournisseur. Les factures déjà faites ne changent pas. Le prochain choix sera retenu de nouveau.',
  echec: 'Le lien n’a pas pu être supprimé. Réessaie.',
  retire: '(retiré de la liste)',
  colonnes: Object.freeze(['Fournisseur', 'Code', 'Article', 'Compte', 'Validé', 'Autre choix']),
});
export const TEXTES_TABLEAU = Object.freeze({
  titre: 'Comptes : tableau à télécharger',
  aide: 'Chaque montant HT avec son compte, son fournisseur, son chantier et sa catégorie, rangé au mois de la date de la facture. Un avoir est en moins. Les factures rejetées et les factures de test n’y sont pas.',
  annee: 'Année', mois: 'Mois', toute: 'Toute l’année', bouton: 'Télécharger le tableau', enCours: 'Préparation…', vide: 'Aucune facture sur cette période.', echec: 'Le tableau n’a pas pu être préparé. Réessaie.',
});
const MOIS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
/** À partir de ce nombre d'autres choix, le lien se voit en orange (comme « Textes lus et choix proposés »). */
const CONTREDIT = 3;
export const nomFichierComptes = (annee, mois) => `comptes-achats-${annee}${mois ? `-${String(mois).padStart(2, '0')}` : ''}.csv`;

/** Un lien sans désignation est celui de toute la facture (vue v_carnet_comptes, 186) : un article en a toujours une. */
const touteLaFacture = (n) => n.designation === null;
const nomArticle = (n) => (touteLaFacture(n) ? MOTS_COMPTES.toute : n.designation);

async function accesParDefaut() {
  const a = await import('../../os/acces-base.js');
  await a.connexionPrete();
  const client = a.clientBase();
  return { ...creerDonneesComptes({ client, actions: a.actionsBase() }), lireNomsCourts: () => attendreNomsCourts(client) };
}

/** Ajoute les deux cartes à `page`, cachées tant que la base n'a pas répondu. `lecture` : compte lecteur (le carnet sans bouton ; le tableau se télécharge). */
export function reglagesComptes(page, { lecture = false } = {}, { acces = accesParDefaut, demander = confirmer, telecharger = telechargerTexte, aujourdhui = () => new Date() } = {}) {
  const corps = h('div', {});
  const erreur = h('p', { class: 'erreur', role: 'alert', hidden: true, dataset: { role: 'carnet-erreur' } });
  // Un bloc `div` et non `section` : pas de raccourci de plus en haut de la page (voir noms-chantiers-lus-carte.js).
  const carnet = h('div', { class: 'carte-section', id: ID_CARNET, hidden: true, role: 'region', 'aria-label': TEXTES_CARNET.titre },
    h('h2', {}, icone('file-text', { taille: 18 }), TEXTES_CARNET.titre), h('p', { class: 'aide' }, TEXTES_CARNET.aide), erreur, corps);
  const tableau = h('div', { class: 'carte-section', id: ID_TABLEAU_COMPTES, hidden: true, role: 'region', 'aria-label': TEXTES_TABLEAU.titre });
  page.append(carnet, tableau);
  let liens = [];
  let courts = null;
  let porte = null;
  const dire = (texte) => { erreur.textContent = texte ?? ''; erreur.hidden = !texte; };

  // ------------------------------------------------------------ le carnet
  const etoiles = creerEtoilesLiens({ regler: (id, mode, modeVu) => porte.reglerModeCompte(id, mode, modeVu), redessiner: () => rangs(), lecture: () => lecture });
  const lirePourEtoile = () => etoiles.mettre(liens.map((n) => ({ endroit: n.id, ...(touteLaFacture(n) ? LIEN_FACTURE : { texte_lu: n.designation, mots: MOTS_LIEN_COMPTE_ARTICLE }), valeur: n.compte_archive ? null : `${n.compte_numero} · ${n.compte_libelle}`, fournisseur: fournisseur(n).texte, lien_id: n.id, choix_id: null, mode_ia: n.mode_ia, validations_de_suite: 0, retenable: true })));
  const fournisseur = (n) => libelleAvecSurvol(nomCourtFournisseur(n.fournisseur_id, courts), n.fournisseur_nom);
  async function supprimer(n) {
    if (!(await demander(TEXTES_CARNET.titreConfirmation, touteLaFacture(n) ? TEXTES_CARNET.confirmationFacture : TEXTES_CARNET.confirmation, { libelleOk: TEXTES_CARNET.supprimer, danger: true }))) return;
    dire(null);
    try { await porte.supprimerLien(n.id); } catch (e) {
      console.warn('Achats : lien du carnet non supprimé', e?.code ?? e?.message);
      dire(e?.message || TEXTES_CARNET.echec);
      return;
    }
    liens = liens.filter((x) => x.id !== n.id);
    dessiner();
  }
  const champ = h('input', { type: 'search', class: 'champ', placeholder: TEXTES_CARNET.chercher, 'aria-label': TEXTES_CARNET.chercher, dataset: { role: 'chercher-carnet' }, oninput: () => rangs() });
  const lignes = h('tbody', {});
  function rangs() {
    const vus = liens.filter((n) => correspondSaisie(champ.value, [exact(n.code), nomArticle(n), n.fournisseur_nom, fournisseur(n).texte, exact(n.compte_numero), n.compte_libelle]));
    lignes.replaceChildren(...(vus.length ? vus.map((n) => {
      const f = fournisseur(n);
      return h('tr', { class: Number(n.autres) >= CONTREDIT ? 'lien-contredit' : null, dataset: { role: 'lien-carnet', id: n.id } }, h('td', f.titre ? { title: f.titre } : {}, f.texte), h('td', {}, n.code ?? '—'), h('td', {}, touteLaFacture(n) ? h('b', { class: 'carnet-toute-facture' }, nomArticle(n)) : n.designation),
        h('td', {}, h('span', { class: 'lien-choix' }, h('span', {}, `${n.compte_numero} · ${n.compte_libelle}`, n.compte_archive ? ` ${TEXTES_CARNET.retire}` : null), etoiles.etoile(n.id)),
          // Un refus de l'étoile s'écrit sous elle ; aucune question ici (elle se pose sur la facture).
          ...etoiles.sous(n.id, { bloque: true })),
        h('td', { class: 'nombre' }, String(n.valides ?? 0)), h('td', { class: 'nombre' }, String(n.autres ?? 0)),
        lecture ? null : h('td', {}, h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', 'aria-label': `${TEXTES_CARNET.supprimer} : ${nomArticle(n)}, ${f.texte}`,
          dataset: { action: 'supprimer-lien-compte' }, onclick: () => supprimer(n) }, TEXTES_CARNET.supprimer)));
    }) : [h('tr', {}, h('td', { colspan: '7', class: 'aide' }, TEXTES_CARNET.aucun))]));
  }
  function dessiner() {
    if (!liens.length) { corps.replaceChildren(h('p', { class: 'aide', dataset: { role: 'carnet-vide' } }, TEXTES_CARNET.vide)); return; }
    lirePourEtoile();
    rangs();
    corps.replaceChildren(champ, h('table', { class: 'noms-lus-table liens-ia-table carnet-comptes' }, h('thead', {}, h('tr', {}, TEXTES_CARNET.colonnes.map((c, i) => h('th', { scope: 'col', class: i > 3 ? 'nombre' : null }, c)),
      lecture ? null : h('th', { scope: 'col' }, h('span', { class: 'sr-only' }, TEXTES_CARNET.supprimer)))), lignes));
  }

  // ------------------------------------------------------------ le tableau
  function dessinerTableau() {
    const jour = aujourdhui();
    const choix = (libelle, options, valeur, role) => { const s = h('select', { class: 'champ', dataset: { role } }, options.map(([v, t]) => h('option', { value: v }, t))); s.value = valeur; return [h('label', {}, `${libelle} `, s), s]; };
    const [lAnnee, annee] = choix(TEXTES_TABLEAU.annee, Array.from({ length: 5 }, (_, i) => String(jour.getFullYear() - i)).map((a) => [a, a]), String(jour.getFullYear()), 'comptes-annee');
    const [lMois, mois] = choix(TEXTES_TABLEAU.mois, [['', TEXTES_TABLEAU.toute], ...MOIS.map((m, i) => [String(i + 1), m])], String(jour.getMonth() + 1), 'comptes-mois');
    const message = h('p', { class: 'aide', role: 'status', dataset: { role: 'comptes-message' } });
    const bouton = h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'telecharger-comptes' }, delaiOccupe: 120000, onclick: async () => {
      bouton.disabled = true; message.textContent = TEXTES_TABLEAU.enCours;
      try {
        const a = Number(annee.value); const m = mois.value ? Number(mois.value) : null;
        const lus = await porte.lireMontants(a, m);
        if (!lignesComptes(lus).length) { message.textContent = TEXTES_TABLEAU.vide; return; }
        telecharger(nomFichierComptes(a, m), comptesCsv(lus));
        message.textContent = phraseIncomplet(lus) ?? '';
        toast('Tableau téléchargé');
      } catch (e) {
        console.warn('Achats : tableau des comptes impossible', e?.code ?? e?.message);
        message.textContent = TEXTES_TABLEAU.echec;
      } finally { bouton.disabled = false; }
    } }, icone('download', { taille: 16 }), TEXTES_TABLEAU.bouton);
    tableau.replaceChildren(h('h2', {}, icone('download', { taille: 18 }), TEXTES_TABLEAU.titre), h('p', { class: 'aide' }, TEXTES_TABLEAU.aide), h('div', { class: 'ligne-boutons comptes-periode' }, lMois, lAnnee, bouton), message);
    tableau.hidden = false;
  }

  async function lire() {
    try {
      porte = await acces();
      const [lus, noms] = await Promise.all([porte.lireCarnet(), porte.lireNomsCourts?.() ?? null]);
      if (lus === null) { carnet.remove(); tableau.remove(); return; }
      feuilleCommune(); // l'étoile et son menu
      liens = carnetRange(lus); courts = noms;
      dessiner();
      dessinerTableau();
    } catch (e) {
      console.warn('Achats : carnet des comptes illisible', e?.code ?? e?.message);
      corps.replaceChildren(h('p', {}, valeurManquante(TEXTES_CARNET.illisible, TEXTES_CARNET.titre)));
    }
    carnet.hidden = false;
  }
  void lire(); // sans-occupe : lecture de départ, aucun bouton ne l'attend
  return carnet;
}
