// Module Échéances : « Véhicules et matériel », au gabarit des listes (vues, colonnes, filtres, tri dans l'adresse). On désactive, on ne supprime jamais.
import { h, icone, remplir, dialogue, iconeInfo } from '../../os/ui.js';
import { naviguer, remplacerAdresse, lien } from '../../os/router.js';
import { verifierAcces } from '../../os/acces-base.js';
import { enteteListe, barreListe, boutonVue, phraseListe, boutonFiltres, selecteurTri } from '../crm/barre-liste.js';
import { creerPreferencesListe } from '../achatscommun/preferences-listes-ecran.js';
import { BULLE_VUE_ILLISIBLE } from '../achatscommun/vues-communes.js';
import { compteLecteur } from '../achatscommun/compte-lecteur.js';
import { construireCsv } from '../achatscommun/csv.js';
import { telechargerCsv } from '../achatscommun/telecharger-csv.js';
import { donnees, messageRefus } from './donnees.js';
import { TYPES_OBJETS, COLONNES_MATERIEL, FILTRES_MATERIEL_VIDES, TRI_MATERIEL, dateFr, aFaire, filtrerObjets, trierObjets, colonnesFiltreesMateriel, texteAFaireObjet } from './logique.js';
import { requeteDeMateriel, etatDeMateriel } from './adresse.js';
import { fenetreFiltresMateriel } from './filtres.js';
import { fenetreObjetNeuf } from './fenetres.js';
import { objet, rangerFavoris, avisFavoris, suivreFavoris, lireFavoris } from './favoris.js';
import { entetesListe, optionsTri, avecInfoColonnes, chargement, carteErreur, carteAcces, champ, direErreur } from './commun.js';

export const VUES_MATERIEL = Object.freeze([
  { id: 'tout', nom: 'Tout le matériel', phrase: 'tout le matériel' },
  { id: 'a-traiter', nom: 'À traiter', phrase: 'à traiter' },
  { id: 'desactives', nom: 'Désactivés', phrase: 'désactivés' },
]);
const vueFournie = (id) => VUES_MATERIEL.find((v) => v.id === id) ?? null;
export const routeMateriel = (vue) => (vue === 'tout' ? 'echeances/materiel' : `echeances/materiel/${vue}`);
const EXPLICATION = 'Tes véhicules, engins, matériels et locaux, avec leur prochaine échéance.';

