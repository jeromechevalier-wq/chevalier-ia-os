// Module Trésorerie (PR 5) : les fenêtres de l'écran « Sociétés » (nouvelle société, fiche, réunir deux sociétés) et de l'écran « Dépenses qui reviennent » (nouvelle, fiche). Aucune règle métier
// ici : chaque geste est UN appel à une porte du serveur (donnees.js) ; la base décide (fusion, lien fournisseur, date d'après, lignes à créer), avertit sans bloquer et note qui a fait quoi.
// Une fenêtre qui écrit reste OUVERTE si le serveur refuse (fenetreAction) : la saisie est gardée. Les cases à écrire sont jaune clair avec un crayon.
import { h, icone, dialogue } from '../../os/ui.js';
import { fenetreAction } from '../achatscommun/fenetre-action.js';
import { FAMILLES_CHOIX, MOYENS_CHOIX, messageEcriture, parseEuros, eurosChamp } from './logique-fenetres.js';
import { champEcrire, choix, direAvertissements, ligneChamp, pastilles } from './fenetres.js';
import {
  BULLES_SOCIETES, PERIODICITES, SENS_CHOIX, TEXTES_REPETITIONS as TR, TEXTES_SOCIETES as TS, nomSimple, phraseLignesCreees, phrasesFusion, societeProche,
} from './logique-societes.js';
import { toast } from '../../os/ui.js';

const classeFenetre = 'dialogue-formulaire dialogue-tresorerie';

/** Nouvelle société (bouton « + Société ») ou fiche d'une société existante (`societe` donnée). `liste` : toutes les sociétés (pour prévenir d'un nom proche) ; `fournisseursLibres` : ceux qu'on peut relier. */
export async function ouvrirFicheSociete({ donnees, societe = null, liste = [], fournisseursLibres = [], surFait }) {
  const f = {
    nom: societe?.nom ?? '', sens: societe?.sens ?? 'fournisseur', famille: societe?.famille ?? 'normal', salaires: societe?.salaires === true, fournisseurId: societe?.fournisseur_id ?? '',
  };
  let majBouton = () => {};
  const proche = h('p', { class: 'tresorerie-aide tresorerie-aide-attention', role: 'status', hidden: true, dataset: { role: 'nom-proche' } }, icone('triangle-alert', { taille: 14 }), ' ', TS.nomProche);
  const majProche = () => { proche.hidden = !societeProche(f.nom, liste, societe?.id ?? null); };
  const champNom = champEcrire(h('input', { type: 'text', class: 'champ', maxlength: 200, value: f.nom, dataset: { role: 'saisie-nom' }, oninput: (e) => { f.nom = e.target.value; majProche(); majBouton(); } }));
  const reliables = [...(societe?.fournisseur_id ? [{ valeur: societe.fournisseur_id, libelle: societe.fournisseur_nom ?? 'Fournisseur' }] : []), ...fournisseursLibres.map((x) => ({ valeur: x.id, libelle: x.nom }))];
  const selectFournisseur = champEcrire(h('select', { class: 'champ', dataset: { role: 'saisie-fournisseur' }, onchange: (e) => { f.fournisseurId = e.target.value; majBouton(); } }, choix(reliables, f.fournisseurId, TS.aucunFournisseur)));
  const racine = h('div', { class: 'tresorerie-fenetre pile', dataset: { role: societe ? 'fiche-societe' : 'nouvelle-societe' } },
    ligneChamp(TS.nom, champNom), proche,
    h('section', { class: 'tresorerie-question' }, h('h3', {}, TS.sens), pastilles({ nom: 'tresorerie-fiche-sens', options: SENS_CHOIX, valeur: f.sens, role: 'sens', surChoix: (v) => { f.sens = v; majBouton(); } })),
    h('section', { class: 'tresorerie-question' }, h('h3', {}, TS.famille), pastilles({ nom: 'tresorerie-fiche-famille', options: FAMILLES_CHOIX, valeur: f.famille, role: 'famille', surChoix: (v) => { f.famille = v; majBouton(); } }),
      h('label', { class: 'tresorerie-case-a-cocher' }, h('input', { type: 'checkbox', checked: f.salaires, dataset: { role: 'saisie-salaires' }, onchange: (e) => { f.salaires = e.target.checked; majBouton(); } }), TS.salaires)),
    h('section', { class: 'tresorerie-question' }, ligneChamp(TS.fournisseur, selectFournisseur), h('p', { class: 'tresorerie-aide' }, TS.fournisseurAide)));
  majProche();
  const avant = { nom: f.nom, sens: f.sens, famille: f.famille, salaires: f.salaires, fournisseurId: f.fournisseurId };
  const change = () => f.nom.trim() !== avant.nom || f.sens !== avant.sens || f.famille !== avant.famille || f.salaires !== avant.salaires || f.fournisseurId !== avant.fournisseurId;
  const pret = () => nomSimple(f.nom) !== '' && (!societe || change());
  async function executer() {
    if (!societe) return donnees.creerSociete({ nom: f.nom.trim(), sens: f.sens, famille: f.famille, salaires: f.salaires, fournisseurId: f.fournisseurId || null });
    const champs = {};
    if (f.nom.trim() !== avant.nom) champs.nom = f.nom.trim();
    if (f.sens !== avant.sens) champs.sens = f.sens;
    if (f.famille !== avant.famille) champs.famille = f.famille;
    if (f.salaires !== avant.salaires) champs.salaires = f.salaires;
    if (f.fournisseurId !== avant.fournisseurId) champs.fournisseur_id = f.fournisseurId || null;
    return donnees.modifierSociete(societe.id, champs);
  }
  const r = await fenetreAction({
    titre: societe ? TS.titreFiche : TS.titreCreer, classe: classeFenetre, libelle: societe ? TS.enregistrer : TS.creer, libelleRetour: TS.fermer,
    contenu: (maj) => { majBouton = maj; return racine; }, pret, executer, messageErreur: messageEcriture,
  });
  if (r?.resultat) { direAvertissements(r.resultat); surFait?.(r.resultat); }
}

