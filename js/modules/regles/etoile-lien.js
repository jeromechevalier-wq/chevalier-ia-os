// L'étoile PAR LIEN (23/12/2026, spec et maquette validées par le propriétaire) : chaque case où un texte lu fait proposer un choix (« combo box IA ») porte son étoile, à droite. Elle dit ce que
// l'IA fait de CE texte, chez ce fournisseur : pleine = automatique, contour = je valide moi-même (le départ), cercle barré = sans IA. Un clic ouvre le menu des trois choix.
//  - Un texte qui a déjà un lien : le choix du menu s'enregistre tout de suite.
//  - Un texte sans lien : le choix du menu attend, ici, le prochain choix de la case (« Ton prochain choix sera retenu en automatique. ») ; RIEN n'est enregistré sans choix.
//  - Après 3 validations de suite : « Toujours automatiquement pour « … » ? Oui · Non ». Un lien ne change JAMAIS tout seul ; « Non » remet la suite à zéro (la base, migration 178).
//  - Rien de lu, ou un texte qui ne peut pas être retenu : cercle barré, sans menu.
//  - Couleur (27/12/2026) : orange seulement quand il y a à faire. La case le dit (./liste-choix.js) ; ici, la question « Toujours … ? » le dit pour son étoile.
// Une étoile par lien, pour tout l'espace. « Automatique » : le serveur remplit la case des factures arrivées ensuite (valider_choix_auto, 178) ; ici on ne fait que montrer et régler.
// Un lien qui ne vient pas d'un texte lu (24/12/2026 : le compte de toute la facture) donne ses propres phrases (`mots`, à la place de celles de TEXTES_LIEN_IA) et sa clé d'attente (`cle`).
// Un contrôleur par écran et par case. Il ne lit rien : l'écran lui donne les liens (vue v_liens_ia_facture) ; null = base sans 178, l'écran garde le réglage par fournisseur.
import { h } from '../../os/ui.js';
import { etoileIA } from './etoile.js';
import { ouvrirListe, fermerListe, listeOuverte } from './liste-choix.js';
import { MODES_ETOILE, TEXTES_LIEN_IA as T, TEXTES_ETOILE, CHOIX_ACTUEL_MENU, MOTS_LIEN_TEXTE_LU } from './textes.js';

/** À partir de combien de validations de suite la question est posée (décision du 23/12/2026). */
export const SUITE_POUR_DEMANDER = 3;

/** Le texte lu à MONTRER : « … 04999 VILLE 04999 VILLE » (l'adresse du dépôt porte déjà le code postal et la ville, la base les recolle) n'écrit le lieu qu'une fois.
 *  Affichage seulement : la clé du lien reste le texte de la base. */
