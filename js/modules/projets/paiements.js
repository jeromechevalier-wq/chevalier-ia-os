// Écran « Paiements » (16/12/2026, dessin validé par Jérôme) : toutes les factures de tous les projets dans un seul tableau.
// Haut : titre, liste du mois et liste du client ; 3 cartes (Reçu, À recevoir, En retard) ; tableau Client | Paiement | Montant | Étapes de la facture | État ;
// ligne « Total du mois » ; légende des pastilles. Ajout validé le 16/12/2026 : la colonne « Étapes de la facture » (demandée, envoyée au client, payée) remplace
// « À payer avant » (l'échéance s'écrit dans l'étape « Payée : avant le JJ/MM »).
// Boutons : « Encaisser » = la MÊME fenêtre que la fiche projet (factures.js, marquerPayee, avec sa célébration) ; « Envoyée au client » (ligne Demandée) = factures.js, noterEnvoyee.
// Aucune règle métier ici : échéance, retard, filtre du mois, tri et totaux sont dans logique.js (section « écran Paiements »).
// Visible seulement si l'option « Suivi des paiements » est allumée (comme la section Factures de la fiche projet).
import { h, remplir, valeurManquante, iconeInfo } from '../../os/ui.js';
import * as CRM from '../crm/donnees.js';
import * as L from '../crm/logique.js';
import { badgeTest, planifier } from '../crm/composants.js';
import { enteteListe } from '../crm/barre-liste.js';
import * as D from './donnees.js';
import * as P from './logique.js';
import { marquerPayee, noterEnvoyee } from './factures.js';
import { cheminProjet } from './composants.js';

// Choix gardés pendant la session (le mois courant au premier passage).
let moisChoisi = null;
let clientChoisi = '';

const aujourdhui = () => CRM.ctx().aujourdhui;
const delai = () => P.delaiPaiementJours(CRM.etat.reglages);

/** Client d'un projet : son organisation, sinon sa personne, sinon null. */
function clientDe(p) {
  const org = CRM.organisation(p.organisationId);
  if (org) return { id: `o:${org.id}`, nom: org.nom || '' };
  const pers = CRM.personne(p.personneId);
  return pers ? { id: `p:${pers.id}`, nom: pers.nom || '' } : null;
}

/** Affaires et projets du client choisi : entrée du calcul commun `ca_encaisse` (le filtre client réduit les données, jamais le calcul). */
function donneesDuClient(clientId) {
  if (!clientId) return { affaires: CRM.etat.affaires, projets: D.etat.projets };
  const garder = (x) => (clientId === P.SANS_CLIENT ? !clientDe(x) : clientDe(x)?.id === clientId);
  return { affaires: CRM.etat.affaires.filter(garder), projets: D.etat.projets.filter(garder) };
}

const jourMois = (jour) => { const [, m, j] = String(jour).slice(0, 10).split('-'); return `${j}/${m}`; };
const jourCourtOuLong = (jour) => (String(jour).slice(0, 4) === aujourdhui().slice(0, 4) ? jourMois(jour) : L.formatJour(jour));

/** Pastille d'état : la couleur ET un mot (jamais la couleur seule), même composant que les autres pastilles de l'appli. */
const majuscule = (texte) => texte.charAt(0).toUpperCase() + texte.slice(1); // « Décembre 2026 », comme sur le dessin validé

export function pastillePaiement(etat) {
  const e = P.etatPaiementDe(etat);
  return h('span', { class: `pastille-statut pastille-paiement paiement-${e.id}`, style: { '--couleur': e.couleur }, dataset: { etat: e.id } },
    e.symbole ? `${e.symbole} ${e.libelle}` : e.libelle);
}

function celluleClient(l) {
  if (l.client) return h('a', { class: 'cellule-nom', href: cheminProjet(l.projetId), title: `Projet : ${l.projetTitre}` }, h('span', {}, l.client.nom || l.projetTitre), badgeTest({ test: l.test }));
  return h('span', { class: 'paiement-sans-client' },
    valeurManquante('Aucune organisation ni personne sur ce projet : ouvre le projet pour choisir le client.', 'Client'),
    ' ', h('a', { class: 'paiement-lien-projet', href: cheminProjet(l.projetId) }, l.projetTitre || 'Ouvrir le projet'), badgeTest({ test: l.test }));
}

