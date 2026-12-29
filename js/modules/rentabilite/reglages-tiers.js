// Réglages « Rentabilité chantier » (L3-C) : la carte « Connexion au logiciel de chantier », « Chantiers à relier » et l'« Historique de connexion ».
// Trois blocs lus à part, chacun en panne tout seul. Les gestes de liaison passent par les actions `tiers_` ; la personne est reconnue par le serveur.
import { h, icone, remplir, toast, champIntelligent } from '../../os/ui.js';
import { chantierCorrespond } from '../achatscommun/clients-chantiers.js';
import { champRecherche } from '../crm/barre-liste.js';
import { STATUTS } from './liste-logique.js';
import { clientBase, actionsBase, verifierAcces } from '../../os/acces-base.js';
import { texteAcces, TEXTE_CHARGEMENT } from '../achatscommun/etat.js';
import { DUREE_MESSAGE } from '../achatscommun/dates.js';
import { creerDonnees, vueAbsenteDeLaBase } from './donnees.js';
import { creerDonneesEnvoi } from './envoyer-donnees.js';
import { ID_CONNEXION, ID_HISTORIQUE, ID_RELIER, abonner, derniereCopie, lireEtat, mettreAJour, prendreCible, prevenir, tiersAbsent, classeProbleme } from './tiers.js';
import {
  COLONNES_HISTO, GENRES, PAGE_HISTORIQUE_TIERS, RESULTATS, TEXTES_TIERS as T, compterARelier, dureeFr, enProbleme, lanceParFr, lignesDetail, nbLignes, phraseARelier, problemeDernier, phraseProbleme, quandFr, texteDepannage,
} from './tiers-logique.js';

