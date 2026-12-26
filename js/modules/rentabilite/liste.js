// La liste « Rentabilité chantier » (rentabilite/liste) : onglets « En cours » et « Terminés », barre commune (recherche, Filtres, Trier par), tableau avec sa ligne « Total »,
// « + Chantier » (la fenêtre courte commune, action `creer_chantier`) et « Exporter ». Mode relié à un logiciel de chantier : pas de « + Chantier », et le
// bandeau « Dernière copie » (tiers.js) dès qu'une clé est posée. Le mode vient de la fonction `rentabilite_mode`, jamais des seules rangées.
// Lectures : donnees.js. Les trois cas : chargement, cas vide, cas d'erreur (lecture en panne, accès à renouveler ou non réglé, base sans la migration).
import { h, icone, iconeInfo, remplir, dialogue, toast, valeurManquante, lirePreference, ecrirePreference } from '../../os/ui.js';
import { naviguer } from '../../os/router.js';
import { groupeContient } from '../../os/filtres-colonnes.js';
import { listeACases } from '../../os/liste-a-cases.js';
import { clientBase, actionsBase, verifierAcces } from '../../os/acces-base.js';
import { enteteListe, barreListe, boutonFiltres, selecteurTri } from '../crm/barre-liste.js';
import { texteAcces, TEXTE_CHARGEMENT } from '../achatscommun/etat.js';
import { compteLecteur } from '../achatscommun/compte-lecteur.js';
import { peindreCreationTiers } from '../achatscommun/creation-tiers.js';
import { DUREE_MESSAGE, dateFr } from '../achatscommun/dates.js';
import { ouvrirFenetreChantier } from '../achatscommun/chantier-gestes.js';
import { direResultatChantier } from '../achatscommun/chantier-gestes.js';
import { titreDesVues } from '../achatscommun/chantiers-vues.js';
import { lesDeuxMontes, noterModeRelie } from '../achatscommun/module-voisin.js';
import { ongletsPossibles } from '../achatscommun/onglets-possibles.js';
import { adresseRentabiliteChantier, posteDeChantier } from '../achatscommun/onglet-chantier-liens.js';
import { EVENEMENT_CHANTIERS } from '../achatscommun/chantier-creation.js';
import { PHRASE_RELIE_CHANTIERS } from '../achatscommun/vendu-chantier.js';
import { telechargerCsv } from '../achatscommun/telecharger-csv.js';
import { creerDonnees, vueAbsenteDeLaBase } from './donnees.js';
import { annoncerHeures } from './visibilite-heures.js';
import { dessinerBandeau, lireEtat } from './tiers.js';
import { TEXTES_TIERS } from './tiers-logique.js';
import { BULLES, TEXTES } from './fiche-logique.js';
import { TEXTES_HEURES } from './heures-logique.js';
import {
  CRITERES_VIDES, ONGLETS, STATUTS, TEXTES_LISTE, TRIS, chantiersCsv, chantiersDeLOnglet, compteursOnglets, filtrer, lireTri, montant, nomFichierCsv, ongletValide, part, rangee, total, trier,
} from './liste-logique.js';

const PREF_ONGLET = 'onglet.rentabilite';
const PREF_TRI = 'tri.rentabilite';
const jourDeParis = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

