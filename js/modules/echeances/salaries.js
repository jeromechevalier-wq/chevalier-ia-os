// Module Échéances (E2) : la liste « Salariés », au gabarit des listes (vues, colonnes, filtres, tri dans l'adresse).
import { h, icone, remplir, dialogue, iconeInfo } from '../../os/ui.js';
import { naviguer, remplacerAdresse, lien } from '../../os/router.js';
import { verifierAcces } from '../../os/acces-base.js';
import { groupeContient, groupeOuiNon, amenerGroupe } from '../../os/filtres-colonnes.js';
import { enteteListe, barreListe, boutonVue, phraseListe, boutonFiltres, selecteurTri } from '../crm/barre-liste.js';
import { creerPreferencesListe } from '../achatscommun/preferences-listes-ecran.js';
import { BULLE_VUE_ILLISIBLE } from '../achatscommun/vues-communes.js';
import { compteLecteur } from '../achatscommun/compte-lecteur.js';
import { construireCsv } from '../achatscommun/csv.js';
import { telechargerCsv } from '../achatscommun/telecharger-csv.js';
import { donnees } from './donnees.js';
import { COLONNES_SALARIES, FILTRES_SALARIES_VIDES, TRI_SALARIES, VUES_SALARIES, vueSalariesParId, lignesSalaries, texteAJour, texteRenouveler, filtrerSalaries, trierSalaries,
  colonnesFiltreesSalaries, deLaVueSalaries, lignesExportSalaries } from './salaries-logique.js';
import { requeteDeSalaries, etatDeSalaries } from './adresse.js';
import { entetesListe, optionsTri as optionsColonnes, avecInfoColonnes, chargement, carteErreur, carteAcces } from './commun.js';
import { fenetreSalarieNeuf } from './salaries-creer.js';
import { salarie, rangerFavoris, avisFavoris, suivreFavoris, lireFavoris, groupeMesFavoris } from './favoris.js';

export const routeSalaries = (vue) => (vue === 'tous' ? 'echeances/salaries' : `echeances/salaries/${vue}`);
// Le tri de départ se dit « Ce qui manque » (dessin validé) ; la colonne s'appelle « Il manque ».
const optionsTri = (colonnes) => optionsColonnes(colonnes).map((o) => (o.id === 'manque' ? { ...o, libelle: 'Ce qui manque' } : o));
const EXPLICATION = 'Tes salariés (ceux de tes Personnes), avec les documents qui manquent et ceux à renouveler.';

async function fenetreFiltresSalaries(filtres, { groupe = null } = {}) {
  let b = { ...FILTRES_SALARIES_VIDES, ...filtres };
  const poser = (c) => { b = { ...b, ...c }; };
  const contient = (cle, libelle) => groupeContient({ cle, libelle, valeur: b[cle], surChange: (v) => poser({ [cle]: v }) });
  const corps = h('div', { class: 'pile filtres-corps' }, groupeMesFavoris(b.favoris, (v) => poser({ favoris: v })), contient('salarie', 'Salarié'), contient('poste', 'Poste'),
    groupeOuiNon({ cle: 'ajour', libelle: 'À jour', valeur: b.ajour, choix: [['', 'Tous'], ['oui', 'Rien ne manque'], ['non', 'Il manque']], surChange: (v) => poser({ ajour: v }) }),
    contient('manque', 'Il manque'), contient('renouveler', 'À renouveler'));
  const r = await dialogue({ titre: 'Filtres', classe: 'dialogue-formulaire dialogue-filtres', contenu: corps,
    boutons: [{ libelle: 'Tout effacer', valeur: 'effacer' }, { libelle: 'Appliquer', valeur: 'appliquer', style: 'principal' }],
    auMontage: groupe ? () => amenerGroupe(corps, groupe) : undefined });
  if (r === 'effacer') return { ...FILTRES_SALARIES_VIDES };
  return r === 'appliquer' ? b : null;
}

