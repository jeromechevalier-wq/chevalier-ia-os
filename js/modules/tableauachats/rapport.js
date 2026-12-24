// Rapport des achats par catégorie de dépense (spec validée le 24/12/2026, dessin « rapport par catégorie ») : l'écran « Rapports » des Achats, en lecture seule.
// Il DESSINE seulement : la base rend les sommes (rapport-donnees.js), rapport-logique.js choisit les mois, additionne et fabrique le CSV. Adresse : tableauachats/rapports?mois=AAAA-MM.
// Jamais de rouge (un montant négatif s'écrit avec son signe). Aucun chiffre quand la lecture n'est pas entière.
import { h, icone, remplir, vider, iconeInfo } from '../../os/ui.js';
import { adresseAvecRequete, remplacerAdresse, requeteCourante } from '../../os/router.js';
import { verifierAcces } from '../../os/acces-base.js';
import { formater } from './formats.js';
import { aujourdhui as aujourdhuiParis } from './filtrage.js';
import { carteAcces, chargement, blocErreur } from './ecran.js';
import { telechargerCsv } from '../achatscommun/telecharger-csv.js';
import { nomMois } from './une-page-logique.js';
import {
  ROUTE_RAPPORTS, PARAM_MOIS, moisChoisi, requeteDuMois, construireRapport, moisProposes, periodeAnnee, adresseACategoriser, csvRapport, nomCsv,
} from './rapport-logique.js';
import { lireRapport } from './rapport-donnees.js';
import * as M from './rapport-mots.js';

const euros = (n) => (n === null ? '–' : formater(n, 'euros0'));
const maj = (mois) => nomMois(mois, { majuscule: true });