/** La fenêtre « Filtres » : Statut (cases) et Client (contient). Rend les nouveaux critères, ou null si on ferme sans choisir. */
async function fenetreFiltres(criteres) {
  let brouillon = { ...criteres, statuts: [...criteres.statuts] };
  const statuts = listeACases({ libelle: 'Statut', cle: 'statuts', options: STATUTS.map((s) => ({ valeur: s.id, libelle: s.libelle })), choisis: brouillon.statuts, libelleTout: 'Tous', surChange: (v) => { brouillon = { ...brouillon, statuts: [...v] }; } });
  const corps = h('div', { class: 'pile filtres-corps' },
    h('fieldset', { class: 'bloc-champ groupe-cases', dataset: { groupe: 'statut', type: 'valeurs' } }, h('legend', { class: 'etiquette' }, 'Statut'), statuts.element),
    groupeContient({ cle: 'client', libelle: 'Client', valeur: brouillon.client, surChange: (v) => { brouillon = { ...brouillon, client: v }; } }));
  const r = await dialogue({
    titre: 'Filtres', classe: 'dialogue-formulaire dialogue-filtres', contenu: corps,
    boutons: [{ libelle: 'Tout effacer', valeur: 'effacer' }, { libelle: 'Appliquer', valeur: 'appliquer', style: 'principal' }],
  });
  if (r === 'effacer') return { ...CRITERES_VIDES, statuts: [], recherche: criteres.recherche };
  if (r === 'appliquer') return { ...brouillon, statuts: STATUTS.map((s) => s.id).filter((id) => brouillon.statuts.includes(id)) };
  return null;
}

