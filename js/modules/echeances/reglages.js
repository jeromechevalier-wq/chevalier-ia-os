// Module Échéances : Réglages › Échéances (familles et documents, sauvegarde).
import { h, icone, remplir, ouvrirMenu, dialogue } from '../../os/ui.js';
import { verifierAcces } from '../../os/acces-base.js';
import { creerBlocRepliable } from '../../os/bloc-repliable.js';
import { telechargerBlob } from '../../os/telecharger-csv.js';
import { donnees } from './donnees.js';
import { SORTES, rappelTexte } from './logique.js';
import { champ, chargement, carteErreur, carteAcces, direErreur, interrupteur } from './commun.js';
import { fenetreDocument } from './fenetres.js';
import { blocCourriel } from './reglages-courriel.js';
import { exporterTableau, fichierEcheances, fichierMateriel, fichierSalaries } from './export.js';

async function fenetreFamille() {
  const nom = h('input', { type: 'text', class: 'champ', maxlength: '100', 'aria-label': 'Nom de la famille', autocomplete: 'off', dataset: { cle: 'nom-famille' } });
  const c = champ('Nom de la famille', nom, { role: 'nom-famille' });
  return (await dialogue({ titre: 'Créer une nouvelle famille', classe: 'dialogue-formulaire', contenu: c.element, boutons: [{ libelle: 'Annuler', valeur: null }, { libelle: 'Créer', valeur: true, style: 'principal', avantFermeture: async () => {
    if (!nom.value.trim()) { c.dire('Donne un nom.'); return false; }
    try { await donnees.creerFamille(nom.value.trim()); } catch (e) { c.dire(e.message); return false; }
    return true;
  } }] })) === true;
}

