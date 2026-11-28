// Devis 0.2.0, fiche article (PR 3b-2, 28/11/2026) : UNE fenêtre pour créer (« Ajouter un article ») et pour modifier (« Modifier l'article »).
// Décision prise seul (nuit) : une fenêtre plutôt que la modification « sur place » des cellules de Devis 0.1.0 (moins de code, une seule garde
// « modifié entre-temps » par enregistrement). Forme et mots de la fenêtre « Ajouter un article » de 0.1.0 (js/modules/devis/bordereau.js) : libellé, famille,
// unité + prix d'achat + marge côte à côte, le prix de vente en lecture, code + TVA, « Plus… » pour référence, marque et adresse de la page produit ; erreurs sous chaque champ.
// Le serveur (devisBase) est la seule porte : il valide, déduit le type de la famille et range ; l'écran montre ses messages tels quels (textContent).
// Le champ Famille et le menu d'unités sont réécrits ici (ceux de 0.1.0 lisent son état Firestore ou proposent « Autre… ») : à déplacer dans un dossier
// commun quand Devis 0.1.0 sera retiré. Unités : la liste rendue par lister_unites, jamais « Autre… ».
import { h, icone, toast, dialogue, champIntelligent } from '../../os/ui.js';
import { retirerAvecAnnulation } from '../../os/retrait.js';
import { menuTaux } from '../devis/menu-taux.js';
import * as D from './donnees.js';
import { classerErreurAppel, preparerArticle, messagesRefus } from './logique.js';
import * as F from './fiche-logique.js';
import { blocPrixReels } from './prix-reels.js';

/** Le bloc « Prix d'achat réels » (PR 5-2) se montre selon le type ENREGISTRÉ de l'article : ni ligne de texte, ni ouvrage. */
const avecPrixReels = (type) => type !== 'texte' && type !== 'ouvrage';

/** Chargeur des unités, une fois par ouverture de l'écran (un échec se retente à la fiche suivante). Rend `() => Promise<{ unites } | { erreur }>`. */
export function chargeurUnites() {
  let memoire = null;
  return async () => {
    if (memoire) return memoire;
    try {
      const r = await D.listerUnites();
      const unites = F.unitesValides(r?.unites);
      if (r?.ok !== true || !unites.length) return { erreur: true };
      memoire = { unites };
      return memoire;
    } catch (e) {
      console.warn('Devis 0.2.0 : unités illisibles', String(e?.code ?? 'inconnue').slice(0, 40));
      return { erreur: true };
    }
  };
}

/** Article frais par lire_article : { article } (préparé), { refus } ou { panne: { message } }. */
async function lireFrais(id) {
  try {
    const r = await D.lireArticle(id);
    if (r?.ok === true && r.article && typeof r.article === 'object') return { article: preparerArticle(r.article) };
    return { refus: r ?? {} };
  } catch (e) {
    return { panne: classerErreurAppel(e) };
  }
}

/**
 * Ouvre la fiche. `id` absent = création. `familles` = familles préparées de l'écran ; `obtenirUnites` = chargeurUnites() de l'écran ;
 * `recharger()` = relit le catalogue par la file de l'écran (un seul chargement à la fois).
 */
