// Saisie des visites : le compte rendu (dessins 3a à 3d). Le texte, les photos et la position partent aussitôt ; rien ne se retire ici (au bureau).
import { h, icone, remplir, toast } from '../../os/ui.js';
import { chargement, carteErreur } from '../../os/outils-ecran.js';
import { creerChampSaisie } from '../../os/champ-saisie.js';
import { donnees } from './donnees.js';
import { heureFr, lienCarte } from './logique.js';
import { compteRendu, dimensionsReduites, estPasParti, PHOTO_MAX_OCTETS, TEXTE_MAX } from './saisie-logique.js';
import { enAttente, mettreEnAttente, faireSuivre, surEnvoi, lireContexte, ecrireContexte, oublierContexte, stockageRefuse } from './saisie-donnees.js';
import { avisNonGarde, abandonnerApresAccord } from './saisie-commun.js';

export const POSITION_BLOQUEE = 'La position est bloquée : autorise-la dans les réglages.';
export const POSITION_INTROUVABLE = 'Position introuvable ici : réessaie dehors.';
export const PHOTO_ILLISIBLE = 'Cette photo n’est pas lisible ici : prends-la avec « Prendre une photo ».';
const PHOTOS_A_LA_FOIS = 4;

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

export function rendreCompteRendu({ visiteId, email, charpente, contexte: garde, versClient, versAccueil }) {
  let vivant = true;
  let contexte = garde; // null : visite commencée sur un autre appareil, lue dans la base
  let ranges = []; // les éléments que la base a
  let attente = [];
  let lectureRatee = null;
  let lue = false;
  const images = new Map(); // element_id → image déjà là (envoyée d'ici ou déjà lue)
  const cadres = new Map(); // element_id → sa case : une photo n'est pas redessinée à chaque envoi

  const { section, corps, titre } = charpente('visite', { titre: 'Visite', sousTitre: '', surRetour: () => retour() });
  const adresse = section.querySelector('.vis-s-tete p');
  const zone = h('div', { class: 'vis-s-pile' });
  const erreurLecture = h('div', {});
  remplir(corps, h('p', { class: 'vis-s-etiquette' }, 'Compte rendu'), erreurLecture, zone);

  /** Rien n'est parti et rien n'attend : la visite n'existe pas, « Retour » ramène au choix du client sans rien laisser. */
  function retour() {
    const neuve = lue && !lectureRatee && !ranges.length && !attente.length;
    if (neuve && !lireContexte(email, visiteId)?.texte?.trim()) { oublierContexte(email, visiteId); versClient(); return; }
    versAccueil();
  }

  function entete() {
    if (!contexte) return;
    titre.textContent = `${contexte.client_nom} · visite n° ${contexte.numero}`;
    adresse.textContent = contexte.adresse ?? '';
  }

  const garderContexte = (champs) => {
    contexte = { ...contexte, ...champs };
    ecrireContexte(email, contexte);
  };

  function ajouter(element) {
    if (!contexte) return;
    garderContexte({ commencee: contexte.commencee ?? new Date().toISOString() });
    const envoi = mettreEnAttente(email, contexte, element);
    attente.push(envoi);
    if (envoi.genre === 'photo') images.set(envoi.element_id, `data:image/jpeg;base64,${envoi.photo}`);
    dessiner();
    corps.parentElement.scrollTop = corps.parentElement.scrollHeight;
    void faireSuivre(email);
  }

  async function ajouterPhotos(fichiers) {
    for (const f of fichiers) { // une à une : la mémoire d'un téléphone est petite
      let photo;
      try { photo = await reduire(f); } catch { toast(PHOTO_ILLISIBLE, { type: 'erreur', duree: 8000 }); continue; }
      if (!vivant) return;
      ajouter({ genre: 'photo', photo });
    }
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
      onchange: () => { const f = [...entree.files]; entree.value = ''; void ajouterPhotos(f); } });
    return entree;
  };
  const appareil = entreePhoto('appareil', { capture: 'environment' });
  const galerie = entreePhoto('galerie', { multiple: true });

  // ———————————————————— le compte rendu

  const attendDe = (e) => h('div', { class: 'vis-s-attente', dataset: { role: e.pasParti ? 'pas-parti' : 'en-route' } },
    e.pasParti
      ? [h('span', { class: 'vis-s-rouge' }, e.refus ? `pas parti : ${e.refus}` : 'pas parti'),
        h('button', { type: 'button', class: 'bouton bouton-secondaire', onclick: () => { void faireSuivre(email); } }, 'Réessayer'),
        e.refus || e.abandonnable ? h('button', { type: 'button', class: 'bouton bouton-secondaire', onclick: async () => {
          if (!await abandonnerApresAccord([e])) return;
          attente = attente.filter((a) => a.element_id !== e.element_id);
          dessiner();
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

  function dessiner() {
    if (!vivant) return;
    const noeuds = [];
    let photos = [];
    const fermer = () => {
      if (!photos.length) return;
      noeuds.push(h('div', { class: 'vis-s-photos' }, photos.map(casePhoto)));
      const rate = photos.find((p) => p.attend && p.pasParti);
      if (rate) noeuds.push(attendDe(rate));
      photos = [];
    };
    for (const e of compteRendu(ranges, attente)) {
      if (e.genre === 'photo') { photos.push(e); continue; }
      fermer();
      if (e.genre === 'texte') noeuds.push(h('p', { class: 'vis-s-texte' }, e.texte));
      else if (e.genre === 'localisation') {
        const carte = lienCarte(e.latitude, e.longitude);
        noeuds.push(h('div', { class: 'vis-s-carte vis-s-lieu', dataset: { role: 'localisation' } }, icone('map-pin', { taille: 22 }),
          h('span', {}, h('strong', {}, 'Localisation'), h('span', {}, heureFr(e.le) ? `à ${heureFr(e.le)}` : '')),
          carte ? h('a', { class: 'bouton bouton-secondaire', href: carte, target: '_blank', rel: 'noopener noreferrer' }, 'Ouvrir sur la carte') : null));
      }
      if (e.attend) noeuds.push(attendDe(e));
    }
    fermer();
    remplir(zone, noeuds.length ? noeuds : lue && !lectureRatee ? h('p', { class: 'vis-s-vide' }, 'Dicte ta remarque, ou prends une photo avec « + ».') : null);
  }

  async function lirePhotos() {
    const file = ranges.filter((e) => e.genre === 'photo' && !images.has(e.element_id));
    const suivante = async () => {
      while (vivant && file.length) {
        const e = file.shift();
        try {
          const r = await donnees.photo(e.element_id);
          if (!vivant) return;
          images.set(e.element_id, `data:${r.type_mime};base64,${r.photo}`);
          dessiner();
        } catch {
          const cadre = cadres.get(e.element_id);
          if (cadre) remplir(cadre, h('span', {}, 'Photo illisible'));
        }
      }
    };
    await Promise.all(Array.from({ length: PHOTOS_A_LA_FOIS }, suivante));
  }

  const champ = creerChampSaisie({
    etiquette: 'Ta remarque', placeholder: 'Écris ou dicte ta remarque', maximum: TEXTE_MAX, valeur: garde?.texte ?? '',
    actions: [
      { libelle: 'Prendre une photo', icone: 'camera', action: () => appareil.click() },
      { libelle: 'Photo déjà prise', icone: 'image', action: () => galerie.click() },
      { libelle: 'Joindre la localisation', icone: 'map-pin', action: localiser },
    ],
    surSaisie: (texte) => { if (contexte && texte !== contexte.texte) garderContexte({ texte }); },
    surEnvoi: (texte) => ajouter({ genre: 'texte', texte }),
  });
  const avis = avisNonGarde();
  const direStockage = () => { avis.hidden = !stockageRefuse(email, visiteId); };
  const bas = h('div', { class: 'vis-s-bas' }, h('div', { class: 'vis-s-colonne' }, avis, champ.element, appareil, galerie));
  if (contexte) section.append(bas);

  const desabonner = surEnvoi(({ type, envoi, reponse }) => {
    if (!vivant || envoi.visite_id !== visiteId) return;
    direStockage();
    if (type === 'non-garde') return;
    if (type === 'parti') {
      attente = attente.filter((a) => a.element_id !== envoi.element_id);
      if (!ranges.some((r) => r.element_id === envoi.element_id)) ranges.push(envoi);
      if (reponse.numero) contexte = { ...contexte, numero: reponse.numero };
      entete();
    }
    dessiner();
  });

  async function charger() {
    lectureRatee = null;
    remplir(erreurLecture, chargement());
    attente = await enAttente(email, visiteId);
    contexte ??= attente.find((a) => a.contexte)?.contexte ?? null; // le reste de l'appareil a été effacé : la copie emportée par l'envoi
    direStockage();
    for (const a of attente) { if (a.genre === 'photo') images.set(a.element_id, `data:image/jpeg;base64,${a.photo}`); }
    let introuvable = contexte?.neuve === true; // commencée ici et rien n'est encore arrivé : inutile de la demander à la base
    if (!introuvable) try {
      const r = await donnees.visite(visiteId);
      ranges = r.elements;
      const v = r.visite;
      contexte = { texte: '', ...lireContexte(email, visiteId), visite_id: visiteId, client_genre: v.client_genre, client_id: v.client_id, client_nom: v.client_nom, demande_id: v.demande_id, adresse: v.adresse, numero: v.numero, jour: v.jour, neuve: false };
    } catch (e) {
      if (e?.details?.code === 'visite_introuvable' && contexte) introuvable = true; // pas encore partie
      else lectureRatee = e;
    }
    if (!vivant) return;
    if (contexte && !bas.isConnected) section.append(bas);
    lue = true;
    entete();
    if (lectureRatee) remplir(erreurLecture, carteErreur(estPasParti(lectureRatee) ? null : lectureRatee, contexte ? 'Pas de réseau : ce qui est déjà rangé n’est pas affiché.' : 'Cette visite n’a pas pu être lue.', () => { void charger(); }));
    else remplir(erreurLecture);
    dessiner();
    if (!introuvable) void lirePhotos();
    void faireSuivre(email);
  }

  entete();
  void charger();
  return () => {
    vivant = false;
    champ.arreter();
    desabonner();
  };
}