export function sectionsReglages(page) {
  const corps = h('div', { class: 'pile' });
  const familles = h('section', { class: 'carte-section', id: 'reglages-echeances-familles', dataset: { role: 'reglages-echeances' } },
    h('h2', {}, 'Familles et documents'), h('p', { class: 'aide' }, 'Désactive ce qui ne concerne pas ton entreprise. Rien n’est supprimé : tu peux réactiver à tout moment.'), corps);
  const exporter = h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'exporter-echeances' }, onclick: async () => {
    try {
      const r = await donnees.exporter();
      const { ok: _ok, ...sortie } = r;
      telechargerBlob('echeances.json', new Blob([JSON.stringify(sortie, null, 2)], { type: 'application/json' }));
    } catch (e) { direErreur(e); }
  } }, icone('download', { taille: 16 }), 'Exporter');
  // Les trois tableaux des listes (leurs boutons « Exporter » sont ici depuis qu'ils ont quitté les écrans) : permis aussi à un compte lecteur, comme avant.
  const tableau = (action, libelle, fabriquer) => h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action, lecteurPermis: '' }, onclick: () => exporterTableau(fabriquer, { surErreur: direErreur }) },
    icone('download', { taille: 16 }), libelle);
  const sauvegarde = h('section', { class: 'carte-section', id: 'reglages-echeances-sauvegarde' }, h('h2', {}, 'Sauvegarde'),
    h('p', { class: 'aide' }, 'Des tableaux pour Excel, avec tout (rien n’est filtré) :'),
    h('div', { class: 'ligne-boutons' }, tableau('exporter-echeances-tableau', 'Exporter les échéances', () => fichierEcheances()),
      tableau('exporter-materiel-tableau', 'Exporter les véhicules et le matériel', () => fichierMateriel()), tableau('exporter-salaries-tableau', 'Exporter les salariés', () => fichierSalaries())),
    h('p', { class: 'aide' }, 'Toutes les données des échéances, sans le contenu des PDF.'), exporter);
  page.append(familles, blocCourriel(), sauvegarde);

  let catalogue = null;
  async function charger() {
    if (!catalogue) remplir(corps, chargement());
    try {
      const acces = (await verifierAcces()).etat;
      if (acces !== 'connecte') { remplir(corps, carteAcces(acces, charger)); return; }
      catalogue = await donnees.catalogue();
    } catch (e) { remplir(corps, carteErreur(e, 'Les familles n’ont pas pu être lues.', charger)); return; }
    dessiner();
  }
  const geste = async (travail) => { try { await travail(); } catch (e) { direErreur(e); } await charger(); };
  const lecteur = () => page.closest('fieldset[disabled]') !== null;

  function choixAjout(ancre, desactives, creer, libelleCreer) {
    if (!desactives.length) { void creer(); return; }
    ouvrirMenu(ancre, [...desactives.map((d) => ({ libelle: `Réactiver « ${d.nom} »`, action: () => geste(d.activer) })), { separateur: true }, { libelle: libelleCreer, icone: 'plus', action: () => { void creer(); } }]);
  }

  function dessiner() {
    const actives = catalogue.familles.filter((f) => f.active);
    const blocs = actives.map((f) => {
      const n = f.documents.filter((d) => d.actif).length;
      const bloc = creerBlocRepliable({ ecran: 'reglages-echeances', cle: f.id, titre: `${f.nom} · ${n} document${n > 1 ? 's' : ''} actif${n > 1 ? 's' : ''} sur ${f.documents.length}`, role: 'famille', classe: 'ech-bloc-famille' });
      const derniere = actives.length === 1;
      bloc.mettre({ corps: [
        h('div', { class: 'ech-famille-gestes' }, h('span', { class: 'ech-interrupteur' }, interrupteur({ actif: true, libelle: `Famille active : ${f.nom}`, desactive: derniere,
          raison: derniere ? 'Garde au moins une famille active.' : null, surChangement: (v) => geste(() => donnees.activer('famille', f.id, v)) }), h('span', {}, 'Famille active'), derniere ? h('span', { class: 'aide' }, ' Garde au moins une famille active.') : null),
        h('button', { type: 'button', occupe: false, class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'ajouter-document' }, onclick: (e) => choixAjout(e.currentTarget,
          f.documents.filter((d) => !d.actif).map((d) => ({ nom: d.nom, activer: () => donnees.activer('document', d.id, true) })),
          async () => { if (await fenetreDocument({ catalogue, familleId: f.id })) await charger(); }, 'Créer un nouveau document') }, '+ Document')),
        h('table', { class: 'tableau' }, h('thead', {}, h('tr', {}, ['Document', 'Concerne', 'Rappel', 'Actif'].map((t) => h('th', {}, h('span', { class: 'ech-th' }, t))))),
          h('tbody', {}, f.documents.map((d) => h('tr', { class: d.actif ? '' : 'ech-eteint', dataset: { document: d.id } },
            h('td', {}, d.nom), h('td', {}, SORTES[d.sorte]), h('td', {}, rappelTexte(d.rappel_jours)),
            h('td', {}, interrupteur({ actif: d.actif, libelle: `Actif : ${d.nom}`, surChangement: (v) => geste(() => donnees.activer('document', d.id, v)) }))))))] });
      return bloc.element;
    });
    remplir(corps, h('div', { class: 'ech-famille-gestes' }, h('span', {}), h('button', { type: 'button', occupe: false, class: 'bouton bouton-principal', dataset: { action: 'ajouter-famille' },
      onclick: (e) => choixAjout(e.currentTarget, catalogue.familles.filter((f) => !f.active).map((f) => ({ nom: f.nom, activer: () => donnees.activer('famille', f.id, true) })),
        async () => { if (await fenetreFamille()) await charger(); }, 'Créer une nouvelle famille') }, icone('plus', { taille: 16 }), 'Famille')), blocs);
    if (lecteur()) for (const b of corps.querySelectorAll('button:not(.bloc-repliable-bouton)')) b.disabled = true;
  }
  void charger();
}
