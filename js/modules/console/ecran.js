// Écrans de la Console : Conformité (tableau du robot mensuel, 28/11/2026), Vue d'ensemble (sélecteur de plateforme, résumé du filet, schéma d'architecture avec les bâtiments du registre privé et leur détail, versions des bâtiments, état du serveur) et Filet de sécurité
// (la liste des vérifications, que Jérôme date à la main). Trois états partout : chargement, vide, erreur (avec « Réessayer »).
import { h, icone, remplir, toast } from '../../os/ui.js';
import { naviguer } from '../../os/router.js';
import { barreOnglets } from '../../os/onglets.js';
import { ongletsDuModule } from '../../os/registre.js';
import * as D from './donnees.js';
import * as L from './logique.js';
import { schemaArchitecture, remplacerDessins } from './schema.js';
import { blocBatiments } from './detail.js';
import { TITRES_ELEMENTS } from './conformite-statuts.js';

const onglets = (actif) => barreOnglets({ onglets: ongletsDuModule('console'), actif, etiquette: 'Écrans de la Console' });

const pastille = (l) => h('span', { class: 'pastille-statut', dataset: { etat: l.etat }, style: { '--couleur': l.etat === 'ok' ? 'var(--succes)' : 'var(--retard)' } },
  l.etat === 'ok' ? 'À jour' : l.etat === 'ancien' ? 'À refaire' : 'Jamais fait');

/** Vue d'ensemble : `segs` = [plateforme] (l'adresse porte la plateforme : #/console/vue/clients). */
export function rendreVue(conteneur, segs = []) {
  const plateforme = L.plateformeValide(segs[0]);
  const selecteur = h('select', { class: 'champ', 'aria-label': 'Plateforme', dataset: { action: 'plateforme' },
    onchange: (e) => naviguer(`console/vue/${e.target.value}`) },
  ...L.PLATEFORMES.map((p) => h('option', { value: p.id, selected: p.id === plateforme }, p.libelle)));
  const zone = h('div', { class: 'console-zone' });
  const serveur = h('p', { class: 'aide', 'aria-live': 'polite' }, 'Vérification du serveur…');
  const versions = blocVersions();
  const batiments = blocBatiments();
  const schema = schemaArchitecture(null, batiments.element);
  conteneur.append(onglets('console/vue'), h('div', { class: 'page' }, h('header', { class: 'page-tete' }, h('h1', {}, 'Console')), selecteur, zone, schema, versions.element, versions.elementModules, serveur));

  function dessiner() {
    if (!D.etat.pret) { remplir(zone, h('div', { class: 'chargement', role: 'status' }, h('span', { class: 'rond-chargement' }), h('span', { class: 'sr-only' }, 'Chargement'))); return; }
    if (D.etat.erreur) { remplir(zone, erreur(() => D.reessayer())); return; }
    const r = L.resumeFilet(L.lignesAvecEtat(D.etat.filet));
    remplir(zone, h('section', { class: 'carte-section', dataset: { bloc: 'resume-filet' } },
      h('h2', {}, icone('shield-check', { taille: 18 }), 'Filet de sécurité'),
      h('p', {}, `${r.ok} vérification${r.ok > 1 ? 's' : ''} à jour sur ${r.total}.`),
      r.aRefaire ? h('p', { class: 'aide' }, `${r.aRefaire} à faire ou à refaire.`) : null,
      h('a', { class: 'bouton bouton-secondaire', href: '#/console/filet' }, 'Ouvrir le filet de sécurité')));
  }
  const arretDonnees = D.surChangement(dessiner);
  dessiner();

  let annule = false;
  D.lireEtatServeur().then((e) => { if (!annule) serveur.textContent = `Serveur : réponse reçue (version ${e.version}).`; })
    .catch((e) => { if (!annule) serveur.textContent = e.message; });
  // Registre privé (phase 2, PR 2) : vrais noms dans le schéma et boutons de détail. Sans réponse ou registre vide : le schéma figé reste tel quel.
  function chargerBatiments() {
    batiments.chargement();
    D.lireBatiments().then((r) => {
      if (annule) return;
      const modele = L.modeleSchema(r);
      if (modele) remplacerDessins(schema, modele);
      batiments.afficher(r);
    }).catch((e) => { if (!annule) batiments.erreur(e.message, chargerBatiments); });
  }
  chargerBatiments();
  return () => { annule = true; arretDonnees(); versions.arret(); };
}

