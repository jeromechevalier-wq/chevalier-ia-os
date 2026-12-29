// Module « Visites » : le compte rendu d'une visite (dessin 5). Page de garde, blocs, texte corrigé sur place (enregistré en quittant le champ).
// Tout texte reçu est posé en TEXTE (h() ou `value`), jamais en HTML. Au repos, un seul bouton jaune : « Télécharger le PDF ».
// En bas, le module d'ajout du téléphone (ajout.js) : texte, photos (choisies ou glissées), localisation.
import { h, icone, remplir, toast, valeurManquante, iconeInfo } from '../../os/ui.js';
import { donnees, messageRefus } from './donnees.js';
import { blocsDe, dateFr, ETATS_DEMANDE } from './logique.js';
import { nomDe, chargement, carteErreur } from './commun.js';
import { poubellePhoto, poubelleBloc, lignesLocalisation, fenetreChanger } from './gestes.js';
import { lireContexte, ecrireContexte, oublierContexte, faireSuivre } from './saisie-donnees.js';
import { creerAjout } from './ajout.js';

const TYPES_PHOTO = ['image/jpeg', 'image/png', 'image/webp'];
const PHOTOS_A_LA_FOIS = 4;
export const TEXTE_VIDE_REFUSE = 'Le texte ne peut pas être vide : l’ancien est revenu.';
export const PDF_TEXTE_PAS_ENREGISTRE = 'Un texte n’est pas enregistré : corrige-le avant de télécharger le PDF.';
export const PDF_REMARQUE_PAS_RANGEE = 'Range ta remarque avec la flèche, ou efface-la.';
export const PDF_ENVOI_PAS_PARTI = 'Un ajout n’est pas parti : « Réessayer » avant de télécharger le PDF.';
const AJOUT_PAS_RELU = 'C’est enregistré, mais la fiche n’a pas pu être relue : recharge la page.';
const PDF_RATE = 'Le PDF n’a pas pu être téléchargé. Réessaie.';
/** La base retire les espaces du début et de la fin (`btrim`) : la même chose ici, pour le `texte_avant` de la correction suivante. */
const sansEspaces = (v) => v.replace(/^ +| +$/g, '');

