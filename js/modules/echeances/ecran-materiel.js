// Module Échéances : « Véhicules et matériel ». On désactive, on ne supprime jamais.
import { h, icone, remplir, dialogue } from '../../os/ui.js';
import { naviguer, lien } from '../../os/router.js';
import { verifierAcces } from '../../os/acces-base.js';
import { enteteListe, champRecherche, boutonVue, selecteurTri, phraseListe } from '../crm/barre-liste.js';
import { correspondSaisie } from '../crm/recherche-texte.js';
import { compteLecteur } from '../achatscommun/compte-lecteur.js';
import { construireCsv } from '../achatscommun/csv.js';
import { telechargerCsv } from '../achatscommun/telecharger-csv.js';
import { donnees, messageRefus } from './donnees.js';
import { TYPES_OBJETS, dateFr, aFaire } from './logique.js';
import { fenetreObjetNeuf } from './fenetres.js';
import { chargement, carteErreur, carteAcces, champ, direErreur } from './commun.js';

export const VUES_MATERIEL = Object.freeze([
  { id: 'tout', nom: 'Tout le matériel', phrase: 'tout le matériel' },
  { id: 'a-traiter', nom: 'À traiter', phrase: 'à traiter' },
  { id: 'desactives', nom: 'Désactivés', phrase: 'désactivés' },
]);
export const routeMateriel = (vue) => (vue === 'tout' ? 'echeances/materiel' : `echeances/materiel/${vue}`);
const TRIS = [{ id: 'prochaine', libelle: 'prochaine échéance' }, { id: 'nom', libelle: 'nom' }, { id: 'type', libelle: 'type' }];

