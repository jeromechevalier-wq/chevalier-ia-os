// Écran « Trésorerie » : le tableau par mois, en LECTURE SEULE (PR 3). Tout est calculé par le serveur (functions/src/base/tresorerie-onglets.js) : l'écran ne fait aucune somme, aucun
// report, aucune étiquette de retard ; il choisit des classes à partir de `etat`, `etiquette` et `report`, et filtre par appartenance (`boutons` de chaque ligne), jamais par une règle à lui.
// On ne tape jamais dans le tableau : les écritures se font dans les fenêtres « Modifier une facture » et « + Facture » (fenetres.js, PR 4), qui appellent les portes du serveur ; le tableau
// est ensuite relu en entier. « Excel » (export-excel.js) et « Imprimer » (feuille de style d'impression de css/tresorerie.css) ne changent aucune donnée. L'onglet « PRÉVISION » (PR 6) est un onglet comme les mois : il montre
// la zone de ecran-prevision.js à la place du tableau.
import { h, icone, iconeInfo, remplir, vider, valeurManquante } from '../../os/ui.js';
import { lien } from '../../os/router.js';
import { verifierAcces } from '../../os/acces-base.js';
import { listeACases } from '../../os/liste-a-cases.js';
import { feuilleExcel, placerSousTitre } from '../../os/feuille-excel.js';
import { lireEtat, poserEtat } from './etat.js';
import { dessinerAcces, zoneChargement, zoneErreur } from './acces.js';
import {
  BOUTONS, BULLES, MOT_ETAT, MOYENS, TEXTES, TITRES_VUES, TITRE_DELEGATION, bulleManquante, cleNom, dateCourte, etiquetteEcheance, eurosTotal, libelleMoyen, libelleOnglet,
  mentionEtat, messageErreur, montantCase, texteBandeau, texteVide,
} from './logique.js';
import { ouvrirDoublons, ouvrirFenetreAjouter, ouvrirFenetreModifier, ouvrirRetirees } from './fenetres.js';
import { TEXTES_DOUBLONS, etatBandeauDoublons } from './logique-doublons.js';
import { creerPrevision } from './ecran-prevision.js';
import { boutonExcel, imprimer, surveillerImpression } from './export-excel.js';
import { TEXTES_EXCEL, titreImpression, texteCopie } from './logique-excel.js';
import { TEXTES_PREVISION } from './logique-prevision.js';
import { TEXTES_FENETRES } from './logique-fenetres.js';
import { ROUTE_SOCIETES, ROUTE_REPETITIONS } from './logique-societes.js';

const VUE_DU_BOUTON = Object.freeze({ en_retard: 'en_retard', sans_date: 'sans_date' });
const vueDe = (bouton) => VUE_DU_BOUTON[bouton] ?? 'mois';
const moyenDe = (l) => l.moyen ?? 'non_renseigne';
/** Largeur de chaque colonne de la feuille (colgroup) : le nom le plus large, « PAR » le plus étroit. */
const LARGEURS = Object.freeze({ nom: '20%', numero: '13%', date: '9%', montant: '14%', echeance: '15%', etat: '14%', regleLe: '9%', par: '6%' });
/** Largeur minimale lisible de chaque colonne, en pixels (feuille façon Excel, étape B) : au-dessous, le cadre défile en travers, la colonne des noms reste figée à gauche. */
const MINIMUMS = Object.freeze({ nom: 240, numero: 150, date: 100, montant: 140, echeance: 180, etat: 180, regleLe: 110, par: 100 });

const signeUrgent = () => h('span', { class: 'tresorerie-urgent', dataset: { role: 'urgent' } }, icone('triangle-alert', { taille: 14 }), h('span', { class: 'sr-only' }, TEXTES.urgent));

/**
 * Monte l'écran dans `conteneur`. `donnees` (donnees.js), `verifier` (l'accès à la base). Rend la fonction d'arrêt (la réponse tardive d'un écran quitté est ignorée).
 */