/** Réunir deux sociétés : la personne choisit l'AUTRE société et laquelle des deux noms est gardé. La base déplace tout, archive l'absorbée, avertit (sens, famille) sans bloquer. */
export async function ouvrirReunir({ donnees, societe, liste, surFait }) {
  const autres = liste.filter((s) => s.id !== societe.id);
  const e = { autreId: '', gardeId: societe.id };
  let majBouton = () => {};
  const zone = h('div', { class: 'tresorerie-fusion pile', role: 'status', dataset: { role: 'phrases-fusion' } });
  const trouver = (id) => liste.find((s) => s.id === id) ?? null;
  function dessinerZone() {
    const autre = trouver(e.autreId);
    if (!autre) { zone.replaceChildren(h('p', { class: 'tresorerie-aide' }, TS.choisirAutre)); return; }
    const garde = trouver(e.gardeId);
    const absorbe = garde.id === societe.id ? autre : societe;
    zone.replaceChildren(
      h('h3', {}, TS.garderNom),
      pastilles({ nom: 'tresorerie-fusion-garde', options: [{ valeur: societe.id, libelle: societe.nom }, { valeur: autre.id, libelle: autre.nom }], valeur: e.gardeId, role: 'garde', surChoix: (v) => { e.gardeId = v; dessinerZone(); majBouton(); } }),
      ...phrasesFusion(garde, absorbe).map((p, i) => h('p', { class: `tresorerie-aide${i > 0 ? ' tresorerie-aide-attention' : ''}` }, p)));
  }
  const selectAutre = champEcrire(h('select', { class: 'champ', dataset: { role: 'choix-autre-societe' }, onchange: (ev) => { e.autreId = ev.target.value; e.gardeId = societe.id; dessinerZone(); majBouton(); } },
    h('option', { value: '' }, TS.choisirAutre), autres.map((s) => h('option', { value: s.id }, s.nom))));
  dessinerZone();
  const racine = h('div', { class: 'tresorerie-fenetre pile', dataset: { role: 'fenetre-reunir' } },
    h('p', {}, h('strong', {}, societe.nom), ' ', TS.reunirAvec), ligneChamp(TS.reunirAvec, selectAutre), zone);
  const r = await fenetreAction({
    titre: TS.titreReunir, classe: classeFenetre, libelle: TS.reunirAction, libelleRetour: TS.fermer,
    contenu: (maj) => { majBouton = maj; return racine; }, pret: () => e.autreId !== '',
    executer: () => donnees.fusionnerSocietes(e.gardeId, e.gardeId === societe.id ? e.autreId : societe.id), messageErreur: messageEcriture,
  });
  if (r?.resultat) { direAvertissements(r.resultat); surFait?.(r.resultat); }
}

