// L'écran « Bons de livraison » (achatsfactures/bons, 235) : tous les bons visibles, scannés ou saisis à la main, avec leur facture. Barre commune (recherche, Filtres, Trier par),
// rien de recopié : crm/barre-liste.js, os/filtres-colonnes.js, os/liste-a-cases.js. Une seule lecture (donnees.js, `lireBons` : la fonction bl_liste de la base, toute la liste en un appel). Couleur seulement s'il y a à faire : « à valider » en orange.
// 242 : une colonne « Détail des contrôles » dit « Doublon possible » (orange) ; un bon rejeté est grisé avec « Rejeté » (rouge). Base sans 242 : la liste d'avant, sans cette colonne.
// D3 : un clic ouvre la fiche du bon (fiche-bon.js). Les trois cas : chargement, cas vide, cas d'erreur (lecture en panne, accès à renouveler, base sans la migration).
import { h, icone, remplir, dialogue, lirePreference, ecrirePreference } from '../../os/ui.js';
import { naviguer } from '../../os/router.js';
import { groupeContient, groupeIntervalle } from '../../os/filtres-colonnes.js';
import { listeACases } from '../../os/liste-a-cases.js';
import { clientBase, actionsBase, verifierAcces } from '../../os/acces-base.js';
import { chargement, carteErreur, etatVide } from '../../os/outils-ecran.js';
import { enteteListe, barreListe, boutonFiltres, selecteurTri } from '../crm/barre-liste.js';
import { texteAcces, TEXTE_CHARGEMENT } from '../achatscommun/etat.js';
import { compteLecteur } from '../achatscommun/compte-lecteur.js';
import { ouManque } from '../achatscommun/donnee-manquante.js';
import { adresseBon, noterOrdreBons } from './fiche-bon-logique.js';
import { surBonAjoute } from './ajout-bon.js';
import { creerDonnees } from './donnees.js';
import {
  CRITERES_VIDES, ETATS_FACTURE, LIGNES_PAR_TRANCHE, TEXTES_BONS, TRIS,
  avecDoublons, dateBon, filtrer, libelleCompte, libelleEtats, libellePeriode, lireTri, listeAbsente, montantBon, nombreFiltres, rangee, texteFacture, trier,
} from './bons-logique.js';

const PREF_TRI = 'tri.bons-de-livraison';
const criteresVides = () => ({ ...CRITERES_VIDES, etats: [] });

/** La fenêtre « Filtres » : Facture (cases), Fournisseur et Chantier (contient), Date du bon (du … au …). Rend les nouveaux critères, ou null si on ferme sans choisir. */
async function fenetreFiltres(criteres) {
  let brouillon = { ...criteres, etats: [...criteres.etats] };
  const etats = listeACases({ libelle: 'Facture', cle: 'etats', options: ETATS_FACTURE.map((e) => ({ valeur: e.id, libelle: e.libelle })), choisis: brouillon.etats, libelleTout: 'Toutes', surChange: (v) => { brouillon = { ...brouillon, etats: v }; } });
  const corps = h('div', { class: 'pile filtres-corps' },
    h('fieldset', { class: 'bloc-champ groupe-cases', dataset: { groupe: 'facture', type: 'valeurs' } }, h('legend', { class: 'etiquette' }, 'Facture'), etats.element),
    groupeContient({ cle: 'fournisseur', libelle: 'Fournisseur', valeur: brouillon.fournisseur, surChange: (v) => { brouillon = { ...brouillon, fournisseur: v }; } }),
    groupeContient({ cle: 'chantier', libelle: 'Chantier', valeur: brouillon.chantier, surChange: (v) => { brouillon = { ...brouillon, chantier: v }; } }),
    groupeIntervalle({ type: 'date', cle: 'date', libelle: 'Date du bon', de: brouillon.du, a: brouillon.au, cles: { de: 'du', a: 'au' }, surChange: ({ de, a }) => { brouillon = { ...brouillon, du: de, au: a }; } }));
  const r = await dialogue({
    titre: 'Filtres', classe: 'dialogue-formulaire dialogue-filtres', contenu: corps,
    boutons: [{ libelle: 'Tout effacer', valeur: 'effacer' }, { libelle: 'Appliquer', valeur: 'appliquer', style: 'principal' }],
  });
  if (r === 'effacer') return { ...criteresVides(), recherche: criteres.recherche };
  if (r === 'appliquer') return { ...brouillon, etats: ETATS_FACTURE.map((e) => e.id).filter((id) => brouillon.etats.includes(id)) };
  return null;
}