export async function ouvrirFicheArticle({ id = null, familles = [], obtenirUnites, recharger = () => {}, estQuitte = () => false }) {
  let lu = null;
  if (id) {
    const r = await lireFrais(id);
    if (r.panne) { toast(r.panne.message, { type: 'erreur', duree: 7000 }); return; }
    if (!r.article) { toast(F.MESSAGE_ARTICLE_DISPARU, { type: 'erreur', duree: 7000 }); recharger(); return; }
    lu = r.article;
  }
  if (estQuitte()) return; // écran quitté pendant la lecture : pas de fenêtre sur une autre page
  const { unites = [], erreur: unitesEnEchec = false } = await obtenirUnites();
  if (estQuitte()) return;
  let attendu = lu?.modifieLe ?? '';
  let familleId = lu?.familleId ?? '';
  let introuvable = false;
  let enCours = false;
  let bouton = null; // « Enregistrer »
  let boutonGauche = null; // « Désactiver » ou « Réactiver »

  // ———————————————————— champs
  const blocs = {};
  const erreurDe = (c) => h('p', { class: 'erreur erreur-champ', role: 'alert', dataset: { erreur: c } });
  const champTexte = (c, libelle, attrs = {}, aide = null) => {
    const input = h('input', { type: 'text', class: 'champ', id: `fiche-${c}`, autocomplete: 'off', dataset: { champ: c }, ...attrs });
    blocs[c] = { input, bloc: h('div', { class: 'bloc-champ', dataset: { bloc: c } }, h('label', { class: 'etiquette', for: `fiche-${c}` }, libelle), input, aide ? h('p', { class: 'aide' }, aide) : null, erreurDe(c)) };
    return blocs[c];
  };
  const libelle = champTexte('libelle', 'Libellé', { placeholder: 'Exemple : Prise double', maxlength: String(F.LIMITES.libelle), autofocus: true });

  // Famille : champ intelligent, chemin « Parent › Sous-famille », familles actives (plus l'actuelle, même désactivée). Le type s'en déduit : aucun champ Type.
  const actuelle = lu?.familleId ?? '';
  const elementFamille = (fid) => (fid && F.libelleFamille(familles, fid) ? { id: fid, libelle: F.libelleFamille(familles, fid) } : null);
  let choixFamille = elementFamille(familleId);
  const ci = champIntelligent({
    etiquette: 'Famille', placeholder: 'Choisis une famille (facultatif)', icone: 'tag', id: 'fiche-familleId', classe: 'champ-famille', valeur: choixFamille, ouvrirAuFocus: true,
    fournir: (saisie) => ({ groupes: F.groupesFamilles(familles, saisie, actuelle) }),
    messageVide: () => 'Aucune famille de ce nom. Les familles se gèrent dans Réglages > Familles d’articles.',
    surChoix: (el, info) => {
      if (el) { choixFamille = el; familleId = el.id; } else if (info?.effacement) { choixFamille = null; familleId = ''; }
      maj();
    },
  });
  // Un texte tapé qui ne correspond à aucune famille ne reste pas dans le champ : on remet la famille choisie (comme 0.1.0).
  ci.entree.addEventListener('blur', () => setTimeout(() => { if (!ci.choix() && !ci.entree.matches(':focus')) ci.afficher(choixFamille); }, 250));
  ci.entree.dataset.champ = 'familleId';
  const aideOuvrage = h('p', { class: 'aide devisbase-aide-ouvrage', role: 'status', dataset: { role: 'aide-ouvrage' } });
  blocs.familleId = { input: ci.entree, bloc: h('div', { class: 'bloc-champ', dataset: { bloc: 'familleId' } }, h('label', { class: 'etiquette', for: 'fiche-familleId' }, 'Famille'), ci.element, aideOuvrage, erreurDe('familleId')), focus: () => ci.focus() };

  // Unité : liste FERMÉE rendue par le serveur (valeurs telles quelles ; m2 et m3 s'affichent m² et m³).
  const uniteSelect = h('select', { class: 'champ', id: 'fiche-unite', dataset: { champ: 'unite' }, disabled: unitesEnEchec && !lu?.unite });
  const remplirUnites = (valeur) => {
    const options = F.optionsUnite(unites, valeur);
    uniteSelect.replaceChildren(...options.map((u) => h('option', { value: u }, F.libelleUnite(u))));
    uniteSelect.value = options.includes(valeur) ? valeur : (options[0] ?? '');
  };
  const uniteDepart = (a) => (a?.unite || F.uniteParDefaut(unites));
  remplirUnites(uniteDepart(lu));
  blocs.unite = { input: uniteSelect, bloc: h('div', { class: 'bloc-champ', dataset: { bloc: 'unite' } }, h('label', { class: 'etiquette', for: 'fiche-unite' }, 'Unité'), uniteSelect, erreurDe('unite')) };

  const prix = champTexte('prixAchat', 'Prix d’achat HT', { inputmode: 'decimal', placeholder: 'Exemple : 100,00' });
  const ligneVente = h('p', { class: 'devisbase-prix-vente', dataset: { role: 'prix-vente' } });
  const marge = champTexte('marge', 'Marge (%)', { inputmode: 'decimal', placeholder: 'Exemple : 20' }, F.AIDE_MARGE);
  const code = champTexte('code', 'Code (facultatif)', { placeholder: 'Exemple : CAR-6060', maxlength: String(F.LIMITES.code) });
  const tva = menuTaux({ valeur: lu?.tauxTva ?? null, tauxDevis: null, id: 'fiche-tauxTva', libelle: 'TVA (facultatif)' });
  blocs.tauxTva = { input: tva.querySelector('select'), bloc: h('div', { class: 'bloc-champ', dataset: { bloc: 'tauxTva' } }, h('label', { class: 'etiquette', for: 'fiche-tauxTva' }, 'TVA (facultatif)'), tva, erreurDe('tauxTva')), focus: () => tva.focus() };
  const reference = champTexte('reference', 'Référence (facultatif)', { placeholder: 'Exemple : REF-4521', maxlength: String(F.LIMITES.reference) });
  const marque = champTexte('marque', 'Marque (facultatif)', { maxlength: String(F.LIMITES.marque) });
  const url = champTexte('urlSource', 'Adresse de la page produit (facultatif)', { type: 'url', inputmode: 'url', placeholder: 'Copie l’adresse de la page (elle commence par http)' });

  // « Plus… » replie les champs rares.
  const rares = h('div', { class: 'pile devisbase-champs-rares', hidden: true, dataset: { zone: 'rares' } }, reference.bloc, marque.bloc, url.bloc);
  const plus = h('button', { type: 'button', class: 'devisbase-plus', dataset: { action: 'plus-moins' }, 'aria-expanded': 'false', onclick: () => montrerRares(rares.hidden) }, 'Plus…');
  function montrerRares(ouvrir) {
    rares.hidden = !ouvrir;
    plus.textContent = ouvrir ? 'Moins…' : 'Plus…';
    plus.setAttribute('aria-expanded', String(ouvrir));
  }

  const general = h('p', { class: 'erreur', role: 'alert', dataset: { erreur: 'general' } });
  const boutonRecharger = h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'recharger-fiche' }, onclick: () => rechargerFiche() }, icone('refresh-cw', { taille: 16 }), 'Recharger la fiche');
  const zoneConflit = h('div', { class: 'devisbase-conflit', hidden: true, dataset: { zone: 'conflit' } }, h('p', { class: 'aide' }, F.MESSAGE_CONFLIT_AIDE), boutonRecharger);

  // Prix d'achat réels (PR 5-2) : seulement dans « Modifier l'article ». Ses gestes s'enregistrent tout de suite et rangent l'« attendu » rendu par le service.
  const prixReels = lu ? blocPrixReels({
    articleId: id, uniteVente: lu.unite, articleActif: lu.actif !== false, obtenirAttendu: () => attendu, poserAttendu: (m) => { attendu = m; },
    surRefusFiche: (r) => montrerRefus(r), recharger,
  }) : null;
  if (prixReels) {
    prixReels.element.hidden = !avecPrixReels(lu.type);
    prix.bloc.append(prixReels.badgeChamp); // le badge « Hausse » près de « Prix d'achat HT »
  }

  const corps = h('div', { class: 'pile formulaire-creation devisbase-fiche' },
    libelle.bloc, blocs.familleId.bloc,
    h('div', { class: 'ligne-champs devisbase-ligne-champs' }, blocs.unite.bloc, prix.bloc, marge.bloc),
    ligneVente, prixReels?.element ?? null,
    h('div', { class: 'ligne-champs devisbase-ligne-champs' }, code.bloc, blocs.tauxTva.bloc),
    plus, rares, general, zoneConflit);

  // ———————————————————— valeurs
  function poserValeurs(a) {
    libelle.input.value = a?.libelle ?? '';
    familleId = a?.familleId ?? '';
    choixFamille = elementFamille(familleId);
    ci.afficher(choixFamille);
    remplirUnites(uniteDepart(a));
    prix.input.value = F.enTexte(a?.prixAchat ?? null, 2);
    marge.input.value = F.enTexte(a?.marge ?? null);
    code.input.value = a?.code ?? '';
    tva.value = F.enTexte(a?.tauxTva ?? null);
    reference.input.value = a?.reference ?? '';
    marque.input.value = a?.marque ?? '';
    url.input.value = a?.urlSource ?? '';
    if (a?.reference || a?.marque || a?.urlSource) montrerRares(true);
  }
  const saisie = () => ({
    libelle: libelle.input.value, familleId, unite: uniteSelect.value, prixAchat: prix.input.value, marge: marge.input.value, code: code.input.value,
    tauxTva: tva.value, reference: reference.input.value, marque: marque.input.value, urlSource: url.input.value,
  });
  const typeCourant = () => F.typeEffectif(familles, familleId, lu?.type ?? '');
  const changements = () => F.patchArticle(saisie(), lu, typeCourant());

  /** Met l'écran à jour : champs cachés selon le type, aperçu du prix de vente, message « ouvrage », état d'« Enregistrer ». */
  function maj() {
    const type = typeCourant();
    const texte = F.sansPrixNiUnite(type);
    blocs.unite.bloc.hidden = texte;
    prix.bloc.hidden = texte;
    ligneVente.hidden = texte;
    ligneVente.textContent = `Prix de vente HT : ${F.apercuPrixVente(prix.input.value, marge.input.value, type, lu)}`;
    aideOuvrage.textContent = type === 'ouvrage' ? F.MESSAGE_OUVRAGE : '';
    if (!bouton) return;
    const bloque = enCours || introuvable || type === 'ouvrage' || (unitesEnEchec && !texte);
    const pret = !bloque && (lu ? Object.keys(changements()).length > 0 : /\S/.test(libelle.input.value));
    bouton.disabled = !pret;
    bouton.classList.toggle('bouton-principal', pret || enCours);
    bouton.classList.toggle('bouton-secondaire', !pret && !enCours);
    bouton.textContent = enCours ? 'Enregistrement…' : 'Enregistrer';
    if (boutonGauche) boutonGauche.disabled = enCours;
  }

  /** Un seul appel à la fois (Enregistrer, Désactiver, Réactiver) : boutons grisés et fenêtre qui ne se ferme pas pendant l'appel. */
  function poserEnCours(v) { enCours = v; maj(); }

  /** Message général, ramené à l'écran (sur téléphone, le bas de la fiche est hors de vue). */
  function dire(texte) {
    general.textContent = texte;
    montrerBas();
  }
  function montrerBas() {
    const cible = !zoneConflit.hidden ? boutonRecharger : (general.textContent ? general : null);
    cible?.scrollIntoView?.({ block: 'nearest' });
  }

  function effacerErreurs() {
    for (const b of Object.values(blocs)) { b.bloc.querySelector('[data-erreur]').textContent = ''; b.input.classList.remove('invalide'); }
    general.textContent = unitesEnEchec ? F.MESSAGE_UNITES : '';
    zoneConflit.hidden = true;
  }

  /** Refus `{ ok: false, code?, erreurs }` : chaque message sous son champ, le reste dans la zone générale ; conflit : « Recharger la fiche » ; disparu : Enregistrer grisé. */
  function montrerRefus(r) {
    const caches = F.sansPrixNiUnite(typeCourant()) ? ['unite', 'prixAchat'] : [];
    const { parChamp, general: autres, premier, rares: avecRares } = F.repartirErreurs(r?.erreurs, caches);
    for (const [c, m] of Object.entries(parChamp)) { blocs[c].bloc.querySelector('[data-erreur]').textContent = m; blocs[c].input.classList.add('invalide'); }
    general.textContent = autres.length ? autres.join(' ') : (premier ? '' : messagesRefus(r?.erreurs));
    if (avecRares) montrerRares(true);
    if (r?.code === 'conflit') zoneConflit.hidden = false;
    if (r?.code === 'introuvable') introuvable = true;
    maj();
    if (premier) (blocs[premier].focus ?? (() => blocs[premier].input.focus()))();
    if (!premier || r?.code === 'conflit') montrerBas();
  }

  async function rechargerFiche() {
    boutonRecharger.disabled = true;
    try {
      const r = await lireFrais(id);
      if (r.panne) { dire(r.panne.message); return; }
      if (!r.article) { effacerErreurs(); montrerRefus({ code: 'introuvable', erreurs: { general: F.MESSAGE_ARTICLE_DISPARU }, ...r.refus }); return; }
      lu = r.article;
      attendu = lu.modifieLe;
      effacerErreurs();
      poserValeurs(lu);
      maj();
      if (prixReels) {
        prixReels.element.hidden = !avecPrixReels(lu.type);
        if (!prixReels.element.hidden) prixReels.charger();
      }
      libelle.input.focus();
    } finally { boutonRecharger.disabled = false; }
  }

  /** Enregistrer : création (tous les champs) ou modification (seulement les champs changés, avec `attendu`). Deux Entrée rapides : un seul appel. */
  async function tenter() {
    if (enCours || !bouton || bouton.disabled) return false;
    poserEnCours(true);
    effacerErreurs();
    try {
      await prixReels?.attendre(); // un geste de lien en cours : Enregistrer part après lui, avec l'« attendu » qu'il a rendu
      const type = typeCourant();
      const r = lu ? await D.modifierArticle(id, changements(), attendu) : await D.creerArticle(F.articleACreer(saisie(), type));
      if (r?.ok === true) {
        toast(lu ? 'Article enregistré' : 'Article ajouté');
        recharger();
        return true;
      }
      montrerRefus(r);
      return false;
    } catch (e) {
      console.warn('Devis 0.2.0 : enregistrement d\'un article impossible', String(e?.code ?? 'inconnue').slice(0, 40));
      dire(classerErreurAppel(e).message);
      return false;
    } finally {
      poserEnCours(false);
    }
  }

  /** Désactiver : confirmation (phrase de 0.1.0), puis « Article désactivé · Annuler » 8 s. Un refus reste dans la fiche, qui reste ouverte. */
  async function desactiver() {
    if (enCours) return false;
    poserEnCours(true); // de la confirmation jusqu'à la réponse du serveur
    effacerErreurs();
    let attenduRemise = null;
    try {
      return await retirerAvecAnnulation({
        titre: 'Désactiver cet article ?', message: F.MESSAGE_DESACTIVER, libelleOk: 'Désactiver',
        faire: async () => {
          let r;
          await prixReels?.attendre();
          try { r = await D.activerArticle(id, false, attendu); } catch (e) { dire(classerErreurAppel(e).message); throw e; }
          if (r?.ok !== true) { montrerRefus(r); throw new Error('refus'); }
          attenduRemise = r.article?.modifieLe ?? null; // « Annuler » part avec le modifieLe rendu par la désactivation
          recharger();
        },
        defaire: async () => {
          const r = await D.activerArticle(id, true, attenduRemise);
          if (r?.ok !== true) throw new Error('refus');
          recharger();
        },
        messageFait: 'Article désactivé',
        messageErreur: F.MESSAGE_ECHEC_DESACTIVER,
      });
    } finally { poserEnCours(false); }
  }

  /** Réactiver, sans confirmation ; refus (code repris par un autre article actif) : message sous « Code », la fiche reste ouverte. */
  async function reactiver() {
    if (enCours) return false;
    poserEnCours(true);
    effacerErreurs();
    try {
      await prixReels?.attendre(); // un « Délier » encore en route : Réactiver part après lui, avec l'« attendu » qu'il a rendu
      const r = await D.activerArticle(id, true, attendu);
      if (r?.ok === true) { toast('Article réactivé'); recharger(); return true; }
      montrerRefus(r);
      return false;
    } catch (e) {
      dire(classerErreurAppel(e).message);
      return false;
    } finally {
      poserEnCours(false);
    }
  }

  poserValeurs(lu);
  effacerErreurs();
  maj();
  const actif = lu?.actif !== false;
  await dialogue({
    titre: lu ? 'Modifier l’article' : 'Ajouter un article',
    classe: 'dialogue-formulaire devisbase-dialogue-fiche',
    contenu: corps,
    peutFermer: () => !enCours && !prixReels?.occupe(), // Échap, croix ou clic à côté pendant un appel (geste de lien compris) : la fenêtre reste (le message du serveur doit pouvoir s'afficher)
    boutons: [
      ...(lu ? [actif
        ? { libelle: 'Désactiver', valeur: 'desactive', avantFermeture: desactiver }
        : { libelle: 'Réactiver', valeur: 'reactive', avantFermeture: reactiver }] : []),
      { libelle: 'Annuler', valeur: false, avantFermeture: () => !enCours && !prixReels?.occupe() },
      { libelle: 'Enregistrer', valeur: true, style: 'principal', desactive: true, avantFermeture: tenter },
    ],
    auMontage: ({ boite, boutons, fermer }) => {
      bouton = boutons.at(-1);
      bouton.dataset.action = 'enregistrer-article';
      if (lu) { boutonGauche = boutons[0]; boutonGauche.dataset.action = actif ? 'desactiver-article' : 'reactiver-article'; }
      maj();
      if (prixReels && !prixReels.element.hidden) prixReels.charger(); // en plus de lire_article : ne change pas l'« attendu »
      corps.addEventListener('input', maj);
      corps.addEventListener('change', maj);
      boite.addEventListener('keydown', async (e) => {
        if (e.key !== 'Enter' || e.defaultPrevented || e.target.tagName !== 'INPUT') return;
        e.preventDefault();
        if (await tenter()) fermer(true, true);
      });
    },
  });
}
