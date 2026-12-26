// Module « Visites » : le compte rendu d'une visite (dessin 5). Page de garde, blocs, texte corrigé sur place (enregistré en quittant le champ).
// Tout texte reçu est posé en TEXTE (h() ou `value`), jamais en HTML. Aucun bouton jaune : « Télécharger le PDF » arrive avec le PDF (PR B).
import { h, icone, remplir, toast, ouvrirMenu, valeurManquante, iconeInfo } from '../../os/ui.js';
import { donnees, messageRefus } from './donnees.js';
import { blocsDe, dateFr, ETATS_DEMANDE } from './logique.js';
import { nomDe, pastilleEtat, chargement, carteErreur } from './commun.js';
import { croixPhoto, menuBloc, lignesLocalisation, fenetreChanger } from './gestes.js';

const TYPES_PHOTO = ['image/jpeg', 'image/png', 'image/webp'];
const PHOTOS_A_LA_FOIS = 4;
export const TEXTE_VIDE_REFUSE = 'Le texte ne peut pas être vide : l’ancien est revenu.';

export function rendreVisite(conteneur, { id, poste = null, retour }) {
  let vivant = true;
  let numero = 0;
  let visite = null;
  let champs = []; // les textes du compte rendu, pour enregistrer ce qui ne l'est pas encore en quittant l'écran
  const images = new Map(); // photos déjà lues : un compte rendu redessiné ne les relit pas
  let dessin = 0;
  const page = h('div', { class: 'page page-visite', dataset: { module: 'visites' } });
  const tete = h('div', {});
  const garde = h('section', { class: 'carte-section vis-garde', dataset: { role: 'page-de-garde' } });
  const blocs = h('div', { class: 'pile', dataset: { role: 'blocs' } });
  remplir(conteneur, page);

  const boutonRetour = () => h('button', { type: 'button', class: 'vis-retour', dataset: { action: 'retour' }, onclick: retour }, icone('chevron-left', { taille: 16 }), 'Retour');

  // ———————————————————— en-tête et page de garde

  function dessinerTete() {
    const plus = h('button', { type: 'button', class: 'bouton bouton-secondaire', 'aria-label': 'Autres actions', 'aria-haspopup': 'menu', dataset: { action: 'plus' },
      onclick: () => ouvrirMenu(plus, [{ libelle: 'Marquer comme relue', icone: 'check', desactive: visite.etat === 'relue', titreInfo: visite.etat === 'relue' ? 'Cette visite est déjà relue.' : null, action: () => { void marquerRelue(); } },
        { libelle: 'Changer de client', icone: 'user', action: () => fenetreChanger(visite, 'client', () => relire(true)) },
        { libelle: 'Changer de demande', icone: 'arrow-right-left', action: () => fenetreChanger(visite, 'demande', () => relire(true)) }]) }, icone('ellipsis', { taille: 16 }));
    remplir(tete, boutonRetour(), h('header', { class: 'page-tete' },
      h('div', {}, h('h1', {}, `${visite.client_nom} · visite n° ${visite.numero}`), pastilleEtat(visite.etat)),
      h('div', { class: 'page-actions' }, plus)));
  }

  async function marquerRelue() {
    try { await donnees.marquerRelue(visite.visite_id); } catch (e) { toast(messageRefus(e), { type: 'erreur', duree: 8000 }); return; }
    if (!vivant) return;
    visite.etat = 'relue';
    dessinerTete();
  }

  const ligne = (cle, libelle, valeur) => h('div', { dataset: { ligne: cle } }, h('dt', { class: 'etiquette' }, libelle), h('dd', {}, valeur));

  function ligneAdresse() {
    const zone = h('div', { class: 'vis-adresse' });
    const stylo = h('button', { type: 'button', class: 'bouton-icone crayon', 'aria-label': 'Modifier : Adresse de la visite', title: 'Modifier', dataset: { action: 'modifier-adresse' }, onclick: () => saisir() }, icone('pencil', { taille: 14 }));
    const lire = () => remplir(zone, h('span', {}, visite.adresse || valeurManquante('Adresse non saisie : ajoute-la avec le stylo.', 'Adresse')), stylo);
    function saisir() {
      let occupe = false;
      const champ = h('input', { class: 'champ', type: 'text', maxlength: '500', value: visite.adresse ?? '', 'aria-label': 'Adresse de la visite' });
      const erreur = h('p', { class: 'erreur', role: 'alert', hidden: true, dataset: { erreur: 'adresse' } });
      const annuler = () => { lire(); stylo.focus(); };
      const enregistrer = async () => {
        if (occupe) return;
        const valeur = champ.value.trim();
        if (valeur === (visite.adresse ?? '')) { annuler(); return; }
        occupe = true;
        try { await donnees.modifierAdresse(visite.demande_id, valeur); } catch (e) { occupe = false; erreur.textContent = messageRefus(e); erreur.hidden = false; return; }
        visite.adresse = valeur || null;
        if (vivant) lire();
      };
      champ.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); void enregistrer(); }
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); annuler(); }
      });
      remplir(zone, h('span', { class: 'vis-adresse-saisie' }, champ,
        h('span', { class: 'aide' }, 'Elle vaut pour toutes les visites de la même demande.'), erreur,
        h('span', { class: 'vis-boutons' },
          h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'annuler' }, onclick: annuler }, 'Annuler'),
          h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'enregistrer' }, onclick: () => { void enregistrer(); } }, 'Enregistrer'))));
      champ.focus();
    }
    lire();
    return ligne('adresse', 'Adresse de la visite', zone);
  }

  function ligneDemande() {
    const choix = h('select', { class: 'champ vis-demande', 'aria-label': 'Demande', dataset: { role: 'demande' } }, Object.entries(ETATS_DEMANDE).map(([v, t]) => h('option', { value: v }, t)));
    choix.value = visite.demande_etat;
    choix.addEventListener('change', async () => {
      const voulu = choix.value;
      choix.disabled = true;
      try { await donnees.modifierEtat(visite.demande_id, voulu); visite.demande_etat = voulu; }
      catch (e) { choix.value = visite.demande_etat; toast(messageRefus(e), { type: 'erreur', duree: 8000 }); }
      choix.disabled = false;
    });
    return ligne('demande', 'Demande', choix);
  }

  function dessinerGarde() {
    remplir(garde, h('h2', {}, `Compte rendu de visite n° ${visite.numero}`), h('dl', { class: 'vis-garde-grille' },
      ligne('client', 'Client', visite.client_nom), ligne('date', 'Date', dateFr(visite.jour)),
      ligneAdresse(), ligne('faite-par', 'Faite par', nomDe(visite.faite_par)),
      ligneDemande()));
  }

  // ———————————————————— les blocs : photos puis texte

  async function lirePhoto(element, case_) {
    const image = (src) => h('img', { src, alt: 'Photo de la visite' });
    if (images.has(element.element_id)) { remplir(case_, image(images.get(element.element_id))); return; }
    remplir(case_, h('span', { class: 'rond-chargement', role: 'status', 'aria-label': 'Photo en cours de lecture' }));
    try {
      const r = await donnees.photo(element.element_id);
      if (!vivant) return;
      if (!TYPES_PHOTO.includes(r.type_mime)) throw new Error('type de photo inconnu');
      images.set(element.element_id, `data:${r.type_mime};base64,${r.photo}`);
      remplir(case_, image(images.get(element.element_id)));
    } catch (e) {
      if (!vivant) return;
      console.warn('Visites : photo illisible', e?.message);
      remplir(case_, h('span', { class: 'aide' }, 'Photo illisible'), h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'reessayer-photo' }, onclick: () => { void lirePhoto(element, case_); } }, 'Réessayer'));
    }
  }

  /** Quelques photos à la fois : un compte rendu peut en avoir beaucoup. */
  async function lirePhotos(file) {
    const n = dessin;
    const suivante = async () => { while (vivant && n === dessin && file.length) { const [e, c] = file.shift(); await lirePhoto(e, c); } };
    await Promise.all(Array.from({ length: PHOTOS_A_LA_FOIS }, suivante));
  }

  function champTexte(element) {
    let enregistre = element.texte ?? '';
    let chaine = Promise.resolve();
    let envoye = null;
    const zone = h('textarea', { class: 'vis-texte', rows: '1', maxlength: '5000', 'aria-label': 'Texte du compte rendu', dataset: { role: 'texte', id: element.element_id } });
    zone.value = enregistre;
    const erreur = h('p', { class: 'erreur', role: 'alert', hidden: true, dataset: { erreur: 'texte' } });
    const ajuster = () => { zone.style.height = 'auto'; zone.style.height = `${zone.scrollHeight + 2}px`; };
    const dire = (t) => { erreur.textContent = t ?? ''; erreur.hidden = !t; };
    function enregistrer() {
      const valeur = zone.value;
      if (!valeur.trim()) { zone.value = enregistre; ajuster(); dire(TEXTE_VIDE_REFUSE); return; }
      if (valeur === (envoye ?? enregistre)) return;
      envoye = valeur;
      dire(null);
      chaine = chaine.then(async () => {
        try { await donnees.corrigerTexte(element.element_id, valeur); enregistre = valeur; element.texte = valeur; dire(null); }
        catch (e) {
          // Le texte tapé reste dans le champ : quitter de nouveau le champ réessaie.
          const message = `Pas enregistré. ${messageRefus(e)}`;
          if (vivant) dire(message); else toast(message, { type: 'erreur', duree: 8000 });
        } finally { if (envoye === valeur) envoye = null; }
      });
    }
    zone.addEventListener('input', ajuster);
    zone.addEventListener('blur', () => { if (vivant) enregistrer(); });
    zone.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); zone.value = enregistre; ajuster(); dire(null); zone.blur(); } });
    champs.push({ enregistrer: () => { if (zone.value.trim()) enregistrer(); }, ajuster, attendre: () => chaine,
      // Un texte tapé que la base n'a pas pris : gardé si le compte rendu est redessiné.
      brouillon: () => (zone.value === enregistre ? null : { id: element.element_id, valeur: zone.value, message: erreur.textContent }),
      reprendre: (b) => { zone.value = b.valeur; dire(b.message); } });
    return h('div', {}, zone, erreur);
  }

  function dessinerBlocs(elements) {
    dessin += 1;
    champs = [];
    const file = [];
    const liste = blocsDe(elements).map((b) => h('section', { class: 'carte-section vis-bloc', dataset: { role: 'bloc' } },
      menuBloc(b, () => relire()),
      b.photos.length ? h('div', { class: 'vis-photos' }, b.photos.map((p) => { const c = h('div', { class: 'vis-photo-image' }); file.push([p, c]); return h('div', { class: 'vis-photo', dataset: { id: p.element_id } }, c, croixPhoto(p, () => relire())); })) : null,
      b.texte ? champTexte(b.texte) : null));
    const lieux = lignesLocalisation(elements);
    remplir(blocs, liste.length || lieux.length ? [...liste, ...lieux] : h('div', { class: 'etat-vide carte-section', role: 'status', dataset: { etat: 'vide' } }, h('p', {}, 'Ce compte rendu est vide.')));
    champs.forEach((c) => c.ajuster());
    void lirePhotos(file);
  }

  /** Après un geste : la visite est relue sans vider l'écran (la page ne bouge pas). `tout` : l'en-tête et la page de garde changent aussi. */
  async function relire(tout = false) {
    if (!vivant) return;
    await Promise.all(champs.map((c) => c.attendre()));
    const n = ++numero;
    let lue;
    try { lue = await donnees.visite(id); }
    catch { if (vivant && n === numero) await charger(); return; }
    if (!vivant || n !== numero) return;
    const brouillons = champs.map((c) => c.brouillon()).filter(Boolean);
    visite = lue.visite;
    poste?.nommer?.(`${visite.client_nom} · n° ${visite.numero}`);
    if (tout) { dessinerTete(); dessinerGarde(); }
    dessinerBlocs(lue.elements);
    brouillons.forEach((b) => {
      const i = [...blocs.querySelectorAll('textarea.vis-texte')].findIndex((z) => z.dataset.id === b.id);
      if (i >= 0) { champs[i].reprendre(b); champs[i].ajuster(); }
    });
  }

  async function charger() {
    const n = ++numero;
    remplir(page, boutonRetour(), chargement());
    let lue;
    try {
      lue = await donnees.visite(id);
    } catch (e) {
      if (!vivant || n !== numero) return;
      if (e?.details?.code === 'visite_introuvable') remplir(page, boutonRetour(), h('div', { class: 'etat-vide carte-section', role: 'status', dataset: { etat: 'introuvable' } }, h('p', {}, 'Visite introuvable.')));
      else remplir(page, boutonRetour(), carteErreur(e, 'Cette visite n’a pas pu être lue.', () => charger()));
      return;
    }
    if (!vivant || n !== numero) return;
    visite = lue.visite;
    poste?.nommer?.(`${visite.client_nom} · n° ${visite.numero}`);
    remplir(page, tete, garde, blocs);
    dessinerTete();
    dessinerGarde();
    dessinerBlocs(lue.elements);
  }

  void charger();
  return () => {
    champs.forEach((c) => c.enregistrer());
    vivant = false;
  };
}
