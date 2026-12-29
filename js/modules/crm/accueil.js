// Accueil : objectifs du mois, Favoris (documents), À faire (En retard, Aujourd'hui, Sans action prévue), À relancer (ce qui dort, brouillon à copier), statistiques, rappel d'export.
import { h, icone, vider, remplir, dialogue, toast } from '../../os/ui.js';
import { rendreObjectifs, surObjectifs, moisCourantParis } from '../../os/objectifs.js';
import { animerCompteur, charlesContent } from '../../os/celebrations.js';
import * as D from './donnees.js';
import { naviguer } from '../../os/router.js';
import * as L from './logique.js';
import { etatVide, lienAffaire, lienPersonne, pastilleEtape, boutonEtoile, lien, cheminAffaire } from './composants.js';
import { devisDesModules, surChangementPastilles } from './pastilles-externes.js';
import { ligneActivite, faireActivite, dialogueActivite, titreEnSaisie, SAISIE_TITRE_FINIE } from './activites.js';
import { estChezClient } from '../../os/contexte.js';
import { maisonNeutre } from '../../os/identite-maison.js';
import * as PD from '../projets/donnees.js';
import * as P from '../projets/logique.js';
import { ligneTachePointsCles } from '../projets/taches.js';
import { cheminProjet } from '../projets/composants.js';

let moisAffiche = null;
let moisChoisi = null; // un mois PASSÉ choisi avec les flèches ; null = le mois en cours, suivi même quand il change (appli restée ouverte)
let nomDuCompte = '';
let relanceVoirTout = false;
const relancesEnCours = new Set(); // lignes dont « J'ai relancé » est en train de s'écrire (un double clic n'écrit qu'une fois)

// `objectifs: false` (chez un client, chantier 7) : la section « Objectifs du mois » n'est pas montée (les objectifs sortent de la coquille au chantier 8).
export function rendreAccueil(conteneur, { compte, objectifs = true }) {
  let moisActuel = moisCourantParis();
  moisAffiche = moisChoisi && moisChoisi < moisActuel ? moisChoisi : moisActuel;
  retires = new Map();
  nomDuCompte = compte.nom;
  relanceVoirTout = false;

  const jour = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
  const rappel = h('div', { class: 'zone-rappel' });
  const zoneObjectifs = h('div', { class: 'zone-objectifs' });
  const libelleMois = h('span', { class: 'mois-libelle' });
  const precedent = h('button', { type: 'button', class: 'bouton-icone', 'aria-label': 'Mois précédent', onclick: () => changerMois(-1) }, icone('chevron-left'));
  const suivant = h('button', { type: 'button', class: 'bouton-icone', 'aria-label': 'Mois suivant', onclick: () => changerMois(1) }, icone('chevron-right'));
  const zoneFavoris = h('div', { class: 'zone-favoris' });
  const zonePoints = h('div', { class: 'zone-a-faire' });
  zonePoints.addEventListener(SAISIE_TITRE_FINIE, () => { if (D.estPret()) rendrePointsCles(zonePoints); });
  const zoneRelancer = h('div', { class: 'zone-a-relancer' });
  const sectionRelancer = h('section', { class: 'carte-section section-a-relancer', 'aria-labelledby': 'titre-a-relancer', hidden: true },
    h('div', { class: 'section-tete' }, h('h2', { id: 'titre-a-relancer' }, icone('mail', { taille: 18 }), 'À relancer')),
    zoneRelancer);
  const zoneStats = h('div', { class: 'zone-stats' });

  const page = h('div', { class: 'page page-accueil' },
    h('header', { class: 'page-tete' },
      // Pas de bouton « Personne » ici : le bouton rond « + » de la barre du haut crée une personne (I18).
      h('div', {}, h('p', { class: 'etiquette' }, jour), h('h1', {}, `Bonjour ${compte.nom}`))),
    rappel,
    objectifs ? h('section', { class: 'carte-section section-objectifs', 'aria-labelledby': 'titre-objectifs' },
      h('div', { class: 'section-tete' },
        h('h2', { id: 'titre-objectifs' }, icone('target', { taille: 18 }), 'Indicateurs'),
        h('div', { class: 'selecteur-mois' }, precedent, libelleMois, suivant)),
      zoneObjectifs) : null,
    h('section', { class: 'carte-section section-favoris', 'aria-labelledby': 'titre-favoris' },
      h('div', { class: 'section-tete' }, h('h2', { id: 'titre-favoris' }, icone('star', { taille: 18 }), 'Favoris')),
      zoneFavoris),
    h('section', { class: 'carte-section section-a-faire', 'aria-labelledby': 'titre-points-cles' },
      h('div', { class: 'section-tete' }, h('h2', { id: 'titre-points-cles' }, icone('check-check', { taille: 18 }), 'À faire')),
      zonePoints),
    sectionRelancer,
    h('section', { class: 'carte-section section-stats', 'aria-labelledby': 'titre-stats' },
      h('div', { class: 'section-tete' }, h('h2', { id: 'titre-stats' }, icone('chart-column', { taille: 18 }), 'Statistiques')),
      zoneStats));
  conteneur.append(page);

  let majObjectifs = null;
  function monterObjectifs() {
    libelleMois.textContent = L.libelleMois(moisAffiche);
    suivant.disabled = moisAffiche >= moisActuel;
    if (objectifs) majObjectifs = rendreObjectifs(zoneObjectifs, { mois: moisAffiche, moisDuClic });
  }
  // Minuit passé sur cet écran : « +1 » suit le mois en cours et l'écran avec lui ; un mois passé choisi aux flèches ne bouge pas.
  function moisDuClic() {
    moisActuel = moisCourantParis();
    if (!moisChoisi && moisAffiche !== moisActuel) {
      moisAffiche = moisActuel;
      monterObjectifs();
    }
    return moisAffiche;
  }
  function changerMois(n) {
    moisActuel = moisCourantParis();
    const m = L.decalerMois(moisAffiche, n);
    if (m > moisActuel) return;
    moisAffiche = m;
    moisChoisi = m === moisActuel ? null : m;
    monterObjectifs();
  }

  function rafraichir() {
    if (!D.estPret()) {
      remplir(zonePoints, h('div', { class: 'chargement-bloc' }, h('span', { class: 'rond-chargement' })));
      return;
    }
    majObjectifs ? majObjectifs() : monterObjectifs();
    rendreRappel(rappel);
    rendreFavoris(zoneFavoris);
    rendrePointsCles(zonePoints);
    sectionRelancer.hidden = D.estNoyau(); // sans le module Affaires, rien à relancer ici
    if (!sectionRelancer.hidden) { try { rendreARelancer(zoneRelancer); } catch (e) { console.warn(e); remplir(zoneRelancer, etatVide('Rien à relancer pour l’instant.')); } } // une erreur dans ce bloc ne coupe pas la fin de l'Accueil
    rendreStats(zoneStats);
  }

  monterObjectifs();
  rafraichir();
  const arrets = [D.surChangement(rafraichir), PD.surChangement(rafraichir), surChangementPastilles(rafraichir), surObjectifs(() => majObjectifs?.())];
  return () => arrets.forEach((f) => f());
}

