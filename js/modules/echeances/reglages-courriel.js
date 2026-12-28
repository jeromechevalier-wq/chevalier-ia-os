// Module Échéances (E4) : le bloc « E-mail de rappel » des Réglages (interrupteur et adresses). L'envoi lui-même est fait par le serveur, le lundi vers 7 h.
import { h, remplir } from '../../os/ui.js';
import { verifierAcces } from '../../os/acces-base.js';
import { creerBlocRepliable } from '../../os/bloc-repliable.js';
import { donnees, messageRefus } from './donnees.js';
import { champ, chargement, carteErreur, interrupteur } from './commun.js';

const REFUS_ADRESSES = 'Vérifie les adresses e-mail (10 au plus).';
const decouper = (texte) => texte.split(',').map((a) => a.trim()).filter(Boolean);
/** Ce que la base rangera (minuscules, sans doublon) : sert à ne pas redemander la même chose. */
const cle = (adresses) => JSON.stringify([...new Set(adresses.map((a) => a.toLowerCase()))]);
const jourFr = (d) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(d));

export function blocCourriel() {
  const bloc = creerBlocRepliable({ ecran: 'reglages-echeances', cle: 'courriel', titre: 'E-mail de rappel', role: 'courriel-echeances', ouvertParDefaut: true, classe: 'ech-bloc-courriel' });
  bloc.element.id = 'reglages-echeances-courriel';   // son rang dans la page (registre) : après les familles, avant « Sauvegarde »
  bloc.element.hidden = true;
  let etat = null;          // ce que le serveur a rangé
  let enAttente = null;     // les adresses de la demande en cours
  let refusee = null;       // les adresses refusées : quitter le champ ne les renvoie pas
  let bascule = false;      // un clic sur l’interrupteur est en route
  let file = Promise.resolve();

  const saisie = h('input', { type: 'text', class: 'champ', placeholder: 'bureau@exemple.fr', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Adresses qui le reçoivent', dataset: { cle: 'adresses-rappel' },
    onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); void enregistrer(); } }, onblur: () => { void enregistrer(); } });
  const adresses = champ('Adresses qui le reçoivent', saisie, { role: 'adresses-rappel' });
  const bouton = interrupteur({ actif: false, libelle: 'Envoyer un récapitulatif par e-mail, une fois par semaine', surChangement: () => { void enregistrer({ basculer: true }); } });
  // Le clic sur l'interrupteur ne fait pas sortir du champ : une seule demande, avec ce qui est écrit.
  bouton.addEventListener('mousedown', (e) => e.preventDefault());
  const notes = h('div', { class: 'pile', dataset: { role: 'etat-courriel' } });

  function afficher() {
    const actif = etat.courriel_actif;
    bloc.mettre({ resume: actif ? 'allumé' : 'éteint' });
    bouton.setAttribute('aria-checked', String(actif));
    bouton.disabled = !etat.branche && !actif;
    const lignes = [];
    if (!etat.branche) lignes.push(h('p', { class: 'aide', dataset: { role: 'pas-branche' } }, 'L’envoi n’est pas encore branché dans cet espace.'));
    if (!actif) lignes.push(h('p', { class: 'aide' }, 'Éteint : rien ne part. L’e-mail ne cite aucun salarié. À l’écran, les alertes restent.'));
    else if (!etat.adresses.length) lignes.push(h('p', { class: 'ech-texte-attention', dataset: { role: 'sans-adresse' } }, 'Ajoute au moins une adresse : sans elle, rien ne part.'));
    else if (etat.branche) {
      lignes.push(h('p', { class: 'aide' }, 'Il part le lundi vers 7 h.'),
        h('p', { class: 'aide', dataset: { role: 'dernier-envoi' } }, etat.dernier_envoi_le ? `Dernier envoi : ${jourFr(etat.dernier_envoi_le)}` : 'Aucun envoi pour l’instant.'));
    }
    remplir(notes, lignes);
  }

  /**
   * Une seule demande à la fois, et la même (Entrée puis sortie du champ) n’est envoyée qu’une fois. Enregistrer les adresses ne change jamais l’interrupteur : son état est relu juste avant.
   * Éteindre envoie les adresses rangées (une adresse fausse dans le champ ne l’empêche pas) ; ce qui est écrit est enregistré ensuite, à part.
   */
  function enregistrer({ basculer = false } = {}) {
    if (basculer && bascule) return file;
    const texte = saisie.value;
    const liste = decouper(texte);
    const demande = cle(liste);
    const cible = basculer ? !etat.courriel_actif : null;
    const eteindre = cible === false;
    if (!basculer && (demande === enAttente || demande === refusee || (!enAttente && demande === cle(etat.adresses)))) {
      if (!enAttente && demande !== refusee) { saisie.value = etat.adresses.join(', '); adresses.dire(''); }
      return file;
    }
    if (basculer) bascule = true;
    if (!eteindre) enAttente = demande;
    file = file.then(async () => {
      let aEnregistrer = false;
      try {
        const range = await donnees.lireReglagesCourriel();
        await donnees.reglerCourriel(cible ?? range.courriel_actif, eteindre ? range.adresses : liste);
        etat = await donnees.lireReglagesCourriel();
        aEnregistrer = eteindre && cle(decouper(saisie.value)) !== cle(etat.adresses);
        if (!aEnregistrer) {
          refusee = null;
          adresses.dire('');
          if (eteindre || saisie.value === texte) saisie.value = etat.adresses.join(', ');
        }
        afficher();
      } catch (e) {
        if (!eteindre) refusee = demande;
        adresses.dire(e?.codeServeur === 'adresse_invalide' ? REFUS_ADRESSES : messageRefus(e));
      }
      if (!eteindre && enAttente === demande) enAttente = null;
      if (basculer) bascule = false;
      if (aEnregistrer) void enregistrer();
    });
    return file;
  }

  async function charger() {
    try {
      if ((await verifierAcces()).etat !== 'connecte') return; // la carte « Familles » dit déjà pourquoi
      if (!etat) bloc.mettre({ corps: chargement() });
      etat = await donnees.lireReglagesCourriel();
    } catch (e) {
      // Pas installé ou module éteint : la carte « Familles » le dit déjà.
      if (e?.codeServeur === 'module_eteint' || e?.codeServeur === 'non_installe' || e?.codeServeur === 'action_inconnue') return;
      bloc.mettre({ corps: carteErreur(e, 'Le réglage de l’e-mail n’a pas pu être lu.', charger) });
      bloc.element.hidden = false;
      bloc.ouvrir({ retenir: false });
      return;
    }
    saisie.value = etat.adresses.join(', ');
    bloc.mettre({ corps: [h('div', { class: 'ech-interrupteur' }, bouton, h('span', {}, 'Envoyer un récapitulatif par e-mail, une fois par semaine')), adresses.element, notes] });
    bloc.element.hidden = false;
    afficher();
  }
  void charger();
  return bloc.element;
}
