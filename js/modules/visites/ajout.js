// Ajouter à une visite : le module du bas (« + », texte, micro, flèche), le MÊME sur téléphone et sur ordinateur (spec « ajouter sur ordinateur » du 28/12/2026).
// Photos (prise ou choix, réduction, glisser-déposer au bureau), position, envois, lignes « envoi… » et « pas parti ». Chaque écran dit seulement ce qu'il affiche autour.
// Feuilles : css/visites-ajout.css (et css/champ-saisie.css, chargée par le champ).
import { h, icone, remplir, toast } from '../../os/ui.js';
import { chargement, chargerFeuille } from '../../os/outils-ecran.js';
import { creerChampSaisie } from '../../os/champ-saisie.js';
import { heureFr, lienCarte } from './logique.js';
import { dimensionsReduites, PHOTO_MAX_OCTETS, TEXTE_MAX } from './saisie-logique.js';
import { enAttente, mettreEnAttente, faireSuivre, surEnvoi, stockageRefuse } from './saisie-donnees.js';
import { avisNonGarde, abandonnerApresAccord } from './saisie-commun.js';

export const POSITION_BLOQUEE = 'La position est bloquée : autorise-la dans les réglages.';
export const POSITION_INTROUVABLE = 'Position introuvable ici : réessaie dehors.';
export const PHOTO_ILLISIBLE = 'Cette photo n’est pas lisible ici : prends-la avec « Prendre une photo ».';
export const PHOTO_ILLISIBLE_ORDINATEUR = 'Cette photo n’est pas lisible ici : choisis une photo JPEG ou PNG.';

/** Réduit la photo DANS l'appareil et la rend en JPEG base64. Le sens de la photo (portrait, paysage) est celui que le navigateur affiche. */
async function reduire(fichier) {
  const adresse = URL.createObjectURL(fichier);
  try {
    const image = new Image();
    image.src = adresse;
    await image.decode();
    const { largeur, hauteur } = dimensionsReduites(image.naturalWidth, image.naturalHeight);
    const toile = document.createElement('canvas');
    toile.width = largeur;
    toile.height = hauteur;
    toile.getContext('2d').drawImage(image, 0, 0, largeur, hauteur);
    for (const qualite of [0.85, 0.7, 0.5]) {
      const donnee = toile.toDataURL('image/jpeg', qualite).split(',')[1];
      if (donnee && donnee.length * 3 / 4 <= PHOTO_MAX_OCTETS) return donnee;
    }
    throw new Error('photo trop lourde');
  } finally {
    URL.revokeObjectURL(adresse);
  }
}

const porteUnFichier = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files');

/**
 * `preparer()` : le contexte de la visite au moment d'un ajout (null : rien ne part). `surAjout(envoi)` : mis en attente. `surChange()` : une ligne d'attente a changé.
 * `surParti(envoi, reponse)` : arrivé dans la base. `images` : element_id → image, partagée avec l'écran. `ordinateur` : glisser-déposer en plus, et la phrase d'une photo illisible.
 */