function rendreRappel(zone) {
  vider(zone);
  if (estChezClient()) return; // rappel de sauvegarde mensuelle : propre à Jérôme
  if (!L.rappelExportVisible(D.etat.reglages.dernierExport)) return;
  zone.append(h('div', { class: 'rappel-export', role: 'status' },
    icone('download', { taille: 18 }),
    h('div', {}, h('strong', {}, 'Pense à ta sauvegarde mensuelle'), h('p', { class: 'aide' }, 'Télécharge toutes tes données dans un fichier, depuis les Réglages.')),
    h('button', { type: 'button', class: 'bouton bouton-principal bouton-petit', dataset: { action: 'ouvrir-sauvegarde' }, onclick: () => naviguer('reglages/crm/reglages-export') }, 'Aller à la sauvegarde')));
}

/** Favoris retirés depuis l'accueil pendant cette visite : ils restent affichés (étoile vide) pour pouvoir être remis d'un clic. Vidé à chaque arrivée sur l'accueil. */
let retires = new Map();

/** Les documents mis en favori (étoile) sur les affaires et les projets : un clic ouvre le document, l'étoile le retire. */
function rendreFavoris(zone) {
  vider(zone);
  const favoris = L.documentsFavoris(D.etat.affaires, PD.etat.projets);
  const cle = (f) => `${f.source.type}/${f.source.id}/${f.index}`;
  const actuels = new Set(favoris.map(cle));
  for (const k of [...retires.keys()]) if (actuels.has(k)) retires.delete(k);
  const lignes = [...favoris.map((f) => ({ f, favori: true })), ...[...retires.values()].map((f) => ({ f, favori: false }))]
    .sort((x, y) => x.f.libelle.localeCompare(y.f.libelle, 'fr', { sensitivity: 'base' }));
  if (!lignes.length) {
    zone.append(etatVide('Aucun favori. Clique sur l’étoile d’un document, dans une affaire ou un projet.'));
    return;
  }
  const basculer = (f) => (f.source.type === 'affaire'
    ? D.majAffaire(f.source.id, L.basculerFavoriDocument(D.affaire(f.source.id), f.index))
    : PD.majProjet(f.source.id, L.basculerFavoriDocument(PD.projet(f.source.id), f.index)));
  zone.append(h('ul', { class: 'liste-simple liste-favoris' }, lignes.map(({ f, favori }) => h('li', { class: `ligne-simple${favori ? '' : ' favori-retire'}`, dataset: { favori: f.url } },
    boutonEtoile({
      favori, libelle: f.libelle,
      surBascule: () => { if (favori) retires.set(cle(f), f); basculer(f); },
    }),
    h('a', { href: f.url, target: '_blank', rel: 'noopener noreferrer' }, f.libelle),
    h('span', { class: 'activite-meta' }, lien(f.source.type === 'affaire' ? cheminAffaire(f.source.id) : cheminProjet(f.source.id), f.source.titre))))));
}