/**
 * Bloc « Versions » (phase 2, 28/11/2026), sous le schéma : une ligne par bâtiment (version, depuis quand, version et structure à jour ou non, historique dépliable).
 * Lu par `consoleVersions` (Jérôme seul). Trois états : chargement, erreur (message + « Réessayer »), et pour un bâtiment sans tampon le texte « Version inconnue… » (une lecture impossible : seulement son motif).
 */
function blocVersions() {
  const corps = h('div', { class: 'console-versions', 'aria-live': 'polite' });
  const element = h('section', { class: 'carte-section', dataset: { bloc: 'versions' } }, h('h2', {}, icone('tag', { taille: 18 }), 'Versions'), corps);
  let annule = false;
  const pastilleVersion = (etat, texte) => h('span', { class: 'pastille-statut', dataset: { etat }, style: { '--couleur': etat === 'a_jour' ? 'var(--succes)' : etat === 'en_retard' ? 'var(--retard)' : etat === 'en_attente' ? 'var(--accent-trait)' : 'var(--texte2)' } }, texte);
  function ligne(l) {
    return h('div', { class: 'console-version', dataset: { batiment: l.cle, etatVersion: l.etatVersion } },
      h('h3', {}, l.libelle),
      l.sansTampon ? h('p', { class: 'aide', dataset: { vide: '1' } }, L.TEXTE_VERSION_VIDE) : null,
      l.vide ? null : h('p', {}, h('strong', {}, l.version), l.depuis ? ` ${l.depuis}` : ''),
      l.vuLe ? h('p', { class: 'aide', dataset: { vuLe: '1' } }, l.vuLe) : null,
      l.motif ? h('p', { class: 'aide', dataset: { motif: '1' } }, `Motif : ${l.motif}.`) : null,
      h('p', { class: 'console-version-etats' }, pastilleVersion(l.etatVersion, l.textes.version), ' ', pastilleVersion(l.etatStructure, l.textes.structure)),
      h('details', { class: 'console-version-historique' }, h('summary', {}, 'Historique'),
        l.historique.length ? h('ol', {}, ...l.historique.map((t) => h('li', {}, t))) : h('p', { class: 'aide' }, 'Aucun changement enregistré.')));
  }
  // Bloc « Versions des modules » (28/11/2026) : même lecture (`consoleVersions`), posé sous le bloc « Versions ». En cas d'erreur, le message et « Réessayer » du bloc « Versions » suffisent.
  const corpsModules = h('div', { class: 'console-modules', 'aria-live': 'polite' });
  const elementModules = h('section', { class: 'carte-section', dataset: { bloc: 'versions-modules' } }, h('h2', {}, icone('layout-dashboard', { taille: 18 }), 'Versions des modules'), corpsModules);
  const cellule = (b) => h('span', { class: 'console-module-batiment' }, b.version ? h('strong', {}, b.version) : null, b.version ? ' ' : null, pastilleVersion(b.etat, b.texte));
  function tableauModules(t) {
    // Ordinateur : un tableau (une ligne par module) ; téléphone : une carte par module (le CSS montre l'un ou l'autre, jamais de défilement horizontal).
    const tableau = h('table', { class: 'console-modules-tableau' },
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Module'), h('th', { scope: 'col' }, 'Version'), ...t.colonnes.map((c) => h('th', { scope: 'col' }, c.libelle)))),
      h('tbody', {}, ...t.lignes.map((l) => h('tr', { dataset: { module: l.id } },
        h('th', { scope: 'row' }, l.nom), h('td', {}, l.version), ...l.batiments.map((b) => h('td', { dataset: { batiment: b.cle, etat: b.etat } }, cellule(b)))))));
    const cartes = h('div', { class: 'console-modules-cartes' }, ...t.lignes.map((l) => h('div', { class: 'console-module-carte', dataset: { module: l.id } },
      h('h3', {}, l.nom),
      h('p', {}, 'Version : ', h('strong', {}, l.version)),
      ...l.batiments.map((b, i) => h('p', { dataset: { batiment: b.cle, etat: b.etat } }, `${t.colonnes[i].libelle} : `, cellule(b))))));
    return [tableau, cartes, t.vide ? h('p', { class: 'aide', dataset: { vide: '1' } }, L.TEXTE_MODULES_VIDE) : null];
  }
  function charger() {
    remplir(corps, h('div', { class: 'chargement', role: 'status' }, h('span', { class: 'rond-chargement' }), h('span', { class: 'sr-only' }, 'Chargement des versions')));
    elementModules.hidden = false;
    remplir(corpsModules, h('div', { class: 'chargement', role: 'status' }, h('span', { class: 'rond-chargement' }), h('span', { class: 'sr-only' }, 'Chargement des versions des modules')));
    D.lireVersions().then((r) => {
      if (annule) return;
      const lignes = L.lignesVersions(r);
      remplir(corps, ...(lignes.length ? lignes.map(ligne) : [h('p', { class: 'aide', dataset: { vide: '1' } }, L.TEXTE_VERSION_VIDE)]));
      const t = L.tableauVersionsModules(r);
      remplir(corpsModules, ...(t.lignes.length ? tableauModules(t) : [h('p', { class: 'aide', dataset: { vide: '1' } }, L.TEXTE_MODULES_VIDE)]).filter(Boolean));
    }).catch((e) => {
      if (annule) return;
      elementModules.hidden = true;
      remplir(corpsModules);
      remplir(corps, h('div', { class: 'etat-vide', role: 'alert', dataset: { erreur: 'versions' } }, h('p', {}, e.message),
        h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer-versions' }, onclick: charger }, 'Réessayer')));
    });
  }
  charger();
  return { element, elementModules, arret: () => { annule = true; } };
}

function erreur(reessayer) {
  return h('div', { class: 'etat-vide', role: 'alert' }, h('p', {}, 'Les données de la Console ne se chargent pas.'),
    h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer' }, onclick: reessayer }, 'Réessayer'));
}

const COLONNES_CONFORMITE = Object.freeze(['Espace', 'Module', 'Version', 'Portes en double', TITRES_ELEMENTS.n8n, TITRES_ELEMENTS.base, TITRES_ELEMENTS.alerte, 'Dernière vérification', 'Défauts']);

/**
 * Conformité (28/11/2026) : le dernier passage du robot mensuel, lecture seule (`consoleConformite`, Jérôme seul). Une ligne par espace et par module ;
 * « Détail » déplie la liste des défauts d'une ligne, « Fermer » la replie. Trois états : chargement, vide (« Aucun passage du robot pour l'instant. »), erreur (+ « Réessayer »).
 * Sur téléphone, chaque ligne devient une carte (CSS : .console-conformite).
 */
export function rendreConformite(conteneur) {
  const zone = h('div', { class: 'console-conformite-zone', 'aria-live': 'polite' });
  conteneur.append(onglets('console/conformite'), h('div', { class: 'page' }, h('header', { class: 'page-tete' }, h('h1', {}, 'Conformité')),
    h('p', { class: 'aide' }, 'Ce que le robot de contrôle a vérifié dans chaque espace : n8n écrit-il dans la base, la base refuse-t-elle l\'écriture, l\'alerte des refus est-elle en place.'), zone));
  let annule = false;

  const pastilleConformite = (s) => h('span', { class: 'pastille-statut', title: s.infobulle ?? undefined, dataset: { couleur: s.couleur, statut: s.statut ?? '' }, style: { '--couleur': L.VARIABLES_COULEURS[s.couleur] } }, s.libelle);
  const cellule = (titre, enfant) => h('td', { dataset: { titre } }, typeof enfant === 'string' ? h('span', {}, enfant) : enfant);

  function tableau(lignes) {
    const corps = h('tbody');
    for (const l of lignes) {
      const detail = h('tr', { class: 'console-conformite-detail', hidden: true, dataset: { detail: l.id } });
      const bouton = l.nbDefauts ? h('button', { type: 'button', class: 'bouton bouton-secondaire', 'aria-expanded': 'false', dataset: { action: 'detail-conformite', ligne: l.id } }, 'Détail') : null;
      const fermer = () => { detail.hidden = true; bouton?.setAttribute('aria-expanded', 'false'); bouton?.focus(); };
      bouton?.addEventListener('click', () => {
        if (!detail.hidden) { fermer(); return; }
        remplir(detail, h('td', { colspan: String(COLONNES_CONFORMITE.length) },
          h('h3', {}, `Défauts : ${l.espace}${l.module === '—' ? '' : `, ${l.module}`}`),
          h('ul', { class: 'console-conformite-defauts' }, ...l.defauts.map((d) => h('li', {}, h('strong', {}, `${d.categorie} : ${d.element}`), ` — ${d.detail}`))),
          h('div', { class: 'ligne-boutons' }, h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'fermer-conformite' }, onclick: fermer }, 'Fermer'))));
        detail.hidden = false;
        bouton.setAttribute('aria-expanded', 'true');
      });
      corps.append(h('tr', { class: 'console-conformite-ligne', dataset: { ligne: l.id, cle: l.cle ?? '' } },
        cellule('Espace', h('strong', {}, l.espace)),
        cellule('Module', l.module),
        cellule('Version', l.version),
        cellule('Portes en double', l.portes),
        cellule(TITRES_ELEMENTS.n8n, pastilleConformite(l.elements.n8n)),
        cellule(TITRES_ELEMENTS.base, pastilleConformite(l.elements.base)),
        cellule(TITRES_ELEMENTS.alerte, pastilleConformite(l.elements.alerte)),
        cellule('Dernière vérification', l.verification),
        cellule('Défauts', h('span', {}, h('span', { class: 'console-conformite-nombre' }, String(l.nbDefauts)), bouton ? ' ' : null, bouton))), detail);
    }
    return h('table', { class: 'console-conformite' }, h('thead', {}, h('tr', {}, ...COLONNES_CONFORMITE.map((c) => h('th', { scope: 'col' }, c)))), corps);
  }

  function charger() {
    remplir(zone, h('div', { class: 'chargement', role: 'status' }, h('span', { class: 'rond-chargement' }), h('span', { class: 'sr-only' }, 'Chargement du tableau de conformité')));
    D.lireConformite().then((r) => {
      if (annule) return;
      const lignes = L.lignesConformite(r);
      const passage = L.textePassage(r?.passage);
      if (!lignes.length && !passage) { remplir(zone, h('p', { class: 'aide', dataset: { vide: '1' } }, L.TEXTE_CONFORMITE_VIDE)); return; }
      remplir(zone,
        passage ? h('p', { dataset: { passage: '1' } }, passage) : null,
        lignes.length ? h('div', { class: 'console-conformite-cadre' }, tableau(lignes)) : h('p', { class: 'aide', dataset: { vide: '1' } }, L.TEXTE_CONFORMITE_VIDE),
        ...(Array.isArray(r?.motifs) ? r.motifs : []).filter((m) => typeof m === 'string').slice(0, 10).map((m) => h('p', { class: 'aide', dataset: { motif: '1' } }, `Motif : ${m}.`)));
    }).catch((e) => {
      if (annule) return;
      remplir(zone, h('div', { class: 'etat-vide', role: 'alert', dataset: { erreur: 'conformite' } }, h('p', {}, e.message),
        h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer-conformite' }, onclick: charger }, 'Réessayer')));
    });
  }
  charger();
  return () => { annule = true; };
}

/** Filet de sécurité : une carte par vérification, avec un bouton « Vérifié aujourd'hui ». */
export function rendreFilet(conteneur) {
  const liste = h('div', { class: 'console-filet' });
  conteneur.append(onglets('console/filet'), h('div', { class: 'page' }, h('header', { class: 'page-tete' }, h('h1', {}, 'Filet de sécurité')),
    h('p', { class: 'aide' }, 'Les vérifications qui protègent les espaces de tes clients. Tu les fais à la main, puis tu les dates ici.'), liste));

  async function marquer(id, bouton) {
    bouton.disabled = true;
    try { await D.verifierLigne(id); toast('Vérification enregistrée'); } catch (e) { toast(e.message, { type: 'erreur' }); bouton.disabled = false; }
  }
  function dessiner() {
    if (!D.etat.pret) { remplir(liste, h('div', { class: 'chargement', role: 'status' }, h('span', { class: 'rond-chargement' }), h('span', { class: 'sr-only' }, 'Chargement'))); return; }
    if (D.etat.erreur) { remplir(liste, erreur(() => D.reessayer())); return; }
    const lignes = L.lignesAvecEtat(D.etat.filet);
    remplir(liste, ...(D.etat.filet.length === 0 ? [h('p', { class: 'aide', dataset: { vide: '1' } }, 'Aucune vérification enregistrée.')] : []), ...lignes.map((l) => h('section', { class: 'carte-section', dataset: { ligne: l.id, etat: l.etat } },
      h('h2', {}, l.titre), h('p', { class: 'aide' }, l.aide),
      h('p', {}, pastille(l), ' ', L.texteEtat(l)),
      l.note ? h('p', { class: 'aide' }, l.note) : null,
      h('div', { class: 'ligne-boutons' }, (() => {
        const b = h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'verifier', idLigne: l.id }, onclick: () => marquer(l.id, b) }, icone('check', { taille: 16 }), 'Vérifié aujourd\'hui');
        return b;
      })()))));
  }
  const arret = D.surChangement(dessiner);
  dessiner();
  return () => arret();
}
