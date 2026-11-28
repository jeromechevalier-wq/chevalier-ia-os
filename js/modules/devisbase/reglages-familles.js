// Réglages > Devis 0.2.0 > « Familles d'articles » (PR 3b-1, 28/11/2026) : les familles du catalogue de vente, lues et écrites dans la base de l'espace par la fonction devisBase.
// Même présentation que la section de Devis 0.1.0 (js/modules/devis/reglages-familles.js, réécrite ici sans son état Firestore) : une ligne par famille de premier niveau
// (son type en petit), ses sous-familles en retrait ; un champ pour renommer (en quittant le champ ou par Entrée) ; « Désactiver » (confirmation puis « … · Annuler » 8 s) /
// « Réactiver » ; « + Sous-famille » sous chaque groupe actif ; « + Famille » en bas (nom et type d'article). Catalogue sans aucune famille : « Créer les familles de départ ».
// Les règles (noms en double, dernière famille active, deux niveaux…) sont celles du SERVEUR : l'écran montre ses messages tels quels (textContent), il ne les recopie pas.
// Chaque écriture rend la famille avec son nouveau `modifieLe` : il est rangé tout de suite (un second geste rapide part avec le bon « attendu »), puis la liste se relit
// (un seul chargement à la fois ; le signal du serveur peut en provoquer un second, c'est permis).
import { h, icone, remplir, toast, boutonSelonTexte } from '../../os/ui.js';
import { retirerAvecAnnulation } from '../../os/retrait.js';
import { boutonAjouter } from '../crm/composants.js';
import * as D from './donnees.js';
import { suivreSignal } from './signal.js';
import {
  ErreurReponse, classerErreurAppel, preparerFamille, groupesFamilles, messagesRefus, nomARenommer, nomNettoye, texteTypeFamille,
  OPTIONS_TYPE_FAMILLE, MESSAGE_SANS_FAMILLE, MESSAGE_FAMILLES_POSEES,
} from './logique.js';

const HAUT = '__haut__'; // place des messages et du formulaire « + Famille » (premier niveau)

