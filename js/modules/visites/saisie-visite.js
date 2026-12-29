// Saisie des visites : le compte rendu (dessins 3a à 3d). Le texte, les photos et la position partent aussitôt ; rien ne se retire ici (au bureau).
// Le bas de l'écran et les envois sont ceux de ajout.js, les mêmes qu'à l'ordinateur.
import { h, remplir } from '../../os/ui.js';
import { chargement, carteErreur } from '../../os/outils-ecran.js';
import { donnees } from './donnees.js';
import { compteRendu, estPasParti } from './saisie-logique.js';
import { faireSuivre, lireContexte, ecrireContexte, oublierContexte } from './saisie-donnees.js';
import { creerAjout } from './ajout.js';

const PHOTOS_A_LA_FOIS = 4;

export function rendreCompteRendu({ visiteId, email, charpente, contexte: garde, versClient, versAccueil }) {
  let vivant = true;
  let contexte = garde; // null : visite commencée sur un autre appareil, lue dans la base
  let ranges = []; // les éléments que la base a
  let lectureRatee = null;
  let lue = false;
  const images = new Map(); // element_id → image déjà là (envoyée d'ici ou déjà lue)

  const { section, corps, titre } = charpente('visite', { titre: 'Visite', sousTitre: '', surRetour: () => retour() });
  const adresse = section.querySelector('.vis-s-tete p');
  const zone = h('div', { class: 'vis-s-pile' });
  const erreurLecture = h('div', {});
  remplir(corps, h('p', { class: 'vis-s-etiquette' }, 'Compte rendu'), erreurLecture, zone);

  /** Rien n'est parti et rien n'attend : la visite n'existe pas, « Retour » ramène au choix du client sans rien laisser. */
  function retour() {
    const neuve = lue && !lectureRatee && !ranges.length && !ajout.attente.length;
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

  function dessiner() {
    if (!vivant) return;
    const noeuds = ajout.noeuds(compteRendu(ranges, ajout.attente));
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
          ajout.illisible(e.element_id);
        }
      }
    };
    await Promise.all(Array.from({ length: PHOTOS_A_LA_FOIS }, suivante));
  }

  const ajout = creerAjout({
    email, visiteId, images, texte: garde?.texte ?? '',
    surSaisie: (texte) => { if (contexte && texte !== contexte.texte) garderContexte({ texte }); },
    preparer: () => {
      if (contexte) garderContexte({ commencee: contexte.commencee ?? new Date().toISOString() });
      return contexte;
    },
    surAjout: () => { dessiner(); corps.parentElement.scrollTop = corps.parentElement.scrollHeight; },
    surChange: () => dessiner(),
    surParti: (envoi, reponse) => {
      if (!ranges.some((r) => r.element_id === envoi.element_id)) ranges.push(envoi);
      if (reponse.numero) contexte = { ...contexte, numero: reponse.numero };
      entete();
      dessiner();
    },
  });
  const bas = ajout.element;
  if (contexte) section.append(bas);

  async function charger() {
    lectureRatee = null;
    remplir(erreurLecture, chargement());
    const attente = await ajout.charger();
    contexte ??= attente.find((a) => a.contexte)?.contexte ?? null; // le reste de l'appareil a été effacé : la copie emportée par l'envoi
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
    ajout.arreter();
  };
}