export function rendreVisite(conteneur, { id, compte = null, poste = null, retour }) {
  let vivant = true;
  let numero = 0;
  let visite = null;
  let champs = []; // les textes du compte rendu, pour enregistrer ce qui ne l'est pas encore en quittant l'écran
  const images = new Map(); // photos déjà lues : un compte rendu redessiné ne les relit pas
  let dessin = 0;
  let blocsPoses = new Map(); // ce que contient un bloc → { noeud, champ } : un ajout ne redessine pas les blocs qui ne changent pas
  let teteARefaire = false;
  const email = String(compte?.email ?? '').toLowerCase();
  let ajout = null; // le module du bas, créé quand la visite est lue
  const partis = new Map(); // arrivés dans la base, pas encore relus dans les blocs
  const enAttenteZone = h('div', { class: 'carte-section vis-attente', hidden: true, dataset: { role: 'en-attente' } });
  const page = h('div', { class: 'page page-visite', dataset: { module: 'visites' } });
  const tete = h('div', {});
  const garde = h('section', { class: 'carte-section vis-garde', dataset: { role: 'page-de-garde' } });
  const blocs = h('div', { class: 'pile', dataset: { role: 'blocs' } });
  remplir(conteneur, page);

  const boutonRetour = () => h('button', { type: 'button', class: 'vis-retour', dataset: { action: 'retour' }, onclick: retour }, icone('chevron-left', { taille: 16 }), 'Retour');

  // ———————————————————— en-tête et page de garde

  function dessinerTete() {
    remplir(tete, boutonRetour(), h('header', { class: 'page-tete' },
      h('div', {}, h('h1', {}, `${visite.client_nom} · visite n° ${visite.numero}`)),
      h('div', { class: 'page-actions' }, boutonPdf)));
  }

  const boutonPdf = h('button', { type: 'button', class: 'bouton bouton-principal', dataset: { action: 'pdf' }, onclick: () => { void telecharger(); } }, icone('download', { taille: 16 }), 'Télécharger le PDF');

  async function telecharger() {
    if (boutonPdf.disabled) return;
    if (ajout?.texteTape().trim()) { toast(PDF_REMARQUE_PAS_RANGEE, { type: 'erreur', duree: 8000 }); return; }
    boutonPdf.disabled = true;
    boutonPdf.setAttribute('aria-busy', 'true');
    try {
      // Les ajouts en route d'abord, puis les textes en cours d'enregistrement : le PDF est fait de ce que la base a.
      if (ajout) {
        await ajout.photosPretes();
        if (ajout.attente.length) await faireSuivre(email);
        if (ajout.attente.length) { toast(PDF_ENVOI_PAS_PARTI, { type: 'erreur', duree: 8000 }); return; }
      }
      champs.forEach((c) => c.enregistrer());
      const gardes = await Promise.all(champs.map((c) => c.attendre()));
      if (!gardes.every(Boolean)) { toast(PDF_TEXTE_PAS_ENREGISTRE, { type: 'erreur', duree: 8000 }); return; }
      let recu;
      try { recu = await donnees.pdf(visite.visite_id); } catch (e) { toast(e?.details?.code ? messageRefus(e) : PDF_RATE, { type: 'erreur', duree: 8000 }); return; }
      enregistrerFichier(recu.fichier, recu.nom);
    } finally {
      boutonPdf.disabled = false;
      boutonPdf.removeAttribute('aria-busy');
    }
  }

  function enregistrerFichier(fichier, nom) {
    const adresse = URL.createObjectURL(fichier);
    const lien = h('a', { href: adresse, download: nom });
    document.body.append(lien);
    lien.click();
    lien.remove();
    setTimeout(() => URL.revokeObjectURL(adresse), 60_000);
  }

  const ligne = (cle, libelle, valeur) => h('div', { dataset: { ligne: cle } }, h('dt', { class: 'etiquette' }, libelle), h('dd', {}, valeur));

  /** Le crayon d'un changement : son nom est lu au survol et par un robot. */
  const crayonChanger = (genre, nom, precision = nom) => h('button', { type: 'button', class: 'bouton-icone crayon', 'aria-label': precision, title: nom, dataset: { action: `changer-${genre}` },
    onclick: () => fenetreChanger(visite, genre, () => relire(true)) }, icone('pencil', { taille: 14 }));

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
        try { await donnees.modifierAdresse(visite.demande_id, valeur); } catch (e) {
          occupe = false;
          // Case fermée ou écran quitté pendant l'envoi : le refus est dit quand même.
          if (vivant && champ.isConnected) { erreur.textContent = messageRefus(e); erreur.hidden = false; } else toast(`Adresse pas enregistrée. ${messageRefus(e)}`, { type: 'erreur', duree: 8000 });
          return;
        }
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
    const choix = h('select', { class: 'champ vis-demande', 'aria-label': 'État de la demande', dataset: { role: 'demande' } }, Object.entries(ETATS_DEMANDE).map(([v, t]) => h('option', { value: v }, t)));
    choix.value = visite.demande_etat;
    choix.addEventListener('change', async () => {
      const voulu = choix.value;
      choix.disabled = true;
      try { await donnees.modifierEtat(visite.demande_id, voulu); visite.demande_etat = voulu; }
      catch (e) { choix.value = visite.demande_etat; toast(messageRefus(e), { type: 'erreur', duree: 8000 }); }
      choix.disabled = false;
    });
    return ligne('demande', 'Demande', h('div', { class: 'vis-valeur' }, choix, crayonChanger('demande', 'Changer de demande', 'Changer de demande (rattacher la visite à une autre demande)')));
  }

  function dessinerGarde() {
    remplir(garde, h('h2', {}, `Compte rendu de visite n° ${visite.numero}`), h('dl', { class: 'vis-garde-grille' },
      ligne('client', 'Client', h('div', { class: 'vis-valeur' }, h('span', {}, visite.client_nom), crayonChanger('client', 'Changer de client'))), ligne('date', 'Date', dateFr(visite.jour)),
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

  /** « Voir le texte d'origine » (dessin 7) : seulement sous un texte corrigé ; lecture seule. */
  function blocOrigine(element) {
    const zone = h('div', { class: 'vis-origine' });
    let ouvert = false;
    const lien = h('button', { type: 'button', class: 'vis-lien', dataset: { action: 'texte-origine' }, 'aria-expanded': 'false', onclick: () => { void basculer(); } });
    const corps = h('div', {});
    function dessiner() {
      lien.textContent = ouvert ? 'Masquer le texte d’origine' : 'Voir le texte d’origine';
      lien.setAttribute('aria-expanded', String(ouvert));
    }
    async function lireOrigine() {
      remplir(corps, h('span', { class: 'aide', role: 'status' }, 'Chargement…'));
      try {
        const r = await donnees.texteOrigine(element.element_id);
        if (!ouvert) return;
        remplir(corps, h('blockquote', { class: 'vis-citation' }, h('span', { class: 'etiquette' }, 'Texte d’origine'), h('p', {}, r.texte_origine ?? '')));
      } catch (e) {
        console.warn('Visites : texte d’origine illisible', e?.message);
        remplir(corps, h('p', { class: 'erreur', role: 'alert', dataset: { erreur: 'origine' } }, 'Le texte d’origine n’a pas pu être lu.'),
          h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'reessayer-origine' }, onclick: () => { void lireOrigine(); } }, 'Réessayer'));
      }
    }
    async function basculer() {
      ouvert = !ouvert;
      dessiner();
      if (!ouvert) remplir(corps);
      else await lireOrigine();
    }
    const montrer = (corrige) => {
      if (corrige) { dessiner(); remplir(zone, lien, corps); } else { ouvert = false; remplir(corps); remplir(zone); }
    };
    montrer(element.corrige === true);
    /** Après une correction : le lien apparaît (ou disparaît si le texte d'origine est revenu). Une lecture qui échoue ne change rien. */
    async function relire() {
      try {
        const r = await donnees.texteOrigine(element.element_id);
        element.corrige = typeof r.texte_origine === 'string' && r.texte_origine !== r.texte;
        if (vivant) montrer(element.corrige);
      } catch (e) { console.warn('Visites : texte d’origine illisible', e?.message); }
    }
    return { noeud: zone, relire };
  }

  function champTexte(element, rang) {
    let enregistre = element.texte ?? '';
    let chaine = Promise.resolve();
    let envoye = null;
    const zone = h('textarea', { class: 'vis-texte', rows: '1', maxlength: '5000', 'aria-label': 'Texte du compte rendu', dataset: { role: 'texte', id: element.element_id } });
    zone.value = enregistre;
    const erreur = h('p', { class: 'erreur', role: 'alert', hidden: true, dataset: { erreur: 'texte' } });
    const ajuster = () => { zone.style.height = 'auto'; zone.style.height = `${zone.scrollHeight + 2}px`; };
    const dire = (t) => { erreur.textContent = t ?? ''; erreur.hidden = !t; };
    let dernierReussi = true;
    let videRefuse = false; // champ vidé puis quitté : l'ancien texte est revenu, le prochain PDF est refusé une fois
    const origine = blocOrigine(element);
    function enregistrer() {
      const valeur = zone.value;
      if (!valeur.trim()) { zone.value = enregistre; ajuster(); dire(TEXTE_VIDE_REFUSE); videRefuse = true; return; }
      if (valeur === (envoye ?? enregistre)) return;
      envoye = valeur;
      dire(null);
      chaine = chaine.then(async () => {
        try {
          await donnees.corrigerTexte(element.element_id, valeur, enregistre);
          enregistre = sansEspaces(valeur); element.texte = enregistre; dernierReussi = true; dire(null);
          void origine.relire();
        } catch (e) {
          dernierReussi = false;
          // Le texte tapé reste dans le champ : quitter de nouveau le champ réessaie.
          const message = `Pas enregistré. ${messageRefus(e)}`;
          if (vivant) dire(message); else toast(message, { type: 'erreur', duree: 8000 });
        } finally { if (envoye === valeur) envoye = null; }
      });
    }
    zone.addEventListener('input', () => { videRefuse = false; ajuster(); });
    zone.addEventListener('blur', () => { if (vivant) enregistrer(); });
    zone.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); zone.value = enregistre; ajuster(); dire(null); zone.blur(); } });
    const gestes = { enregistrer: () => { if (zone.value.trim()) enregistrer(); }, ajuster, attendre: async () => {
      const vide = videRefuse || !zone.value.trim();
      videRefuse = false;
      await chaine;
      return !vide && (dernierReussi || zone.value === enregistre);
    },
      // Un texte tapé que la base n'a pas pris : gardé si le compte rendu est redessiné.
      brouillon: () => (sansEspaces(zone.value) === enregistre ? null : { id: element.element_id, valeur: zone.value, message: erreur.textContent }),
      reprendre: (b) => { zone.value = b.valeur; dire(b.message); } };
    // Le crayon montre que le texte se modifie : il place le curseur à la fin ; le clic dans le texte marche toujours.
    const stylo = h('button', { type: 'button', class: 'bouton-icone crayon', 'aria-label': `Modifier : texte du bloc ${rang}`, title: 'Modifier', dataset: { action: 'modifier-texte' },
      onmousedown: (e) => e.preventDefault(), onclick: () => { zone.focus(); zone.setSelectionRange(zone.value.length, zone.value.length); } }, icone('pencil', { taille: 14 }));
    return { noeud: h('div', {}, h('div', { class: 'vis-texte-ligne' }, zone, stylo), erreur, origine.noeud), gestes };
  }

  function construireBloc(b, rang, file) {
    const champ = b.texte ? champTexte(b.texte, rang) : null;
    const noeud = h('section', { class: 'carte-section vis-bloc', dataset: { role: 'bloc' } },
      poubelleBloc(b, rang, () => relire()),
      b.photos.length ? h('div', { class: 'vis-photos' }, b.photos.map((p, n) => { const c = h('div', { class: 'vis-photo-image' }); file.push([p, c]); return h('div', { class: 'vis-photo', dataset: { id: p.element_id } }, c, poubellePhoto(p, n + 1, rang, () => relire())); })) : null,
      champ?.noeud);
    return { noeud, champ: champ?.gestes ?? null };
  }

  /** Les enfants voulus, sans toucher à ceux qui restent : un champ en cours de frappe ne perd ni son curseur ni son texte. */
  function poser(parent, voulus) {
    [...parent.children].filter((n) => !voulus.includes(n)).forEach((n) => n.remove());
    voulus.forEach((n, i) => { if (parent.children[i] !== n) parent.insertBefore(n, parent.children[i] ?? null); });
  }

  /** `garder` (après un ajout) : les blocs dont le contenu n'a pas changé restent en place. */
  function dessinerBlocs(elements, { garder = false } = {}) {
    if (!garder) dessin += 1;
    const file = [];
    const poses = new Map();
    const liste = blocsDe(elements).map((b, i) => {
      const cle = [i + 1, ...b.photos.map((p) => p.element_id), b.texte?.element_id ?? ''].join();
      const bloc = (garder && blocsPoses.get(cle)) || construireBloc(b, i + 1, file);
      poses.set(cle, bloc);
      return bloc.noeud;
    });
    const repris = [...poses.values()].map((b) => b.champ).filter(Boolean);
    // Pris sur les champs remplacés, même sortis de la page (relecture ratée puis « Réessayer ») : un texte que la base n'a pas pris n'est pas perdu.
    const brouillons = champs.filter((c) => !repris.includes(c)).map((c) => c.brouillon()).filter(Boolean);
    blocsPoses = poses;
    champs = repris;
    const lieux = lignesLocalisation(elements);
    poser(blocs, liste.length || lieux.length ? [...liste, ...lieux] : [h('div', { class: 'etat-vide carte-section', role: 'status', dataset: { etat: 'vide' } }, h('p', {}, 'Ce compte rendu est vide.'))]);
    champs.forEach((c) => c.ajuster());
    brouillons.forEach((b) => {
      const k = [...blocs.querySelectorAll('textarea.vis-texte')].findIndex((z) => z.dataset.id === b.id);
      if (k >= 0) { champs[k].reprendre(b); champs[k].ajuster(); }
    });
    void lirePhotos(file);
  }

  /** Après un geste : la visite est relue sans vider l'écran (la page ne bouge pas). `tout` : l'en-tête et la page de garde changent aussi. `ajoute` : après un ajout. */
  async function relire(tout = false, { ajoute = false } = {}) {
    if (!vivant) return;
    if (tout) teteARefaire = true; // gardé si une autre relecture passe devant celle-ci
    if (!ajoute) await Promise.all(champs.map((c) => c.attendre()));
    const n = ++numero;
    let lue;
    try { lue = await donnees.visite(id); }
    catch {
      if (!vivant || n !== numero) return;
      // Après un ajout, l'écran reste tel quel : le recharger ferait perdre ce qui est en cours de frappe.
      if (ajoute) toast(AJOUT_PAS_RELU, { type: 'erreur', duree: 8000 }); else await charger();
      return;
    }
    if (!vivant || n !== numero) return;
    visite = lue.visite;
    poste?.nommer?.(`${visite.client_nom} · n° ${visite.numero}`);
    if (teteARefaire) { teteARefaire = false; dessinerTete(); dessinerGarde(); }
    dessinerBlocs(lue.elements, { garder: ajoute });
    lue.elements.forEach((e) => partis.delete(e.element_id));
    dessinerAttente();
  }

  // ———————————————————— ajouter (le module du téléphone)

  function dessinerAttente() {
    if (!vivant || !ajout) return;
    const noeuds = ajout.noeuds([...partis.values(), ...ajout.attente].map((e) => ({ ...e, attend: true })));
    enAttenteZone.hidden = !noeuds.length;
    remplir(enAttenteZone, noeuds);
  }

  /** Ce que chaque envoi emporte, et ce que l'appareil garde (texte à moitié tapé) : les mêmes cases que sur le téléphone. */
  const contexteDe = () => ({
    ...lireContexte(email, id), visite_id: id, client_genre: visite.client_genre, client_id: visite.client_id, client_nom: visite.client_nom,
    demande_id: visite.demande_id, adresse: visite.adresse, numero: visite.numero, jour: visite.jour, neuve: false,
  });

  function creerModuleAjout() {
    const module_ = creerAjout({
      email, visiteId: id, ordinateur: true, images, texte: lireContexte(email, id)?.texte ?? '',
      surSaisie: (texte) => {
        if (texte.trim() || module_.attente.length) ecrireContexte(email, { ...contexteDe(), texte });
        else oublierContexte(email, id);
      },
      preparer: () => {
        const contexte = { texte: '', ...contexteDe() };
        ecrireContexte(email, contexte);
        return contexte;
      },
      surAjout: () => { dessinerAttente(); window.scrollTo(0, document.documentElement.scrollHeight); },
      surChange: () => dessinerAttente(),
      surParti: (envoi) => { partis.set(envoi.element_id, envoi); dessinerAttente(); void relire(false, { ajoute: true }); },
    });
    void module_.charger().then(() => { if (!vivant) return; dessinerAttente(); void faireSuivre(email); });
    return module_;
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
    ajout ??= creerModuleAjout();
    remplir(page, tete, garde, blocs, enAttenteZone, ajout.element);
    dessinerTete();
    dessinerGarde();
    dessinerBlocs(lue.elements);
    lue.elements.forEach((e) => partis.delete(e.element_id));
    dessinerAttente();
  }

  void charger();
  return () => {
    champs.forEach((c) => c.enregistrer());
    vivant = false;
    ajout?.arreter();
  };
}