/** Monte la liste dans `conteneur` ; rend la fonction d'arrêt (une réponse tardive d'un écran quitté est ignorée). */
export function rendreListeBons(conteneur) {
  const donnees = creerDonnees({ client: clientBase, actions: actionsBase });
  let vivant = true;
  let etat = 'chargement'; // chargement | acces | erreur | pas-installe | ok
  let etatAcces = 'chargement';
  let rangees = [];
  let doublons = 'absent'; // 242 : 'lus' | 'absent' (base sans 242) | 'erreur' (la liste reste, on le dit)
  let numeroLecture = 0;
  let tri = lireTri(lirePreference(PREF_TRI, ''));
  let criteres = criteresVides();
  let montrees = LIGNES_PAR_TRANCHE;
  let ordreAffiche = [];

  const zonePastilles = h('div', { class: 'pastilles-actives' });
  const zone = h('div', { class: 'bons-zone', dataset: { role: 'bons-zone' } });
  const compte = h('span', { class: 'compteur-liste', dataset: { role: 'bons-compte' } });
  const changer = (c) => { criteres = c; montrees = LIGNES_PAR_TRANCHE; dessiner(); };
  const filtres = boutonFiltres({ auClic: async () => { const r = await fenetreFiltres(criteres); if (r && vivant) changer(r); } });
  const choixTri = selecteurTri({ options: TRIS, valeur: tri.critere, sens: tri.sens, surChangement: (t) => { tri = t; choixTri.maj(TRIS, t.critere, t.sens); ecrirePreference(PREF_TRI, `${t.critere}:${t.sens}`); montrees = LIGNES_PAR_TRANCHE; dessiner(); } });
  const barre = barreListe({
    recherche: { placeholder: TEXTES_BONS.recherche, libelleAria: TEXTES_BONS.recherche, valeur: '', surSaisie: (v) => changer({ ...criteres, recherche: v }) },
    elements: { filtres: filtres.element, pastilles: zonePastilles }, tri: choixTri.element,
  });
  const tete = enteteListe({ titre: TEXTES_BONS.titre, compteur: compte });
  conteneur.replaceChildren(h('div', { class: 'page page-liste page-achats-factures page-bons', dataset: { module: 'achats', role: 'bons-liste' } }, tete, barre.element, zone));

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
    let r;
    const lectureDoublons = donnees.lireBonsDoublons().then((lignes) => ({ etat: 'lus', lignes }), (e) => ({ etat: listeAbsente(e) ? 'absent' : 'erreur', lignes: [] }));
    try { r = await donnees.lireBons(); } catch (e) {
      if (perimee()) return;
      if (listeAbsente(e)) { finir('pas-installe'); return; }
      if (e?.code === 'reconnexion') { etatAcces = 'reconnexion'; finir('acces'); return; }
      console.warn('Bons de livraison : liste non lue', e?.code ?? e?.message);
      finir('erreur');
      return;
    }
    const d = await lectureDoublons;
    if (perimee()) return;
    doublons = d.etat;
    rangees = avecDoublons(r.map(rangee), d.lignes);
    finir('ok');
  }

  // ------------------------------------------------------------ dessin
  /** Lecture ou accès en échec : la carte commune, avec « Réessayer » ; `etat` dit lequel (« erreur » ou « acces »). */
  const enPanne = (message, etatCarte = 'erreur') => { const c = carteErreur(null, message, () => charger()); c.dataset.etat = etatCarte; return c; };

  function caseFacture(r) {
    if (r.etat === 'a_valider') return h('span', { class: 'badge badge-attention', title: TEXTES_BONS.bulleAValider, dataset: { role: 'facture-a-valider' } }, TEXTES_BONS.aValider);
    if (r.etat === 'pas_arrivee') return h('span', { class: 'bons-pas-arrivee', dataset: { role: 'facture-pas-arrivee' } }, TEXTES_BONS.pasArrivee);
    return h('span', { dataset: { role: 'facture-liee' }, title: r.plusieurs ? TEXTES_BONS.bullePlusieurs(r.plusieurs) : null }, texteFacture(r), r.plusieurs ? h('span', { class: 'bons-plus' }, ` +${r.plusieurs - 1}`) : null);
  }

  function ligne(r) {
    // D3 : un clic ouvre toujours la fiche du bon (avec ou sans facture, rejeté compris) ; la facture s'ouvre depuis la fiche.
    const ouvrir = (e) => {
      if (e.type === 'click' ? e.target.closest('a, button') : (e.key !== 'Enter' || e.target !== e.currentTarget)) return;
      noterOrdreBons(ordreAffiche);
      naviguer(adresseBon(r.id));
    };
    const attributs = { tabIndex: 0, 'aria-label': TEXTES_BONS.ouvrirBon(r), onclick: ouvrir, onkeydown: ouvrir };
    return h('tr', { class: `ligne-liste ligne-ouvrable${r.rejete ? ' bon-rejete' : ''}`, dataset: { bon: r.id, etat: r.etat, ...(r.rejete ? { rejete: 'oui' } : {}) }, ...attributs },
      h('td', { dataset: { role: 'fournisseur' } }, r.fournisseur ? h('strong', {}, r.fournisseur) : ouManque(null, r.manque.fournisseur, 'Fournisseur'),
        r.rejete ? [' ', h('span', { class: 'badge badge-retard', dataset: { role: 'rejete' } }, TEXTES_BONS.rejete)] : null),
      h('td', { dataset: { role: 'numero' } }, ouManque(r.numero, r.manque.numero, 'Numéro du bon')),
      h('td', { dataset: { role: 'date' } }, ouManque(dateBon(r), r.manque.date, 'Date')),
      h('td', { dataset: { role: 'agence' } }, ouManque(r.agence, r.manque.agence, 'Agence')),
      h('td', { dataset: { role: 'chantier' } }, ouManque(r.chantier, r.manque.chantier, 'Chantier')),
      h('td', { class: 'montant', dataset: { role: 'montant-ht' } }, ouManque(montantBon(r), r.manque.ht, 'Montant HT')),
      h('td', { dataset: { role: 'facture' } }, r.rejete ? '–' : caseFacture(r)),
      doublons === 'lus' ? h('td', { class: 'bons-detail', dataset: { role: 'detail' } }, r.doublon
        ? [h('span', { class: 'bons-alerte' }, icone('triangle-alert', { taille: 14 })), ' ', h('strong', {}, TEXTES_BONS.aVerifier), ` · ${TEXTES_BONS.doublon(r.numero)}`]
        : '–') : null);
  }

  function tableau(affiches) {
    const colonnes = [['Fournisseur'], ['Numéro du bon'], ['Date'], ['Agence'], ['Chantier'], ['Montant HT', true], ['Facture'], ...(doublons === 'lus' ? [[TEXTES_BONS.detail]] : [])];
    const reste = affiches.length - montrees;
    return [h('div', { class: 'zone-tableau' }, h('table', { class: 'tableau tableau-bons', dataset: { role: 'bons' } },
      h('thead', {}, h('tr', {}, colonnes.map(([mot, m]) => h('th', { scope: 'col', class: m ? 'montant' : '' }, mot)))),
      h('tbody', {}, affiches.slice(0, montrees).map(ligne)))),
    reste > 0 ? h('p', { class: 'bons-suite' }, h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'afficher-plus' }, onclick: () => { montrees += LIGNES_PAR_TRANCHE; dessiner(); } },
      TEXTES_BONS.plus(Math.min(reste, LIGNES_PAR_TRANCHE)))) : null];
  }

  function pastille(libelle, retirer) {
    return h('span', { class: 'pastille-filtre' }, libelle, h('button', { type: 'button', class: 'pastille-retrait', 'aria-label': `Retirer le filtre : ${libelle}`, onclick: () => changer(retirer()) }, icone('x', { taille: 12 })));
  }
  function dessinerPastilles() {
    const n = nombreFiltres(criteres);
    filtres.majCompte(n);
    remplir(zonePastilles,
      criteres.etats.length ? pastille(`Facture : ${libelleEtats(criteres.etats)}`, () => ({ ...criteres, etats: [] })) : null,
      criteres.fournisseur.trim() ? pastille(`Fournisseur : ${criteres.fournisseur.trim()}`, () => ({ ...criteres, fournisseur: '' })) : null,
      criteres.chantier.trim() ? pastille(`Chantier : ${criteres.chantier.trim()}`, () => ({ ...criteres, chantier: '' })) : null,
      criteres.du || criteres.au ? pastille(`Date : ${libellePeriode(criteres)}`, () => ({ ...criteres, du: '', au: '' })) : null,
      n > 1 || (n && criteres.recherche) ? h('button', { type: 'button', class: 'bouton bouton-discret bouton-petit', dataset: { action: 'tout-effacer' }, onclick: () => { barre.champ.value = ''; changer(criteresVides()); } }, 'Tout effacer') : null);
  }

  function dessiner() {
    if (!vivant) return;
    const avecBons = etat === 'ok' && rangees.length > 0;
    barre.element.hidden = !avecBons;
    compte.textContent = '';
    if (etat === 'chargement') { remplir(zone, chargement({ texte: etatAcces === 'chargement' ? TEXTE_CHARGEMENT : TEXTES_BONS.chargement })); return; }
    if (etat === 'acces') { remplir(zone, enPanne(texteAcces(etatAcces), 'acces')); return; }
    if (etat === 'erreur') { remplir(zone, enPanne(TEXTES_BONS.erreur)); return; }
    if (etat === 'pas-installe') { remplir(zone, etatVide(TEXTES_BONS.pasInstalle, { etat: 'pas-installe' })); return; }
    if (!avecBons) { remplir(zone, etatVide(compteLecteur() ? TEXTES_BONS.videLecteur : TEXTES_BONS.vide)); return; }
    const affiches = trier(filtrer(rangees, criteres), tri);
    ordreAffiche = affiches.map((r) => r.id);
    compte.textContent = libelleCompte(affiches.length, rangees.length);
    dessinerPastilles();
    remplir(zone,
      doublons === 'erreur' ? h('p', { class: 'aide', dataset: { role: 'doublons-non-lus' } }, TEXTES_BONS.doublonsNonLus) : null,
      affiches.length ? tableau(affiches) : etatVide(TEXTES_BONS.aucunResultat, { etat: 'aucun-resultat' }));
  }

  const desabonner = surBonAjoute(() => { if (vivant) void charger(true); }); // un bon saisi (ou annulé) par « + Nouveau » : la liste se relit
  void charger();
  return () => { vivant = false; desabonner(); };
}