/** Une étape : coche verte et date quand c'est fait, rond gris sinon ; le mot dit toujours de quelle étape il s'agit. */
function etape(fait, role, ...texte) {
  return h('li', { class: `etape-facture${fait ? ' etape-faite' : ''}`, dataset: { etape: role, fait: fait ? 'oui' : 'non' } },
    h('span', { class: 'etape-signe', 'aria-hidden': 'true' }, fait ? '✓' : '○'), h('span', { class: 'sr-only' }, fait ? 'Fait : ' : 'Pas encore : '), ...texte);
}

/** Case « Étapes de la facture » : trois lignes empilées (demandée, envoyée au client, payée) ; un paiement sans facture n'a que « – ⓘ » puis l'étape « Payée ». */
function celluleEtapes(l) {
  const f = l.facture;
  const etapes = [];
  if (f.sansFacture) {
    etapes.push(h('li', { class: 'etape-facture etape-sans-facture', dataset: { etape: 'sans-facture' } }, valeurManquante(P.texteSansFacture(CRM.etat.reglages), 'Étapes de la facture')));
  } else {
    const demandee = P.libelleDemande(CRM.etat.reglages);
    etapes.push(f.dateDemande ? etape(true, 'demandee', `${demandee} ${jourCourtOuLong(f.dateDemande)}`) : etape(false, 'demandee', `${demandee} : –`));
    etapes.push(f.dateEnvoi ? etape(true, 'envoyee', `Envoyée au client ${jourCourtOuLong(f.dateEnvoi)}`) : etape(false, 'envoyee', 'Envoyée au client : –'));
  }
  if (l.etat === 'payee') {
    etapes.push(f.datePaiement ? etape(true, 'payee', `Payée le ${jourCourtOuLong(f.datePaiement)}`)
      : etape(true, 'payee', 'Payée : ', valeurManquante('Date de paiement non renseignée : corrige-la dans la fiche du projet (section Factures).', 'Payée')));
  } else if (l.etat === 'abandonnee') {
    etapes.push(etape(false, 'abandonnee', f.dateAbandon ? `Abandonnée le ${jourCourtOuLong(f.dateAbandon)}` : 'Abandonnée : ',
      f.dateAbandon ? null : valeurManquante('Date d’abandon non renseignée (facture abandonnée avant que la date soit notée).', 'Abandonnée'), f.raison ? iconeInfo(`Raison : ${f.raison}`, 'Abandon') : null));
  } else if (l.echeance) {
    etapes.push(etape(false, 'payee', `Payée : avant le ${jourCourtOuLong(l.echeance)}`));
  } else {
    const pourquoi = f.sansFacture ? 'Paiement sans facture : pas de date limite (elle part de l’envoi d’une facture au client).'
      : l.etat === 'demandee' ? 'Pas encore envoyée au client : la date limite de paiement part de l’envoi.'
        : 'Date d’envoi non renseignée : échéance impossible à calculer. Ajoute-la dans la fiche du projet (section Factures).';
    etapes.push(etape(false, 'payee', 'Payée : ', valeurManquante(pourquoi, 'Date limite de paiement')));
  }
  return h('ul', { class: 'etapes-facture' }, etapes);
}

function boutonAction(l) {
  const projetEtFacture = () => { const p = D.projet(l.projetId); return p ? [p, (p.factures || []).find((f) => f.id === l.facture.id) ?? l.facture] : null; };
  if (l.etat === 'demandee') {
    return h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', 'data-action': 'envoyee-au-client', onclick: () => { const x = projetEtFacture(); if (x) noterEnvoyee(...x); } }, 'Envoyée au client');
  }
  if (l.etat === 'a_payer' || l.etat === 'retard') {
    return h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', 'data-action': 'encaisser', onclick: () => { const x = projetEtFacture(); if (x) marquerPayee(...x); } }, 'Encaisser');
  }
  return null;
}