/** Combien d'éléments restent dans En retard et Aujourd'hui : pour féliciter quand tout est fait. */
function resteAFaire() {
  const aujourdhui = D.ctx().aujourdhui;
  const pc = L.pointsCles({ activites: D.etat.activites, affaires: D.etat.affaires }, aujourdhui);
  const tp = P.tachesPointsCles(PD.etat.taches, PD.etat.projets, aujourdhui);
  return pc.enRetard.length + pc.aujourdhui.length + tp.enRetard.length + tp.aujourdhui.length;
}

async function faireTache(tache) {
  const avant = resteAFaire();
  await PD.faireTache(tache.id);
  if (avant > 0 && resteAFaire() === 0) charlesContent();
}

/** Activités du CRM et tâches de projet d'un même groupe, mêlées par date et heure (les activités d'abord à égalité). */
function lignesMelees(activites, taches, aujourdhui) {
  const cle = (x) => `${x.date}T${x.heure || '00:00'}`;
  return [
    ...activites.map((a) => ({ cle: cle(a), rang: 0, ligne: ligneActivite(a, aujourdhui, { tousRattachements: true, surFait: faire }) })),
    ...taches.map((t) => ({ cle: cle(t), rang: 1, ligne: ligneTachePointsCles(t, aujourdhui, { surFait: faireTache }) })),
  ].sort((a, b) => a.cle.localeCompare(b.cle) || a.rang - b.rang).map((x) => x.ligne);
}

async function faire(activite) {
  const avant = resteAFaire();
  await faireActivite(activite);
  if (avant > 0 && resteAFaire() === 0) charlesContent();
}

function groupe(titre, cle, nombre, contenu, classe = '') {
  return h('div', { class: `groupe-a-faire ${classe}`, dataset: { groupe: cle } },
    h('h3', {}, titre, h('span', { class: 'compteur' }, String(nombre))),
    contenu);
}

function rendrePointsCles(zone) {
  if (titreEnSaisie(zone)) return; // redessiné dès que la saisie est finie
  vider(zone);
  const aujourdhui = D.ctx().aujourdhui;
  const pc = L.pointsCles({ activites: D.etat.activites, affaires: D.etat.affaires }, aujourdhui);
  const tp = P.tachesPointsCles(PD.etat.taches, PD.etat.projets, aujourdhui);
  if (!D.etat.affaires.length && !D.etat.personnes.length && !D.etat.activites.length && !PD.etat.projets.length) {
    zone.append(etatVide('Ajoute ta première personne avec le bouton rond « + » en haut de l’écran, il suffit de son nom.'));
    return;
  }
  const nombreRetard = pc.enRetard.length + tp.enRetard.length;
  const duJour = pc.aujourdhui.length + tp.aujourdhui.length;
  if (!nombreRetard && !duJour) zone.append(etatVide(D.etat.reglages.imageCelebration && !maisonNeutre() ? 'Aucune relance aujourd’hui, Charles veille' : 'Aucune relance aujourd’hui.'));
  if (nombreRetard) {
    zone.append(groupe('En retard', 'retard', nombreRetard, h('ul', { class: 'liste-activites' }, lignesMelees(pc.enRetard, tp.enRetard, aujourdhui)), 'groupe-retard'));
  }
  if (duJour) {
    zone.append(groupe('Aujourd’hui', 'aujourdhui', duJour, h('ul', { class: 'liste-activites' },
      lignesMelees(pc.aujourdhui, tp.aujourdhui, aujourdhui))));
  }
  zone.append(groupe('Sans action prévue', 'sans-action', pc.sansAction.length,
    pc.sansAction.length ? h('ul', { class: 'liste-activites' }, pc.sansAction.map((a) => h('li', { class: 'activite', dataset: { affaire: a.id } },
      h('div', { class: 'activite-texte' }, lienAffaire(a), h('span', { class: 'activite-meta' }, pastilleEtape(a.etape))),
      h('button', { type: 'button', class: 'bouton bouton-discret bouton-petit', 'data-action': 'planifier', onclick: () => dialogueActivite({ liens: L.liensAffaire(a), titre: 'Planifier une activité' }) }, icone('calendar', { taille: 16 }), 'Planifier')))) : null,
    'groupe-sans-action'));
}

