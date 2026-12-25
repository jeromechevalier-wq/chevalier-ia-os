// Ce que le module Échéances montre chez les Achats (E3) : la case « Sous-traitant » et le bloc « Échéances » de la fiche fournisseur, et l'alerte d'une facture.
// Tout est LU à l'ouverture (rien n'est rangé ailleurs) et rien ne bloque : lecture en panne, module éteint ou base sans 211 = rien ne s'affiche.
import { h, icone, remplir, dialogue, toast } from '../../os/ui.js';
import { lien, naviguer } from '../../os/router.js';
import { creerBlocRepliable } from '../../os/bloc-repliable.js';
import { compteLecteur } from '../achatscommun/compte-lecteur.js';
import { donnees, messageRefus } from './donnees.js';
import { dateFr } from './logique.js';
import { pastille } from './commun.js';
import { lignesAlerte, fichesDuSousTraitant } from './sur-fournisseur-logique.js';

function feuille() {
  if (document.querySelector('link[data-echeances]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = new URL('../../../css/echeances.css', import.meta.url).href;
  l.dataset.echeances = '1';
  document.head.append(l);
}

/** L'alerte orange d'une facture : un document expiré du sous-traitant, à redemander. Aucun blocage. */
export async function poserAlerte(element, fournisseurId) {
  let lu;
  try { lu = await donnees.alerteFournisseur(fournisseurId); } catch { return; }
  if (!lu.sous_traitant || !lu.expires.length) return;
  feuille();
  const { lignes, reste } = lignesAlerte(lu.expires);
  element.className = 'ech-alerte';
  element.setAttribute('role', 'status');
  remplir(element, h('span', { class: 'ech-alerte-signe', 'aria-hidden': 'true' }, '⚠'),
    h('div', {}, h('p', { class: 'ech-alerte-titre' }, 'Sous-traitant : à redemander'),
      h('ul', {}, lignes.map((l) => h('li', {}, `${l.document} : `, h('span', { class: 'ech-texte-manque' }, l.depuis), '. ',
        l.ficheId ? h('a', { href: lien(`echeances/fiche/${l.ficheId}`), dataset: { action: 'voir-echeance' } }, 'Voir l’échéance') : null))),
      reste ? h('p', { dataset: { role: 'alerte-reste' } }, `et ${reste} ${reste > 1 ? 'autres' : 'autre'}`) : null));
  element.hidden = false;
}

async function choisirSousTraitant(fo, actuel) {
  const radios = [['oui', 'Oui'], ['non', 'Non']].map(([v, t]) => h('label', { class: 'case' }, h('input', { type: 'radio', name: 'ech-sous-traitant', value: v, checked: (v === 'oui') === actuel }), t));
  const erreur = h('p', { class: 'erreur', role: 'alert', hidden: true });
  const r = await dialogue({
    titre: 'Sous-traitant', classe: 'dialogue-formulaire',
    contenu: h('div', { class: 'pile' }, h('p', { class: 'aide' }, `${fo.nom} : suit-on ses attestations dans « Échéances » ?`), h('div', { class: 'cases' }, radios), erreur),
    boutons: [{ libelle: 'Annuler', valeur: null }, { libelle: 'Enregistrer', valeur: 'ok', style: 'principal', avantFermeture: async () => {
      const oui = radios[0].firstChild.checked;
      if (oui === actuel) return true;
      try { await donnees.cocherSousTraitant(fo.id, oui); } catch (e) { erreur.textContent = messageRefus(e); erreur.hidden = false; return false; }
      toast(oui ? 'Coché « Sous-traitant »' : 'Plus sous-traitant : ses échéances restent dans « Échéances ».');
      return true;
    } }],
  });
  return r === 'ok';
}

/**
 * La ligne « Sous-traitant » et, cochée, le bloc « Échéances (n) ». `ligne` et `bloc` sont deux emplacements de la fiche ; `element` = lui-même, rempli après lecture.
 */
export function creerSurFiche(fo, { illisible = () => {} } = {}) {
  const ligne = h('div', { class: 'ech-sous-traitant', dataset: { role: 'sous-traitant' } }, '…');
  const bloc = h('div', { dataset: { role: 'echeances-fournisseur' }, hidden: true });
  const repliable = creerBlocRepliable({ ecran: 'fiche-fournisseur', cle: 'echeances', titre: 'Échéances', ouvertParDefaut: true, role: 'bloc-echeances' });
  bloc.append(repliable.element);
  let numero = 0;

  async function lire() {
    const n = ++numero;
    let lu;
    try { lu = await donnees.alerteFournisseur(fo.id); } catch { if (n === numero) { bloc.hidden = true; illisible(); } return; } // base sans 211, panne : ni ligne ni bloc
    if (n !== numero) return;
    feuille();
    remplir(ligne, h('span', { dataset: { role: 'sous-traitant-valeur' } }, lu.sous_traitant ? 'Oui' : 'Non'),
      compteLecteur() ? null : h('button', { type: 'button', class: 'af-crayon', occupe: false /* sans-occupe : ouvre une fenêtre et attend l'utilisateur */, 'aria-label': 'Modifier « Sous-traitant »', title: 'Modifier', dataset: { action: 'modifier-sous-traitant' },
        onclick: async () => { if (await choisirSousTraitant(fo, lu.sous_traitant)) await lire(); } }, icone('pencil', { taille: 14 })));
    bloc.hidden = !lu.sous_traitant;
    if (lu.sous_traitant) await lireEcheances(n);
  }

  async function lireEcheances(n) {
    let fiches;
    try { fiches = fichesDuSousTraitant((await donnees.liste()).fiches, fo.id); } catch {
      if (n === numero) repliable.mettre({ titre: 'Échéances', corps: h('p', { class: 'aide', role: 'alert' }, 'Les échéances n’ont pas pu être lues.') });
      return;
    }
    if (n !== numero) return;
    const ajouter = compteLecteur() ? null : h('button', { type: 'button', class: 'ech-lien ech-lien-or', occupe: false /* sans-occupe : ouvre une fenêtre */, dataset: { action: 'ajouter-echeance' },
      onclick: async () => {
        const { fenetreEcheance } = await import('./fenetres.js');
        if (await fenetreEcheance({ prerempli: { cible: { sorte: 'sous_traitant', id: fo.id, nom: fo.nom } } })) await lire();
      } }, icone('plus', { taille: 14 }), 'Échéance');
    repliable.mettre({ titre: `Échéances (${fiches.length})`, corps: [
      fiches.length ? h('table', { class: 'tableau' }, h('thead', {}, h('tr', {}, ['Document', 'Date de fin', 'À faire', ''].map((t) => h('th', { scope: 'col' }, h('span', { class: t ? 'ech-th' : 'sr-only' }, t || 'Ouvrir'))))),
        h('tbody', {}, fiches.map((l) => h('tr', { dataset: { echeance: l.id } }, h('td', {}, l.document.nom), h('td', {}, l.sans_fin ? 'Sans fin' : dateFr(l.date_fin)), h('td', {}, pastille(l)),
          h('td', { class: 'col-action' }, h('button', { type: 'button', class: 'ech-lien ech-lien-or', occupe: false /* sans-occupe : navigation */, dataset: { action: 'voir' }, onclick: () => naviguer(`echeances/fiche/${l.id}`) }, 'Voir'))))))
        : h('p', { class: 'aide' }, 'Aucune échéance pour ce sous-traitant.'), ajouter] });
  }

  void lire();
  return { ligne, bloc };
}