export function rendreMateriel(conteneur, { vue = 'tout', requete = '' } = {}) {
  let vivant = true;
  let numero = 0;
  let objets = null;
  let prefsDemandees = false;
  let vueCourante = vue;
  let etat = etatDeMateriel(requete);
  let filtres = etat.filtres;
  let tri = etat.tri;
  let recherche = etat.recherche;
  let requeteEcrite = requete;
  const page = h('div', { class: 'page page-liste page-echeances-materiel', dataset: { module: 'echeances' } });
  const zoneTitre = h('div', { class: 'titre-avec-aide zone-titre-vue' });
  const phrase = h('div', {});
  const zone = h('div', {});
  remplir(conteneur, page);

  const prefs = creerPreferencesListe({
    typeListe: 'echeances-materiel', colonnes: [...COLONNES_MATERIEL], nomsFournis: VUES_MATERIEL.map((v) => v.nom), raisonIllisible: BULLE_VUE_ILLISIBLE, colonneTriee: () => tri.critere, colonnesFiltrees: () => colonnesFiltreesMateriel(filtres),
    etatValide: (e) => e?.typeListe === 'echeances-materiel' && Boolean(vueFournie(e.vue)), vueFournie: () => ({ id: vueCourante }),
    lireEtat: () => ({ typeListe: 'echeances-materiel', vue: vueCourante, filtresAjoutes: { ...filtres }, recherche, tri: { ...tri }, page: null }),
  });
  prefs.ecouter(() => { if (vivant) dessiner(); });
  const finFavoris = suivreFavoris(page, () => dessiner());

  const boutonExport = h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'exporter' }, onclick: () => exporter() }, icone('download', { taille: 16 }), 'Exporter');
  const boutonPlus = () => (compteLecteur() ? null : h('button', { occupe: false, type: 'button', class: 'bouton bouton-principal', dataset: { action: 'ajouter-materiel' }, onclick: async () => { if (await fenetreObjetNeuf()) await charger(); } }, icone('plus', { taille: 16 }), 'Véhicule ou matériel'));
  const filtresBouton = boutonFiltres({ auClic: () => { void ouvrirFiltres(); } });
  const choixTri = selecteurTri({ options: optionsTri(COLONNES_MATERIEL), valeur: tri.critere, sens: tri.sens, surChangement: ({ critere, sens }) => { tri = { critere, sens }; changer(); } });
  const barre = barreListe({
    recherche: { placeholder: 'Rechercher un véhicule ou un matériel', valeur: recherche, surSaisie: (v) => { recherche = v; changer(); } },
    elements: { filtres: filtresBouton.element, colonnes: avecInfoColonnes(prefs.bouton) },
  });
  const ligneTri = h('div', { class: 'ech-ligne-tri' }, choixTri.element);

  function changer() {
    requeteEcrite = requeteDeMateriel({ filtres, tri, recherche });
    remplacerAdresse(routeMateriel(vueCourante), { requete: requeteEcrite });
    dessiner();
  }
  async function ouvrirFiltres(groupe = null) {
    const r = await fenetreFiltresMateriel(filtres, { groupe });
    if (!r || !vivant) return;
    filtres = r;
    changer();
  }
  function choisirVue(id) {
    const perso = prefs.vuePerso(id);
    const fournie = vueFournie(perso ? perso.etat.vue : id);
    if (!fournie) return;
    prefs.activer(perso);
    vueCourante = fournie.id;
    if (perso) { filtres = { ...FILTRES_MATERIEL_VIDES, ...perso.etat.filtresAjoutes }; tri = { ...perso.etat.tri }; } else { filtres = { ...FILTRES_MATERIEL_VIDES }; tri = { ...TRI_MATERIEL }; }
    choixTri.maj(optionsTri(COLONNES_MATERIEL), tri.critere, tri.sens);
    requeteEcrite = requeteDeMateriel({ filtres, tri, recherche });
    dessiner();
    naviguer(routeMateriel(vueCourante), { remplacer: true, requete: requeteEcrite });
  }

  let titreDessine = '';
  function majTitre() {
    const perso = prefs.active();
    const nom = perso?.nom ?? vueFournie(vueCourante).nom;
    const signature = JSON.stringify([nom, prefs.groupeMesVues().vues.map((v) => v.nom)]);
    if (signature === titreDessine) return;
    titreDessine = signature;
    remplir(zoneTitre, boutonVue({ nom, courante: perso?.id ?? vueCourante, groupes: () => [{ titre: 'Vues fournies', vues: VUES_MATERIEL.map((v) => ({ id: v.id, nom: v.nom })) }, prefs.groupeMesVues()],
      surChoix: choisirVue, surEnregistrer: () => { void prefs.enregistrerNouvelle(); }, surRetirer: (id) => { void prefs.retirer(id); } }), iconeInfo(EXPLICATION, 'Véhicules et matériel'));
  }

  const deLaVue = () => (objets ?? []).filter((o) => (vueCourante === 'desactives' ? !o.actif : o.actif && (vueCourante !== 'a-traiter' || o.a_traiter.length > 0)));
  const lignes = () => rangerFavoris(trierObjets(filtrerObjets(deLaVue(), filtres, recherche), tri), filtres, objet.est);

  function exporter() {
    const l = lignes();
    if (!l.length) return;
    telechargerCsv('vehicules-et-materiel.csv', construireCsv(['Nom', 'Type', 'Plaque', 'Prochaine échéance', 'À faire', 'Remarque'],
      l.map((o) => [o.nom, TYPES_OBJETS[o.type], o.plaque ?? '', o.prochaine ? dateFr(o.prochaine.date_fin) : '', texteAFaireObjet(o), o.prochaine ? '' : 'Aucune échéance avec une date'])));
  }

  let lecture = false; // la fenêtre attend le serveur : un double clic en ouvrait deux, la seconde remettait les anciennes valeurs
  async function ouvrirObjet(o) {
    if (lecture) return;
    lecture = true;
    let liste = [];
    try { liste = (await donnees.liste()).fiches.filter((f) => f.concerne.id === o.id && f.etat !== 'retiree' && f.etat !== 'remplacee'); } catch (e) { direErreur(e); return; } finally { lecture = false; }
    const lecteur = compteLecteur();
    const nom = h('input', { type: 'text', class: 'champ', value: o.nom, maxlength: '120', disabled: lecteur, 'aria-label': 'Nom', dataset: { cle: 'nom' } });
    const type = h('select', { class: 'champ', 'aria-label': 'Type', disabled: lecteur }, Object.entries(TYPES_OBJETS).map(([v, t]) => h('option', { value: v }, t)));
    type.value = o.type;
    const plaque = h('input', { type: 'text', class: 'champ', value: o.plaque ?? '', maxlength: '20', disabled: lecteur, 'aria-label': 'Plaque', dataset: { cle: 'plaque' } });
    const actif = h('input', { type: 'checkbox', checked: o.actif, disabled: lecteur, dataset: { cle: 'actif' } });
    const cNom = champ('Nom', nom, { role: 'nom' });
    const cPlaque = champ('Plaque', plaque, { role: 'plaque' });
    const majPlaque = () => { cPlaque.element.hidden = type.value !== 'vehicule'; };
    type.addEventListener('change', majPlaque);
    majPlaque();
    const liens = h('div', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, 'Échéances'), liste.length ? h('ul', { class: 'ech-liens', dataset: { role: 'echeances-objet' } }, liste.map((f) => h('li', {},
      h('a', { href: lien(`echeances/fiche/${f.id}`), onclick: (ev) => { ev.preventDefault(); document.querySelector('.dialogue-objet [aria-label="Fermer"]')?.click(); naviguer(`echeances/fiche/${f.id}`); } }, f.document.nom),
      h('span', { class: 'aide' }, ` · ${f.sans_fin ? 'sans fin' : dateFr(f.date_fin)} · ${aFaire(f).texte}`)))) : h('p', { class: 'aide' }, 'Aucune pour l’instant.'));
    const boutons = lecteur ? [{ libelle: 'Fermer', valeur: null }] : [{ libelle: 'Annuler', valeur: null }, { libelle: 'Enregistrer', valeur: 'ok', style: 'principal', avantFermeture: async () => {
      cNom.dire(''); cPlaque.dire('');
      if (!nom.value.trim()) { cNom.dire('Donne un nom.'); return false; }
      try { await donnees.reglerObjet(o.id, { nom: nom.value.trim(), type: type.value, plaque: type.value === 'vehicule' ? (plaque.value.trim() || null) : null, actif: actif.checked }); } catch (e) {
        (e?.codeServeur === 'plaque_sans_vehicule' ? cPlaque : cNom).dire(messageRefus(e)); return false;
      }
      return true;
    } }];
    const r = await dialogue({ titre: o.nom, classe: 'dialogue-formulaire dialogue-objet', contenu: h('div', { class: 'pile' }, cNom.element, champ('Type', type).element, cPlaque.element,
      h('label', { class: 'case' }, actif, 'Actif'), h('p', { class: 'aide' }, 'Désactiver le retire des listes ; rien n’est supprimé.'), liens), boutons });
    if (r === 'ok' && vivant) await charger();
  }

  const cellules = {
    nom: (o) => h('div', { class: 'ech-nom-etoile' }, h('button', { type: 'button', class: 'ech-lien cellule-nom', occupe: false, onclick: () => ouvrirObjet(o) }, o.nom), objet.etoile(o)),
    type: (o) => TYPES_OBJETS[o.type],
    plaque: (o) => o.plaque ?? h('span', { class: 'aide' }, 'Sans'),
    prochaine: (o) => (o.prochaine ? dateFr(o.prochaine.date_fin) : h('span', { class: 'aide' }, 'Aucune')),
    afaire: (o) => (o.a_traiter.length ? o.a_traiter.map((x) => h('span', { class: `ech-pastille ech-${x.etat === 'expire' ? 'expire' : 'bientot'}`, dataset: { role: 'a-faire' } }, `${x.etat === 'expire' ? '⚠ ' : ''}${x.document}`)) : h('span', { class: 'ech-pastille ech-rien' }, 'Rien')),
  };

  function tableau(l) {
    const colonnes = prefs.ids().map((id) => COLONNES_MATERIEL.find((c) => c.id === id)).filter(Boolean);
    return h('div', { class: 'zone-tableau' }, h('table', { class: 'tableau tableau-materiel' },
      h('thead', {}, h('tr', {}, entetesListe({ colonnes, tri, filtrees: colonnesFiltreesMateriel(filtres), surFiltre: (col) => { void ouvrirFiltres(col); }, surTri: (critere) => {
        tri = { critere, sens: tri.critere === critere && tri.sens === 'asc' ? 'desc' : 'asc' };
        choixTri.maj(optionsTri(COLONNES_MATERIEL), tri.critere, tri.sens);
        changer();
      } }))),
      h('tbody', {}, l.map((o) => h('tr', { class: `ligne-liste ligne-ouvrable${o.finFavoris ? ' ech-fin-favoris' : ''}`, dataset: { id: o.id }, onclick: (e) => { if (!e.target.closest('button')) void ouvrirObjet(o); } },
        colonnes.map((c) => h('td', { dataset: { colonne: c.id } }, cellules[c.id](o))))))));
  }

  const vide = (role, ...contenu) => h('div', { class: 'etat-vide carte-section', role: 'status', dataset: { etat: role } }, ...contenu);

  function dessiner() {
    if (!vivant || !objets) return;
    majTitre();
    const l = lignes();
    filtresBouton.majCompte(colonnesFiltreesMateriel(filtres).length + (filtres.favoris ? 1 : 0));
    boutonExport.disabled = !l.length;
    const n = l.length;
    const colonne = COLONNES_MATERIEL.find((c) => c.id === tri.critere);
    remplir(phrase, phraseListe({ parties: [{ texte: String(n), gras: true }, { texte: ` ligne${n > 1 ? 's' : ''} · trié par ` }, { texte: colonne.libelle.toLowerCase(), gras: true }, { texte: ` ${tri.sens === 'asc' ? '↑' : '↓'} · vue : ${vueFournie(vueCourante).phrase}${avisFavoris(filtres)}` }] }));
    if (l.length) { remplir(zone, tableau(l)); return; }
    if (deLaVue().length) {
      remplir(zone, vide('sans-resultat', h('p', {}, 'Aucun véhicule ou matériel ne correspond à ta recherche.'), h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'tout-effacer' }, onclick: () => {
        recherche = ''; filtres = { ...FILTRES_MATERIEL_VIDES }; barre.champ.value = ''; changer();
      } }, 'Tout effacer')));
      return;
    }
    remplir(zone, vide('vide', h('p', {}, vueCourante === 'tout' ? 'Aucun véhicule ni matériel pour l’instant.' : 'Rien dans cette vue.'), vueCourante === 'tout' ? boutonPlus() : null));
  }

  const entete = () => { majTitre(); return enteteListe({ titre: zoneTitre, actions: [boutonExport] }); };

  async function charger() {
    const n = ++numero;
    if (!objets) remplir(page, entete(), chargement());
    try {
      const acces = (await verifierAcces()).etat;
      if (!vivant || n !== numero) return;
      if (acces !== 'connecte') { remplir(page, entete(), carteAcces(acces, () => charger())); return; }
      if (!prefsDemandees) { prefsDemandees = true; prefs.charger(); }
      const r = await donnees.objets();
      if (!vivant || n !== numero) return;
      objets = r.objets;
      lireFavoris();
    } catch (e) {
      if (vivant && n === numero) { objets = null; boutonExport.disabled = true; remplir(page, entete(), carteErreur(e, 'Le matériel n’a pas pu être lu.', () => charger())); }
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
    requeteEcrite: () => requeteEcrite,
    recharger: () => charger(),
    regler(nouvelle, nouvelleRequete) {
      if (nouvelle === vueCourante && nouvelleRequete === requeteEcrite) return;
      vueCourante = nouvelle;
      const e = etatDeMateriel(nouvelleRequete);
      filtres = e.filtres; tri = e.tri; recherche = e.recherche; barre.champ.value = recherche; requeteEcrite = nouvelleRequete;
      prefs.activer(null);
      choixTri.maj(optionsTri(COLONNES_MATERIEL), tri.critere, tri.sens);
      dessiner();
    },
  };
}