/** Ajoute la section à `page` ; rend la fonction qui l'arrête (direct, rechargements). */
export function reglagesFamillesDevisBase(page) {
  const message = h('p', { class: 'erreur devisbase-familles-message', role: 'alert', dataset: { role: 'message-familles' } });
  const zone = h('div', { class: 'pile liste-familles-reglages devisbase-familles' });
  const sec = h('section', { class: 'carte-section', id: 'reglages-familles-devisbase' },
    h('h2', {}, icone('tag', { taille: 18 }), 'Familles d’articles'),
    h('p', { class: 'aide' }, 'Les familles rangent les articles de ton catalogue. Tu peux renommer chaque famille et chaque sous-famille, les désactiver, les réactiver, et ajouter des familles et des sous-familles. Une famille désactivée n’est plus proposée pour de nouveaux articles ; ses articles restent dans ton catalogue.'),
    message, zone);
  page.append(sec);

  let familles = null; // familles préparées, ou null tant que rien n'est lu
  let erreurLecture = null; // { message, bouton } de la dernière lecture ratée
  let quitte = false;
  let enCours = false;
  let encore = false;
  let enAttente = false; // un rechargement est arrivé pendant une saisie : on redessine en quittant le champ
  let arretSignal = null;
  let posees = false; // « Créer les familles de départ » en cours
  const erreurs = new Map(); // place → message sous le groupe
  const saisies = new Map(); // clé de champ → texte tapé (survit aux redessins)
  const ouverts = new Set(); // formulaires d'ajout ouverts (id du parent, ou HAUT)
  const renommages = new Set(); // familles dont le renommage est en cours (un seul appel)
  const refuses = new Map(); // id → dernier nom refusé par le serveur (Entrée puis sortie du champ : on ne le renvoie pas)

  const direGeneral = (texte) => { message.textContent = texte || ''; };
  const dire = (place, texte) => {
    if (texte) erreurs.set(place, texte); else erreurs.delete(place);
    const p = zone.querySelector(`[data-erreur="famille-${CSS.escape(place)}"]`);
    if (p) p.textContent = texte || '';
  };
  const trouver = (id) => familles?.find((f) => f.id === id) ?? null;
  /** Range tout de suite la famille rendue par une écriture (nouveau modifieLe, nom, état). */
  const ranger = (brute) => {
    const f = preparerFamille(brute);
    if (!familles || !f.id) return;
    const i = familles.findIndex((x) => x.id === f.id);
    if (i === -1) familles.push(f); else familles[i] = f;
  };
  const saisieEnCours = () => sec.contains(document.activeElement) && document.activeElement.matches('input, select');

  /** Lit les familles. Un seul chargement à la fois : une demande pendant un chargement en relance UN autre après. */
  async function charger() {
    if (quitte) return;
    if (enCours) { encore = true; return; }
    enCours = true;
    try {
      const r = await D.listerFamilles();
      if (r?.ok !== true || !Array.isArray(r.familles)) throw new ErreurReponse();
      if (quitte) return;
      familles = r.familles.filter((f) => f && typeof f === 'object').map(preparerFamille);
      erreurLecture = null;
    } catch (e) {
      if (quitte) return;
      erreurLecture = classerErreurAppel(e);
      console.warn('Devis 0.2.0 : lecture des familles impossible', String(e?.code ?? 'inconnue').slice(0, 40));
    } finally {
      enCours = false;
    }
    if (saisieEnCours()) enAttente = true; else rendre();
    if (encore && !quitte) { encore = false; charger(); }
  }
  sec.addEventListener('focusout', () => setTimeout(() => { if (enAttente && !saisieEnCours()) { enAttente = false; rendre(); } }, 0));

  /**
   * Une écriture : réponse ok → la famille rendue est rangée, la liste se relit, on rend la réponse ; refus → message du serveur sous `place` (la saisie reste),
   * et un conflit ou une famille disparue relit la liste ; panne → message de la table des erreurs sous `place`. Rend la réponse ok, ou null.
   */
  async function ecrire(place, appel) {
    dire(place, '');
    direGeneral('');
    try {
      const r = await appel();
      if (r?.ok === true) {
        if (r.famille) ranger(r.famille);
        charger();
        return r;
      }
      dire(place, messagesRefus(r?.erreurs));
      if (r?.code === 'conflit' || r?.code === 'introuvable') charger();
      return null;
    } catch (e) {
      console.warn('Devis 0.2.0 : écriture d\'une famille impossible', String(e?.code ?? 'inconnue').slice(0, 40));
      dire(place, classerErreurAppel(e).message);
      return null;
    }
  }

  async function renommer(f, champ, place, explicite) {
    const actuelle = trouver(f.id) ?? f;
    const nom = nomARenommer(champ.value, actuelle.nom);
    if (!nom) { if (!nomNettoye(champ.value)) { champ.value = actuelle.nom; saisies.delete(`nom-${f.id}`); } return; }
    // Entrée puis sortie du champ : un seul appel ; mais Entrée (explicite) réessaie toujours après une panne ou un conflit.
    if (renommages.has(f.id) || (!explicite && refuses.get(f.id) === nom)) return;
    renommages.add(f.id);
    try {
      const r = await ecrire(place, () => D.renommerFamille(f.id, nom, actuelle.modifieLe));
      if (r) { refuses.delete(f.id); saisies.delete(`nom-${f.id}`); toast(f.parentId ? 'Sous-famille renommée' : 'Famille renommée'); } else refuses.set(f.id, nom);
    } finally { renommages.delete(f.id); }
  }

  function desactiver(f, place) {
    const haut = !f.parentId;
    let attenduRemise = null;
    dire(place, '');
    const echec = (r) => { dire(place, messagesRefus(r?.erreurs)); if (r?.code === 'conflit' || r?.code === 'introuvable') charger(); return new Error('refus'); };
    const appeler = async (actif, attendu) => {
      try { return await D.activerFamille(f.id, actif, attendu); } catch (e) { dire(place, classerErreurAppel(e).message); throw e; }
    };
    retirerAvecAnnulation({
      titre: haut ? 'Désactiver cette famille ?' : 'Désactiver cette sous-famille ?', libelleOk: 'Désactiver',
      message: `« ${trouver(f.id)?.nom ?? f.nom} » ne sera plus proposée pour de nouveaux articles. Ses articles restent dans ton catalogue. Tu pourras la réactiver quand tu veux.`,
      faire: async () => {
        const r = await appeler(false, trouver(f.id)?.modifieLe ?? f.modifieLe);
        if (r?.ok !== true) throw echec(r);
        ranger(r.famille);
        attenduRemise = r.famille?.modifieLe ?? null; // « Annuler » part avec le modifieLe rendu par la désactivation
        charger();
      },
      defaire: async () => {
        const r = await appeler(true, attenduRemise);
        if (r?.ok !== true) throw echec(r);
        ranger(r.famille);
        charger();
      },
      messageFait: `« ${trouver(f.id)?.nom ?? f.nom} » désactivée`,
      messageErreur: haut ? 'La famille n’a pas pu être désactivée.' : 'La sous-famille n’a pas pu être désactivée.',
    });
  }

  async function reactiver(f, place) {
    const r = await ecrire(place, () => D.activerFamille(f.id, true, trouver(f.id)?.modifieLe ?? f.modifieLe));
    if (r) toast(`« ${r.famille?.nom ?? f.nom} » réactivée`);
  }

  /** Une ligne de famille (premier niveau ou sous-famille). Les messages s'affichent sous le groupe. */
  function ligneFamille(f) {
    const inactive = f.actif === false;
    const haut = !f.parentId;
    const place = haut ? f.id : f.parentId;
    const mot = haut ? 'la famille' : 'la sous-famille';
    const cle = `nom-${f.id}`;
    const champ = h('input', {
      type: 'text', class: `champ${haut ? ' champ-famille-haut' : ''}`, value: saisies.get(cle) ?? f.nom, 'aria-label': `Renommer ${mot} ${f.nom}`, maxlength: '200', dataset: { champ: 'nomFamille' },
      oninput: (e) => { saisies.set(cle, e.target.value); refuses.delete(f.id); },
      onchange: (e) => renommer(f, e.target, place, false),
      onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); renommer(f, e.target, place, true); } },
    });
    const bouton = inactive
      ? h('button', { type: 'button', class: 'bouton bouton-discret bouton-petit', dataset: { action: 'reactiver-famille' }, 'aria-label': `Réactiver ${f.nom}`, onclick: () => reactiver(f, place) }, icone('archive-restore', { taille: 14 }), 'Réactiver')
      : h('button', { type: 'button', class: 'bouton bouton-discret bouton-petit', dataset: { action: 'desactiver-famille' }, 'aria-label': `Désactiver ${f.nom}`, onclick: () => desactiver(f, place) }, icone('archive', { taille: 14 }), 'Désactiver');
    return h('div', { class: `ligne-reglage${inactive ? ' archivee' : ''}`, dataset: { famille: f.id, niveau: haut ? '1' : '2' } },
      champ,
      haut ? h('span', { class: 'aide devisbase-type-famille', dataset: { role: 'type-famille' } }, texteTypeFamille(f.type)) : null,
      inactive ? h('span', { class: 'badge' }, 'Désactivée') : null,
      h('div', { class: 'groupe-boutons' }, bouton));
  }

  /** Formulaire d'ajout (sous-famille de `parent`, ou famille de premier niveau si `parent` est null), montré après le clic sur « + … ». */
  function formulaireAjout(parent) {
    const place = parent ? parent.id : HAUT;
    if (!ouverts.has(place)) {
      return h('div', { class: 'devisbase-ajout-ligne' }, boutonAjouter({
        texte: parent ? 'Sous-famille' : 'Famille', action: parent ? 'ouvrir-sous-famille' : 'ouvrir-famille',
        libelleAria: parent ? `Ajouter une sous-famille à ${parent.nom}` : 'Ajouter une famille',
        surClic: () => { ouverts.add(place); rendre(); zone.querySelector(`[data-formulaire="${CSS.escape(place)}"] input`)?.focus(); },
      }));
    }
    const cle = `ajout-${place}`;
    const champ = h('input', { type: 'text', class: 'champ', placeholder: parent ? 'Nouvelle sous-famille' : 'Nouvelle famille', 'aria-label': parent ? `Nouvelle sous-famille de ${parent.nom}` : 'Nom de la nouvelle famille',
      maxlength: '200', value: saisies.get(cle) ?? '', dataset: { champ: parent ? 'nouvelle-sous-famille' : 'nouvelle-famille' }, oninput: (e) => saisies.set(cle, e.target.value) });
    const type = parent ? null : h('select', { class: 'champ champ-type-famille', 'aria-label': 'Type d’article de la nouvelle famille', dataset: { champ: 'type-famille' }, onchange: (e) => saisies.set(`type-${place}`, e.target.value) },
      OPTIONS_TYPE_FAMILLE.map((o) => h('option', { value: o.valeur, selected: (saisies.get(`type-${place}`) ?? '') === o.valeur }, o.libelle)));
    const enregistrer = h('button', { type: 'submit', class: 'bouton', dataset: { action: parent ? 'enregistrer-sous-famille' : 'enregistrer-famille' } }, icone('plus', { taille: 16 }), 'Ajouter');
    const fermer = () => { ouverts.delete(place); saisies.delete(cle); saisies.delete(`type-${place}`); dire(place, ''); rendre(); };
    let envoi = false;
    const form = h('form', { class: 'ligne-ajout devisbase-ajout', dataset: { formulaire: place },
      onkeydown: (e) => { if (e.key === 'Escape') { e.stopPropagation(); fermer(); } },
      onsubmit: async (e) => {
        e.preventDefault();
        const nom = nomNettoye(champ.value);
        if (!nom) { champ.focus(); return; }
        if (envoi) return;
        envoi = true;
        enregistrer.disabled = true;
        try {
          const r = await ecrire(place, () => D.creerFamille({ nom, parentId: parent ? parent.id : '', type: parent ? '' : type.value }));
          if (r) { ouverts.delete(place); saisies.delete(cle); saisies.delete(`type-${place}`); toast(parent ? `Sous-famille « ${r.famille?.nom ?? nom} » ajoutée` : `Famille « ${r.famille?.nom ?? nom} » ajoutée`); rendre(); }
        } finally { envoi = false; majBouton(); }
      } },
    champ, type, enregistrer,
    h('button', { type: 'button', class: 'bouton bouton-discret', dataset: { action: 'fermer-ajout' }, onclick: fermer }, 'Annuler'));
    const majBouton = boutonSelonTexte(enregistrer, champ); // grisé tant que le nom est vide, plein dès le premier caractère (« Boutons Enregistrer »)
    return form;
  }

  async function poserDepart(bouton) {
    if (posees) return;
    posees = true;
    bouton.disabled = true;
    direGeneral('');
    try {
      const r = await D.poserFamillesDepart();
      if (r?.ok === true && Array.isArray(r.familles)) {
        familles = r.familles.filter((f) => f && typeof f === 'object').map(preparerFamille);
        toast(MESSAGE_FAMILLES_POSEES);
        rendre();
        charger();
      } else {
        direGeneral(messagesRefus(r?.erreurs)); // « déjà posées » ou « seulement quand… » : le message reste au-dessus de la liste rechargée
        charger();
      }
    } catch (e) {
      console.warn('Devis 0.2.0 : familles de départ impossibles', String(e?.code ?? 'inconnue').slice(0, 40));
      direGeneral(classerErreurAppel(e).message);
    } finally {
      posees = false;
      if (bouton.isConnected) bouton.disabled = false;
    }
  }

  function rendre() {
    if (quitte) return;
    enAttente = false;
    if (!familles) {
      remplir(zone, erreurLecture
        ? h('div', { class: 'devisbase-erreur', role: 'alert', dataset: { etat: 'erreur' } },
          h('p', { class: 'mon-espace-erreur' }, icone('triangle-alert', { taille: 18 }), h('span', { dataset: { role: 'message-erreur' } }, erreurLecture.message)),
          h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer-familles' }, onclick: () => { erreurLecture = null; rendre(); charger(); } }, icone('refresh-cw', { taille: 16 }), 'Réessayer'))
        : h('div', { class: 'chargement-bloc', role: 'status', dataset: { etat: 'chargement' } }, h('span', { class: 'rond-chargement' }), h('span', { class: 'aide' }, 'Chargement des familles…')));
      return;
    }
    const pied = [h('p', { class: 'erreur erreur-champ', role: 'alert', dataset: { erreur: `famille-${HAUT}` } }, erreurs.get(HAUT) ?? ''), formulaireAjout(null)];
    if (!familles.length) {
      const bouton = h('button', { type: 'button', class: 'bouton bouton-principal', dataset: { action: 'poser-familles-depart' } }, icone('sparkles', { taille: 16 }), 'Créer les familles de départ');
      bouton.addEventListener('click', () => poserDepart(bouton));
      remplir(zone, h('div', { class: 'devisbase-sans-famille', dataset: { etat: 'vide' } },
        h('p', {}, MESSAGE_SANS_FAMILLE),
        h('p', { class: 'aide' }, 'Les familles de départ sont les 7 familles habituelles (Fournitures, Main d’œuvre, Ouvrages, Sous-traitance, Matériels, Textes, Divers) et leurs sous-familles. Tu pourras les renommer ou les désactiver ensuite.'),
        bouton), ...pied);
      return;
    }
    remplir(zone, ...groupesFamilles(familles).map(({ famille, enfants }) => h('div', { class: 'groupe-famille', dataset: { groupe: famille.id } },
      ligneFamille(famille),
      enfants.length ? enfants.map(ligneFamille) : (famille.parentId ? null : h('p', { class: 'vide-discret' }, 'Aucune sous-famille.')),
      h('p', { class: 'erreur erreur-champ', role: 'alert', dataset: { erreur: `famille-${famille.id}` } }, erreurs.get(famille.id) ?? ''),
      famille.actif === false || famille.parentId ? null : formulaireAjout(famille))), ...pied);
  }

  rendre();
  charger();
  (async () => {
    const espace = await D.espaceDuBadge();
    if (quitte || !espace) return;
    arretSignal = suivreSignal({ ecouter: (surChangement, surErreur) => D.ecouterSignal(espace, surChangement, surErreur), recharger: () => charger() });
  })();

  return () => {
    quitte = true;
    arretSignal?.();
    arretSignal = null;
  };
}
