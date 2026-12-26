// Module Échéances : la liste (vues, colonnes, filtres, tri dans l'adresse) et l'écran du premier jour.
import { h, icone, remplir, iconeInfo, valeurManquante } from '../../os/ui.js';
import { naviguer, remplacerAdresse, lien } from '../../os/router.js';
import { verifierAcces } from '../../os/acces-base.js';
import { annoncerCompteur } from '../../os/badges.js';
import { creerBlocRepliable } from '../../os/bloc-repliable.js';
import { enteteListe, barreListe, boutonVue, phraseListe, boutonFiltres, selecteurTri } from '../crm/barre-liste.js';
import { creerPreferencesListe } from '../achatscommun/preferences-listes-ecran.js';
import { BULLE_VUE_ILLISIBLE } from '../achatscommun/vues-communes.js';
import { compteLecteur } from '../achatscommun/compte-lecteur.js';
import { construireCsv } from '../achatscommun/csv.js';
import { telechargerCsv } from '../achatscommun/telecharger-csv.js';
import { donnees, messageRefus } from './donnees.js';
import { VUES, VUE_DEPART, vueParId, lignesDeVue } from './vues-regles.js';
import { COLONNES, FILTRES_VIDES, TRI_DEPART, dateFr, dureeTexte, fichiersTexte, nomConcerne, moisCourant, filtrer, trier, colonnesFiltrees, nombreFiltres, lignesExport, SORTES } from './logique.js';
import { requeteDeEtat, etatDeRequete } from './adresse.js';
import { fenetreFiltres } from './filtres.js';
import { ligneEcheance, rangerFavoris, avisFavoris, suivreFavoris, lireFavoris } from './favoris.js';
import { fenetreEcheance } from './fenetres.js';
import { entetesListe, optionsTri, avecInfoColonnes, pastille, marqueTest, chargement, carteErreur, carteAcces, toastAnnuler, direErreur } from './commun.js';

export const routeDeVue = (vue) => (vue === VUE_DEPART ? 'echeances/liste' : `echeances/liste/${vue}`);
const EXPLICATION = 'Ce que ton entreprise doit renouveler, avec sa date de fin et ses PDF.';