// ————— Dépenses qui reviennent —————
/** Nouvelle dépense qui revient (`repetition` absente) ou fiche (modifier, ou « Elle ne revient plus »). `societes` : [{ id, nom }]. */
export async function ouvrirFicheRepetition({ donnees, repetition = null, societes = [], surFait }) {
  const arretee = repetition?.arretee === true;
  const f = {
    societeId: repetition?.societe_id ?? '', periodicite: repetition?.periodicite ?? 'mois', jour: repetition?.jour ?? null, montant: Number.isInteger(repetition?.montant) ? repetition.montant : null,
    moyen: repetition?.moyen ?? '', avoir: repetition?.avoir === true,
  };
  let majBouton = () => {};
  const saisie = (el, cle, lire) => { el.addEventListener('input', () => { f[cle] = lire(el); majBouton(); }); return champEcrire(el); };
  const selectSociete = champEcrire(h('select', { class: 'champ', disabled: Boolean(repetition), dataset: { role: 'choix-societe' }, onchange: (e) => { f.societeId = e.target.value; majBouton(); } },
    h('option', { value: '' }, TR.choisirSociete), societes.map((s) => h('option', { value: s.id, selected: s.id === f.societeId }, s.nom))));
  const racine = h('div', { class: 'tresorerie-fenetre pile', dataset: { role: repetition ? 'fiche-repetition' : 'nouvelle-repetition' } },
    ligneChamp(TR.societe, selectSociete),
    h('section', { class: 'tresorerie-question' }, h('h3', {}, TR.rythme), pastilles({ nom: 'tresorerie-rep-rythme', options: PERIODICITES, valeur: f.periodicite, role: 'rythme', surChoix: (v) => { f.periodicite = v; majBouton(); } })),
    h('section', { class: 'tresorerie-question' },
      ligneChamp(TR.jour, saisie(h('input', { type: 'number', min: 1, max: 31, step: 1, class: 'champ', value: f.jour ?? '', dataset: { role: 'saisie-jour' } }), 'jour', (el) => (el.value === '' ? null : Number(el.value)))),
      h('p', { class: 'tresorerie-aide' }, TR.jourAide),
      ligneChamp(TR.montant, saisie(h('input', { type: 'text', inputmode: 'decimal', class: 'champ', placeholder: '0,00', value: f.montant === null ? '' : eurosChamp(f.montant), dataset: { role: 'saisie-montant' } }), 'montant', (el) => parseEuros(el.value))),
      ligneChamp(TR.moyen, saisie(h('select', { class: 'champ', dataset: { role: 'saisie-moyen' } }, choix(MOYENS_CHOIX, f.moyen, TR.sansMoyen)), 'moyen', (el) => el.value)),
      h('label', { class: 'tresorerie-case-a-cocher' }, saisie(h('input', { type: 'checkbox', checked: f.avoir, dataset: { role: 'saisie-avoir' } }), 'avoir', (el) => el.checked), TR.avoir)),
    h('p', { class: 'tresorerie-aide', dataset: { role: 'aide' } }, arretee ? TR.arretee : (repetition ? TR.aideModif : TR.aideCreation)),
    repetition && !arretee ? h('p', { class: 'tresorerie-aide', dataset: { role: 'avant-arret' } }, TR.avantArret) : null);
  const valide = () => f.societeId !== '' && Number.isInteger(f.jour) && f.jour >= 1 && f.jour <= 31 && Number.isInteger(f.montant) && f.montant > 0;
  const avant = repetition ? { periodicite: f.periodicite, jour: f.jour, montant: f.montant, moyen: f.moyen, avoir: f.avoir } : null;
  const modifie = () => !avant || f.periodicite !== avant.periodicite || f.jour !== avant.jour || f.montant !== avant.montant || f.moyen !== avant.moyen || f.avoir !== avant.avoir;
  async function executer() {
    if (!repetition) return donnees.creerRepetition({ societeId: f.societeId, periodicite: f.periodicite, jour: f.jour, montant: f.montant, moyen: f.moyen || null, avoir: f.avoir });
    const champs = {};
    if (f.periodicite !== avant.periodicite) champs.periodicite = f.periodicite;
    if (f.jour !== avant.jour) champs.jour = f.jour;
    if (f.montant !== avant.montant) champs.montant = f.montant;
    if (f.moyen !== avant.moyen) champs.moyen = f.moyen || null;
    if (f.avoir !== avant.avoir) champs.avoir = f.avoir;
    return donnees.modifierRepetition(repetition.id, champs);
  }
  if (arretee) {
    await dialogue({ titre: TR.titreFiche, classe: classeFenetre, contenu: racine, boutons: [{ libelle: TR.fermerSeul, valeur: true }] });
    return;
  }
  const r = await fenetreAction({
    titre: repetition ? TR.titreFiche : TR.titreCreer, classe: classeFenetre, libelle: repetition ? TR.enregistrer : TR.creer, libelleRetour: TR.fermer,
    contenu: (maj) => { majBouton = maj; return racine; }, pret: () => valide() && modifie(), executer, messageErreur: messageEcriture,
    autre: repetition ? { libelle: TR.arreter, executer: () => donnees.arreterRepetition(repetition.id) } : null,
  });
  if (r?.resultat) {
    direAvertissements(r.resultat);
    const phrase = phraseLignesCreees(r.resultat.creees);
    if (phrase) toast(phrase, { type: 'info', duree: 6000 });
    surFait?.(r.resultat);
  }
}