export function rendreMateriel(conteneur, { vue = 'tout' } = {}) {
  let vivant = true;
  let numero = 0;
  let objets = null;
  let vueCourante = vue;
  let recherche = '';
  let tri = { critere: 'prochaine', sens: 'asc' };
  const page = h('div', { class: 'page page-liste page-echeances-materiel', dataset: { module: 'echeances' } });
  const zoneTitre = h('div', { class: 'titre-avec-aide zone-titre-vue' });
  const phrase = h('div', {});
  const zone = h('div', {});
  remplir(conteneur, page);

  const boutonExport = h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'exporter' }, onclick: () => exporter() }, icone('download', { taille: 16 }), 'Exporter');
  const boutonPlus = () => (compteLecteur() ? null : h('button', { occupe: false, type: 'button', class: 'bouton bouton-principal', dataset: { action: 'ajouter-materiel' }, onclick: async () => { if (await fenetreObjetNeuf()) await charger(); } }, icone('plus', { taille: 16 }), 'Véhicule ou matériel'));
  const rechercheChamp = champRecherche({ placeholder: 'Rechercher un véhicule ou un matériel', surSaisie: (v) => { recherche = v; dessiner(); } });
  const choixTri = selecteurTri({ options: TRIS, valeur: tri.critere, sens: tri.sens, surChangement: ({ critere, sens }) => { tri = { critere, sens }; dessiner(); } });
  const barre = h('div', { class: 'barre-affaires' }, h('div', { class: 'barre-filtres' }, h('div', { class: 'barre-filtres-ligne' }, rechercheChamp.element)), choixTri.element);

  const aTraiter = (o) => o.a_traiter.length > 0;
  const lignes = () => {
    const vus = objets.filter((o) => (vueCourante === 'desactives' ? !o.actif : o.actif && (vueCourante !== 'a-traiter' || aTraiter(o))))
      .filter((o) => correspondSaisie(recherche, [o.nom, o.plaque, TYPES_OBJETS[o.type]]));
    const cle = { prochaine: (o) => o.prochaine?.date_fin ?? '9999', nom: (o) => o.nom, type: (o) => TYPES_OBJETS[o.type] }[tri.critere];
    const sens = tri.sens === 'desc' ? -1 : 1;
    return vus.sort((a, b) => sens * String(cle(a)).localeCompare(String(cle(b)), 'fr') || a.nom.localeCompare(b.nom, 'fr'));
  };
  const texteAFaire = (o) => (aTraiter(o) ? o.a_traiter.map((x) => `${x.etat === 'expire' ? '⚠ ' : ''}${x.document}`).join(', ') : 'Rien');

  function exporter() {
    const l = lignes();
    if (!l.length) return;
    telechargerCsv('vehicules-et-materiel.csv', construireCsv(['Nom', 'Type', 'Plaque', 'Prochaine échéance', 'À faire', 'Remarque'],
      l.map((o) => [o.nom, TYPES_OBJETS[o.type], o.plaque ?? '', o.prochaine ? dateFr(o.prochaine.date_fin) : '', texteAFaire(o), o.prochaine ? '' : 'Aucune échéance avec une date'])));
  }

  async function ouvrirObjet(o) {
    let liste = [];
    try { liste = (await donnees.liste()).fiches.filter((f) => f.concerne.id === o.id && f.etat !== 'retiree' && f.etat !== 'remplacee'); } catch (e) { direErreur(e); return; }
    const lecteur = compteLecteur();
    const nom = h('input', { type: 'text', class: 'champ', value: o.nom, maxlength: '200', disabled: lecteur, 'aria-label': 'Nom', dataset: { cle: 'nom' } });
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

  function dessiner() {
    if (!vivant || !objets) return;
    const l = lignes();
    remplir(zoneTitre, boutonVue({ nom: VUES_MATERIEL.find((v) => v.id === vueCourante).nom, courante: vueCourante, groupes: [{ titre: 'Vues fournies', vues: VUES_MATERIEL.map((v) => ({ id: v.id, nom: v.nom })) }],
      surChoix: (id) => { vueCourante = id; dessiner(); naviguer(routeMateriel(id), { remplacer: true }); } }));
    boutonExport.disabled = !l.length;
    const n = l.length;
    remplir(phrase, phraseListe({ parties: [{ texte: `${n} ligne${n > 1 ? 's' : ''} · trié par ${TRIS.find((t) => t.id === tri.critere).libelle} ${tri.sens === 'asc' ? '↑' : '↓'} · vue : ${VUES_MATERIEL.find((v) => v.id === vueCourante).phrase}` }] }));
    if (!l.length) {
      remplir(zone, h('div', { class: 'etat-vide carte-section', role: 'status', dataset: { etat: recherche ? 'sans-resultat' : 'vide' } },
        h('p', {}, recherche ? 'Aucun véhicule ou matériel ne correspond à ta recherche.' : vueCourante === 'tout' ? 'Aucun véhicule ni matériel pour l’instant.' : 'Rien dans cette vue.')));
      return;
    }
    remplir(zone, h('div', { class: 'zone-tableau' }, h('table', { class: 'tableau tableau-materiel' },
      h('thead', {}, h('tr', {}, ['Nom', 'Type', 'Plaque', 'Prochaine échéance', 'À faire'].map((t) => h('th', { scope: 'col' }, h('span', { class: 'ech-th' }, t))))),
      h('tbody', {}, l.map((o) => h('tr', { class: 'ligne-liste ligne-ouvrable', dataset: { id: o.id }, onclick: (e) => { if (!e.target.closest('button')) void ouvrirObjet(o); } },
        h('td', {}, h('button', { type: 'button', class: 'ech-lien', occupe: false, onclick: () => ouvrirObjet(o) }, o.nom)),
        h('td', {}, TYPES_OBJETS[o.type]),
        h('td', {}, o.plaque ?? h('span', { class: 'aide' }, 'Sans')),
        h('td', {}, o.prochaine ? [dateFr(o.prochaine.date_fin), h('span', { class: 'aide ech-sous' }, o.prochaine.document)] : h('span', { class: 'aide' }, 'Aucune')),
        h('td', {}, aTraiter(o) ? o.a_traiter.map((x) => h('span', { class: `ech-pastille ech-${x.etat === 'expire' ? 'expire' : 'bientot'}`, dataset: { role: 'a-faire' } }, `${x.etat === 'expire' ? '⚠ ' : ''}${x.document}`)) : h('span', { class: 'ech-pastille ech-rien' }, 'Rien'))))))));
  }

  const entete = () => enteteListe({ titre: zoneTitre, actions: [boutonExport, boutonPlus()].filter(Boolean) });

  async function charger() {
    const n = ++numero;
    if (!objets) remplir(page, entete(), chargement());
    try {
      const acces = (await verifierAcces()).etat;
      if (!vivant || n !== numero) return;
      if (acces !== 'connecte') { remplir(page, entete(), carteAcces(acces, () => charger())); return; }
      const r = await donnees.objets();
      if (!vivant || n !== numero) return;
      objets = r.objets;
    } catch (e) {
      if (vivant && n === numero) { objets = null; boutonExport.disabled = true; remplir(page, entete(), carteErreur(e, 'Le matériel n’a pas pu être lu.', () => charger())); }
      return;
    }
    if (!page.contains(zone)) remplir(page, entete(), phrase, barre, zone);
    dessiner();
  }

  boutonExport.disabled = true;
  void charger();
  return { page, arreter: () => { vivant = false; }, regler: (nouvelle) => { if (nouvelle !== vueCourante) { vueCourante = nouvelle; dessiner(); } } };
}