export function rendreListe(conteneur, { vue = VUE_DEPART, requete = '' } = {}) {
  let vivant = true;
  let numero = 0;
  let prefsDemandees = false;
  let lu = null;
  let catalogue = null;
  let vueCourante = vue;
  let etat = etatDeRequete(requete);
  let filtres = etat.filtres;
  let tri = etat.tri;
  let recherche = etat.recherche;
  let requeteEcrite = requete;
  const page = h('div', { class: 'page page-liste page-echeances', dataset: { module: 'echeances' } });
  const zoneTitre = h('div', { class: 'titre-avec-aide zone-titre-vue' });
  const phrase = h('div', {});
  const zone = h('div', {});
  remplir(conteneur, page);

  const prefs = creerPreferencesListe({
    typeListe: 'echeances', colonnes: [...COLONNES], nomsFournis: VUES.map((v) => v.nom), raisonIllisible: BULLE_VUE_ILLISIBLE, colonneTriee: () => tri.critere, colonnesFiltrees: () => colonnesFiltrees(filtres),
    etatValide: (e) => e?.typeListe === 'echeances' && Boolean(vueParId(e.vue)), vueFournie: () => ({ id: vueCourante }),
    // Une vue enregistrée ne garde jamais « Concerne » (un nom de personne) : les préférences sont recopiées dans un journal lisible par n8n. La recherche n'est gardée par aucune vue.
    lireEtat: () => ({ typeListe: 'echeances', vue: vueCourante, filtresAjoutes: { ...filtres, concerne: '' }, recherche: '', tri: { ...tri }, page: null }),
  });
  prefs.ecouter(() => { if (vivant) dessiner(); });
  const finFavoris = suivreFavoris(page, () => dessiner());

  const boutonExport = h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'exporter' }, onclick: () => exporter() }, icone('download', { taille: 16 }), 'Exporter');
  const boutonPlus = () => (compteLecteur() ? null : h('button', { occupe: false, type: 'button', class: 'bouton bouton-principal', dataset: { action: 'ajouter-echeance' }, onclick: () => ajouter() }, icone('plus', { taille: 16 }), 'Échéance'));
  const filtresBouton = boutonFiltres({ auClic: () => { void ouvrirFiltres(); } });
  const choixTri = selecteurTri({ options: optionsTri(COLONNES), valeur: tri.critere, sens: tri.sens, surChangement: ({ critere, sens }) => { tri = { critere, sens }; changer(); } });
  const barre = barreListe({
    recherche: { placeholder: 'Rechercher une échéance', valeur: recherche, surSaisie: (v) => { recherche = v; changer(); } },
    elements: { filtres: filtresBouton.element, colonnes: avecInfoColonnes(prefs.bouton) },
  });
  const ligneTri = h('div', { class: 'ech-ligne-tri' }, choixTri.element);

  async function ajouter(prerempli = {}) {
    const id = await fenetreEcheance({ prerempli });
    if (id && vivant) await charger();
  }
  async function renouveler(l) {
    let fiche;
    try { fiche = await donnees.fiche(l.id); } catch (e) { direErreur(e); return; }
    const neuf = await fenetreEcheance({ renouveler: fiche });
    if (neuf && vivant) await charger();
  }

  function ecrireAdresse() {
    requeteEcrite = requeteDeEtat({ filtres, tri, recherche });
    remplacerAdresse(routeDeVue(vueCourante), { requete: requeteEcrite });
  }
  function changer() { ecrireAdresse(); dessiner(); }
  async function ouvrirFiltres(groupe = null) {
    const familles = [...new Set((lu?.fiches ?? []).map((f) => f.famille.nom))].sort((a, b) => a.localeCompare(b, 'fr'));
    const r = await fenetreFiltres(filtres, { familles, groupe });
    if (!r || !vivant) return;
    filtres = r;
    changer();
  }

  function choisirVue(id) {
    const perso = prefs.vuePerso(id);
    const fournie = vueParId(perso ? perso.etat.vue : id);
    if (!fournie) return;
    prefs.activer(perso);
    vueCourante = fournie.id;
    if (perso) { filtres = { ...FILTRES_VIDES, ...perso.etat.filtresAjoutes }; tri = { ...perso.etat.tri }; } else { filtres = { ...FILTRES_VIDES }; tri = { ...TRI_DEPART }; }
    choixTri.maj(optionsTri(COLONNES), tri.critere, tri.sens);
    requeteEcrite = requeteDeEtat({ filtres, tri, recherche });
    dessiner();
    naviguer(routeDeVue(vueCourante), { remplacer: true, requete: requeteEcrite });
  }

  let titreDessine = '';
  function majTitre() {
    const perso = prefs.active();
    const nom = perso?.nom ?? vueParId(vueCourante).nom;
    const signature = JSON.stringify([nom, prefs.groupeMesVues().vues.map((v) => v.nom)]);
    if (signature === titreDessine) return;
    titreDessine = signature;
    remplir(zoneTitre, boutonVue({ nom, courante: perso?.id ?? vueCourante, groupes: () => [{ titre: 'Vues fournies', vues: VUES.map((v) => ({ id: v.id, nom: v.nom })) }, prefs.groupeMesVues()],
      surChoix: choisirVue, surEnregistrer: () => { void prefs.enregistrerNouvelle(); }, surRetirer: (id) => { void prefs.retirer(id); } }), iconeInfo(EXPLICATION, 'Échéances'));
  }

  const premierJour = () => Boolean(lu?.aucune_fiche) && vueCourante === VUE_DEPART;
  const lignesAffichees = () => (lu ? rangerFavoris(trier(filtrer(lignesDeVue(vueCourante, lu, moisCourant()), filtres, recherche), tri), filtres, ligneEcheance.est) : []);

  function exporter() {
    const lignes = lignesAffichees();
    if (!lignes.length) return;
    const x = lignesExport(lignes);
    telechargerCsv(`echeances-${moisCourant()}.csv`, construireCsv(x.entetes, x.lignes));
  }

  function majPhrase(lignes) {
    phrase.hidden = !lu || lu.aucune_fiche;
    const n = lignes.length;
    const colonne = COLONNES.find((c) => c.id === tri.critere);
    const mot = vueCourante === 'manquantes' ? 'ligne' : 'échéance';
    const manquent = lu?.manquants?.length ?? 0;
    const p = phraseListe({ parties: [{ texte: String(n), gras: true }, { texte: ` ${mot}${n > 1 ? 's' : ''} · trié par ` }, { texte: colonne.libelle.toLowerCase(), gras: true }, { texte: ` ${tri.sens === 'asc' ? '↑' : '↓'} · vue : ${vueParId(vueCourante).phrase}` }] });
    if (manquent && vueCourante !== 'manquantes') p.append(' · ', h('a', { href: lien('echeances/liste/manquantes'), class: 'ech-texte-manque', dataset: { role: 'manquent' } }, `${manquent} manque${manquent > 1 ? 'nt' : ''}`));
    p.append(avisFavoris(filtres));
    if (lu?.tronque) p.append(' · la liste est coupée : seules les 2000 premières échéances sont là.');
    remplir(phrase, p);
  }

  const entetes = (colonnes) => entetesListe({ colonnes, tri, filtrees: colonnesFiltrees(filtres), surFiltre: (col) => { void ouvrirFiltres(col); }, surTri: (critere) => {
    tri = { critere, sens: tri.critere === critere && tri.sens === 'asc' ? 'desc' : 'asc' };
    choixTri.maj(optionsTri(COLONNES), tri.critere, tri.sens);
    changer();
  } });

  const cellules = {
    echeance: (l) => [l.document.nom, marqueTest(l), l.document.duree_mois ? h('span', { class: 'aide ech-sous' }, dureeTexte(l.document.duree_mois)) : null],
    famille: (l) => l.famille.nom,
    concerne: (l) => (l.manquant && l.concerne.sorte !== 'entreprise' && !l.concerne.nom ? SORTES[l.concerne.sorte] : nomConcerne(l.concerne)),
    date_fin: (l) => (l.sans_fin ? 'Sans fin' : l.date_fin ? dateFr(l.date_fin) : valeurManquante(l.manquant ? 'Aucune échéance enregistrée pour ce document.' : 'La date de fin n’est pas renseignée.', 'Date de fin')),
    afaire: (l) => pastille(l),
    fichiers: (l) => h('span', { class: l.nb_fichiers ? '' : 'aide' }, fichiersTexte(l.nb_fichiers)),
  };

  function tableau(lignes) {
    const colonnes = prefs.ids().map((id) => COLONNES.find((c) => c.id === id)).filter(Boolean);
    const action = !compteLecteur() && (vueCourante === 'a-traiter' || vueCourante === 'manquantes');
    return h('div', { class: 'zone-tableau' }, h('table', { class: 'tableau tableau-echeances' },
      h('thead', {}, h('tr', {}, entetes(colonnes), action ? h('th', { scope: 'col', class: 'col-action' }, h('span', { class: 'sr-only' }, 'Geste')) : null)),
      h('tbody', {}, lignes.map((l) => h('tr', { class: `ligne-liste${l.manquant ? '' : ' ligne-ouvrable'}${l.finFavoris ? ' ech-fin-favoris' : ''}`, dataset: { id: l.id },
        onclick: (e) => { if (!l.manquant && !e.target.closest('a, button, input')) naviguer(`echeances/fiche/${l.id}`); } },
        colonnes.map((c) => h('td', { dataset: { colonne: c.id } }, c.id === 'echeance' && !l.manquant ? h('div', { class: 'ech-nom-etoile' }, h('a', { href: lien(`echeances/fiche/${l.id}`), class: 'cellule-nom' }, cellules.echeance(l)), ligneEcheance.etoile(l)) : cellules[c.id](l))),
        action ? h('td', { class: 'col-action' }, h('button', { occupe: false, type: 'button', class: 'ech-lien ech-lien-or', dataset: { action: l.manquant ? 'ajouter-manquante' : 'renouveler-ligne' },
          onclick: () => (l.manquant ? ajouter({ documentId: l.document.id, cible: l.concerne.id ? { id: l.concerne.id, nom: l.concerne.nom } : null }) : renouveler(l)) }, l.manquant ? '+ Ajouter' : 'Renouveler')) : null)))));
  }

  const vide = (role, ...contenu) => h('div', { class: 'etat-vide carte-section', role: 'status', dataset: { etat: role } }, ...contenu);

  function ecranDepart() {
    const blocs = (catalogue?.familles ?? []).filter((f) => f.active).map((f) => {
      const docs = f.documents.filter((d) => d.actif);
      if (!docs.length) return null;
      const bloc = creerBlocRepliable({ ecran: 'echeances-depart', cle: f.id, titre: f.nom, ouvertParDefaut: true, role: 'famille-depart', classe: 'carte-section' });
      bloc.mettre({ corps: h('ul', { class: 'ech-depart' }, docs.map((d) => h('li', { dataset: { document: d.id } }, h('span', {}, d.nom, d.duree_mois ? h('span', { class: 'aide ech-sous' }, dureeTexte(d.duree_mois)) : null),
        compteLecteur() ? null : h('span', { class: 'ech-depart-gestes' },
          h('button', { type: 'button', occupe: false, class: 'ech-lien ech-lien-or', dataset: { action: 'ajouter-depart' }, onclick: () => ajouter({ documentId: d.id }) }, '+ Ajouter'),
          h('button', { type: 'button', class: 'ech-lien ech-lien-or', dataset: { action: 'pas-concerne' }, onclick: () => pasConcerne(d) }, 'Pas concerné'))))) });
      return bloc.element;
    }).filter(Boolean);
    return h('div', { class: 'pile', dataset: { role: 'premier-jour' } },
      h('div', {}, h('h2', {}, 'Voici les documents que la loi demande à ton entreprise'), h('p', { class: 'aide' }, 'Ajoute ceux que tu as. Dis « Pas concerné » pour les autres : rien n’est supprimé.')),
      blocs.length ? blocs : vide('vide', h('p', {}, 'Aucune échéance pour l’instant. Ajoute la première avec le bouton « + Échéance ».'), boutonPlus()));
  }

  async function pasConcerne(d) {
    try { await donnees.activer('document', d.id, false); } catch (e) { direErreur(e); return; }
    toastAnnuler('Désactivé', () => donnees.activer('document', d.id, true), () => { if (vivant) void charger(); });
    if (vivant) await charger();
  }

  function dessiner() {
    if (!vivant || !lu) return;
    majTitre();
    const lignes = lignesAffichees();
    filtresBouton.majCompte(nombreFiltres(filtres));
    boutonExport.disabled = lignes.length === 0;
    majPhrase(lignes);
    barre.element.hidden = premierJour();
    ligneTri.hidden = premierJour();
    if (premierJour()) { remplir(zone, ecranDepart()); return; }
    if (lu.aucune_fiche && vueCourante !== 'manquantes') { remplir(zone, vide('vide', h('p', {}, 'Aucune échéance pour l’instant. Ajoute la première avec le bouton « + Échéance ».'), boutonPlus())); return; }
    if (!lignes.length) {
      const total = lignesDeVue(vueCourante, lu, moisCourant()).length;
      if (total === 0 && vueCourante === 'a-traiter') {
        const manquent = lu.manquants.length;
        remplir(zone, vide('rien-a-traiter', h('p', { class: 'ech-zero' }, '0 ✓'), h('p', {}, manquent ? 'Rien à renouveler pour l’instant.' : 'Rien à traiter : tout est à jour.'),
          manquent ? h('a', { href: lien('echeances/liste/manquantes'), class: 'ech-texte-manque' }, `${manquent} manque${manquent > 1 ? 'nt' : ''}`) : null));
        return;
      }
      if (total === 0) { remplir(zone, vide('vide-vue', h('p', {}, 'Aucune échéance dans cette vue.'))); return; }
      remplir(zone, vide('sans-resultat', h('p', {}, 'Aucune échéance ne correspond à ta recherche.'), h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'tout-effacer' }, onclick: () => {
        recherche = ''; filtres = { ...FILTRES_VIDES }; barre.champ.value = ''; changer();
      } }, 'Tout effacer')));
      return;
    }
    remplir(zone, tableau(lignes));
  }

  const entete = () => { majTitre(); return enteteListe({ titre: zoneTitre, actions: [boutonExport] }); };

  async function charger() {
    const n = ++numero;
    if (!lu) remplir(page, entete(), chargement());
    try {
      const acces = (await verifierAcces()).etat;
      if (!vivant || n !== numero) return;
      if (acces !== 'connecte') { remplir(page, entete(), carteAcces(acces, () => charger())); return; }
      if (!prefsDemandees) { prefsDemandees = true; prefs.charger(); } // après l'accès : avant, la connexion n'est pas encore réglée
      const liste = await donnees.liste();
      const cat = liste.aucune_fiche ? await donnees.catalogue() : null;
      if (!vivant || n !== numero) return;
      lu = liste;
      catalogue = cat;
      lireFavoris();
    } catch (e) {
      if (!vivant || n !== numero) return;
      lu = null;
      boutonExport.disabled = true;
      remplir(page, entete(), carteErreur(e, 'Les échéances n’ont pas pu être lues.', () => charger()));
      if (e?.message) console.warn('Échéances : lecture impossible', messageRefus(e));
      return;
    }
    // Compteur du menu : jamais de coche verte tant qu'aucune échéance n'existe.
    if (!lu.aucune_fiche) annoncerCompteur('echeances.a-traiter', lu.fiches.filter((f) => f.a_traiter).length);
    if (!page.contains(zone)) { titreDessine = ''; remplir(page, entete(), phrase, barre.element, ligneTri, zone); }
    dessiner();
  }

  boutonExport.disabled = true;
  void charger();
  return {
    page,
    arreter: () => { vivant = false; finFavoris(); prefs.arreter(); },
    recharger: () => charger(),
    requeteEcrite: () => requeteEcrite,
    /** L'adresse a changé (menu, Retour, lien) : la vue et l'état suivent, sans remonter l'écran. */
    regler(nouvelle, nouvelleRequete) {
      if (nouvelle === vueCourante && nouvelleRequete === requeteEcrite) return;
      vueCourante = nouvelle;
      const e = etatDeRequete(nouvelleRequete);
      filtres = e.filtres; tri = e.tri; recherche = e.recherche; barre.champ.value = recherche; requeteEcrite = nouvelleRequete;
      prefs.activer(null);
      choixTri.maj(optionsTri(COLONNES), tri.critere, tri.sens);
      dessiner();
    },
  };
}