export function rendreSalaries(conteneur, { vue = 'tous', requete = '' } = {}) {
  let vivant = true;
  let numero = 0;
  let toutes = null;
  let prefsDemandees = false;
  let vueCourante = vue;
  let etat = etatDeSalaries(requete);
  let filtres = etat.filtres;
  let tri = etat.tri;
  let recherche = etat.recherche;
  let requeteEcrite = requete;
  const page = h('div', { class: 'page page-liste page-echeances-salaries', dataset: { module: 'echeances' } });
  const zoneTitre = h('div', { class: 'titre-avec-aide zone-titre-vue' });
  const phrase = h('div', {});
  const zone = h('div', {});
  remplir(conteneur, page);

  const prefs = creerPreferencesListe({
    typeListe: 'echeances-salaries', colonnes: [...COLONNES_SALARIES], nomsFournis: VUES_SALARIES.map((v) => v.nom), raisonIllisible: BULLE_VUE_ILLISIBLE, colonneTriee: () => tri.critere, colonnesFiltrees: () => colonnesFiltreesSalaries(filtres),
    etatValide: (e) => e?.typeListe === 'echeances-salaries' && Boolean(vueSalariesParId(e.vue)), vueFournie: () => ({ id: vueCourante }),
    // Une vue enregistrée ne garde ni la recherche ni les filtres « Salarié » et « Poste » : les préférences sont recopiées dans un journal que les automatisations peuvent lire.
    lireEtat: () => ({ typeListe: 'echeances-salaries', vue: vueCourante, filtresAjoutes: { ...filtres, salarie: '', poste: '' }, recherche: '', tri: { ...tri }, page: null }),
  });
  prefs.ecouter(() => { if (vivant) dessiner(); });
  const finFavoris = suivreFavoris(page, () => dessiner());

  const boutonExport = h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'exporter' }, onclick: () => exporter() }, icone('download', { taille: 16 }), 'Exporter');
  const boutonPlus = () => (compteLecteur() ? null : h('button', { occupe: false, type: 'button', class: 'bouton bouton-principal', dataset: { action: 'ajouter-salarie' }, onclick: async () => { if (await fenetreSalarieNeuf({ avecPoste: true })) await charger(); } }, icone('plus', { taille: 16 }), 'Salarié'));
  const filtresBouton = boutonFiltres({ auClic: () => { void ouvrirFiltres(); } });
  const choixTri = selecteurTri({ options: optionsTri(COLONNES_SALARIES), valeur: tri.critere, sens: tri.sens, surChangement: ({ critere, sens }) => { tri = { critere, sens }; changer(); } });
  const barre = barreListe({
    recherche: { placeholder: 'Rechercher un salarié', valeur: recherche, surSaisie: (v) => { recherche = v; changer(); } },
    elements: { filtres: filtresBouton.element, colonnes: avecInfoColonnes(prefs.bouton) },
  });
  const ligneTri = h('div', { class: 'ech-ligne-tri' }, choixTri.element);

  function changer() {
    requeteEcrite = requeteDeSalaries({ filtres, tri, recherche });
    remplacerAdresse(routeSalaries(vueCourante), { requete: requeteEcrite });
    dessiner();
  }
  async function ouvrirFiltres(groupe = null) {
    const r = await fenetreFiltresSalaries(filtres, { groupe });
    if (!r || !vivant) return;
    filtres = r;
    changer();
  }
  function choisirVue(id) {
    const perso = prefs.vuePerso(id);
    const fournie = vueSalariesParId(perso ? perso.etat.vue : id);
    if (!fournie) return;
    prefs.activer(perso);
    vueCourante = fournie.id;
    if (perso) { filtres = { ...FILTRES_SALARIES_VIDES, ...perso.etat.filtresAjoutes }; tri = { ...perso.etat.tri }; } else { filtres = { ...FILTRES_SALARIES_VIDES }; tri = { ...TRI_SALARIES }; }
    choixTri.maj(optionsTri(COLONNES_SALARIES), tri.critere, tri.sens);
    requeteEcrite = requeteDeSalaries({ filtres, tri, recherche });
    dessiner();
    naviguer(routeSalaries(vueCourante), { remplacer: true, requete: requeteEcrite });
  }

  let titreDessine = '';
  function majTitre() {
    const perso = prefs.active();
    const nom = perso?.nom ?? vueSalariesParId(vueCourante).nom;
    const signature = JSON.stringify([nom, prefs.groupeMesVues().vues.map((v) => v.nom)]);
    if (signature === titreDessine) return;
    titreDessine = signature;
    remplir(zoneTitre, boutonVue({ nom, courante: perso?.id ?? vueCourante, groupes: () => [{ titre: 'Vues fournies', vues: VUES_SALARIES.map((v) => ({ id: v.id, nom: v.nom })) }, prefs.groupeMesVues()],
      surChoix: choisirVue, surEnregistrer: () => { void prefs.enregistrerNouvelle(); }, surRetirer: (id) => { void prefs.retirer(id); } }), iconeInfo(EXPLICATION, 'Salariés'));
  }

  const lignes = () => rangerFavoris(trierSalaries(filtrerSalaries(deLaVueSalaries(vueCourante, toutes ?? []), filtres, recherche), tri), filtres, salarie.est);

  function exporter() {
    const l = lignes();
    if (!l.length) return;
    const x = lignesExportSalaries(l);
    telechargerCsv('salaries.csv', construireCsv(x.entetes, x.lignes));
  }

  const cellules = {
    salarie: (l) => h('div', { class: 'ech-nom-etoile' }, h('a', { href: lien(`echeances/salarie/${l.id}`), class: 'cellule-nom' }, l.nom), salarie.etoile(l)),
    poste: (l) => l.poste || h('span', { class: 'aide' }, 'Aucun'),
    ajour: (l) => texteAJour(l),
    manque: (l) => (l.manquants.length ? l.manquants.map((d) => h('span', { class: 'ech-pastille ech-manque' }, d)) : h('span', { class: 'ech-pastille ech-rien' }, 'Rien')),
    renouveler: (l) => (l.renouveler.length ? l.renouveler.map((r) => h('span', { class: `ech-pastille ech-${r.etat === 'expire' ? 'expire' : 'bientot'}`, dataset: { role: 'a-renouveler' } }, `${r.etat === 'expire' ? '⚠ ' : ''}${texteRenouveler(r)}`)) : h('span', { class: 'ech-pastille ech-rien' }, 'Rien')),
  };

  function tableau(l) {
    const colonnes = prefs.ids().map((id) => COLONNES_SALARIES.find((c) => c.id === id)).filter(Boolean);
    return h('div', { class: 'zone-tableau' }, h('table', { class: 'tableau tableau-salaries' },
      h('thead', {}, h('tr', {}, entetesListe({ colonnes, tri, filtrees: colonnesFiltreesSalaries(filtres), surFiltre: (col) => { void ouvrirFiltres(col); }, surTri: (critere) => {
        tri = { critere, sens: tri.critere === critere && tri.sens === 'asc' ? 'desc' : 'asc' };
        choixTri.maj(optionsTri(COLONNES_SALARIES), tri.critere, tri.sens);
        changer();
      } }))),
      h('tbody', {}, l.map((s) => h('tr', { class: `ligne-liste ligne-ouvrable${s.finFavoris ? ' ech-fin-favoris' : ''}`, dataset: { id: s.id }, onclick: (e) => { if (!e.target.closest('a, button, input')) naviguer(`echeances/salarie/${s.id}`); } },
        colonnes.map((c) => h('td', { dataset: { colonne: c.id } }, cellules[c.id](s))))))));
  }

  const vide = (role, ...contenu) => h('div', { class: 'etat-vide carte-section', role: 'status', dataset: { etat: role } }, ...contenu);

  function dessiner() {
    if (!vivant || !toutes) return;
    majTitre();
    const l = lignes();
    filtresBouton.majCompte(colonnesFiltreesSalaries(filtres).length + (filtres.favoris ? 1 : 0));
    boutonExport.disabled = !l.length;
    const n = l.length;
    const colonne = COLONNES_SALARIES.find((c) => c.id === tri.critere);
    remplir(phrase, phraseListe({ parties: [{ texte: String(n), gras: true }, { texte: ` salarié${n > 1 ? 's' : ''} · trié par ` }, { texte: tri.critere === 'manque' ? 'ce qui manque' : colonne.libelle.toLowerCase(), gras: true }, { texte: ` ${tri.sens === 'asc' ? '↑' : '↓'} · vue : ${vueSalariesParId(vueCourante).phrase}${avisFavoris(filtres)}` }] }));
    if (l.length) { remplir(zone, tableau(l)); return; }
    if (!toutes.length) { remplir(zone, vide('vide', h('p', {}, 'Aucun salarié pour l’instant. Ajoute le premier avec « + Salarié ».'), boutonPlus())); return; }
    if (deLaVueSalaries(vueCourante, toutes).length) {
      remplir(zone, vide('sans-resultat', h('p', {}, 'Aucun salarié ne correspond à ta recherche.'), h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'tout-effacer' }, onclick: () => {
        recherche = ''; filtres = { ...FILTRES_SALARIES_VIDES }; barre.champ.value = ''; changer();
      } }, 'Tout effacer')));
      return;
    }
    remplir(zone, vide('vide-vue', h('p', {}, 'Aucun salarié dans cette vue.')));
  }

  const entete = () => { majTitre(); return enteteListe({ titre: zoneTitre, actions: [boutonExport] }); };

  async function charger() {
    const n = ++numero;
    if (!toutes) remplir(page, entete(), chargement());
    try {
      const acces = (await verifierAcces()).etat;
      if (!vivant || n !== numero) return;
      if (acces !== 'connecte') { remplir(page, entete(), carteAcces(acces, () => charger())); return; }
      if (!prefsDemandees) { prefsDemandees = true; prefs.charger(); }
      // La liste des échéances donne les dates de « À renouveler » et, à la première utilisation, pose les documents de départ (sans eux, « à jour » serait faux).
      const liste = await donnees.liste();
      const r = await donnees.salaries();
      if (!vivant || n !== numero) return;
      toutes = lignesSalaries(r.salaries, liste.fiches);
      lireFavoris();
    } catch (e) {
      if (vivant && n === numero) { toutes = null; boutonExport.disabled = true; remplir(page, entete(), carteErreur(e, 'Les salariés n’ont pas pu être lus.', () => charger())); }
      return;
    }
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
    regler(nouvelle, nouvelleRequete) {
      if (nouvelle === vueCourante && nouvelleRequete === requeteEcrite) return;
      vueCourante = nouvelle;
      const e = etatDeSalaries(nouvelleRequete);
      filtres = e.filtres; tri = e.tri; recherche = e.recherche; barre.champ.value = recherche; requeteEcrite = nouvelleRequete;
      prefs.activer(null);
      choixTri.maj(optionsTri(COLONNES_SALARIES), tri.critere, tri.sens);
      dessiner();
    },
  };
}