export function rendreTableau(conteneur, { donnees, verifier = verifierAcces }) {
  const page = h('div', { class: 'page page-tresorerie', dataset: { module: 'tresorerie', ecran: 'tableau' } });
  vider(conteneur);
  conteneur.append(page);
  let vivant = true;
  let numero = 0;
  let reponse = null;
  let fenetreMoyen = null;
  let cleDefilement = null;   // l'onglet (vue et mois) dont le cadre garde son défilement d'un dessin à l'autre
  let doublons = { etat: 'rien' };   // T2 : le bandeau des doublons possibles (lu APRÈS le tableau, jamais bloquant)
  let numeroDoublons = 0;
  const prevision = creerPrevision({ donnees, ouvrirModifier: ({ echeanceId }) => ouvrirModifier({ echeanceId }) });
  const surPrevision = () => lireEtat().onglet === 'prevision';

  // Barre du titre (dessin 1) : le titre, la copie de secours, puis à droite les boutons : « Excel » (PR 7, le fichier fabriqué par le serveur) et « Imprimer » (la feuille de style d'impression).
  const entete = h('header', { class: 'page-tete tresorerie-tete' },
    h('h1', { class: 'tresorerie-titre' }, TEXTES.titre),
    h('p', { class: 'tresorerie-copie', dataset: { role: 'copie' } }, `Copie de secours : ${TEXTES_EXCEL.copieLecture}`),
    h('div', { class: 'tresorerie-outils', dataset: { role: 'outils' } },
      h('a', { class: 'bouton bouton-petit bouton-secondaire', href: lien(ROUTE_SOCIETES), dataset: { role: 'lien-societes' } }, icone('building-2', { taille: 16 }), 'Sociétés'),
      h('a', { class: 'bouton bouton-petit bouton-secondaire', href: lien(ROUTE_REPETITIONS), dataset: { role: 'lien-repetitions' } }, icone('refresh-cw', { taille: 16 }), 'Dépenses qui reviennent'),
      boutonExcel(),
      h('button', { type: 'button', class: 'bouton bouton-petit bouton-secondaire', dataset: { role: 'imprimer' }, onclick: () => { imprimer().catch((e) => console.warn('Impression impossible', e?.message)); } }, icone('printer', { taille: 16 }), TEXTES_EXCEL.imprimer),
      h('button', { type: 'button', class: 'bouton bouton-petit bouton-secondaire', dataset: { role: 'modifier-facture' }, onclick: () => ouvrirModifier({}) }, icone('pencil', { taille: 16 }), TEXTES_FENETRES.titreModifier),
      h('button', { type: 'button', class: 'bouton bouton-petit bouton-principal', dataset: { role: 'ajouter-facture' }, onclick: () => ouvrirAjouter() }, '+ Facture')));
  const corps = h('div', { class: 'tresorerie-corps', dataset: { role: 'corps' } });
  page.append(entete, corps);

  // ————— Ce qui s'affiche —————
  function lignesVisibles() {
    const { bouton, moyens } = lireEtat();
    let lignes = reponse.lignes;
    if (reponse.vue === 'mois' && bouton !== 'tout') lignes = lignes.filter((l) => l.boutons.includes(bouton)); // appartenance rendue par le serveur
    if (moyens.length) lignes = lignes.filter((l) => moyens.includes(moyenDe(l)));
    return lignes;
  }

  function dessinerBandeau() {
    const { nb, total } = reponse.bandeau;
    if (!nb) return null;
    return h('div', { class: 'tresorerie-bandeau', role: 'alert', dataset: { role: 'bandeau' } }, icone('triangle-alert', { taille: 18 }), h('span', {}, texteBandeau(nb, total)));
  }

  // T2 : bandeau neutre (pas une alerte) au-dessus de celui des retards ; rien si aucune paire ou si la migration 101 n'est pas installée ; « – ⓘ » si la recherche a échoué.
  function dessinerBandeauDoublons() {
    if (doublons.etat === 'erreur') {
      return h('div', { class: 'tresorerie-bandeau tresorerie-bandeau--doublons', role: 'status', dataset: { role: 'bandeau-doublons', etat: 'erreur' } },
        icone('copy', { taille: 18 }), h('span', {}, `${TEXTES_DOUBLONS.libelleErreur} : `, valeurManquante(TEXTES_DOUBLONS.bulleErreur, TEXTES_DOUBLONS.libelleErreur)));
    }
    if (doublons.etat !== 'paires') return null;
    return h('div', { class: 'tresorerie-bandeau tresorerie-bandeau--doublons', role: 'status', dataset: { role: 'bandeau-doublons', etat: 'paires' } },
      icone('copy', { taille: 18 }), h('span', {}, doublons.texte),
      h('button', { type: 'button', class: 'bouton bouton-petit bouton-secondaire', dataset: { role: 'voir-doublons' }, onclick: () => ouvrirDoublons({ donnees, surFait: rechargerApresEcriture }) }, TEXTES_DOUBLONS.voir));
  }
  // Lue à l'ouverture de l'écran et après chaque écriture seulement (jamais à chaque changement de mois ou de vue : les paires ne dépendent pas du mois affiché).
  async function lireDoublons() {
    if (!vivant || !reponse || typeof donnees.lireDoublons !== 'function') return;
    const n = ++numeroDoublons;
    const tableau = numero;
    let suivant;
    try { suivant = etatBandeauDoublons({ reponse: await donnees.lireDoublons() }); } catch (e) { suivant = etatBandeauDoublons({ erreur: e }); }
    // Réponse ignorée : écran quitté, lecture des doublons plus récente, tableau relu entre-temps ou tableau absent (erreur, écran d'accès).
    if (!vivant || n !== numeroDoublons || tableau !== numero || !reponse) return;
    doublons = suivant;
    dessiner();
  }

  function dessinerFiltres() {
    const { bouton } = lireEtat();
    return h('div', { class: 'tresorerie-filtres', role: 'group', 'aria-label': 'Filtres', dataset: { role: 'filtres' } }, BOUTONS.map((b) => {
      const donneesBouton = reponse.boutons[b.id] ?? { nb: 0, total: 0 };
      const actif = bouton === b.id;
      const nombre = b.nombre ? ` (${donneesBouton.nb})` : '';
      const dessous = b.mode === 'complet' ? TEXTES.complet : eurosTotal(donneesBouton.total);
      return h('button', {
        type: 'button', class: `tresorerie-filtre${actif ? ' actif' : ''}${b.id === 'en_retard' ? ' tresorerie-filtre-retard' : ''}`, 'aria-pressed': String(actif), dataset: { bouton: b.id },
        onclick: () => choisirBouton(b.id),
      }, h('span', { class: 'tresorerie-filtre-libelle' }, actif ? icone('check', { taille: 14 }) : null, b.id === 'urgent' ? signeUrgent() : null, `${b.libelle}${nombre}`),
      h('span', { class: 'tresorerie-filtre-total' }, dessous));
    }));
  }

  function dessinerPastilleMoyen() {
    const { moyens } = lireEtat();
    if (!moyens.length) return null;
    const mots = moyens.map(libelleMoyen).join(', ');
    return h('div', { class: 'tresorerie-pastilles', dataset: { role: 'pastilles' } },
      h('button', { type: 'button', class: 'tresorerie-pastille-filtre', 'aria-label': `${TEXTES.retirerFiltre} : ${TEXTES.filtreMoyen} ${mots}`, dataset: { role: 'pastille-par' }, onclick: () => { poserEtat({ moyens: [] }); dessiner(); } },
        `${TEXTES.filtreMoyen} : ${mots}`, icone('x', { taille: 12 })));
  }

  // ————— Une ligne —————
  function celluleNom(l, precedente) {
    const meme = precedente && l.nom && cleNom(precedente.nom) === cleNom(l.nom);
    if (!l.nom) return h('td', { class: 'tresorerie-nom', dataset: { libelle: TEXTES.colonnes.nom, role: 'nom' } }, valeurManquante(bulleManquante(l, 'nom'), TEXTES.colonnes.nom), l.urgent ? signeUrgent() : null);
    if (meme) return h('td', { class: 'tresorerie-nom tresorerie-nom-repete', dataset: { libelle: TEXTES.colonnes.nom, role: 'nom' } });
    return h('td', { class: 'tresorerie-nom', dataset: { libelle: TEXTES.colonnes.nom, role: 'nom' } },
      h('button', { type: 'button', class: 'tresorerie-lien tresorerie-nom-texte', title: l.nom, dataset: { role: 'lien-societe' }, onclick: (ev) => { ev.stopPropagation(); ouvrirModifier({ societeCle: l.nom }); } }, l.nom), l.urgent ? signeUrgent() : null);
  }

  function celluleNumero(l, precedente) {
    const nomRepete = precedente && l.nom && cleNom(precedente.nom) === cleNom(l.nom);
    const parts = l.nb_parts > 1 ? h('small', { class: 'tresorerie-parts', dataset: { role: 'parts' } }, `${l.rang} sur ${l.nb_parts}`) : null;
    return h('td', { dataset: { libelle: TEXTES.colonnes.numero, role: 'numero' } },
      nomRepete && l.urgent ? signeUrgent() : null,
      l.numero ? h('button', { type: 'button', class: 'tresorerie-lien', dataset: { role: 'lien-facture' }, onclick: (ev) => { ev.stopPropagation(); ouvrirModifier({ echeanceId: l.echeance_id }); } }, l.numero) : valeurManquante(bulleManquante(l, 'numero'), TEXTES.colonnes.numero), parts);
  }

  function celluleMontant(l) {
    if (l.montant === null) return h('td', { class: 'tresorerie-montant', dataset: { libelle: TEXTES.colonnes.montant, role: 'montant' } }, valeurManquante(bulleManquante(l, 'montant'), TEXTES.colonnes.montant));
    return h('td', { class: 'tresorerie-montant', dataset: { libelle: TEXTES.colonnes.montant, role: 'montant' } }, montantCase(l.montant),
      l.a_confirmer ? h('small', { class: 'tresorerie-a-confirmer', dataset: { role: 'a-confirmer' } }, 'montant à confirmer ', iconeInfo(BULLES.montantAConfirmer, 'Montant à confirmer')) : null);
  }

  function celluleEcheance(l) {
    if (!l.echeance) return h('td', { dataset: { libelle: TEXTES.colonnes.echeance, role: 'echeance' } }, valeurManquante(BULLES.echeance, TEXTES.colonnes.echeance));
    const e = etiquetteEcheance(l.etiquette);
    return h('td', { dataset: { libelle: TEXTES.colonnes.echeance, role: 'echeance' } },
      h('div', { class: 'tresorerie-echeance' }, h('span', {}, dateCourte(l.echeance)), l.date_a_verifier ? iconeInfo(BULLES.dateAVerifier, 'Date lue à vérifier', { roleTexte: 'bulle-date-a-verifier' }) : null,
        e ? h('span', { class: `tresorerie-etiquette tresorerie-etiquette-${e.genre}`, dataset: { role: 'etiquette', genre: e.genre } }, h('span', { 'aria-hidden': 'true' }, e.texte), h('span', { class: 'sr-only' }, e.lu)) : null));
  }

  function celluleEtat(l) {
    const mention = mentionEtat(l);
    return h('td', { dataset: { libelle: TEXTES.colonnes.etat, role: 'etat' } }, h('span', { class: 'tresorerie-mot', dataset: { role: 'mot-etat' } }, MOT_ETAT[l.etat] ?? ''),
      mention ? h('small', { class: 'tresorerie-mention', dataset: { role: 'mention-etat' } }, mention) : null);
  }

  function dessinerLigne(l, precedente) {
    return h('tr', { class: `tresorerie-ligne tresorerie-clic tresorerie-etat-${l.etat}${l.report ? ' tresorerie-report' : ''}`, onclick: () => ouvrirModifier({ echeanceId: l.echeance_id }), dataset: { echeance: l.echeance_id, etat: l.etat, report: String(l.report) } },
      celluleNom(l, precedente), celluleNumero(l, precedente),
      h('td', { dataset: { libelle: TEXTES.colonnes.date, role: 'date' } }, l.date_piece ? dateCourte(l.date_piece) : valeurManquante(bulleManquante(l, 'date'), TEXTES.colonnes.date)),
      celluleMontant(l), celluleEcheance(l), celluleEtat(l),
      h('td', { dataset: { libelle: TEXTES.colonnes.regleLe, role: 'regle-le' } }, l.regle_le ? dateCourte(l.regle_le) : ''),
      h('td', { dataset: { libelle: TEXTES.colonnes.par, role: 'par' } }, l.moyen ? libelleMoyen(l.moyen) : valeurManquante(BULLES.moyen, TEXTES.colonnes.par)));
  }

  function enteteMoyen() {
    const { moyens } = lireEtat();
    const entonnoir = h('button', {
      type: 'button', class: `tresorerie-entonnoir${moyens.length ? ' actif' : ''}`, 'aria-haspopup': 'true', 'aria-expanded': String(fenetreMoyen !== null), 'aria-label': `Filtrer par moyen de paiement${moyens.length ? ' (filtre actif)' : ''}`,
      dataset: { role: 'entonnoir' }, onclick: () => basculerFenetreMoyen(),
    }, TEXTES.colonnes.par, icone('funnel', { taille: 12 }));
    return h('th', { scope: 'col', class: 'tresorerie-th-par', dataset: { colonne: 'par' } }, entonnoir, fenetreMoyen);
  }

  function basculerFenetreMoyen() {
    if (fenetreMoyen) { fenetreMoyen = null; dessiner(); return; }
    const liste = listeACases({
      libelle: 'Moyen de paiement', cle: 'moyen', options: MOYENS.map((m) => ({ valeur: m.valeur, libelle: m.libelle })), choisis: lireEtat().moyens,
      libelleTout: 'Tous', surChange: (valeurs) => { poserEtat({ moyens: valeurs }); dessiner(); },
    });
    fenetreMoyen = h('div', { class: 'tresorerie-fenetre-moyen', dataset: { role: 'fenetre-moyen' }, onkeydown: (e) => { if (e.key === 'Escape') { fenetreMoyen = null; dessiner(); } } }, liste.element);
    dessiner();
    fenetreMoyen.querySelector('.liste-a-cases-bouton')?.click();
    placerFenetreMoyen();   // la liste a grandi en s'ouvrant : elle reste entière dans la fenêtre
  }

  function dessinerTableau(lignes) {
    const { bouton, moyens } = lireEtat();
    const titre = TITRES_VUES[reponse.vue] ?? (bouton === 'delegation' ? TITRE_DELEGATION : null);
    const filtreActif = bouton !== 'tout' || moyens.length > 0;
    const vide = lignes.length ? null : h('div', { class: 'etat-vide carte-section', role: 'status', dataset: { etat: 'vide' } }, h('p', {}, texteVide(filtreActif)));
    const titreVue = titre ? h('h2', { class: 'tresorerie-titre-vue', dataset: { role: 'titre-vue' } }, titre) : null;
    if (vide && !filtreActif) return [titreVue, vide];   // un mois sans aucune facture : pas de tableau
    // Un filtre qui vide la liste garde l'en-tête (et son entonnoir PAR) : on peut toujours retirer le filtre.
    const colonnes = [['nom', TEXTES.colonnes.nom], ['numero', TEXTES.colonnes.numero], ['date', TEXTES.colonnes.date], ['montant', TEXTES.colonnes.montant], ['echeance', TEXTES.colonnes.echeance], ['etat', TEXTES.colonnes.etat], ['regleLe', TEXTES.colonnes.regleLe]]
      .map(([id, libelle]) => ({ id, libelle, largeur: LARGEURS[id], min: MINIMUMS[id] }));
    const rangees = lignes.map((l, i) => dessinerLigne(l, i > 0 ? lignes[i - 1] : null));
    const feuille = feuilleExcel({ colonnes: [...colonnes, { id: 'par', largeur: LARGEURS.par, min: MINIMUMS.par, th: enteteMoyen() }], lignes: rangees, classe: 'tableau tableau-tresorerie', classeCadre: 'zone-tableau tresorerie-zone' });
    return [titreVue,
      feuille.element,
      vide];
  }

  function dessinerPied() {
    const { totaux } = reponse;
    const { bouton } = lireEtat();
    return h('div', { class: 'tresorerie-pied', dataset: { role: 'pied' } },
      h('span', { class: 'tresorerie-pied-titre' }, reponse.vue === 'mois' ? TEXTES.totauxOnglet : 'Totaux de la liste'),
      // À l'impression, quand un filtre cache des lignes : la feuille dit que les totaux sont ceux de TOUT l'onglet (le filtre ne les change pas).
      reponse.vue === 'mois' && (bouton !== 'tout' || lireEtat().moyens.length) ? h('span', { class: 'tresorerie-pied-entier', dataset: { role: 'pied-entier' } }, `${TEXTES_EXCEL.totauxEntier} :`) : null,
      h('span', { class: 'tresorerie-total', dataset: { role: 'total-a-payer' } }, `${TEXTES.totalPayer} : `, h('strong', {}, eurosTotal(totaux.a_payer))),
      h('span', { class: 'tresorerie-total', dataset: { role: 'total-a-recevoir' } }, `${TEXTES.totalRecevoir} : `, h('strong', {}, eurosTotal(totaux.a_recevoir))),
      h('button', { type: 'button', class: `tresorerie-total tresorerie-total-delegation${bouton === 'delegation' ? ' actif' : ''}`, 'aria-pressed': String(bouton === 'delegation'), dataset: { role: 'total-delegation' }, onclick: () => choisirBouton(bouton === 'delegation' ? 'tout' : 'delegation') },   // un second clic décoche
        `${TITRE_DELEGATION} : `, h('strong', {}, eurosTotal(totaux.delegation))));
  }

  function dessinerLienRetirees() {
    return h('p', { class: 'tresorerie-retirees-lien' }, h('button', { type: 'button', class: 'tresorerie-lien', dataset: { role: 'lien-retirees' }, onclick: () => ouvrirRetirees({ donnees, surFait: rechargerApresEcriture }) }, TEXTES_FENETRES.retirees));
  }

  function dessinerOnglets() {
    const { bouton } = lireEtat();
    const dansUneVue = Boolean(VUE_DU_BOUTON[bouton]);
    const bande = h('div', { class: 'tresorerie-onglets', role: 'tablist', 'aria-label': 'Mois', dataset: { role: 'onglets' } },
      reponse.onglets.map((o) => {
        const actif = !dansUneVue && !surPrevision() && o.mois === reponse.mois;
        return h('button', { type: 'button', role: 'tab', class: `tresorerie-onglet${actif ? ' actif' : ''}${o.mois === reponse.mois_courant ? ' courant' : ''}`, 'aria-selected': String(actif), dataset: { mois: o.mois }, onclick: () => choisirMois(o.mois) }, libelleOnglet(o.mois));
      }),
      h('button', { type: 'button', role: 'tab', class: `tresorerie-onglet${surPrevision() ? ' actif' : ''}`, 'aria-selected': String(surPrevision()), dataset: { role: 'onglet-prevision' }, onclick: () => choisirPrevision() }, TEXTES_PREVISION.onglet));
    return bande;
  }

  /** Le titre qui n'existe qu'à l'impression (caché à l'écran) : le mois affiché, ou la vue « tous les mois », ou la Prévision ; et le filtre quand il y en a un. */
  function titrePourImpression() {
    const jour = { aujourdhui: reponse.aujourdhui };
    if (surPrevision()) return h('p', { class: 'tresorerie-titre-impression', dataset: { role: 'titre-impression' } }, titreImpression('Prévision', jour));
    const { bouton, moyens } = lireEtat();
    const quoi = TITRES_VUES[reponse.vue] ?? libelleOnglet(reponse.mois);
    const filtres = [reponse.vue === 'mois' && bouton !== 'tout' ? BOUTONS.find((b) => b.id === bouton)?.libelle : null, moyens.length ? `${TEXTES.colonnes.par} : ${moyens.map(libelleMoyen).join(', ')}` : null];
    return h('p', { class: 'tresorerie-titre-impression', dataset: { role: 'titre-impression' } }, titreImpression(quoi, { ...jour, filtres }));
  }

  // Le titre dit la VRAIE date de la dernière copie de nuit (lue avec le tableau, même transaction que la section « Sauvegarde ») ; « – ⓘ » si elle n'a pas pu être lue ; « jamais faite » seulement si aucune copie n'a été tentée.
  function dessinerCopie() {
    const c = reponse?.copie;
    const p = entete.querySelector('[data-role="copie"]');
    if (!p) return;
    if (c === null || c === undefined) { p.replaceChildren('Copie de secours : ', valeurManquante(TEXTES_EXCEL.copieIllisible, 'Copie de secours')); return; }
    if (c.derniere) { p.replaceChildren(texteCopie(c.derniere.jour)); return; }
    if (c.nb_copies > 0) { p.replaceChildren(TEXTES_EXCEL.copieAucuneReussie, ' ', iconeInfo(TEXTES_EXCEL.copieAucuneReussieInfo, TEXTES_EXCEL.copieAucuneReussie)); return; }
    p.replaceChildren(texteCopie(null), ' ', iconeInfo(TEXTES.copieInfo, TEXTES.copie));
  }
  function dessiner() {
    if (!vivant || !reponse) return;
    dessinerCopie();
    if (surPrevision()) { remplir(corps, titrePourImpression(), prevision.element, dessinerOnglets()); centrerOnglet(); return; }   // l'onglet PRÉVISION remplace le tableau, ses boutons et ses totaux
    const lignes = lignesVisibles();
    // Le cadre est redessiné à chaque geste (filtre, liste « PAR ») : il garde l'endroit où il était défilé tant que le même onglet est affiché (un autre mois ou une autre vue repart du coin).
    const ancien = corps.querySelector('.feuille-excel-cadre');
    const cle = `${reponse.vue}|${reponse.mois}`;
    const defile = ancien && cleDefilement === cle ? { gauche: ancien.scrollLeft, haut: ancien.scrollTop } : null;
    cleDefilement = cle;
    remplir(corps, titrePourImpression(), dessinerBandeauDoublons(), dessinerBandeau(), dessinerFiltres(), dessinerPastilleMoyen(), ...dessinerTableau(lignes), dessinerPied(), dessinerLienRetirees(), dessinerOnglets());
    const cadre = corps.querySelector('.feuille-excel-cadre');
    if (cadre && defile) { cadre.scrollLeft = defile.gauche; cadre.scrollTop = defile.haut; }
    placerFenetreMoyen();
    centrerOnglet();
  }
  /** La liste « PAR » flotte sous son titre (position fixe : jamais coupée par le cadre qui défile) ; replacée à chaque dessin et quand la page ou le cadre défile. */
  function placerFenetreMoyen() {
    if (!fenetreMoyen) return;
    placerSousTitre(fenetreMoyen, fenetreMoyen.closest('th') ?? corps.querySelector('[data-role="entonnoir"]'));
  }
  function centrerOnglet() {
    const actif = corps.querySelector('.tresorerie-onglet.actif');
    const bande = corps.querySelector('.tresorerie-onglets');
    if (actif && bande) bande.scrollLeft = Math.max(0, actif.offsetLeft - (bande.clientWidth - actif.offsetWidth) / 2);   // l'onglet courant est visible à l'ouverture (la bande défile seule, jamais la page)
  }

  // ————— Les fenêtres : une écriture réussie relit le tableau en entier (les totaux, les onglets et les étiquettes sont recalculés par le serveur) —————
  const rechargerApresEcriture = () => { if (!vivant) return; lire().then(() => lireDoublons()); if (surPrevision()) prevision.charger(); };
  const ouvrirModifier = ({ echeanceId = null, societeCle = null }) => ouvrirFenetreModifier({ donnees, echeanceId, societeCle, surFait: rechargerApresEcriture });
  const ouvrirAjouter = () => ouvrirFenetreAjouter({ donnees, surFait: rechargerApresEcriture });

  // ————— Les gestes —————
  function choisirBouton(id) {
    poserEtat({ bouton: id });
    if (vueDe(id) !== reponse.vue) lire(); else dessiner();
  }
  function choisirMois(mois) {
    poserEtat({ mois, bouton: 'tout', onglet: null });   // un onglet de mois revient à « Tout » de ce mois
    lire();
  }
  function choisirPrevision() {
    poserEtat({ onglet: 'prevision' });
    dessiner();
    prevision.charger();
  }

  // ————— La lecture —————
  async function lire(reprise = false) {
    const n = ++numero;
    const { mois, bouton } = lireEtat();
    if (!reponse) remplir(corps, zoneChargement(TEXTES.chargement));
    try {
      const rep = await donnees.lireTableau({ mois, vue: vueDe(bouton) });
      if (!vivant || n !== numero) return;
      reponse = rep;
      poserEtat({ mois: rep.mois });
    } catch (e) {
      if (!vivant || n !== numero) return;
      const m = messageErreur(e);
      if (m.code === 'demande_invalide' && !reprise) { poserEtat({ mois: null, bouton: 'tout' }); return lire(true); }   // un mois mémorisé dont l'onglet a disparu ne boucle pas : on repart du mois courant, une seule fois
      if (m.acces) { reponse = null; dessinerAcces(corps, 'reconnexion', demarrer); return; }   // jeton périmé ou accès refusé sans code à nous : l'écran d'accès, pas un message qui boucle
      reponse = null;
      remplir(corps, zoneErreur(m.texte, m.reessayer ? () => { reponse = null; demarrer(false); } : null, TEXTES.reessayer, m.code));
      return;
    }
    dessiner();
  }

  async function demarrer(forcer = false) {
    const n = ++numero;
    remplir(corps, zoneChargement(TEXTES.chargement));
    let etat = 'illisible';
    try { etat = (await verifier(forcer)).etat; } catch (e) { console.warn('Accès à la base : vérification impossible', e?.code ?? e?.message); }
    if (!vivant || n !== numero) return;
    if (etat !== 'connecte') { dessinerAcces(corps, etat, demarrer); return; }
    await lire();
    lireDoublons();   // T2 : après le tableau, sans le retarder
    if (vivant && reponse && surPrevision()) prevision.charger();   // on revient d'un autre écran avec l'onglet PRÉVISION ouvert : sa lecture part ici
  }

  demarrer(false);
  const arreterImpression = surveillerImpression();   // Ctrl+P / menu du navigateur : même mise en page que le bouton « Imprimer »
  // La liste « PAR » ouverte suit son titre quand la page ou le cadre de la feuille défile (capture : le défilement d'un cadre ne remonte pas jusqu'au document).
  window.addEventListener('scroll', placerFenetreMoyen, true);
  window.addEventListener('resize', placerFenetreMoyen);
  return () => { vivant = false; prevision.arreter(); arreterImpression(); window.removeEventListener('scroll', placerFenetreMoyen, true); window.removeEventListener('resize', placerFenetreMoyen); };
}

/** Adresse de l'écran (pour les liens de retour). */
export const lienTableau = () => lien('tresorerie/tableau');