const MESSAGE_RELANCE_ECHEC = 'La relance n’a pas pu être enregistrée. Vérifie ta connexion, puis réessaie : la ligne reste dans la liste.';

/** Où mène le nom d'une ligne : la fiche de l'affaire, de la personne, ou le devis. */
function lienLigneRelance(l) {
  if (l.type === 'affaire') return lienAffaire({ id: l.id, titre: l.titre });
  if (l.type === 'personne') return lienPersonne({ id: l.id, nom: l.titre });
  return /^devis\/(voir|editeur)\/[\w-]+$/.test(l.lien ?? '') ? lien(`#/${l.lien}`, l.titre) : h('span', {}, l.titre); // la route vient du module Devis
}

/** Copie le texte : le bouton « Copier » du brouillon. */
async function copierTexte(texte) {
  try { await navigator.clipboard.writeText(texte); toast('Texte copié'); } catch (e) { console.warn(e); toast('Copie impossible : sélectionne le texte et copie-le à la main.', { type: 'erreur' }); }
}

/** Fenêtre « Brouillon » : un texte modèle prérempli (à relire, modifiable), jamais envoyé par l'application. */
function ouvrirBrouillonRelance(l) {
  const p = l.personneId ? D.personne(l.personneId) : null;
  const prenom = p?.prenom || L.decouperNom(p?.nom || '').prenom;
  const zone = h('textarea', { class: 'champ', rows: 10, 'aria-label': 'Texte de la relance', dataset: { role: 'brouillon-relance' }, value: L.brouillonRelance(l, { prenom, signature: nomDuCompte }) });
  dialogue({
    titre: `Brouillon : ${l.titre}`,
    classe: 'dialogue-relance',
    contenu: h('div', { class: 'brouillon-relance' }, h('p', { class: 'aide' }, 'Relis et change ce qui te plaît, puis copie le texte pour l’envoyer toi-même.'), zone),
    boutons: [
      { libelle: 'Fermer', valeur: false },
      { libelle: 'Copier', valeur: true, style: 'principal', avantFermeture: async () => { await copierTexte(zone.value); return false; } },
    ],
  });
}

/** « J'ai relancé » : une activité email déjà faite ; la ligne sort d'elle-même. En cas d'échec, un message et la ligne reste. */
async function aiRelance(l, bouton) {
  if (relancesEnCours.has(l.cle)) return;
  relancesEnCours.add(l.cle);
  bouton.disabled = true;
  try { await D.enregistrerRelance(l); } catch (e) { console.warn(e); toast(MESSAGE_RELANCE_ECHEC, { type: 'erreur', duree: 6000 }); } finally { relancesEnCours.delete(l.cle); bouton.disabled = false; }
}

function ligneRelance(l) {
  return h('li', { class: 'ligne-relance', dataset: { relance: l.cle, motif: l.motif } },
    h('div', { class: 'relance-texte' },
      h('strong', {}, lienLigneRelance(l)),
      h('span', { class: 'relance-meta' }, l.libelle, h('span', { class: 'relance-anciennete' }, texteAnciennete(l.jours)), l.type !== 'personne' && l.nomPersonne ? h('span', {}, l.nomPersonne) : null)),
    h('div', { class: 'relance-actions' },
      ...L.liensUtilesRelance(l, l.personneId ? D.personne(l.personneId) : null, D.etat.activites).map((u) => h('a', {
        class: 'bouton bouton-discret bouton-petit', href: u.href, dataset: { action: `lien-${u.id}` }, ...(u.externe ? { target: '_blank', rel: 'noopener noreferrer' } : {}),
      }, u.libelle)),
      h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'brouillon-relance' }, onclick: () => ouvrirBrouillonRelance(l) }, 'Brouillon'),
      h('button', { type: 'button', class: 'bouton bouton-discret bouton-petit', dataset: { action: 'ai-relance' }, onclick: (e) => aiRelance(l, e.currentTarget) }, 'J’ai relancé')));
}

const texteAnciennete = L.texteAnciennete;

