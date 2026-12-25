// Rapport des achats : les factures comptées dans la ligne jaune « Catégorie à choisir » (203, dessin « liste incomplète », partie « après »). Lecture seule.
// Il DESSINE seulement : la base rend une rangée par facture (rapport-donnees.js), rapport-logique.js trie, additionne et dit les raisons. Une seule lecture à l'ouverture.
// Adresse : tableauachats/rapports/a-choisir?mois=AAAA-MM. On choisit la catégorie sur la fiche de la facture (clic sur la rangée).
import { h, remplir, vider } from '../../os/ui.js';
import { adresseAvecRequete, lien, naviguer, requeteCourante } from '../../os/router.js';
import { verifierAcces } from '../../os/acces-base.js';
import { aujourdhui as aujourdhuiParis } from './filtrage.js';
import { carteAcces, chargement, blocErreur } from './ecran.js';
import { PARAM_MOIS, moisChoisi, adresseRapport, adresseACategoriser, construireAChoisir } from './rapport-logique.js';
import { lireAChoisir } from './rapport-donnees.js';
import * as M from './rapport-mots.js';

const adresse = ({ chemin, requete }) => adresseAvecRequete(chemin, requete);
const jourCourt = (jour) => `${jour.slice(8, 10)}/${jour.slice(5, 7)}`;

/** Monte l'écran dans `conteneur` et rend la fonction d'arrêt. `lire`, `verifier` et `aujourdhui` se remplacent dans les tests. */
export function rendreAChoisir(conteneur, { lire = lireAChoisir, verifier = verifierAcces, aujourdhui = aujourdhuiParis } = {}) {
  const mois = moisChoisi(new URLSearchParams(requeteCourante()).get(PARAM_MOIS), aujourdhui());
  let vivant = true;
  let numero = 0;
  const corps = h('div', { class: 'rap-corps' });
  const retour = adresseRapport(mois);
  const pastille = h('p', { class: 'rap-puce', dataset: { role: 'a-choisir-pastille' } }, h('span', {}, M.pastilleAChoisir(mois)),
    h('button', { type: 'button', class: 'rap-puce-fermer', 'aria-label': M.MOT_RETOUR, title: M.MOT_RETOUR, dataset: { action: 'retour-rapport' },
      onclick: () => { naviguer(retour.chemin, { requete: retour.requete }); } }, h('span', { 'aria-hidden': 'true' }, '✕')));
  vider(conteneur);
  conteneur.append(h('div', { class: 'page page-tableauachats page-rapport', dataset: { module: 'achats', role: 'rapport-a-choisir' } }, pastille, corps));

  function rangee(l) {
    const chemin = `achatsfactures/examiner/${encodeURIComponent(l.id)}`;
    return h('tr', { class: 'rap-facture', dataset: { facture: l.id }, onclick: (e) => { if (!e.target.closest('a')) naviguer(chemin); } },
      h('td', {}, l.date ? jourCourt(l.date) : M.MOT_SANS_DATE),
      h('td', {}, h('a', { href: lien(chemin) }, l.fournisseur), l.raisons.map((r) => h('span', { class: 'rap-raison', dataset: { raison: r } }, M.RAISONS_A_CHOISIR[r]))),
      h('td', { class: 'rap-nombre' }, M.euros0(l.montantHt)),
      h('td', { class: 'rap-nombre rap-case' }, M.euros0(l.aChoisir)));
  }

  function tableau(liste) {
    return h('table', { class: 'rap-factures', dataset: { role: 'a-choisir-tableau' } },
      h('thead', {}, h('tr', {}, M.COLONNES_A_CHOISIR.map((c, i) => h('th', { scope: 'col', class: i >= 2 ? 'rap-nombre' : '' }, c)))),
      h('tbody', {}, liste.lignes.map(rangee),
        h('tr', { class: 'rap-total', dataset: { role: 'a-choisir-total' } }, h('th', { scope: 'row', colspan: '3' }, M.MOT_TOTAL_A_CHOISIR), h('td', { class: 'rap-nombre' }, M.euros0(liste.total)))));
  }

  function nonInstallee() {
    return h('div', { class: 'rap-bandeau', role: 'status', dataset: { role: 'non-installe' } },
      h('p', {}, M.TEXTE_LISTE_NON_INSTALLEE),
      h('p', {}, h('a', { href: adresse(adresseACategoriser(mois)), dataset: { action: 'ancienne-liste' } }, M.LIEN_REPLI), ' ', M.SUITE_REPLI));
  }

  async function charger() {
    const moi = ++numero;
    remplir(corps, chargement('Lecture des factures…'));
    let etat = 'illisible';
    try { etat = (await verifier(false)).etat; } catch (e) { console.warn('Accès à la base : vérification impossible', e?.code ?? e?.message); }
    if (!vivant || moi !== numero) return;
    if (etat !== 'connecte') { remplir(corps, carteAcces(etat, () => { void charger(); })); return; }
    try {
      const rangees = await lire(mois);
      if (!vivant || moi !== numero) return;
      const liste = construireAChoisir(rangees);
      remplir(corps, liste.lignes.length ? tableau(liste) : h('p', { class: 'rap-bandeau', role: 'status', dataset: { role: 'rien-a-choisir' } }, M.phraseRienAChoisir(mois)));
    } catch (e) {
      if (!vivant || moi !== numero) return;
      console.warn('Factures à choisir : lecture impossible', e?.code ?? e?.message);
      if (e?.code === 'reconnexion') remplir(corps, carteAcces('reconnexion', () => { void charger(); }));
      else if (e?.pasInstalle) remplir(corps, nonInstallee());
      else remplir(corps, blocErreur(M.TEXTE_PANNE, () => { void charger(); }));
    }
  }

  void charger();
  return () => { vivant = false; };
}
