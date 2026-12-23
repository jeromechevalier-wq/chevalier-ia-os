// L'étoile PAR LIEN (23/12/2026, spec et maquette validées par le propriétaire) : chaque case où un texte lu fait proposer un choix (« combo box IA ») porte son étoile, à droite. Elle dit ce que
// l'IA fait de CE texte, chez ce fournisseur : pleine = automatique, pointillés = je valide moi-même (le départ), grise = sans IA. Un clic ouvre le menu des trois choix.
//  - Un texte qui a déjà un lien : le choix du menu s'enregistre tout de suite.
//  - Un texte sans lien : le choix du menu attend, ici, le prochain choix de la case (« Ton prochain choix sera retenu en automatique. ») ; RIEN n'est enregistré sans choix.
//  - Après 3 validations de suite : « Toujours automatiquement pour « … » ? Oui · Non ». Un lien ne change JAMAIS tout seul ; « Non » remet la suite à zéro (la base, migration 178).
//  - Rien de lu, ou un texte qui ne peut pas être retenu : étoile grise, sans menu.
// La validation automatique n'existe pas encore (AUTO_DISPONIBLE faux) : « automatique » est retenu, et l'écran dit que la coche reste à faire.
// Un contrôleur par écran et par case. Il ne lit rien : l'écran lui donne les liens (vue v_liens_ia_facture) ; null = base sans 178, l'écran garde le réglage par fournisseur.
import { h } from '../../os/ui.js';
import { etoileIA, AUTO_DISPONIBLE } from './etoile.js';
import { ouvrirListe, fermerListe, listeOuverte } from './liste-choix.js';
import { MODES_ETOILE, TEXTES_LIEN_IA as T, TEXTES_ETOILE } from './textes.js';

/** À partir de combien de validations de suite la question est posée (décision du 23/12/2026). */
export const SUITE_POUR_DEMANDER = 3;