/** Monte l'écran dans `conteneur` et rend la fonction d'arrêt. `lire`, `verifier`, `aujourdhui` et `telecharger` se remplacent dans les tests. */
export function rendreRapport(conteneur, { lire = lireRapport, verifier = verifierAcces, aujourdhui = aujourdhuiParis, telecharger = telechargerCsv } = {}) {
  const jour = aujourdhui();
  let mois = moisChoisi(new URLSearchParams(requeteCourante()).get(PARAM_MOIS), jour);
  let premierMois = null;
  let rapport = null; // le tableau montré : toujours celui de `mois`, sinon null
  let numero = 0;
  let vivant = true;

  const fleche = (sens, pas, nom) => h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-icone', 'aria-label': nom, title: nom, dataset: { action: sens }, onclick: () => { allerDe(pas); } },
    h('span', { 'aria-hidden': 'true' }, sens === 'mois-avant' ? '‹' : '›'));
  const avant = fleche('mois-avant', 1, 'Mois d’avant');
  const apres = fleche('mois-apres', -1, 'Mois d’après');
  const choix = h('select', { class: 'champ rap-choix', 'aria-label': 'Mois', dataset: { role: 'choix-mois' }, onchange: () => { aller(choix.value); } });
  const arrete = h('span', { class: 'aide', dataset: { role: 'arrete' } });
  const bouton = h('button', { type: 'button', class: 'bouton bouton-secondaire rap-telecharger', disabled: true, dataset: { action: 'telecharger-rapport' },
    onclick: () => { if (rapport) telecharger(nomCsv(rapport.mois), csvRapport(rapport)); } }, icone('download', { taille: 16 }), 'Télécharger le tableau');
  const corps = h('div', { class: 'rap-corps' });
  const page = h('div', { class: 'page page-tableauachats page-rapport', dataset: { module: 'achats', role: 'rapport-achats' } },
    h('h1', {}, M.TITRE), h('p', { class: 'aide rap-explication' }, M.EXPLICATION),
    h('div', { class: 'rap-barre' }, avant, choix, apres, arrete, h('span', { class: 'rap-pousse' }), bouton), corps);
  vider(conteneur);
  conteneur.append(page);

  function dessinerBarre() {
    const liste = moisProposes(premierMois, jour, mois); // du plus récent au plus ancien
    remplir(choix, liste.map((m) => h('option', { value: m }, maj(m))));
    choix.value = mois;
    const i = liste.indexOf(mois);
    avant.disabled = i >= liste.length - 1;
    apres.disabled = i <= 0;
    arrete.textContent = rapport?.arreteAu ? M.phraseArrete(rapport.arreteAu) : '';
    bouton.disabled = !rapport;
  }
  function allerDe(pas) {
    const liste = moisProposes(premierMois, jour, mois);
    const suivant = liste[liste.indexOf(mois) + pas];
    if (suivant) aller(suivant);
  }
  function aller(nouveau) {
    if (nouveau === mois) return;
    mois = nouveau;
    remplacerAdresse(ROUTE_RAPPORTS, { requete: requeteDuMois(mois) }); // le mois choisi vit dans l'adresse, sans recharger la page
    void charger();
  }

  function ligne(l, r) {
    const aChoisir = l.code === M.LIGNE_A_CHOISIR;
    const aucun = l.code === M.LIGNE_AUCUN;
    let nom = l.mot;
    if (aucun) nom = [l.mot, ' ', iconeInfo(M.AIDE_AUCUN, l.mot)];
    if (aChoisir && l.mois !== null) {
      const a = adresseACategoriser(r.mois);
      nom = h('a', { href: adresseAvecRequete(a.chemin, a.requete), dataset: { action: 'a-categoriser' } }, `${l.mot} →`);
    }
    return h('tr', { class: aChoisir ? 'rap-achoisir' : aucun ? 'rap-apart' : '', dataset: { ligne: l.code } },
      h('th', { scope: 'row' }, nom), h('td', { class: 'rap-mois' }, euros(l.mois)), h('td', {}, euros(l.precedent)), h('td', {}, euros(l.annee)));
  }

  function tableau(r) {
    const entete = (texte, sous, classe = '') => h('th', { scope: 'col', class: classe }, texte, sous ? h('small', {}, sous) : null);
    return h('table', { class: 'rap-tableau', dataset: { role: 'rapport-tableau' } },
      h('thead', {}, h('tr', {}, entete('Catégorie'), entete(maj(r.mois), '', 'rap-mois'), entete(maj(r.moisPrecedent), 'mois précédent'), entete(`Année ${r.mois.slice(0, 4)}`, periodeAnnee(r.mois)))),
      h('tbody', {}, r.lignes.map((l) => ligne(l, r)),
        h('tr', { class: 'rap-total', dataset: { ligne: 'total' } }, h('th', { scope: 'row' }, M.MOT_TOTAL), h('td', { class: 'rap-mois' }, euros(r.total.mois)), h('td', {}, euros(r.total.precedent)), h('td', {}, euros(r.total.annee)))));
  }

  function pied(r) {
    const controle = r.aControler.mois ? M.phraseAControler(r.mois, r.aControler.mois) : null;
    return h('div', { class: 'aide rap-pied', dataset: { role: 'rapport-pied' } },
      h('p', {}, controle ? [controle.avant, h('span', { class: 'rap-jaune', dataset: { role: 'a-controler' } }, controle.montant), controle.apres, ' '] : null, M.PHRASE_EXCLUSIONS),
      h('p', {}, M.PHRASE_MOIS_FACTURE),
      r.sansMontant ? h('p', { dataset: { role: 'sans-montant' } }, M.phraseSansMontant(r.mois, r.sansMontant)) : null);
  }

  function afficher() {
    remplir(corps,
      rapport.enCours ? h('p', { class: 'rap-bandeau', role: 'status', dataset: { role: 'mois-en-cours' } }, M.phraseMoisEnCours(rapport.mois)) : null,
      rapport.aucuneFacture ? h('p', { class: 'rap-bandeau', role: 'status', dataset: { role: 'aucune-facture' } }, M.phraseAucuneFacture(rapport.mois)) : null,
      tableau(rapport), pied(rapport));
  }

  async function charger() {
    const moi = ++numero;
    rapport = null; // jamais l'ancien tableau comme s'il était celui du nouveau mois
    dessinerBarre();
    remplir(corps, chargement('Calcul du rapport…'));
    let etat = 'illisible';
    try { etat = (await verifier(false)).etat; } catch (e) { console.warn('Accès à la base : vérification impossible', e?.code ?? e?.message); }
    if (!vivant || moi !== numero) return;
    if (etat !== 'connecte') { remplir(corps, carteAcces(etat, () => { void charger(); })); return; }
    try {
      const rangees = await lire(mois);
      if (!vivant || moi !== numero) return;
      rapport = construireRapport(rangees, mois, jour);
      premierMois = rapport.premierMois;
      dessinerBarre();
      afficher();
    } catch (e) {
      if (!vivant || moi !== numero) return;
      console.warn('Rapport des achats : lecture impossible', e?.code ?? e?.message);
      if (e?.code === 'reconnexion') remplir(corps, carteAcces('reconnexion', () => { void charger(); }));
      else if (e?.pasInstalle) remplir(corps, h('p', { class: 'rap-bandeau', role: 'status', dataset: { role: 'non-installe' } }, M.TEXTE_NON_INSTALLE));
      else remplir(corps, blocErreur(M.TEXTE_PANNE, () => { void charger(); }));
    }
  }

  void charger();
  return () => { vivant = false; };
}
