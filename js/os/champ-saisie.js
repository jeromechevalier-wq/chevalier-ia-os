// Gabarit commun du champ de saisie (décisions 31, 32, 35) : texte, « + », micro, flèche ; pendant la dictée : point, compteur, carré. Aucun mot de métier ici.
// La bande qui défile du dessin est remplacée par un point clignotant et le compteur : elle demanderait d'ouvrir le micro une seconde fois (spec 5.3).
// Feuille : css/champ-saisie.css.
import { h, icone, ouvrirMenu } from './ui.js';
import { chargerFeuille } from './outils-ecran.js';
import { creerDictee, ajouterDicte } from './dictee.js';

export const TEXTE_TROP_LONG = 'Le texte est trop long : coupe-le en deux.';

/**
 * `surSaisie(valeur)` à chaque changement ; `surEnvoi(texte)` à la flèche ; `actions` : les choix du « + » (format d'ouvrirMenu).
 * Rend { element, arreter }.
 */
export function creerChampSaisie({ etiquette, placeholder, maximum, valeur = '', actions = [], surSaisie = () => {}, surEnvoi }) {
  chargerFeuille('champ-saisie');
  let base = '';
  let minuterie = null;
  let envoiEnCours = false;
  let largeur = 0;
  const zone = h('textarea', { class: 'saisie-texte', rows: '1', maxlength: String(maximum), placeholder, 'aria-label': etiquette });
  zone.value = valeur;
  const message = h('p', { class: 'saisie-message', role: 'alert', hidden: true, dataset: { role: 'message-dictee' } });
  const dire = (t) => { message.textContent = t ?? ''; message.hidden = !t; };
  const bouton = (classe, nom, dessin, surClic) => h('button', { type: 'button', class: `saisie-bouton ${classe}`, 'aria-label': nom, title: nom, onclick: surClic }, icone(dessin, { taille: 24 }));
  const plus = bouton('saisie-plus', 'Ajouter', 'plus', () => ouvrirMenu(plus, actions, { placement: 'haut' }));
  const micro = bouton('saisie-micro', 'Dicter', 'mic', () => demarrer());
  const carre = bouton('saisie-carre', 'Arrêter et relire', 'square', () => { void dictee.arreter(); });
  const fleche = bouton('saisie-fleche', 'Ranger le texte', 'arrow-up', () => { void envoyer(); });
  const compteur = h('span', {}, '0:00');
  const ecoute = h('span', { class: 'saisie-ecoute' }, h('span', { class: 'saisie-point', 'aria-hidden': 'true' }), compteur);
  const aide = h('p', { class: 'saisie-aide' }, 'Carré : arrêter et relire. Flèche : arrêter et ranger.');

  // Champ pas encore dans la page : sa hauteur n'est pas connue, on lui laisse sa hauteur naturelle.
  const ajuster = () => { zone.style.height = 'auto'; if (zone.scrollHeight) zone.style.height = `${zone.scrollHeight}px`; };
  const majFleche = () => { fleche.disabled = envoiEnCours || (!dictee.active && !zone.value.trim()); };
  const changer = () => { ajuster(); majFleche(); surSaisie(zone.value); };

  function montrer(active) {
    element.classList.toggle('saisie-en-dictee', active);
    zone.readOnly = active;
    zone.placeholder = active ? 'Je t’écoute…' : placeholder;
    micro.hidden = active;
    carre.hidden = !active;
    ecoute.hidden = !active;
    aide.hidden = !active;
    majFleche();
  }

  const dictee = creerDictee({
    surTexte: (entendu) => { zone.value = ajouterDicte(base, entendu); changer(); },
    surErreur: dire,
    surFin: () => { clearInterval(minuterie); montrer(false); changer(); },
  });

  function demarrer() {
    dire(null);
    base = zone.value;
    zone.blur(); // le clavier se ferme : le bas de l'écran reste visible
    if (!dictee.demarrer()) return;
    const debut = Date.now();
    const tic = () => { const s = Math.floor((Date.now() - debut) / 1000); compteur.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
    tic();
    minuterie = setInterval(tic, 500);
    montrer(true);
  }

  async function envoyer() {
    if (envoiEnCours) return;
    envoiEnCours = true;
    majFleche();
    try {
      await dictee.arreter();
      const texte = zone.value.trim();
      if (!texte) return;
      if (texte.length > maximum) { dire(TEXTE_TROP_LONG); return; }
      dire(null);
      surEnvoi(texte);
      zone.value = '';
      changer();
    } finally {
      envoiEnCours = false;
      majFleche();
    }
  }

  zone.addEventListener('input', () => { dire(null); changer(); });
  const element = h('div', { class: 'saisie' }, message,
    h('div', { class: 'saisie-cadre' }, zone, h('div', { class: 'saisie-barre' }, plus, ecoute, h('span', { class: 'saisie-vide' }), micro, carre, fleche)),
    aide);
  montrer(false);
  new ResizeObserver(() => { if (zone.clientWidth !== largeur) { largeur = zone.clientWidth; ajuster(); } }).observe(zone); // posé dans la page ou écran tourné
  return { element, arreter: () => { clearInterval(minuterie); dictee.abandonner(); } };
}