const memeTexte = (t) => String(t ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
const egal = (a, b) => a !== null && a !== undefined && b !== null && b !== undefined && String(a) === String(b);

/** Faut-il demander « Toujours automatiquement ? » pour ce lien, quand la case montre `valeurId` ? */
export const doitDemander = (lien, valeurId) => Boolean(lien?.lien_id) && lien.mode_ia === 'manuel' && Number(lien.validations_de_suite) >= SUITE_POUR_DEMANDER && egal(lien.choix_id, valeurId);

/**
 * `regler(lienId, mode, modeVu)` : la porte (lève si elle refuse) ; `surChangement()` : l'écran relit ses propositions et se redessine ; `redessiner()` ; `lecture()` : ce compte ne règle pas l'étoile (lecteur, ou pas le titulaire : le serveur refuse) : un simple signe, sans menu ni question.
 */
export function creerEtoilesLiens({ regler, surChangement = () => {}, redessiner = () => {}, lecture = () => false }) {
  let liens = null;
  let attentes = new Map(); // texte lu (sans lien) → le réglage voulu pour le lien qui naîtra
  let messages = new Map(); // texte lu → la phrase d'un refus ou d'un choix non retenu
  let enCours = false;

  const a = (endroit) => liens?.find((l) => l.endroit === endroit) ?? null;
  const attenteDe = (l) => (l && !l.lien_id ? attentes.get(memeTexte(l.texte_lu)) ?? null : null);
  const modeDe = (l) => (!l || !l.retenable ? 'sans_ia' : l.lien_id ? l.mode_ia : attenteDe(l) ?? 'manuel');

  async function enregistrer(l, mode) {
    if (enCours) return false;
    enCours = true; messages.delete(memeTexte(l.texte_lu)); redessiner();
    try {
      await regler(l.lien_id, mode, l.mode_ia);
      liens = liens?.map((x) => (x.lien_id === l.lien_id ? { ...x, mode_ia: mode, ...(mode === 'manuel' ? { validations_de_suite: 0 } : {}) } : x)) ?? null;
      return true;
    } catch (e) {
      console.warn('Étoile non enregistrée', e?.code ?? e?.message);
      messages.set(memeTexte(l.texte_lu), e?.message || TEXTES_ETOILE.echec);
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
    const cle = memeTexte(l.texte_lu);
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
    ouvrirListe(zone, { libelle: T.menuTitre, classe: 'menu-etoile', tete: h('div', { class: 'menu-etoile-titre' }, T.menuTitre), entrees: () => MODES_ETOILE.map((m) => ({
      texte: h('b', {}, m.long), signe: etoileIA(m.mode), role: 'choix-etoile', mode: m.mode, coche: m.mode === actuel,
      sousTitre: m.mode === 'auto' && !AUTO_DISPONIBLE ? T.autoAttente : T.choix[m.mode], choisir: () => choisir(l, m.mode) })) });
  }

  return {
    /** Les liens lus pour cette facture (null : base sans la vue). `nouvelle` : une autre facture, les choix en attente sont oubliés. */
    mettre(rangees, { nouvelle = false } = {}) {
      liens = Array.isArray(rangees) ? rangees : null;
      if (nouvelle) { attentes = new Map(); messages = new Map(); }
    },
    present: () => liens !== null,
    texte: (endroit) => a(endroit)?.texte_lu ?? null,
    /** L'IA est éteinte pour ce texte (ou le sera pour le lien à naître) : aucune proposition à montrer. */
    eteinte: (endroit) => { const l = a(endroit); return Boolean(l?.retenable) && modeDe(l) === 'sans_ia'; },
    enAttente: (endroit) => attenteDe(a(endroit)) !== null,
    /** L'étoile de cette case, toujours là : un bouton si elle se règle, sinon un simple signe (rien de lu, compte lecteur, facture qui ne se change pas). */
    etoile(endroit, { bloque = false } = {}) {
      const l = a(endroit);
      const mode = modeDe(l);
      const reglable = Boolean(l?.retenable) && !bloque && !lecture();
      const zone = h('span', { class: 'etoile-lien', dataset: { role: 'etoile-lien', endroit } });
      const signe = etoileIA(mode, reglable ? { label: T.aria(l.texte_lu, mode), desactive: enCours, onclick: () => (listeOuverte(zone) ? fermerListe() : ouvrirMenu(zone, l)) } : { label: l ? null : T.rienLu });
      signe.title = !l ? T.rienLu : !l.retenable ? T.nonRetenable : MODES_ETOILE.find((m) => m.mode === mode).long;
      zone.append(signe);
      return zone;
    },
    /**
     * Ce qui s'écrit sous la case : « rien de lu sur la facture », le choix en attente, « Automatique bientôt… » sur une proposition, un refus, et la question. `valeurId` : ce que la case
     * montre ; `aValider` : c'est une proposition ; `deja` : un Set partagé par les cases d'un même dessin (la question d'un lien n'est posée qu'une fois). Rend une liste de nœuds.
     */
    sous(endroit, { valeurId = null, aValider = false, bloque = false, deja = new Set() } = {}) {
      if (liens === null) return [];
      const l = a(endroit);
      const petit = (role, texte) => h('small', { class: 'aide sous-case-ia', dataset: { role } }, texte);
      if (!l) return [petit('rien-de-lu', T.rienLu)];
      const attente = attenteDe(l);
      const message = messages.get(memeTexte(l.texte_lu));
      const demander = !bloque && !lecture() && doitDemander(l, valeurId) && !deja.has(l.lien_id);
      if (demander) deja.add(l.lien_id);
      const reponse = (role, texte, mode) => h('button', { type: 'button', class: 'etape-lien', disabled: enCours, dataset: { action: role }, onclick: () => repondre(l, mode) }, texte);
      return [attente ? petit('etoile-en-attente', T.attente[attente]) : null,
        aValider && l.mode_ia === 'auto' && !AUTO_DISPONIBLE ? petit('auto-bientot', T.autoBientot) : null,
        demander ? h('p', { class: 'question-auto', dataset: { role: 'question-auto' } }, T.question(l.texte_lu), ' ', reponse('auto-oui', T.oui, 'auto'), ' · ', reponse('auto-non', T.non, 'manuel')) : null,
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
        const cle = memeTexte(l?.texte_lu);
        const mode = l ? attentes.get(cle) : null;
        if (!mode) continue;
        attentes.delete(cle); traite = true;
        if (!l.lien_id) { messages.set(cle, T.nonRetenu); continue; }
        if (!egal(l.choix_id, choixId)) { messages.set(cle, T.autreNom(l.texte_lu)); continue; }
        if (l.mode_ia !== mode) await enregistrer(l, mode);
      }
      return traite;
    },
  };
}