export function rendrePaiements(conteneur) {
  if (!moisChoisi) moisChoisi = L.moisCourant();
  const zone = h('div', { class: 'zone-paiements' });
  const listeMois = h('select', { class: 'champ', 'aria-label': 'Mois', dataset: { champ: 'mois' }, onchange: (e) => { moisChoisi = e.target.value; rendre(); } });
  const listeClient = h('select', { class: 'champ', 'aria-label': 'Client', dataset: { champ: 'client' }, onchange: (e) => { clientChoisi = e.target.value; rendre(); } });
  const entete = enteteListe({ titre: 'Paiements', actions: [listeMois, listeClient] });
  conteneur.append(h('div', { class: 'page page-paiements' }, entete, zone));

  function majListes(lignes) {
    const mois = P.moisProposes(D.etat.projets, L.moisCourant());
    if (moisChoisi !== P.TOUS_LES_MOIS && !mois.includes(moisChoisi)) moisChoisi = L.moisCourant();
    remplir(listeMois, mois.map((m) => h('option', { value: m }, majuscule(L.libelleMois(m)))), h('option', { value: P.TOUS_LES_MOIS }, 'Tous les mois'));
    listeMois.value = moisChoisi;
    const clients = new Map();
    let sansClient = false;
    for (const l of lignes) { if (l.client) clients.set(l.client.id, l.client.nom); else sansClient = true; }
    const tries = [...clients].sort((a, b) => a[1].localeCompare(b[1], 'fr'));
    if (clientChoisi && clientChoisi !== P.SANS_CLIENT && !clients.has(clientChoisi)) clientChoisi = '';
    if (clientChoisi === P.SANS_CLIENT && !sansClient) clientChoisi = '';
    remplir(listeClient, h('option', { value: '' }, 'Tous les clients'), tries.map(([id, nom]) => h('option', { value: id }, nom)),
      sansClient ? h('option', { value: P.SANS_CLIENT }, 'Sans client') : null);
    listeClient.value = clientChoisi;
  }

  function carte(role, titre, montant, classe, aide = null) {
    // « À recevoir » prend la couleur de la pastille « À payer » (une seule source : ETATS_PAIEMENT), jamais un jaune écrit dans le CSS.
    const couleur = role === 'carte-a-recevoir' ? { '--couleur': P.etatPaiementDe('a_payer').couleur } : null;
    return h('div', { class: `paiements-carte ${classe}`, style: couleur, dataset: { role } },
      h('span', { class: 'paiements-carte-titre' }, titre, aide ? iconeInfo(aide, titre) : null),
      h('strong', { class: 'paiements-carte-montant' }, L.formatEuros(montant)));
  }

  function rendre() {
    if (!(D.estPret() && CRM.estPret())) { remplir(zone, h('div', { class: 'chargement', role: 'status' }, h('span', { class: 'rond-chargement' }))); return; }
    if (!P.suiviPaiementsActif(CRM.etat.config)) {
      listeMois.hidden = true; listeClient.hidden = true;
      remplir(zone, h('div', { class: 'etat-vide', dataset: { role: 'suivi-eteint' } },
        h('p', {}, 'Le suivi des paiements est éteint. Allume l’option « Suivi des paiements » dans Réglages, Affaires et projets, Options.')));
      return;
    }
    listeMois.hidden = false; listeClient.hidden = false;
    const toutes = P.lignesPaiements(D.etat.projets, { aujourdhui: aujourdhui(), delai: delai(), client: clientDe });
    majListes(toutes);
    const lignes = P.trierPaiements(P.filtrerPaiements(toutes, { mois: moisChoisi, clientId: clientChoisi }));
    const t = P.totauxPaiements(lignes, { mois: moisChoisi });
    const recu = P.recuDuFiltre(donneesDuClient(clientChoisi), moisChoisi);
    const horsTableau = P.recuHorsTableau(donneesDuClient(clientChoisi), moisChoisi); // anciens encaissements notés sur les affaires : pas de ligne dans le tableau
    const unMois = moisChoisi !== P.TOUS_LES_MOIS;
    const cartes = h('div', { class: 'paiements-cartes' },
      carte('carte-recu', unMois ? 'Reçu ce mois' : 'Reçu (tous les mois)', recu, 'carte-recu',
        `Factures des projets marquées payées, comptées le mois du paiement (même calcul que l’objectif « Chiffre d’affaires encaissé »). Les essais ne comptent pas.${horsTableau > 0 ? ` Dont ${L.formatEuros(horsTableau)} d’encaissements notés sur les affaires, hors de ce tableau.` : ''}`),
      carte('carte-a-recevoir', 'À recevoir', t.aRecevoir, 'carte-a-recevoir'),
      carte('carte-retard', `En retard (plus de ${delai()} jours)`, t.enRetard, t.enRetard > 0 ? 'carte-retard carte-retard-actif' : 'carte-retard',
        `Factures à payer envoyées il y a plus de ${delai()} jours (échéance = date d’envoi + ${delai()} jours).`));

    const avecTests = lignes.some((l) => l.test);
    const tableau = lignes.length
      ? h('div', { class: 'zone-tableau' }, h('table', { class: 'tableau tableau-paiements' },
        h('thead', {}, h('tr', {},
          h('th', { scope: 'col' }, 'Client'), h('th', { scope: 'col' }, 'Paiement'), h('th', { scope: 'col', class: 'col-montant' }, 'Montant'),
          h('th', { scope: 'col' }, 'Étapes de la facture'), h('th', { scope: 'col' }, 'État'), h('th', { class: 'col-actions' }, h('span', { class: 'sr-only' }, 'Action')))),
        h('tbody', {}, lignes.map((l) => h('tr', { class: `ligne-paiement paiement-${l.etat}`, dataset: { facture: l.facture.id, projet: l.projetId, etat: l.etat } },
          h('td', { dataset: { libelle: 'Client' } }, celluleClient(l)),
          h('td', { dataset: { libelle: 'Paiement' } }, l.libelle),
          h('td', { class: 'col-montant', dataset: { libelle: 'Montant' } }, L.formatEuros(l.montant)),
          h('td', { dataset: { libelle: 'Étapes de la facture' } }, celluleEtapes(l)),
          h('td', { dataset: { libelle: 'État' } }, pastillePaiement(l.etat)),
          h('td', { class: 'col-actions' }, boutonAction(l))))),
        h('tfoot', {}, h('tr', { class: 'ligne-total-paiements', dataset: { role: 'total-paiements' } },
          h('td', { colspan: '2', class: 'total-libelle' }, h('strong', {}, unMois ? 'Total du mois' : 'Total'),
            avecTests ? iconeInfo('Les lignes de test ne comptent pas dans les totaux ni dans les cartes.', 'Total') : null),
          h('td', { class: 'col-montant' }, h('strong', {}, L.formatEuros(t.total))),
          h('td', { colspan: '3', class: 'total-detail' }, `${L.formatEuros(t.recu)} reçus, ${L.formatEuros(t.aRecevoir)} à recevoir`)))))
      : h('div', { class: 'etat-vide', dataset: { role: 'aucun-paiement' } }, h('p', {}, unMois ? 'Aucun paiement pour ce mois.' : 'Aucun paiement. Les factures s’ajoutent dans la fiche de chaque projet (section Factures).'));

    const legende = h('p', { class: 'paiements-legende', dataset: { role: 'legende' } },
      P.ETATS_PAIEMENT.map((e) => h('span', { class: 'paiements-legende-element' }, pastillePaiement(e.id), ' ', LEGENDE[e.id](delai()))));
    remplir(zone, cartes, tableau, legende);
  }

  const planifie = planifier(rendre);
  rendre();
  const arrets = [D.surChangement(planifie), CRM.surChangement(planifie)];
  return () => arrets.forEach((f) => f());
}

const LEGENDE = {
  demandee: () => 'demandée, pas encore envoyée au client',
  a_payer: (j) => `envoyée, moins de ${j} jours`,
  retard: (j) => `à payer depuis plus de ${j} jours`,
  payee: () => 'argent reçu',
  abandonnee: () => 'ne sera pas payée',
};