/** Monte la liste dans `conteneur` ; rend la fonction d'arrêt (une réponse tardive d'un écran quitté est ignorée). */
export function rendreListe(conteneur, { poste = null } = {}) {
  const onglets = () => Boolean(poste?.ouvrirOnglet) && lesDeuxMontes() && ongletsPossibles();
  /** Ouvre un chantier : le volet « Rentabilité » de son onglet, sinon la page d'avant. */
  const ouvrirChantier = (id, nom) => {
    if (onglets()) {
      try { poste.ouvrirOnglet({ ...posteDeChantier(id, nom), adresse: adresseRentabiliteChantier(id) }); return; } catch (e) { console.warn('Rentabilité : onglet non ouvert', e?.message); }
    }
    naviguer(adresseRentabiliteChantier(id));
  };
  let vivant = true;
  let etat = 'chargement'; // chargement | acces | erreur | pas-installe | ok
  let etatAcces = 'chargement';
  let lignes = [];
  let incomplete = '';
  let mode = null; // 'autonome' | 'relie' | null (pas encore lu, ou illisible : « + Chantier » reste caché)
  let modeLu = false;
  let connexion = null; // l'état de la connexion (tiers.js lireEtat) ; null tant qu'il n'est pas lu
  let relies = null; // mode relié : les chantiers reliés
  let achatsRecus = false; // au moins un chantier dont les achats viennent du logiciel de chantier (224) ; null = source non lue
  let heuresLa = true; // mode autonome : false = base sans la migration 208, la main-d'œuvre n'est pas comptée
  let refusCopie = '';
  let numeroLecture = 0;
  let onglet = ongletValide(lirePreference(PREF_ONGLET, ''));
  let tri = lireTri(lirePreference(PREF_TRI, ''));
  let criteres = { ...CRITERES_VIDES, statuts: [] };
  let affiches = [];
  const donnees = creerDonnees({ client: clientBase, actions: actionsBase });

  const zoneOnglets = h('div', { class: 'onglets', role: 'tablist', 'aria-label': 'Chantiers en cours ou terminés' });
  const zonePastilles = h('div', { class: 'pastilles-actives' });
  const zoneBandeau = h('div', { class: 'rentabilite-zone-bandeau' });
  const zone = h('div', { class: 'rentabilite-liste-zone', dataset: { role: 'rentabilite-zone' } });
  const filtres = boutonFiltres({ auClic: async () => { const r = await fenetreFiltres(criteres); if (r && vivant) { criteres = r; dessiner(); } } });
  const choixTri = selecteurTri({ options: TRIS, valeur: tri.critere, sens: tri.sens, surChangement: (t) => { tri = t; choixTri.maj(TRIS, t.critere, t.sens); ecrirePreference(PREF_TRI, `${t.critere}:${t.sens}`); dessiner(); } });
  const barre = barreListe({
    recherche: { placeholder: TEXTES_LISTE.recherche, libelleAria: TEXTES_LISTE.recherche, valeur: '', surSaisie: (v) => { criteres = { ...criteres, recherche: v }; dessiner(); } },
    elements: { filtres: filtres.element, pastilles: zonePastilles }, tri: choixTri.element,
  });
  const boutonExport = h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'exporter-chantiers' }, onclick: () => exporter() }, icone('download', { taille: 16 }), 'Exporter');
  // Les deux modules montés : le titre est le bouton « Vue » ; la rentabilité seule garde son titre.
  const titre = h('div', { class: 'rentabilite-titre' }, lesDeuxMontes() ? titreDesVues('rentabilite') : h('h1', {}, TEXTES_LISTE.titre), h('span', { class: 'rentabilite-sous-titre' }, TEXTES_LISTE.sousTitre));
  const tete = enteteListe({ titre, actions: [boutonExport] });
  const phraseRelie = h('p', { class: 'aide', hidden: true, dataset: { role: 'chantiers-relie' } }, PHRASE_RELIE_CHANTIERS);
  const phraseAchats = h('p', { class: 'aide', hidden: true, dataset: { role: 'achats-tiers' } }, TEXTES.listeAchatsTiers);
  const zoneCreation = h('div', { class: 'creation-zone', hidden: true });
  const actions = tete.querySelector('.page-actions');
  conteneur.replaceChildren(h('div', { class: 'page page-liste page-rentabilite', dataset: { role: 'rentabilite-liste' } }, tete, phraseRelie, phraseAchats, zoneCreation, zoneBandeau, zoneOnglets, barre.element, zone));

  // ------------------------------------------------------------ lecture
  async function charger(silencieux = false) {
    const numero = ++numeroLecture; // une lecture plus récente rend celle-ci caduque
    const perimee = () => !vivant || numero !== numeroLecture;
    const finir = (e) => { etat = e; dessiner(); };
    if (!silencieux) finir('chargement');
    let acces = 'illisible';
    try { acces = (await verifierAcces(false)).etat; } catch (e) { console.warn('Accès à la base : vérification impossible', e?.code ?? e?.message); }
    if (perimee()) return;
    etatAcces = acces;
    if (acces !== 'connecte') { finir('acces'); return; }
    // Le mode et l'état de la connexion se lisent à côté : ni l'un ni l'autre ne bloque la liste.
    const lectureMode = donnees.lireMode().catch((e) => e);
    let r;
    try { r = await donnees.lireChantiers(); } catch (e) {
      if (perimee()) return;
      if (vueAbsenteDeLaBase(e)) { finir('pas-installe'); return; }
      if (e?.code === 'reconnexion') { etatAcces = 'reconnexion'; finir('acces'); return; }
      console.warn('Rentabilité : chantiers non lus', e?.code ?? e?.message);
      finir('erreur');
      return;
    }
    if (perimee()) return;
    let modeRecu = await lectureMode;
    if (modeRecu instanceof Error) { console.warn('Rentabilité : mode non lu', modeRecu.code ?? modeRecu.message); modeRecu = null; }
    let reliesRecus = null;
    if (modeRecu === 'relie' || r.lignes.some((c) => c.mode === 'relie')) {
      try { reliesRecus = new Set((await donnees.lireHeures()).map((x) => String(x.chantier_id))); } catch (e) { console.warn('Rentabilité : chantiers reliés non lus', e?.code ?? e?.message); }
    }
    let recusLus = false;
    // Lue dans les deux modes : après un retour en autonome, les achats reçus restent. false = aucun ; null = pas lue ; sinon { depuis } (le jour du retour, ou null).
    try {
      const sources = await donnees.lireSourcesAchats();
      if (sources.length) recusLus = { depuis: sources[0].nos_factures_depuis ?? null };
    } catch (e) { recusLus = null; console.warn('Rentabilité : source des achats non lue', e?.code ?? e?.message); }
    const installees = modeRecu === 'autonome' ? await donnees.heuresInstallees() : true;
    if (perimee()) return;
    heuresLa = installees;
    lignes = r.lignes;
    incomplete = r.tronque ? r.message : '';
    mode = modeRecu;
    modeLu = true;
    relies = reliesRecus;
    achatsRecus = recusLus;
    finir('ok');
    void annoncerHeures(mode, estRelie()); // la ligne de menu « Heures de la semaine » suit ce que la liste vient de lire
    await lireConnexionTiers(numero);
  }

  async function lireConnexionTiers(numero = numeroLecture) {
    const etatLu = await lireEtat(donnees);
    if (!vivant || numero !== numeroLecture) return;
    connexion = etatLu;
    dessiner();
  }

  const estRelie = () => mode === 'relie' || lignes.some((c) => c.mode === 'relie');

  // ------------------------------------------------------------ dessin
  const boutonReessayer = () => h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer' }, onclick: () => charger() }, icone('refresh-cw', { taille: 16 }), TEXTES.reessayer);
  const etatPlein = (role, message, action = null) => h('div', { class: 'etat-vide carte-section', role: action ? 'alert' : 'status', dataset: { etat: role } }, h('p', {}, message), action);
  const surligne = (texte, alerte) => h('span', { class: alerte ? 'rentabilite-surligne' : '' }, texte);
  /** Une case de montant : la valeur, ou « – ⓘ ». */
  const cellule = (role, v, texte, libelle, { alerte = false, classe = '', apres = null } = {}) => h('td', { class: `montant ${classe}`.trim(), dataset: { role } },
    v.n === null ? valeurManquante(v.manque, libelle) : surligne(texte, alerte), apres);

  function ligne(r) {
    const ouvrir = (e) => {
      if (e.type === 'click' ? e.target.closest('a, button') : (e.key !== 'Enter' || e.target !== e.currentTarget)) return;
      ouvrirChantier(r.id, r.nom);
    };
    return h('tr', { class: 'ligne-liste', tabIndex: 0, 'aria-label': `Ouvrir le chantier ${r.nom}`, dataset: { chantier: r.id }, onclick: ouvrir, onkeydown: ouvrir },
      h('td', { dataset: { role: 'chantier' } }, h('strong', { class: 'rentabilite-nom' }, r.nom), r.sous ? h('span', { class: 'rentabilite-numero' }, r.sous) : null),
      h('td', { dataset: { role: 'statut' } }, r.statutFr ? h('span', { class: 'rentabilite-pastille' }, r.statutFr) : valeurManquante(BULLES.pasDisponible, 'Statut')),
      cellule('vendu', r.vendu, montant(r.vendu), 'Vendu'),
      cellule('achats', r.achats, montant(r.achats), 'Achats'),
      cellule('main-oeuvre', r.mainOeuvre, montant(r.mainOeuvre), 'Main-d\'œuvre'),
      cellule('marge', r.marge, montant(r.marge), 'Marge', { alerte: r.alerte, classe: 'rentabilite-fort' }),
      cellule('marge-pct', r.margePct, part(r.margePct), 'Marge %', { alerte: r.alerte }));
  }

  function tableau(rangees) {
    const t = total(rangees, { comptee: estRelie() || heuresLa });
    const colonnes = [['Chantier'], ['Statut'], ['Vendu', true], ['Achats', true], ['Main-d\'œuvre', true], ['Marge', true], ['Marge %', true]];
    return h('div', { class: 'zone-tableau' }, h('table', { class: 'tableau rentabilite-tableau rentabilite-liste', dataset: { role: 'chantiers' } },
      h('thead', {}, h('tr', {}, colonnes.map(([mot, m]) => h('th', { scope: 'col', class: m ? 'montant' : '' }, mot)))),
      h('tbody', {}, rangees.map(ligne)),
      h('tfoot', {}, h('tr', { dataset: { role: 'total' } },
        h('td', { colSpan: 2 }, t.libelle),
        cellule('total-vendu', t.vendu, montant(t.vendu), 'Total vendu'),
        cellule('total-achats', t.achats, montant(t.achats), 'Total achats'),
        cellule('total-main-oeuvre', t.mainOeuvre, montant(t.mainOeuvre), 'Total main-d\'œuvre'),
        cellule('total-marge', t.marge, montant(t.marge), 'Total marge', { alerte: t.alerte, apres: t.note && t.marge.n !== null ? [' ', iconeInfo(t.note, 'Total marge')] : null }),
        cellule('total-marge-pct', t.margePct, part(t.margePct), 'Total marge %', { alerte: t.alerte })))));
  }

  function dessinerOnglets() {
    const n = compteursOnglets(lignes);
    remplir(zoneOnglets, ONGLETS.map((o) => h('button', { type: 'button', role: 'tab', class: `onglet rentabilite-onglet${o.id === onglet ? ' actif' : ''}`, 'aria-selected': String(o.id === onglet), dataset: { onglet: o.id },
      onclick: () => { onglet = o.id; ecrirePreference(PREF_ONGLET, o.id); dessiner(); } }, o.libelle, ' ', h('span', { class: 'compteur' }, String(n[o.id])))),
    // « Heures de la semaine » : son propre écran, en mode autonome seulement (mode lu, jamais supposé).
    mode === 'autonome' && !estRelie() ? h('button', { type: 'button', role: 'tab', class: 'onglet rentabilite-onglet', 'aria-selected': 'false', dataset: { onglet: 'heures' }, onclick: () => naviguer('rentabilite/heures') }, TEXTES_HEURES.onglet) : null);
  }

  function pastille(libelle, retirer) {
    return h('span', { class: 'pastille-filtre' }, libelle, h('button', { type: 'button', class: 'pastille-retrait', 'aria-label': `Retirer le filtre : ${libelle}`, onclick: () => { retirer(); dessiner(); } }, icone('x', { taille: 12 })));
  }
  function dessinerPastilles() {
    const n = (criteres.statuts.length ? 1 : 0) + (criteres.client.trim() ? 1 : 0);
    filtres.majCompte(n);
    remplir(zonePastilles,
      criteres.statuts.length ? pastille(`Statut : ${STATUTS.filter((s) => criteres.statuts.includes(s.id)).map((s) => s.libelle).join(', ')}`, () => { criteres = { ...criteres, statuts: [] }; }) : null,
      criteres.client.trim() ? pastille(`Client : ${criteres.client.trim()}`, () => { criteres = { ...criteres, client: '' }; }) : null,
      n > 1 || (n && criteres.recherche) ? h('button', { type: 'button', class: 'bouton bouton-discret bouton-petit', dataset: { action: 'tout-effacer' }, onclick: () => { criteres = { ...CRITERES_VIDES, statuts: [] }; barre.champ.value = ''; dessiner(); } }, 'Tout effacer') : null);
  }

  function dessiner() {
    if (!vivant) return;
    const relie = etat === 'ok' && estRelie();
    const pret = etat === 'ok';
    const avecChantiers = pret && lignes.length > 0;
    zoneOnglets.hidden = !avecChantiers;
    barre.element.hidden = !avecChantiers;
    // « + Chantier » : jamais en mode relié, ni tant que le mode n'est pas connu.
    phraseRelie.hidden = !relie;
    const depuis = achatsRecus?.depuis;
    phraseAchats.hidden = !(achatsRecus === null || (achatsRecus && (relie || depuis)));
    phraseAchats.textContent = achatsRecus === null ? TEXTES.sourceListeInconnue
      : depuis && !relie ? `${TEXTES.listeAchatsGardes}${dateFr(String(depuis).slice(0, 10))}.` : TEXTES.listeAchatsTiers;
    if (pret) void peindreCreationTiers(zoneCreation, { relie, lecteur: compteLecteur(), client: clientBase, chantiers: () => lignes, apres: () => { void charger(true); } });
    affiches = avecChantiers ? trier(filtrer(chantiersDeLOnglet(lignes, onglet).map((c) => rangee(c, { relies, comptee: heuresLa })), criteres), tri) : [];
    dessinerBandeau(zoneBandeau, { etat: pret ? connexion : null, relie, lecteur: compteLecteur(), donnees, refus: refusCopie,
      achats: !!achatsRecus, surRefus: (m) => { refusCopie = m; dessiner(); }, apresCopie: () => charger(true), reessayer: () => lireConnexionTiers() });
    boutonExport.disabled = affiches.length === 0;
    boutonExport.title = affiches.length === 0 ? TEXTES_LISTE.rienAExporter : 'Télécharger ce qui est affiché (fichier pour tableur)';

    if (etat === 'chargement') { remplir(zone, h('div', { class: 'chargement-bloc', role: 'status', dataset: { etat } }, h('span', { class: 'rond-chargement' }), h('span', { class: 'aide' }, etatAcces === 'chargement' ? TEXTE_CHARGEMENT : TEXTES_LISTE.chargement))); return; }
    if (etat === 'acces') { remplir(zone, etatPlein('acces', texteAcces(etatAcces), boutonReessayer())); return; }
    if (etat === 'erreur') { remplir(zone, etatPlein('erreur', TEXTES_LISTE.erreur, boutonReessayer())); return; }
    if (etat === 'pas-installe') { remplir(zone, etatPlein('pas-installe', TEXTES.pasInstalle)); return; }
    if (modeLu && (mode !== null || relie)) noterModeRelie(relie);
    const avisMode = modeLu && mode === null && !relie ? h('p', { class: 'rentabilite-avis rentabilite-erreur', role: 'status', dataset: { role: 'mode-illisible' } }, TEXTES_TIERS.modeIllisible) : null;
    if (!avecChantiers) {
      const vide = etatPlein('vide', relie ? TEXTES_LISTE.videRelie : compteLecteur() ? TEXTES_LISTE.videLecteur : TEXTES_LISTE.vide);
      // Le bouton du milieu : seulement en mode autonome lu, pour un compte qui écrit, et tant qu'il n'y a aucun chantier.
      if (!relie && !compteLecteur() && modeLu && mode !== null) vide.append(h('button', { type: 'button', class: 'bouton bouton-principal', dataset: { action: 'nouveau-chantier' }, onclick: () => { void creer(); } }, icone('plus', { taille: 16 }), 'Chantier'));
      remplir(zone, avisMode, vide); return;
    }
    dessinerOnglets();
    dessinerPastilles();
    remplir(zone,
      avisMode,
      incomplete ? h('p', { class: 'rentabilite-avis', role: 'status', dataset: { role: 'liste-incomplete' } }, `${TEXTES_LISTE.incomplete}${incomplete}`) : null,
      heuresLa || relie ? null : h('p', { class: 'rentabilite-avis', dataset: { role: 'avis-main-oeuvre' } }, BULLES.mainOeuvre),
      affiches.length ? tableau(affiches) : sansRien());
  }

  /** Rien à montrer dans l'onglet : sans recherche ni filtre, c'est l'onglet qui est vide. */
  function sansRien() {
    const cherche = criteres.recherche.trim() || criteres.client.trim() || criteres.statuts.length;
    return cherche ? etatPlein('aucun-resultat', TEXTES_LISTE.aucunResultat) : etatPlein('onglet-vide', TEXTES_LISTE.videOnglet[onglet]);
  }

  // ------------------------------------------------------------ gestes
  async function creer() {
    const r = await ouvrirFenetreChantier({ client: clientBase, actions: actionsBase, chantiers: lignes.map((c) => ({ id: c.chantier_id, code: c.code, nom: c.chantier, client: c.client })) });
    if (!r.ecrit || !vivant) return;
    direResultatChantier(r);
    if (r.id !== null && r.id !== undefined) ouvrirChantier(r.id, null);
    else await charger();
  }

  function exporter() {
    if (!affiches.length) return;
    telechargerCsv(nomFichierCsv(jourDeParis()), chantiersCsv(affiches));
    toast(TEXTES_LISTE.exporte, { duree: DUREE_MESSAGE });
  }

  const surCreation = () => { if (vivant) void charger(true); }; // créé par « + Nouveau » du menu
  window.addEventListener(EVENEMENT_CHANTIERS, surCreation);
  void charger();
  return () => { vivant = false; window.removeEventListener(EVENEMENT_CHANTIERS, surCreation); };
}