const carte = (page, id, titre, nomIcone) => {
  const corps = h('div', { class: 'rentabilite-mode-corps' });
  page.append(h('section', { class: 'carte-section rentabilite-reglages', id }, h('h2', {}, icone(nomIcone, { taille: 18 }), titre), corps));
  return corps;
};
const panne = (corps, role, message, recharger = null) => remplir(corps, h('div', { class: 'rentabilite-panne', role: recharger ? 'alert' : 'status', dataset: { etat: role } }, h('p', {}, message),
  recharger ? h('button', { occupe: false, type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer' }, onclick: () => { void recharger(); } }, T.reessayer) : null));
const chargement = (corps) => remplir(corps, h('p', { class: 'aide', role: 'status', dataset: { etat: 'chargement' } }, TEXTE_CHARGEMENT));

/** Accès à la base avant toute lecture ; rend false (et dit pourquoi) sinon. */
async function acces(corps, recharger) {
  let etat = 'illisible';
  try { etat = (await verifierAcces(false)).etat; } catch (e) { console.warn('Accès à la base : vérification impossible', e?.code ?? e?.message); }
  if (etat === 'connecte') return true;
  panne(corps, 'acces', texteAcces(etat), recharger);
  return false;
}

export function cartesTiers(page, { compte = null, lecture = false } = {}) {
  const donnees = creerDonnees({ client: clientBase, actions: actionsBase });
  const donneesEnvoi = creerDonneesEnvoi({ actions: actionsBase });
  const lecteur = lecture || compte?.role === 'lecteur';
  let vivant = true;
  const arrets = [() => { vivant = false; }];
  const connexion = carte(page, ID_CONNEXION, T.connexionTitre, 'refresh-cw');
  const relier = carte(page, ID_RELIER, T.relierTitre, 'building-2');
  const histo = carte(page, ID_HISTORIQUE, T.histoTitre, 'clock');

  // ------------------------------------------------------------ la connexion
  let messageTest = null; // { alerte, partiel, texte } : le résultat du dernier geste de cette carte
  let numeroConnexion = 0;
  async function chargerConnexion(silencieux = false) {
    const numero = ++numeroConnexion;
    const perimee = () => !vivant || numero !== numeroConnexion;
    if (!silencieux) chargement(connexion);
    if (!(await acces(connexion, () => chargerConnexion()))) return;
    const [etat, aRelier, envoi] = await Promise.all([lireEtat(donnees), donnees.lireARelier().catch(() => null), donneesEnvoi.connexion().catch(() => null)]);
    if (perimee()) return;
    // Pas encore installé ou serveur pas en ligne : une seule carte le dit, les deux autres sont cachées (la barre des raccourcis les suit).
    for (const autre of [relier, histo]) autre.parentElement.hidden = etat.absent === true;
    if (etat.absent) { panne(connexion, 'pas-installe', T.pasInstalle); return; }
    if (etat.panne) { panne(connexion, 'erreur', T.etatIllisible, () => chargerConnexion()); return; }
    dessinerConnexion(etat, aRelier, envoi);
  }
  const rangee = (libelle, contenu, action = null) => h('div', { class: 'rentabilite-rangee' }, h('span', { class: 'rentabilite-rangee-mot' }, libelle), h('div', { class: 'rentabilite-rangee-valeur' }, contenu), action ?? h('span', {}));

  /** La connexion qui sert à ENVOYER les achats (une personne se connecte une fois sur la page du logiciel). Rien tant que l'espace n'a pas son réglage. */
  function rangeeEnvoi(envoi) {
    if (!envoi?.reglee) return null;
    const zone = h('span', {});
    const bouton = envoi.peut_connecter && !lecteur ? h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'connecter-envoi' }, onclick: async () => {
      try {
        const r = await donneesEnvoi.connecter();
        remplir(zone, h('a', { href: r.adresse_connexion, target: '_blank', rel: 'noopener noreferrer', class: 'bouton bouton-principal' }, T.envoiOuvrir));
      } catch (e) { remplir(zone, h('span', { class: 'rentabilite-avis rentabilite-erreur', role: 'alert' }, e?.message || T.envoiEchec)); }
    } }, envoi.connectee ? T.envoiReconnecter : T.envoiConnecter) : null;
    return rangee(T.envoiTitre, h('span', { class: `rentabilite-pastille${envoi.connectee ? ' rentabilite-pastille-relie' : ''}`, dataset: { role: 'etat-envoi' } }, envoi.connectee ? T.envoiConnecte : T.envoiPasConnecte), h('div', { class: 'rentabilite-rangee-valeur' }, bouton, zone));
  }

  function dessinerConnexion(etat, aRelier, envoi) {
    const c = etat.connexion;
    const probleme = etat.cle ? problemeDernier(c) : null;
    const tester = etat.cle && !lecteur ? h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'tester-connexion' }, onclick: async () => {
      try {
        const r = await donnees.testerConnexion();
        messageTest = { alerte: !r.reussi, texte: r.reussi ? T.testReussi : (r.raison === 'cle_refusee_ou_introuvable' ? T.cleRefusee : r.phrase || T.testEchec) };
      } catch (e) { messageTest = { alerte: true, texte: e?.message || T.etatIllisible }; }
      prevenir('connexion');
      await chargerConnexion(true);
    } }, T.tester) : null;
    const maj = etat.cle && !lecteur ? h('button', { type: 'button', class: 'bouton bouton-principal', delaiOccupe: 130000, dataset: { action: 'mettre-a-jour' }, onclick: async () => {
      const r = await mettreAJour(donnees);
      messageTest = { alerte: !r.ok || !r.reussi, partiel: r.partiel === true, texte: r.message };
      if (r.ok) prevenir('connexion');
      await Promise.all([chargerConnexion(true), chargerRelier(true), chargerHistorique()]);
    } }, T.majMaintenant) : null;
    remplir(connexion,
      rangee(T.etat, [h('span', { class: `rentabilite-pastille${etat.cle ? ' rentabilite-pastille-relie' : etat.illisible ? ' rentabilite-pastille-refusee' : ''}`, dataset: { role: 'etat-cle' } }, etat.cle ? T.clePosee : etat.illisible ? T.illisible : T.aucuneCle),
        etat.cle || etat.illisible ? null : h('span', { class: 'aide' }, T.aideCle)], tester),
      etat.cle || c?.derniere_copie_le ? rangee(T.derniereTitre, [derniereCopie(c, { prefixe: '' }), c?.derniere_copie_le && c.nb_lus !== null && c.nb_lus !== undefined ? h('span', { class: 'aide' }, nbLignes(c.nb_lus)) : null], maj) : null,
      etat.cle ? rangee(T.auto, T.chaqueNuit) : null,
      etat.cle && aRelier ? rangee(T.relierTitre, h('span', { class: `rentabilite-pastille${compterARelier(aRelier).labas || compterARelier(aRelier).ici ? ' rentabilite-pastille-attente' : ''}`, dataset: { role: 'a-relier' } }, phraseARelier(compterARelier(aRelier), Boolean(c?.derniere_copie_le))),
        h('button', { occupe: false, type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'aller-relier' }, onclick: () => document.getElementById(ID_RELIER)?.scrollIntoView({ block: 'start' }) }, T.relierBouton)) : null,
      probleme && !messageTest ? h('p', { class: `rentabilite-avis ${classeProbleme(probleme, etat.probleme)}`, role: 'alert', dataset: { role: 'connexion-probleme' } }, phraseProbleme(probleme, etat.probleme, c?.dernier_echange_genre)) : null,
      messageTest ? h('p', { class: messageTest.alerte ? `rentabilite-avis ${messageTest.partiel ? 'rentabilite-a-faire' : 'rentabilite-erreur'}` : 'aide', role: messageTest.alerte ? 'alert' : 'status', dataset: { role: 'connexion-message' } }, messageTest.texte) : null,
      rangeeEnvoi(envoi),
      h('p', { class: 'aide' }, T.seulesValidees));
  }

  // ------------------------------------------------------------ relier
  let numeroRelier = 0;
  let refusRelier = '';
  let recherche = '';
  const choix = new Map(); // ref de là-bas → chantier d'ici choisi, pas encore relié : gardé quand la carte se redessine
  async function chargerRelier(silencieux = false) {
    const numero = ++numeroRelier;
    const perimee = () => !vivant || numero !== numeroRelier;
    if (!silencieux) chargement(relier);
    if (!(await acces(relier, () => chargerRelier()))) return;
    let attente;
    let tous;
    let etat;
    try { [attente, tous, etat] = await Promise.all([donnees.lireARelier(), donnees.lireChantiersTiers(), lireEtat(donnees)]); } catch (e) {
      if (perimee()) return;
      if (vueAbsenteDeLaBase(e)) { panne(relier, 'pas-installe', T.pasInstalle); return; }
      console.warn('Rentabilité : chantiers à relier non lus', e?.code ?? e?.message);
      panne(relier, 'erreur', T.lectureRelier, () => chargerRelier());
      return;
    }
    if (!perimee()) dessinerRelier(attente, tous, etat);
  }

  async function geste(travail, message) {
    try { await travail(); refusRelier = ''; toast(message, { duree: DUREE_MESSAGE }); prevenir('relier'); } catch (e) {
      refusRelier = tiersAbsent(e) ? T.pasInstalle : e?.message || T.lectureRelier;
    }
    await Promise.all([chargerRelier(true), chargerConnexion(true)]);
  }

  function dessinerRelier(attente, tous, etat) {
    const labas = attente.filter((l) => l.cote === 'tiers');
    const ici = attente.filter((l) => l.cote === 'ici');
    const relies = tous.filter((l) => l.chantier_id);
    const nomIci = (l) => [l.code, l.nom].filter(Boolean).join(' · ');
    const rangeeLabas = (l) => {
      const garde = choix.get(l.chantier_ref);
      const encore = garde && ici.find((c) => c.chantier_id === garde.id); // pris entre-temps par une autre ligne : le choix tombe
      let choisi = encore ? { id: encore.chantier_id, libelle: nomIci(encore) } : null;
      if (!choisi) choix.delete(l.chantier_ref);
      const bouton = h('button', { type: 'button', class: 'bouton bouton-secondaire', disabled: !choisi, 'aria-label': `${T.relier} : ${l.nom || l.chantier_ref}`, dataset: { action: 'relier' }, onclick: () => geste(() => donnees.relierChantier(l.chantier_ref, choisi.id), T.relieFait) }, T.relier);
      const champ = champIntelligent({ etiquette: `${T.choisir} : ${l.nom}`, placeholder: T.choisir, ouvrirAuFocus: true, valeur: choisi,
        fournir: (saisie) => ({ resultats: ici.filter((c) => chantierCorrespond(saisie, c)).map((c) => ({ id: c.chantier_id, libelle: nomIci(c), sousTitre: c.client || undefined })) }),
        surChoix: (c) => { choisi = c; bouton.disabled = !c; if (c) choix.set(l.chantier_ref, c); else choix.delete(l.chantier_ref); } });
      return suivie(h('tr', { dataset: { ref: l.chantier_ref } },
        h('td', {}, h('strong', { class: 'rentabilite-nom' }, l.nom || l.chantier_ref), l.client ? h('span', { class: 'rentabilite-numero' }, l.client) : null),
        statut(l),
        h('td', { class: 'rentabilite-choix' }, lecteur ? null : champ.element),
        h('td', { class: 'rentabilite-gestes' }, lecteur ? null : [bouton, h('button', { type: 'button', class: 'bouton bouton-secondaire', 'aria-label': `${T.creerIci} : ${l.nom || l.chantier_ref}`, dataset: { action: 'creer-ici' }, onclick: () => geste(() => donnees.creerEtRelier(l.chantier_ref), T.creeFait) }, T.creerIci)])), l);
    };
    const statut = (l) => h('td', { dataset: { role: 'statut' } }, h('span', { class: 'rentabilite-pastille' }, l.statut === 'archive' ? 'Archivé' : STATUTS.find((s) => s.id === l.statut)?.libelle ?? 'Statut inconnu'));
    const filtrables = []; // [rangée, chantier] : la frappe cache des rangées sans rien redessiner (les choix en cours restent)
    const suivie = (tr, chantier) => { filtrables.push([tr, chantier]); return tr; };
    const aucunTrouve = h('p', { class: 'aide', role: 'status', hidden: true, dataset: { role: 'relier-aucun-trouve' } }, T.aucunTrouve);
    const filtrer = () => {
      let vus = 0;
      for (const [tr, c] of filtrables) { tr.hidden = !chantierCorrespond(recherche, c); if (!tr.hidden) vus += 1; }
      aucunTrouve.hidden = !filtrables.length || vus > 0;
    };
    const copie = Boolean(etat.connexion?.derniere_copie_le);
    const tableau = (role, entetes, rangees) => h('div', { class: 'zone-tableau' }, h('table', { class: 'tableau rentabilite-tableau rentabilite-liste', dataset: { role } },
      h('thead', {}, h('tr', {}, entetes.map((t) => h('th', { scope: 'col' }, t)))), h('tbody', {}, rangees)));
    const rienDuTout = !attente.length && !copie;
    const corps = rienDuTout ? h('p', { class: 'aide', dataset: { role: 'relier-vide' } }, T.aucune)
      : !attente.length ? h('p', { class: 'aide', dataset: { role: 'relier-vide' } }, T.tousRelies)
        : [champRecherche({ placeholder: T.chercher, valeur: recherche, surSaisie: (v) => { recherche = v; filtrer(); } }).element, aucunTrouve,
          h('h3', {}, `${T.labas} (${labas.length})`),
          labas.length ? tableau('labas', ['Chantier', 'Statut', 'Chantier d\'ici', ''], labas.map(rangeeLabas)) : h('p', { class: 'aide' }, copie ? T.aucunLabas : T.aucune),
          h('h3', {}, `${T.ici} (${ici.length})`),
          ici.length ? tableau('ici', ['Chantier', 'Client', 'Statut'], ici.map((c) => suivie(h('tr', { dataset: { chantier: c.chantier_id } }, h('td', {}, nomIci(c)), h('td', {}, c.client || ''), statut(c)), c)))
            : h('p', { class: 'aide' }, copie ? T.aucunIci : T.aucune)];
    remplir(relier,
      refusRelier ? h('p', { class: 'rentabilite-avis rentabilite-erreur', role: 'alert', dataset: { role: 'relier-refus' } }, refusRelier) : null,
      corps,
      relies.length ? h('details', { dataset: { role: 'relies' } }, h('summary', {}, `${T.relies} (${relies.length})`),
        tableau('relies', ['Chantier du logiciel de chantier', 'Chantier d\'ici', ''], relies.map((l) => h('tr', { dataset: { ref: l.chantier_ref } },
          h('td', {}, l.nom || l.chantier_ref), h('td', {}, [l.chantier_code, l.chantier_nom].filter(Boolean).join(' · ')),
          h('td', { class: 'rentabilite-gestes' }, lecteur ? null : h('button', { type: 'button', class: 'bouton bouton-secondaire', 'aria-label': `${T.delier} : ${l.nom || l.chantier_ref}`, dataset: { action: 'delier' }, onclick: () => geste(() => donnees.delierChantier(l.chantier_ref), T.delieFait) }, T.delier)))))) : null);
    filtrer();
  }

  // ------------------------------------------------------------ l'historique
  let numeroHisto = 0;
  let echanges = [];
  let problemes = false;
  let finie = false;
  const coches = new Set();
  const ouverts = new Set();
  const visee = prendreCible();
  if (visee) ouverts.add(visee);
  let viseeMontree = false;

  async function chargerHistorique({ suite = false } = {}) {
    const numero = ++numeroHisto;
    const perimee = () => !vivant || numero !== numeroHisto;
    if (!suite && !echanges.length) chargement(histo);
    if (!(await acces(histo, () => chargerHistorique()))) return;
    let r;
    try { r = await donnees.lireEchanges({ problemes, avant: suite ? echanges.at(-1)?.ordre : null }); } catch (e) {
      if (perimee()) return;
      if (tiersAbsent(e)) { panne(histo, 'pas-installe', T.pasInstalle); return; }
      console.warn('Rentabilité : historique de connexion non lu', e?.code ?? e?.message);
      panne(histo, 'erreur', T.histoErreur, () => chargerHistorique());
      return;
    }
    if (perimee()) return;
    echanges = suite ? [...echanges, ...r.lignes] : r.lignes;
    finie = r.lignes.length < PAGE_HISTORIQUE_TIERS;
    dessinerHistorique();
  }

  async function copier() {
    try {
      await navigator.clipboard.writeText(texteDepannage(echanges.filter((l) => coches.has(l.echange_id))));
      toast(T.copie, { duree: DUREE_MESSAGE });
    } catch (e) {
      console.warn('Rentabilité : presse-papiers refusé', e?.name ?? e?.message);
      toast(T.copieRatee, { duree: DUREE_MESSAGE });
    }
  }

  function rangeesEchange(l) {
    const id = l.echange_id;
    const probleme = enProbleme(l);
    const ouvert = probleme && ouverts.has(id);
    const basculer = () => { if (ouverts.has(id)) ouverts.delete(id); else ouverts.add(id); dessinerHistorique(); };
    const tr = h('tr', { class: `${id === visee ? 'rentabilite-visee' : ''}`, dataset: { echange: id, resultat: l.resultat } },
      h('td', {}, h('input', { type: 'checkbox', checked: coches.has(id), 'aria-label': `Cocher : ${GENRES[l.genre] ?? l.genre} du ${quandFr(l.quand)}`, onchange: (e) => { if (e.target.checked) coches.add(id); else coches.delete(id); dessinerHistorique(); } })),
      h('td', { class: 'rentabilite-date' }, quandFr(l.quand)),
      h('td', {}, GENRES[l.genre] ?? l.genre),
      h('td', {}, lanceParFr(l)),
      h('td', { dataset: { role: 'resultat' } }, h('span', { class: l.resultat === 'partiel' ? 'rentabilite-a-faire' : probleme ? 'rentabilite-surligne' : '' }, RESULTATS[l.resultat] ?? l.resultat),
        probleme ? [' ', h('button', { occupe: false, type: 'button', class: 'bouton bouton-discret bouton-petit', 'aria-expanded': String(ouvert), 'aria-label': `Détail : ${GENRES[l.genre] ?? l.genre} du ${quandFr(l.quand)}`, dataset: { action: 'deplier' }, onclick: basculer }, icone(ouvert ? 'chevron-up' : 'chevron-down', { taille: 14 }), 'Détail')] : null),
      h('td', { class: 'montant' }, dureeFr(l.duree_ms)),
      h('td', { class: 'montant' }, l.nb_lus === null || l.nb_lus === undefined ? '' : Number(l.nb_lus).toLocaleString('fr-FR')));
    if (!ouvert) return [tr];
    const detail = lignesDetail(l.detail);
    return [tr, h('tr', { class: 'rentabilite-detail-echange', dataset: { detail: id } }, h('td', {}), h('td', { colSpan: 6 },
      h('p', { dataset: { role: 'raison' } }, l.phrase || l.raison || ''),
      detail.length ? h('pre', { dataset: { role: 'technique' } }, detail.join('\n')) : null))];
  }

  function dessinerHistorique() {
    const nbCoches = echanges.filter((l) => coches.has(l.echange_id)).length;
    remplir(histo,
      h('div', { class: 'rentabilite-histo-barre' },
        h('label', { class: 'case' }, h('input', { type: 'checkbox', checked: problemes, dataset: { role: 'problemes-seulement' }, onchange: (e) => { problemes = e.target.checked; echanges = []; void chargerHistorique(); } }), T.problemes),
        h('button', { occupe: false, type: 'button', class: 'bouton bouton-secondaire', disabled: !nbCoches, dataset: { action: 'copier-depannage' }, onclick: () => { void copier(); } }, icone('copy', { taille: 16 }), T.copier)),
      echanges.length ? h('div', { class: 'zone-tableau' }, h('table', { class: 'tableau rentabilite-tableau rentabilite-liste', dataset: { role: 'echanges' } },
        h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, h('span', { class: 'sr-only' }, 'Cocher')), COLONNES_HISTO.map((t, i) => h('th', { scope: 'col', class: i > 3 ? 'montant' : '' }, t)))),
        h('tbody', {}, echanges.flatMap(rangeesEchange))))
        : h('p', { class: 'aide', dataset: { role: 'histo-vide' } }, problemes ? T.histoVideProblemes : T.histoVide),
      echanges.length && !finie ? h('div', {}, h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'echanges-plus' }, onclick: () => chargerHistorique({ suite: true }) }, T.plusAnciens)) : null);
    if (visee && !viseeMontree) {
      const tr = histo.querySelector('.rentabilite-visee');
      if (tr) { viseeMontree = true; setTimeout(() => tr.scrollIntoView({ block: 'center' }), 50); }
    }
  }

  arrets.push(abonner((source) => { if (source === 'connexion') { void chargerRelier(true); void chargerHistorique(); } }));
  void chargerConnexion();
  void chargerRelier();
  void chargerHistorique();
  return () => arrets.forEach((f) => f());
}