export function creerAjout({ email, visiteId, ordinateur = false, images = new Map(), texte = '', surSaisie, preparer, surAjout, surChange, surParti }) {
  chargerFeuille('visites-ajout');
  let vivant = true;
  let attente = [];
  let photosEnCours = Promise.resolve();
  const cadres = new Map(); // element_id → sa case : une photo n'est pas redessinée à chaque envoi

  function ajouter(element) {
    const contexte = preparer();
    if (!contexte) return;
    const envoi = mettreEnAttente(email, contexte, element);
    attente.push(envoi);
    if (envoi.genre === 'photo') images.set(envoi.element_id, `data:image/jpeg;base64,${envoi.photo}`);
    surAjout(envoi);
    void faireSuivre(email);
  }

  function ajouterPhotos(fichiers) {
    photosEnCours = photosEnCours.then(async () => {
      for (const f of fichiers) { // une à une : la mémoire d'un téléphone est petite
        let photo;
        try { photo = await reduire(f); } catch { toast(ordinateur ? PHOTO_ILLISIBLE_ORDINATEUR : PHOTO_ILLISIBLE, { type: 'erreur', duree: 8000 }); continue; }
        if (!vivant) return;
        ajouter({ genre: 'photo', photo });
      }
    }).catch((e) => { console.warn('Visites : photo pas ajoutée', e?.message); });
  }

  function localiser() {
    if (!navigator.geolocation) { toast(POSITION_INTROUVABLE, { type: 'erreur', duree: 8000 }); return; }
    toast('Recherche de ta position…');
    navigator.geolocation.getCurrentPosition(
      (p) => { if (vivant) ajouter({ genre: 'localisation', latitude: p.coords.latitude, longitude: p.coords.longitude }); },
      (e) => toast(e.code === 1 ? POSITION_BLOQUEE : POSITION_INTROUVABLE, { type: 'erreur', duree: 8000 }),
      { enableHighAccuracy: true, timeout: 20_000 });
  }

  const entreePhoto = (genre, attrs) => {
    const entree = h('input', { type: 'file', accept: 'image/*', hidden: true, dataset: { photo: genre }, ...attrs,
      onchange: () => { const f = [...entree.files]; entree.value = ''; ajouterPhotos(f); } });
    return entree;
  };
  const appareil = entreePhoto('appareil', { capture: 'environment' }); // à l'ordinateur, ouvre la fenêtre des fichiers
  const galerie = entreePhoto('galerie', { multiple: true });

  // ———————————————————— les éléments et leurs lignes d'attente

  const attendDe = (e) => h('div', { class: 'vis-s-attente', dataset: { role: e.pasParti ? 'pas-parti' : 'en-route' } },
    e.pasParti
      ? [h('span', { class: 'vis-s-rouge' }, e.refus ? `pas parti : ${e.refus}` : 'pas parti'),
        h('button', { type: 'button', class: 'bouton bouton-secondaire', onclick: () => { void faireSuivre(email); } }, 'Réessayer'),
        e.refus || e.abandonnable ? h('button', { type: 'button', class: 'bouton bouton-secondaire', onclick: async () => {
          if (!await abandonnerApresAccord([e])) return;
          attente = attente.filter((a) => a.element_id !== e.element_id);
          surChange();
        } }, 'Abandonner') : null]
      : h('span', {}, 'envoi…'));

  function casePhoto(e) {
    let cadre = cadres.get(e.element_id);
    if (!cadre) { cadre = h('div', { class: 'vis-s-photo' }); cadres.set(e.element_id, cadre); }
    const src = images.get(e.element_id);
    if (src && !cadre.querySelector('img')) remplir(cadre, h('img', { src, alt: 'Photo de la visite' }));
    else if (!src && !cadre.firstChild) remplir(cadre, chargement({ forme: 'page', texte: 'Photo en cours de lecture' }));
    cadre.classList.toggle('vis-s-photo-attend', e.attend === true);
    cadre.classList.toggle('vis-s-photo-rate', e.pasParti === true);
    return cadre;
  }

  /** Les éléments d'un compte rendu (ceux marqués `attend` ont leur ligne « envoi… » ou « pas parti »), dans l'ordre. */
  function noeuds(elements) {
    const sortie = [];
    let photos = [];
    const fermer = () => {
      if (!photos.length) return;
      sortie.push(h('div', { class: 'vis-s-photos' }, photos.map(casePhoto)));
      const rate = photos.find((p) => p.attend && p.pasParti);
      if (rate) sortie.push(attendDe(rate));
      photos = [];
    };
    for (const e of elements) {
      if (e.genre === 'photo') { photos.push(e); continue; }
      fermer();
      if (e.genre === 'texte') sortie.push(h('p', { class: 'vis-s-texte' }, e.texte));
      else if (e.genre === 'localisation') {
        const carte = lienCarte(e.latitude, e.longitude);
        sortie.push(h('div', { class: 'vis-s-carte vis-s-lieu', dataset: { role: 'localisation' } }, icone('map-pin', { taille: 22 }),
          h('span', {}, h('strong', {}, 'Localisation'), h('span', {}, heureFr(e.le) ? `à ${heureFr(e.le)}` : '')),
          carte ? h('a', { class: 'bouton bouton-secondaire', href: carte, target: '_blank', rel: 'noopener noreferrer' }, 'Ouvrir sur la carte') : null));
      }
      if (e.attend) sortie.push(attendDe(e));
    }
    fermer();
    return sortie;
  }

  // ———————————————————— le bas de l'écran

  const champ = creerChampSaisie({
    etiquette: 'Ta remarque', placeholder: 'Écris ou dicte ta remarque', maximum: TEXTE_MAX, valeur: texte,
    actions: [ // le même menu sur téléphone et à l'ordinateur (décision du 29/12/2026)
      { libelle: 'Prendre une photo', icone: 'camera', action: () => appareil.click() },
      { libelle: 'Photo déjà prise', icone: 'image', action: () => galerie.click() },
      { libelle: 'Joindre la localisation', icone: 'map-pin', action: localiser },
    ],
    surSaisie,
    surEnvoi: (t) => ajouter({ genre: 'texte', texte: t }),
  });
  const avis = avisNonGarde();
  const direStockage = () => { avis.hidden = !stockageRefuse(email, visiteId); };
  const depot = ordinateur ? h('div', { class: 'vis-depot', hidden: true, dataset: { role: 'depot' } }, icone('image', { taille: 28 }), h('span', {}, 'Dépose tes photos ici')) : null;
  const element = h('div', { class: 'vis-s-bas' }, h('div', { class: 'vis-s-colonne' }, avis, depot, champ.element, appareil, galerie));

  // Glisser des photos sur la fiche (ordinateur) : toute la fenêtre les reçoit, et le navigateur n'ouvre jamais l'image lâchée.
  let finDepot = null;
  const cacherDepot = () => { clearTimeout(finDepot); depot.hidden = true; champ.element.hidden = false; };
  const modaleOuverte = () => document.querySelector('[role="dialog"]') !== null;
  const survol = (e) => {
    if (!porteUnFichier(e) || !element.isConnected) return;
    e.preventDefault();
    const refuse = modaleOuverte();
    e.dataTransfer.dropEffect = refuse ? 'none' : 'copy';
    if (refuse) return;
    depot.hidden = false;
    champ.element.hidden = true;
    clearTimeout(finDepot);
    finDepot = setTimeout(cacherDepot, 300); // « dragover » revient sans cesse tant qu'on survole la fenêtre
  };
  const lacher = (e) => {
    if (!porteUnFichier(e) || !element.isConnected) return;
    e.preventDefault();
    cacherDepot();
    if (!modaleOuverte()) ajouterPhotos([...e.dataTransfer.files]);
  };
  if (ordinateur) {
    window.addEventListener('dragover', survol);
    window.addEventListener('drop', lacher);
  }

  const desabonner = surEnvoi(({ type, envoi, reponse }) => {
    if (!vivant || envoi.visite_id !== visiteId) return;
    direStockage();
    if (type === 'non-garde') return;
    if (type === 'parti') {
      attente = attente.filter((a) => a.element_id !== envoi.element_id);
      surParti(envoi, reponse);
    } else surChange();
  });

  return {
    element,
    noeuds,
    get attente() { return attente; },
    /** Ce qui attend encore dans l'appareil pour cette visite. */
    async charger() {
      attente = await enAttente(email, visiteId);
      for (const a of attente) { if (a.genre === 'photo') images.set(a.element_id, `data:image/jpeg;base64,${a.photo}`); }
      direStockage();
      return attente;
    },
    /** Le texte tapé dans le champ et pas encore rangé. */
    texteTape: () => champ.element.querySelector('textarea').value,
    photosPretes: () => photosEnCours,
    illisible(elementId) {
      const cadre = cadres.get(elementId);
      if (cadre) remplir(cadre, h('span', {}, 'Photo illisible'));
    },
    arreter() {
      vivant = false;
      champ.arreter();
      desabonner();
      if (ordinateur) {
        clearTimeout(finDepot);
        window.removeEventListener('dragover', survol);
        window.removeEventListener('drop', lacher);
      }
    },
  };
}