/** Bloc « À relancer » : ce qui dort (devis sans réponse, affaires sans nouvelle, personnes sans activité), le plus ancien d'abord. */
function rendreARelancer(zone) {
  vider(zone);
  const lignes = L.aRelancer({ personnes: D.etat.personnes, affaires: D.etat.affaires, activites: D.etat.activites, devis: devisDesModules() }, D.ctx().aujourdhui);
  if (!lignes.length) {
    zone.append(etatVide('Rien à relancer pour l’instant.'));
    return;
  }
  const visibles = relanceVoirTout ? lignes : lignes.slice(0, L.LIGNES_A_RELANCER);
  zone.append(h('ul', { class: 'liste-relances' }, visibles.map(ligneRelance)));
  if (lignes.length > visibles.length) {
    zone.append(h('button', { type: 'button', class: 'bouton bouton-discret bouton-petit', dataset: { action: 'voir-tout-relances' }, onclick: () => { relanceVoirTout = true; rendreARelancer(zone); } }, `Voir tout (${lignes.length})`));
  }
}

let derniersNombres = new Map();

/** Statistiques : le DOM est construit une fois, puis seules les valeurs changent (barres animées). */
function rendreStats(zone) {
  const parEtape = L.compterParEtape(D.etat.affaires, D.etat.config);
  const avecCa = D.etat.config.options.suiviPaiements; // le graphique du chiffre d'affaires ENCAISSÉ n'existe qu'avec le suivi des paiements
  const max = Math.max(1, ...parEtape.map((e) => e.nombre));
  const debut = D.etat.reglages.debutActivite;
  const fenetre = L.fenetreCa(debut, moisCourantParis(), 6);
  const ca = avecCa ? L.caParMois(D.etat.affaires, fenetre, PD.etat.projets) : [];
  const maxCa = Math.max(1, ...ca.map((m) => m.montant));
  const titreCa = fenetre.length === 6 && fenetre[0] > debut ? "Chiffre d'affaires encaissé, 6 derniers mois" : `Chiffre d'affaires encaissé, depuis ${L.libelleMois(fenetre[0])}`;
  const signature = `${avecCa ? titreCa : ''}|${avecCa ? fenetre.join('|') : ''}|${parEtape.map((e) => e.id).join(',')}`;
  if (zone.dataset.signature !== signature) {
    zone.dataset.signature = signature;
    remplir(zone,
      h('div', { class: 'stats-etapes' },
        h('h3', {}, 'Affaires par étape'),
        h('ul', { class: 'barres-horizontales' }, parEtape.map((e) => h('li', { dataset: { etape: e.id } },
          h('span', { class: 'barre-libelle' }, e.libelle),
          h('span', { class: 'barre' }, h('span', { class: 'barre-remplie', style: { width: '0%', background: e.couleur } })),
          h('span', { class: 'barre-nombre' }, '0'))))),
      avecCa ? h('div', { class: 'stats-ca' },
        h('h3', { 'data-role': 'titre-ca' }, titreCa),
        h('div', { class: 'barres-verticales', role: 'img' }, ca.map((m) => h('div', { class: 'colonne-ca', dataset: { mois: m.mois } },
          h('span', { class: 'colonne-valeur' }, ''),
          h('span', { class: 'colonne-piste' }, h('span', { class: 'colonne-remplie', style: { height: '0%' } })),
          h('span', { class: 'colonne-libelle' }, m.libelle))))) : null);
  }
  for (const e of parEtape) {
    const li = zone.querySelector(`li[data-etape="${e.id}"]`);
    animerCompteur(li.querySelector('.barre-nombre'), derniersNombres.get(e.id) || 0, e.nombre);
    derniersNombres.set(e.id, e.nombre);
    const remplie = li.querySelector('.barre-remplie');
    requestAnimationFrame(() => requestAnimationFrame(() => { remplie.style.width = `${(e.nombre / max) * 100}%`; }));
  }
  if (!avecCa) return;
  zone.querySelector('.barres-verticales').setAttribute('aria-label', ca.map((m) => `${L.libelleMois(m.mois)} : ${L.formatEuros(m.montant)}`).join(', '));
  for (const m of ca) {
    const col = zone.querySelector(`.colonne-ca[data-mois="${m.mois}"]`);
    col.querySelector('.colonne-valeur').textContent = m.montant ? L.formatEuros(m.montant) : '';
    const remplie = col.querySelector('.colonne-remplie');
    requestAnimationFrame(() => requestAnimationFrame(() => { remplie.style.height = `${Math.max(m.montant ? 4 : 0, (m.montant / maxCa) * 100)}%`; }));
  }
}