export const sansLieuRepete = (t) => (typeof t === 'string' ? t.replace(/(\b\d{5} [^\d]+?) \1$/i, '$1') : t);
const memeTexte = (t) => String(t ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
const egal = (a, b) => a !== null && a !== undefined && b !== null && b !== undefined && String(a) === String(b);

/** La clé des réglages en attente et des messages : le texte lu, ou la clé propre du lien. Un texte lu ne commence jamais par une espace : les deux ne se confondent pas. */
const cleDe = (l) => (l?.cle ? ` ${l.cle}` : memeTexte(l?.texte_lu));
const motsDe = (l) => (l?.mots ? { ...T, ...l.mots } : T);

/** Faut-il demander « Toujours automatiquement ? » pour ce lien, quand la case montre `valeurId` ? */
export const doitDemander = (lien, valeurId) => Boolean(lien?.lien_id) && lien.mode_ia === 'manuel' && Number(lien.validations_de_suite) >= SUITE_POUR_DEMANDER && egal(lien.choix_id, valeurId);

/**
 * `regler(lienId, mode, modeVu)` : la porte (lève si elle refuse) ; `surChangement()` : l'écran relit ses propositions et se redessine ; `redessiner()` ; `lecture()` : ce compte ne règle pas l'étoile (lecteur) : un simple signe, sans menu ni question.
 * `fournisseur()` et `valeur(lien)` : le nom du fournisseur montré et celui du choix retenu par le lien, pour les menus en phrases claires (28/12/2026) ; un lien peut porter les siens (`fournisseur`, `valeur`).
 */
export function creerEtoilesLiens({ regler, surChangement = () => {}, redessiner = () => {}, lecture = () => false, fournisseur = () => '', valeur = () => null }) {
  let liens = null;
  let attentes = new Map(); // texte lu (sans lien) → le réglage voulu pour le lien qui naîtra
  let messages = new Map(); // texte lu → la phrase d'un refus ou d'un choix non retenu
  let enCours = false;
  const signes = new Map(); // endroit → le signe dessiné en dernier
  const demandes = new Set(); // les endroits où la question est posée

  const a = (endroit) => liens?.find((l) => l.endroit === endroit) ?? null;
  const attenteDe = (l) => (l && !l.lien_id ? attentes.get(cleDe(l)) ?? null : null);
  const modeDe = (l) => (!l || !l.retenable ? 'sans_ia' : l.lien_id ? l.mode_ia : attenteDe(l) ?? 'manuel');

  async function enregistrer(l, mode) {
    if (enCours) return false;
    enCours = true; messages.delete(cleDe(l)); redessiner();
    try {
      await regler(l.lien_id, mode, l.mode_ia);
      liens = liens?.map((x) => (x.lien_id === l.lien_id ? { ...x, mode_ia: mode, ...(mode === 'manuel' ? { validations_de_suite: 0 } : {}) } : x)) ?? null;
      return true;
    } catch (e) {
      console.warn('Étoile non enregistrée', e?.code ?? e?.message);
      messages.set(cleDe(l), e?.message || TEXTES_ETOILE.echec);
      return false;
    } finally { enCours = false; }
  }
  async function choisir(l, mode) {
    if (enCours || lecture()) return;
    if (l.lien_id) {
      if (mode === l.mode_ia) return;
      await enregistrer(l, mode);
      redessiner();
      await surChangement();
      return;
    }
    const cle = cleDe(l);
    if (mode === 'manuel') attentes.delete(cle); else attentes.set(cle, mode);
    messages.delete(cle);
    redessiner();
  }
  /** « Oui » et « Non » de la question ; « Non » redit « je valide moi-même » : la base remet la suite à zéro. */
  async function repondre(l, mode) {
    if (lecture()) return;
    await enregistrer(l, mode);
    redessiner();
    await surChangement();
  }

  function ouvrirMenu(zone, l) {
    const actuel = modeDe(l);
    // Sans nom de fournisseur, les phrases d'avant (jamais une phrase à trou).
    const nom = String(l.fournisseur ?? fournisseur() ?? '').trim();
    const phrases = motsDe(l).clair ?? MOTS_LIEN_TEXTE_LU[l.case_code]?.clair;
    const clair = nom ? phrases?.({ ...l, texte_lu: sansLieuRepete(l.texte_lu), valeur: l.valeur ?? (l.lien_id ? valeur(l) : null) }, nom) ?? null : null;
    const { menuTitre, choix } = clair ?? motsDe(l);
    ouvrirListe(zone, { libelle: menuTitre, classe: 'menu-etoile', tete: h('div', { class: 'menu-etoile-titre' }, menuTitre), entrees: () => MODES_ETOILE.map((m) => ({
      texte: h('b', {}, m.long), signe: etoileIA(m.mode), role: 'choix-etoile', mode: m.mode, coche: m.mode === actuel,
      // 220 : un lien sans validation automatique (une personne) montre ce choix, grisé.
      ferme: m.mode === 'auto' && l.sansAuto === true, sousTitre: choix[m.mode], marque: clair && m.mode === actuel ? CHOIX_ACTUEL_MENU : null, roleMarque: 'choix-actuel', choisir: () => choisir(l, m.mode) })) });
  }

  return {
    /** Les liens lus pour cette facture (null : base sans la vue). `nouvelle` : une autre facture, les choix en attente sont oubliés. */
    mettre(rangees, { nouvelle = false } = {}) {
      liens = Array.isArray(rangees) ? rangees : null;
      if (nouvelle) { attentes = new Map(); messages = new Map(); signes.clear(); demandes.clear(); }
    },
    present: () => liens !== null,
    texte: (endroit) => sansLieuRepete(a(endroit)?.texte_lu ?? null),
    /** L'IA est éteinte pour ce texte (ou le sera pour le lien à naître) : aucune proposition à montrer. */
    eteinte: (endroit) => { const l = a(endroit); return Boolean(l?.retenable) && modeDe(l) === 'sans_ia'; },
    enAttente: (endroit) => attenteDe(a(endroit)) !== null,
    /** L'étoile de cette case, toujours là : un bouton si elle se règle, sinon un simple signe (rien de lu, compte lecteur, facture qui ne se change pas). */
    etoile(endroit, { bloque = false } = {}) {
      const l = a(endroit);
      const mode = modeDe(l);
      const reglable = Boolean(l?.retenable) && !bloque && !lecture();
      const zone = h('span', { class: 'etoile-lien', dataset: { role: 'etoile-lien', endroit } });
      const aFaire = demandes.has(endroit);
      const signe = etoileIA(mode, reglable ? { label: motsDe(l).aria(sansLieuRepete(l.texte_lu), mode), desactive: enCours, aFaire, onclick: () => (listeOuverte(zone) ? fermerListe() : ouvrirMenu(zone, l)) } : { label: l ? null : T.rienLu, aFaire });
      signes.set(endroit, signe);
      signe.title = !l ? T.rienLu : !l.retenable ? motsDe(l).nonRetenable : MODES_ETOILE.find((m) => m.mode === mode).long;
      zone.append(signe);
      return zone;
    },
    /**
     * Ce qui s'écrit sous la case : « rien de lu sur la facture », le choix en attente, un refus, et la question. `valeurId` : ce que la case
     * montre ; `deja` : un Set partagé par les cases d'un même dessin (la question d'un lien n'est posée qu'une fois). Rend une liste de nœuds.
     */
    sous(endroit, { valeurId = null, bloque = false, deja = new Set() } = {}) {
      if (liens === null) return [];
      const l = a(endroit);
      const petit = (role, texte) => h('small', { class: 'aide sous-case-ia', dataset: { role } }, texte);
      if (!l) return [petit('rien-de-lu', T.rienLu)];
      const attente = attenteDe(l);
      const message = messages.get(cleDe(l));
      const demander = !bloque && !lecture() && doitDemander(l, valeurId) && !deja.has(l.lien_id);
      if (demander) deja.add(l.lien_id);
      // La question colore l'étoile de la case, qu'elle soit dessinée avant ou après.
      if (demander) demandes.add(endroit); else demandes.delete(endroit);
      signes.get(endroit)?.classList.toggle('a-faire', demander);
      const reponse = (role, texte, mode) => h('button', { type: 'button', class: 'etape-lien', disabled: enCours, dataset: { action: role }, onclick: () => repondre(l, mode) }, texte);
      return [attente ? petit('etoile-en-attente', motsDe(l).attente[attente]) : null,
        demander ? h('p', { class: 'question-auto', dataset: { role: 'question-auto' } }, motsDe(l).question(sansLieuRepete(l.texte_lu), Number(l.validations_de_suite)), ' ', reponse('auto-oui', T.oui, 'auto'), ' · ', reponse('auto-non', T.non, 'manuel')) : null,
        message ? h('p', { class: 'erreur', role: 'alert', dataset: { role: 'erreur-etoile' } }, message) : null].filter(Boolean);
    },
    /**
     * Après un choix enregistré ET les liens relus (`mettre`) : le lien qui vient de naître prend le réglage en attente. `choisis` : [{ endroit, choixId }]. Le lien désigne autre chose (le
     * texte est le nom exact d'un autre chantier), ou n'est pas né : la case le dit, rien n'est réglé. Rend vrai si un choix en attente a été traité. Ne lève jamais.
     */
    async apresChoix(choisis) {
      let traite = false;
      for (const { endroit, choixId } of choisis) {
        const l = a(endroit);
        const cle = cleDe(l);
        const mode = l ? attentes.get(cle) : null;
        if (!mode) continue;
        attentes.delete(cle); traite = true;
        if (!l.lien_id) { messages.set(cle, T.nonRetenu); continue; }
        if (!egal(l.choix_id, choixId)) { messages.set(cle, motsDe(l).autreNom(l.texte_lu)); continue; }
        if (l.mode_ia !== mode) await enregistrer(l, mode);
      }
      return traite;
    },
  };
}
