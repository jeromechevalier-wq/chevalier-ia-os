// Fausse base des écrans Articles (réseau et badge SIMULÉS dans la page, crochet `window.__accesBase` des émulateurs), partagée par achatsarticles.spec.js et a-grouper-onglets.spec.js.
// Jamais la vraie base, jamais n8n ; aucune adresse d'exemple n'est écrite dans le code de l'appli.
export const https = (hote, chemin = '') => `${['https', ''].join(':')}//${hote}${chemin}`;
export const FICHE = (adresseBase = https('base.exemple.test')) => ({ adresseBase, clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: { actions: https('n8n.exemple.test', '/actions'), suggestions: https('n8n.exemple.test', '/suggestions') } });

export const T0 = '2026-03-01T10:00:00Z';
// C2 (095) : la liste fermée des unités telle que la base la rend (liste_unites) ; la fausse base refuse une autre unité comme la contrainte articles_reference_unite_liste.
export const LISTE_UNITES = ['u', 'm', 'ml', 'm2', 'm3', 'cm', 'mm', 'km', 'kg', 'g', 't', 'l', 'cl', 'sac', 'rouleau', 'boite', 'palette', 'lot', 'forfait', 'h', 'jour', 'ens', 'paquet',
  'carton', 'plaque', 'planche', 'barre', 'botte', 'seau', 'bidon', 'cartouche', 'pot', 'tube', 'paire', 'kit'];
export const DONNEES = () => ({
  fournisseurs: [{ id: 'f1', nom: 'Bois du Sud' }, { id: 'f2', nom: 'Fer et Fils' }, { id: 'f3', nom: 'Quincaillerie des Alpes' }],
  articles_fournisseur: [
    { id: 'a1', fournisseur_id: 'f1', reference: 'PL27', designation: 'Planche sapin 27 mm', unite: 'u', created_at: T0 },
    { id: 'a2', fournisseur_id: 'f2', reference: null, designation: 'Planche sapin 27x200', unite: 'u', created_at: T0 },
    { id: 'a3', fournisseur_id: 'f1', reference: 'VIS4', designation: 'Vis inox 4x40 boîte', unite: 'u', created_at: T0 },
    { id: 'a4', fournisseur_id: 'f2', reference: null, designation: 'Vis inox 4x40 b/200', unite: 'u', created_at: T0 },
    { id: 'a5', fournisseur_id: 'f3', reference: 'COL1', designation: 'Colle bois', unite: 'u', created_at: T0 },
    { id: 'a6', fournisseur_id: 'f1', reference: null, designation: 'Colle à bois 750 g', unite: 'u', created_at: T0 },
    { id: 'a7', fournisseur_id: 'f3', reference: null, designation: 'Pointe tête plate', unite: 'kg', created_at: T0 },
  ],
  articles_reference: [{ id: 'r1', nom: 'Planche sapin 27', unite_reference: 'u', actif: true }, { id: 'r2', nom: 'Colle à bois', unite_reference: 'u', actif: true }],
  rapprochements_articles: [
    { article_fournisseur_id: 'a1', article_reference_id: 'r1', coefficient: 1, valide_le: T0, valide_par: 'Essai', suggere_par_ia: false },
    { article_fournisseur_id: 'a2', article_reference_id: 'r1', coefficient: 1, valide_le: T0, valide_par: 'Essai', suggere_par_ia: false },
    { article_fournisseur_id: 'a5', article_reference_id: 'r2', coefficient: 1, valide_le: null, valide_par: null, suggere_par_ia: true },
    { article_fournisseur_id: 'a6', article_reference_id: 'r2', coefficient: 0.5, valide_le: null, valide_par: null, suggere_par_ia: true },
  ],
  // A57 : un ancien refus (d'avant la migration 030 et le script de nettoyage) : l'écran ne lit plus cette table, a7 est « À rapprocher ».
  suggestions_refusees: [{ article_fournisseur_id: 'a7', refuse_par: 'Essai', refuse_le: T0, article_reference_id: null, coefficient: null }],
  factures: [{ id: 'fa1', statut: 'acceptee', type_document: 'facture', date_facture: '2026-03-01', created_at: T0 }],
  lignes_facture: [
    { id: 'l1', article_fournisseur_id: 'a1', quantite: 2, montant_ht: 20, facture_id: 'fa1' },
    { id: 'l2', article_fournisseur_id: 'a2', quantite: 1, montant_ht: 12, facture_id: 'fa1' },
    { id: 'l3', article_fournisseur_id: 'a3', quantite: 1, montant_ht: 30, facture_id: 'fa1' },
    { id: 'l4', article_fournisseur_id: 'a4', quantite: 2, montant_ht: 50, facture_id: 'fa1' },
    { id: 'l5', article_fournisseur_id: 'a5', quantite: 1, montant_ht: 9, facture_id: 'fa1' },
  ],
  v_td_prix_lignes: [{ ligne_id: 'l1', article_fournisseur_id: 'a1', nom_agence: null, ville: 'Manosque' }, { ligne_id: 'l2', article_fournisseur_id: 'a2', nom_agence: 'Agence Nord', ville: 'Gap' }],
  // 040 : les paires refusées en cours (vue de la porte) ; vide au départ. Un refus par la porte y ajoute sa paire (voir refuser_suggestion).
  v_refus_rapprochements: [],
  // 090 : la vue des natures (une ligne par article ; la liste lit seulement « frais » et « charge »). Vide : tout est un article. LF-c : la vue se lit, le crayon ✎ « Article » est actif.
  v_articles_nature: [],
});

/** Faux réseau + badge simulés dans la page (avant son chargement). `pannes` : tables qui répondent une erreur ; `pannesUneFois` : tables dont la PREMIÈRE lecture seulement échoue (base occupée) ;
 *  `refus` : actions refusées par le serveur ; `delaiIA` : durée du faux travail de l'IA ;
 *  `retardEcriture` (A45) : le service répond « ok » tout de suite mais n'applique valider / refuser / revenir en arrière / dissocier qu'après ce délai (ms) : la lecture rend d'abord l'état d'avant.
 *  `retardsLecture` : { table: ms | 'tenue' } : chaque lecture de cette table ou vue répond après ce délai, ou ('tenue') attend `window.__liberer(table)`
 *  (ex. la vue lente du « Poids € ») ;
 *  `email` (040) : l'adresse de la personne connectée (badge) : un refus fait par elle se lit « Refusé par toi ».
 *  `unites` (C2) : la liste rendue par la fonction liste_unites (défaut : LISTE_UNITES), ou 'panne' (la lecture échoue : repli sur le champ texte) ;
 *  `retardUnites` (C2) : la liste répond après ce délai (ms).
 *  `c3` (C3-2a, migration 097) : { sans097 (la table des notes et les deux actions n'existent pas : 404, 400 et 503 « pas_installe », comme une base sans 097),
 *    ventes: { refId: n } (liens actifs avec le catalogue de vente), decisions: { refId: n }, panneImpact (la lecture de l'impact répond 500),
 *    pannesActions: [noms] (ces actions répondent 500 : « la base a un souci ») }. Les notes vivent dans tables.notes_articles_reference. */
export async function installerFausseBase(page, { ancienne = true, tables = DONNEES(), pannes = [], pannesUneFois = [], refus = {}, delaiIA = 300, retardEcriture = 0, retardsLecture = {}, email = 'lea@exemple.test', ia = {}, unites = LISTE_UNITES, retardUnites = 0, c3 = {} } = {}) {
  await page.addInitScript(({ anc, unites: listeUnites, retardUnites: attenteUnites, uniteBase, ia: iaOptions, tables: t0, pannes: p0, pannesUneFois: u0, refus: r0, delaiIA: d0, retard: rt, retardsLecture: rl, email: moi, c3: c3o }) => {
    const tables = JSON.parse(JSON.stringify(t0));
    // C3-2a (097) : la table des notes existe seulement sur une base « avec 097 ».
    if (c3o.sans097) delete tables.notes_articles_reference; else tables.notes_articles_reference ??= [];
    window.__c3 = c3o;
    const etat = { pannes: new Set(p0), pannesUneFois: new Set(u0), refus: r0, appels: [], lectures: [] };
    if (anc) { window.__articlesAncienne = true; window.__rapprochementAncien = true; } // 05/12/2026 (onglets à deux niveaux) : par défaut, l'ANCIENNE façon (fenêtres) ; `ancienne: false` : les onglets (a-grouper-onglets.spec.js)
    window.__base = { tables, etat };
    window.__appels = etat.appels;
    window.__corrigerPannes = () => etat.pannes.clear();
    // `retardsLecture: { table: 'tenue' }` : les lectures de cette table attendent `window.__liberer(table)` (déterministe, sans délai fixe).
    etat.attentes = {}; etat.liberees = new Set();
    window.__liberer = (nom) => { etat.liberees.add(nom); for (const ok of etat.attentes[nom] ?? []) ok(); etat.attentes[nom] = []; };
    let ticket = 0; let suite = 100;
    // 090 (SIA) : la passe de suggestions de la fausse porte.
    const iaEtat = { passe: iaOptions.dejaEnCours ? { id: 'p-ailleurs', etat: 'en_cours', bail_tenu: true, vague_en_cours: true, plafond_eur: 2, articles_total: 40, articles_non_regardes: 30, lots_total: 2, lots_faits: 0, groupes: 0, articles_proposes: 0, hors_articles: 0, confiance_basse: 0, cout_eur: 0, lots_cout_inconnu: 0, lancee_par: 'autre@exemple.test', cree_le: '2026-12-13T09:05:00Z' } : null, vagues: 0 };
    window.__iaEtat = iaEtat;
    const porteIA = async (c) => {
      if (c.etape === 'lancer' || c.etape === 'continuer') await new Promise((ok) => setTimeout(ok, d0)); // la durée d'une vague (réglée par `delaiIA`)
      if (c.etape !== 'etat') etat.appels.push({ action: `suggestions_articles:${c.etape}`, voie: 'porte', ...(c.etape === 'choisir_nature' ? { article_id: c.article_id, nature: c.nature } : {}) }); // la lecture de l'état (au chargement) n'est pas un geste : elle ne grossit pas la liste des appels
      // LF-c : l'étape « choisir_nature » (crayon ✎ « Article » de la liste) : le choix d'une personne remplace la ligne de la vue ; `refus: { choisir_nature: 'phrase' }` la refuse.
      if (c.etape === 'choisir_nature') {
        if (etat.refus.choisir_nature) return rep(400, { code: 'refus_essai', message: etat.refus.choisir_nature });
        tables.v_articles_nature = (tables.v_articles_nature ?? []).filter((x) => x.article_fournisseur_id !== c.article_id);
        tables.v_articles_nature.push({ article_fournisseur_id: c.article_id, nature: c.nature, origine: 'personne', raison: null });
        return rep(200, { ok: true, nature: c.nature });
      }
      if (iaOptions.refus) return rep(409, { code: iaOptions.refus, message: 'refus essai' });
      if (c.etape === 'etat') return rep(200, { ok: true, passe: iaEtat.passe });
      if (c.etape === 'arreter') { iaEtat.passe = { ...iaEtat.passe, etat: 'arretee' }; return rep(200, { ok: true, passe: iaEtat.passe }); }
      if (c.etape === 'lancer') {
        if (iaEtat.passe?.etat === 'en_cours' && iaEtat.passe.bail_tenu) return rep(409, { code: 'passe_en_cours', message: 'Une demande est déjà en cours.' });
        iaEtat.vagues = 1;
        iaEtat.passe = { id: 'p1', etat: 'en_cours', bail_tenu: true, vague_en_cours: false, plafond_eur: 2, articles_total: 4, articles_non_regardes: 2, lots_total: 2, lots_faits: 1, groupes: 0, articles_proposes: 0, hors_articles: 0, confiance_basse: 0, cout_eur: 0.04, lots_cout_inconnu: 0 };
        return rep(200, { ok: true, passe: iaEtat.passe });
      }
      iaEtat.vagues += 1;
      if (iaEtat.vagues < (iaOptions.vagues ?? 2)) { iaEtat.passe = { ...iaEtat.passe, articles_non_regardes: 1, lots_faits: 1 }; return rep(200, { ok: true, passe: iaEtat.passe }); }
      tables.articles_reference.push({ id: 'r-ia', nom: 'Vis inox 4x40', unite_reference: 'u', actif: true });
      for (const a of ['a3', 'a4']) tables.rapprochements_articles.push({ article_fournisseur_id: a, article_reference_id: 'r-ia', coefficient: 1, valide_le: null, valide_par: null, suggere_par_ia: true });
      if (!iaOptions.sansRaison) tables.v_suggestions_ia_raisons = [{ article_fournisseur_id: 'a3', article_reference_id: 'r-ia', raison_ia: 'même vis, longueur identique', confiance_ia: 'haute' }];
      iaEtat.passe = { ...iaEtat.passe, etat: iaOptions.fin ?? 'terminee', articles_non_regardes: 0, lots_faits: 2, groupes: 1, articles_proposes: 2, hors_articles: iaOptions.hors ?? 0, cout_eur: 0.12, ...(iaOptions.plus ?? {}) };
      return rep(200, { ok: true, passe: iaEtat.passe });
    };
    const rep = (status, corps, entetes = {}) => ({ ok: status < 300, status, headers: { get: (n) => entetes[n] ?? null }, json: async () => corps });
    const retirer = (nom, article) => { tables[nom] = (tables[nom] ?? []).filter((l) => l.article_fournisseur_id !== article); };
    // 040 : le refus en cours d'UNE paire (article, article de référence) ; la vue n'existe pas sur une base sans 040 (table absente : rien n'est écrit).
    const retirerRefus = (article, reference) => {
      if (tables.v_refus_rapprochements) tables.v_refus_rapprochements = tables.v_refus_rapprochements.filter((l) => !(l.article_fournisseur_id === article && l.article_reference_id === reference));
    };
    const actions = {
      // 044 (plan C8) : la période de comparaison des prix ; la vue v_reglages_achats rend la nouvelle valeur (12 ou 24, comme le contrôle de la base).
      regler_periode_achats: (c) => {
        if (![12, 24].includes(c.periode_mois)) return { statut: 400, corps: { erreur: 'La période doit être 12 ou 24 mois.', code: 'periode_invalide' } };
        tables.v_reglages_achats = [{ periode_mois: c.periode_mois }]; return { ok: true };
      },
      creer_article_reference: (c) => {
        // C2 : comme la contrainte de la base, traduite par la porte en 400 { code: 'unite_inconnue', message } (relecture Fable de la PR 1150 : la forme de la porte ;
        // `erreur` reste pour le chemin webhook de ce faux, qui lit ce champ).
        if (!uniteBase.includes(c.unite_reference)) {
          const message = 'Unité inconnue : choisis-la dans la liste.';
          return { statut: 400, corps: { code: 'unite_inconnue', message, erreur: message } };
        }
        const deja = tables.articles_reference.find((r) => r.nom.toLowerCase() === c.nom.toLowerCase());
        if (deja) return { ok: true, article_reference_id: deja.id };
        const id = `r${suite += 1}`; tables.articles_reference.push({ id, nom: c.nom, unite_reference: c.unite_reference, actif: true }); return { ok: true, article_reference_id: id };
      },
      // Comme le SQL (031, valider_rapprochement) : insert … on conflict do update de la ligne en cours (référence, coefficient, valide_par, valide_le) ;
      // `suggere_par_ia` n'est GARDÉ que si la référence ne change pas (A59-1), sinon il passe à faux. Le refus est retiré (déclencheur
      // rapprochements_retirer_refus). Une suggestion restée SEULE sur l'ancienne référence est archivée (A59-4) : son article redevient libre.
      valider_rapprochement: (c) => {
        retirer('suggestions_refusees', c.article_fournisseur_id);
        retirerRefus(c.article_fournisseur_id, c.article_reference_id); // 040 : rapprocher soi-même la paire refusée retire son refus
        // C3-2a : après un changement d'unité (unite_changee_le posée), la validation porte la date du jour, comme la base (031 : valide_le = now()).
        const changee = tables.articles_reference.find((r) => r.id === c.article_reference_id)?.unite_changee_le;
        const champs = { article_reference_id: c.article_reference_id, coefficient: c.coefficient, valide_le: changee ? new Date().toISOString() : '2026-11-24T10:00:00Z', valide_par: 'Essai' };
        const enCours = tables.rapprochements_articles.find((x) => x.article_fournisseur_id === c.article_fournisseur_id);
        const ancienne = enCours?.article_reference_id ?? null;
        if (enCours) Object.assign(enCours, champs, { suggere_par_ia: ancienne === c.article_reference_id ? enCours.suggere_par_ia : false });
        else tables.rapprochements_articles.push({ article_fournisseur_id: c.article_fournisseur_id, ...champs, suggere_par_ia: false });
        if (ancienne && ancienne !== c.article_reference_id) {
          const restants = tables.rapprochements_articles.filter((l) => l.article_reference_id === ancienne);
          if (restants.length === 1 && !restants[0].valide_le) retirer('rapprochements_articles', restants[0].article_fournisseur_id);
        }
        return { ok: true };
      },
      refuser_suggestion: (c) => {
        const r = tables.rapprochements_articles.find((x) => x.article_fournisseur_id === c.article_fournisseur_id && !x.valide_le);
        if (!r) return { statut: 409, corps: { erreur: 'Cette suggestion n’existe plus.', code: 'suggestion_introuvable' } };
        retirer('rapprochements_articles', c.article_fournisseur_id);
        // A57 (migration 030) : derrière la porte, aucun refus n'est écrit ; l'ancienne base de Jérôme (webhook) garde encore le refus.
        if (!c.__porte) tables.suggestions_refusees.push({ article_fournisseur_id: c.article_fournisseur_id, refuse_par: 'Essai', refuse_le: '2026-11-24T10:00:00Z', article_reference_id: r.article_reference_id, coefficient: r.coefficient });
        // 040 : derrière la porte, la PAIRE refusée est retenue (qui = l'e-mail du badge, par où = écran) ; un 2e refus de la même paire la remet à jour.
        if (c.__porte && tables.v_refus_rapprochements) {
          retirerRefus(c.article_fournisseur_id, r.article_reference_id);
          tables.v_refus_rapprochements.push({ article_fournisseur_id: c.article_fournisseur_id, article_reference_id: r.article_reference_id, refuse_par: moi, refuse_le: '2026-11-30T10:00:00Z', par_ou: 'ecran' });
        }
        return { ok: true };
      },
      // A57 : le retour en arrière juste après un refus remet la suggestion envoyée par l'écran (même article interne, même coefficient) ; un nouveau rapprochement entre-temps : refus.
      annuler_refus_suggestion: (c) => {
        if (tables.rapprochements_articles.some((x) => x.article_fournisseur_id === c.article_fournisseur_id)) return { statut: 409, corps: { erreur: 'Cet article a déjà un nouveau rapprochement (fait entre-temps) : la suggestion n’est pas revenue. Recharge la liste.', code: 'deja_rapproche' } };
        tables.rapprochements_articles.push({ article_fournisseur_id: c.article_fournisseur_id, article_reference_id: c.article_reference_id, coefficient: c.coefficient, valide_le: null, valide_par: null, suggere_par_ia: true });
        retirerRefus(c.article_fournisseur_id, c.article_reference_id); // 040 : l'annulation archive aussi le refus de la paire
        return { ok: true };
      },
      // 040 : « Autoriser l’IA à le reproposer » archive le refus en cours de la paire ; aucun refus en cours : refus_introuvable (phrase de la porte).
      oublier_refus_suggestion: (c) => {
        const avant = (tables.v_refus_rapprochements ?? []).length;
        retirerRefus(c.article_fournisseur_id, c.article_reference_id);
        if ((tables.v_refus_rapprochements ?? []).length === avant) return { statut: 409, corps: { erreur: 'Cette suggestion refusée n’existe plus (la liste a changé entre-temps) : recharge la liste.', code: 'refus_introuvable' } };
        return { ok: true };
      },
      reprendre_suggestion: (c) => {
        const s = tables.suggestions_refusees.find((x) => x.article_fournisseur_id === c.article_fournisseur_id);
        if (!s || !s.article_reference_id) return { statut: 409, corps: { erreur: 'Cette suggestion ne peut pas être reprise.', code: 'refus_introuvable' } };
        retirer('suggestions_refusees', c.article_fournisseur_id);
        tables.rapprochements_articles.push({ article_fournisseur_id: c.article_fournisseur_id, article_reference_id: s.article_reference_id, coefficient: s.coefficient, valide_le: null, valide_par: null, suggere_par_ia: true });
        return { ok: true };
      },
      dissocier_rapprochement: (c) => { retirer('rapprochements_articles', c.article_fournisseur_id); return { ok: true }; },
      // A43 b : tous les liens VALIDÉS de la référence sortent d'un coup (les suggestions de l'IA restent) ; rien à défaire = refus, comme la vraie base ;
      // les articles vus (article_fournisseur_ids) doivent être EXACTEMENT les validés de la référence, sinon « groupe_a_relire » (comme 029).
      defaire_groupe: (c) => {
        const valides = tables.rapprochements_articles.filter((l) => l.article_reference_id === c.article_reference_id && l.valide_le).map((l) => l.article_fournisseur_id).sort();
        const vus = [...new Set(c.article_fournisseur_ids ?? [])].sort();
        if (valides.length > 0 && JSON.stringify(valides) !== JSON.stringify(vus)) return { statut: 409, corps: { erreur: 'Le groupe a changé depuis l’ouverture de la fenêtre. Rouvre-le pour voir ses articles à jour.', code: 'groupe_a_relire' } };
        const avant = tables.rapprochements_articles.length;
        tables.rapprochements_articles = tables.rapprochements_articles.filter((l) => !(l.article_reference_id === c.article_reference_id && l.valide_le));
        if (tables.rapprochements_articles.length === avant) return { statut: 409, corps: { erreur: 'Cet article n’a plus de rapprochement (la liste a changé entre-temps) : recharge la liste.', code: 'rapprochement_introuvable' } };
        return { ok: true };
      },
      // A75 (comme 035, marquer_sans_equivalent) : l'article doit être libre (validé, ou suggestion d'un groupe suggéré : deja_rapproche) ; crée l'article interne
      // (nom = désignation, « (fournisseur) » si le nom est pris), un rapprochement validé de coefficient 1 ; une suggestion restée seule est remplacée.
      marquer_sans_equivalent: (c) => {
        const id = c.article_fournisseur_id;
        const enCours = tables.rapprochements_articles.find((x) => x.article_fournisseur_id === id);
        const suggestionSeule = enCours && !enCours.valide_le && tables.rapprochements_articles.filter((x) => x.article_reference_id === enCours.article_reference_id).length === 1;
        if (enCours && !suggestionSeule) return { statut: 409, corps: { erreur: 'Cet article est déjà rapproché (la liste a changé entre-temps) : recharge la liste.', code: 'deja_rapproche' } };
        const a = tables.articles_fournisseur.find((x) => x.id === id);
        const pris = tables.articles_reference.some((r) => r.nom.toLowerCase() === a.designation.toLowerCase());
        const four = tables.fournisseurs.find((f) => f.id === a.fournisseur_id)?.nom || 'fournisseur';
        const ref = `r${suite += 1}`;
        tables.articles_reference.push({ id: ref, nom: pris ? `${a.designation} (${four})` : a.designation, unite_reference: a.unite || 'u', actif: true });
        retirer('rapprochements_articles', id);
        tables.rapprochements_articles.push({ article_fournisseur_id: id, article_reference_id: ref, coefficient: 1, valide_le: '2026-11-30T10:00:00Z', valide_par: 'Essai', suggere_par_ia: false });
        return { ok: true, article_reference_id: ref };
      },
      // C3-2a (097) : comme ajouter_note_article_reference (date et auteur posés par la base ; la note s'AJOUTE) et changer_unite_reference (liste fermée, lien de vente refusé).
      ajouter_note_article_reference: (c) => {
        const t = String(c.texte ?? '').replace(/^[ \t\r\n\u00a0\u202f]+|[ \t\r\n\u00a0\u202f]+$/g, '');
        if (!t) return { statut: 400, corps: { code: 'note_vide', message: 'La note est vide.' } };
        if ([...t].length > 2000) return { statut: 400, corps: { code: 'note_trop_longue', message: 'La note est trop longue (2 000 caractères au plus).' } };
        const n = tables.notes_articles_reference.length + 1;
        tables.notes_articles_reference.push({ id: `n${n}`, article_reference_id: c.article_reference_id, texte: t, cree_le: new Date(Date.UTC(2026, 11, 15, 9, n)).toISOString(), cree_par: moi, archive_le: null });
        return { ok: true, note_id: `n${n}` };
      },
      changer_unite_reference: (c) => {
        if (!uniteBase.includes(c.unite_reference)) return { statut: 400, corps: { code: 'unite_inconnue', message: 'Unité inconnue : choisis-la dans la liste.' } };
        if ((c3o.ventes ?? {})[c.id] > 0) return { statut: 409, corps: { code: 'unite_liee_vente', message: 'Cet article interne est relié à un article du Catalogue de vente (module Devis) : retire d’abord le lien dans le module Devis.' } };
        const r = tables.articles_reference.find((x) => x.id === c.id);
        if (!r) return { statut: 404, corps: { code: 'reference_introuvable', message: 'Article interne introuvable.' } };
        if (r.unite_reference !== c.unite_reference) { r.unite_reference = c.unite_reference; r.unite_changee_le = '2026-12-15T09:00:00Z'; }
        return { ok: true };
      },
      renommer_reference: (c) => {
        if (tables.articles_reference.some((r) => r.id !== c.article_reference_id && r.nom.toLowerCase() === c.nom.toLowerCase())) return { statut: 409, corps: { erreur: 'Ce nom existe déjà.', code: 'nom_deja_pris' } };
        tables.articles_reference.find((r) => r.id === c.article_reference_id).nom = c.nom; return { ok: true, article_reference_id: c.article_reference_id };
      },
    };
    // A45 : écritures appliquées en retard (le service a répondu « ok » avant que la lecture voie le changement).
    const DIFFERABLES = new Set(['valider_rapprochement', 'refuser_suggestion', 'reprendre_suggestion', 'dissocier_rapprochement', 'defaire_groupe', 'annuler_refus_suggestion', 'marquer_sans_equivalent', 'oublier_refus_suggestion']);
    const executer = (nom, c) => {
      if (!rt || !DIFFERABLES.has(nom)) return actions[nom](c);
      setTimeout(() => actions[nom](c), rt);
      return { ok: true };
    };
    const fetchImpl = async (url, init) => {
      const u = new URL(url);
      const preference = window.__fauxPreferences?.traiter(u, init);
      if (preference) return preference;
      if (u.pathname === '/rest/v1/rpc/liste_unites') { window.__lecturesUnites = (window.__lecturesUnites ?? 0) + 1; if (attenteUnites) await new Promise((ok) => { setTimeout(ok, attenteUnites); }); return listeUnites === 'panne' ? rep(500, { message: 'panne' }) : rep(200, listeUnites); }
      // C3-2a (097) : ce que touche un changement d'unité (lecture par /rpc) ; base sans 097 : la fonction n'existe pas (400, comme 42883 à la porte).
      if (u.pathname === '/rest/v1/rpc/unite_reference_impact') {
        etat.lectures.push('rpc:unite_reference_impact');
        if (c3o.sans097) return rep(400, { code: '42883', message: 'Demande refusée par la base.' });
        if (c3o.panneImpact) return rep(500, { message: 'panne' });
        const refId = JSON.parse(init.body).p_id;
        const liens = tables.rapprochements_articles.filter((l) => l.article_reference_id === refId);
        const ref = tables.articles_reference.find((x) => x.id === refId);
        return rep(200, { articles: liens.length, suggestions_ia: liens.filter((l) => !l.valide_le && l.suggere_par_ia).length, ventes: (c3o.ventes ?? {})[refId] ?? 0, decisions: (c3o.decisions ?? {})[refId] ?? 0, unite_changee_le: ref?.unite_changee_le ?? null });
      }
      if (u.pathname.startsWith('/rest/v1/rpc/')) return u.pathname.endsWith('demander_ticket_n8n') ? rep(200, `ticket-${ticket += 1}`) : rep(200, []);
      if (u.pathname.startsWith('/rest/v1/')) {
        const nom = u.pathname.replace('/rest/v1/', '');
        etat.lectures.push(nom);
        if (rl[nom] === 'tenue' && !etat.liberees.has(nom)) await new Promise((ok) => { (etat.attentes[nom] ??= []).push(ok); });
        else if (typeof rl[nom] === 'number') await new Promise((ok) => { setTimeout(ok, rl[nom]); });
        if (etat.pannes.has(nom)) return rep(500, { message: 'panne' });
        if (etat.pannesUneFois.delete(nom)) return rep(503, { message: 'base occupée' });
        if (!tables[nom]) return rep(404, { message: 'introuvable' });
        let lignes = tables[nom];
        for (const [cle, val] of u.searchParams) {
          if (['select', 'order', 'limit', 'offset'].includes(cle)) continue;
          const [op, ...reste] = val.split('.'); const v = reste.join('.');
          if (op === 'eq') lignes = lignes.filter((l) => String(l[cle]) === v);
          else if (op === 'gt') lignes = lignes.filter((l) => Number(l[cle]) > Number(v));
          else if (op === 'in') { const liste = JSON.parse(`[${v.slice(1, -1)}]`); lignes = lignes.filter((l) => liste.includes(l[cle])); }
        }
        if (u.searchParams.get('order') === 'date_depart.asc') lignes = [...lignes].sort((a, b) => String(a.date_depart).localeCompare(String(b.date_depart))); // la plus ancienne date des carnets
        const debut = Number(u.searchParams.get('offset') ?? 0); const taille = Number(u.searchParams.get('limit') ?? 1000);
        const page = lignes.slice(debut, debut + taille);
        return rep(200, page, { 'Content-Range': `${page.length ? debut : '*'}-${debut + page.length - 1}/${lignes.length}` });
      }
      // PR A18 : derrière une porte (base Cloud SQL), creer_article_reference et renommer_reference passent par POST /action/<nom> (la référence s'y appelle `id`) ;
      // l'appel est noté avec la même forme que le webhook, plus `voie: 'porte'`. Un refus a la forme de la porte : { code, message }.
      if (u.pathname.startsWith('/action/')) {
        const nomAction = u.pathname.slice('/action/'.length);
        const { id, ...champs } = init.body ? JSON.parse(init.body) : {};
        const c = nomAction === 'renommer_reference' ? { ...champs, article_reference_id: id } : { ...champs, ...(id === undefined ? {} : { id }) };
        if (nomAction === 'suggestions_articles') return await porteIA(c); // 090 (SIA) : notée à part (porteIA), l'état lu au chargement n'est pas un geste
        etat.appels.push({ action: nomAction, ...c, voie: 'porte' });
        if (etat.refus[nomAction]) return rep(400, { code: 'refus_essai', message: etat.refus[nomAction] });
        if ((c3o.pannesActions ?? []).includes(nomAction)) return rep(500, { code: 'erreur_base', message: 'La base a un souci, réessaie dans un instant.' });
        if (c3o.sans097 && ['ajouter_note_article_reference', 'changer_unite_reference'].includes(nomAction)) return rep(503, { code: 'pas_installe', message: 'Pas disponible sur cette base pour l’instant (mise à jour à installer).' });
        // A43 b (029, voie porte seulement) : la base refuse une dissociation qui laisserait UN seul article validé sur la référence.
        if (nomAction === 'dissocier_rapprochement') {
          const r = tables.rapprochements_articles.find((l) => l.article_fournisseur_id === c.article_fournisseur_id && l.valide_le);
          const autres = r ? tables.rapprochements_articles.filter((l) => l.article_reference_id === r.article_reference_id && l.valide_le && l.article_fournisseur_id !== r.article_fournisseur_id).length : 0;
          if (autres === 1) return rep(409, { code: 'groupe_un_seul_article', message: 'Un groupe garde toujours au moins deux articles : celui-ci ne peut pas en sortir seul. Pour le sortir, défais tout le groupe d’abord (décoche tous ses articles, puis « Oui, défaire le groupe »), puis rapproche ses articles comme tu veux.' });
        }
        // A60 (031, voie porte) : valider vers une AUTRE référence un article d'un groupe validé de 2 est refusé de la même façon.
        if (nomAction === 'valider_rapprochement') {
          const r = tables.rapprochements_articles.find((l) => l.article_fournisseur_id === c.article_fournisseur_id && l.valide_le && l.article_reference_id !== c.article_reference_id);
          const autres = r ? tables.rapprochements_articles.filter((l) => l.article_reference_id === r.article_reference_id && l.valide_le && l.article_fournisseur_id !== r.article_fournisseur_id).length : 0;
          if (autres === 1) return rep(409, { code: 'groupe_un_seul_article', message: 'Un groupe garde toujours au moins deux articles : celui-ci ne peut pas en sortir seul. Pour le sortir, défais tout le groupe d’abord (décoche tous ses articles, puis « Oui, défaire le groupe »), puis rapproche ses articles comme tu veux.' });
        }
        // 090 (SIA) : la porte « suggestions_articles » (etat, lancer, continuer, arreter), en mémoire : `ia.vagues` vagues, puis la fin ({ etat, groupes… } réglables), `ia.dejaEnCours`, `ia.refus` (code de la porte).
        if (nomAction === 'article_choisir_nature') {
          const article = tables.v_articles_nature?.find((x) => x.article_fournisseur_id === c.article_fournisseur_id);
          if (!article) return rep(404, { code: 'article_introuvable', message: 'Article introuvable.' });
          tables.v_articles_nature = tables.v_articles_nature.filter((x) => x !== article);
          return rep(200, { ok: true });
        }
        const r = executer(nomAction, { ...c, __porte: true });
        return r.statut ? rep(r.statut, { code: r.corps.code, message: r.corps.message ?? r.corps.erreur }) : rep(200, r);
      }
      // Webhooks (n8n) : le corps est l'action et ses champs.
      const corps = JSON.parse(init.body);
      if (u.pathname.endsWith('/suggestions')) {
        etat.appels.push({ action: 'suggestions' });
        await new Promise((ok) => setTimeout(ok, d0));
        tables.articles_reference.push({ id: 'r-ia', nom: 'Vis inox 4x40', unite_reference: 'u', actif: true });
        for (const a of ['a3', 'a4']) tables.rapprochements_articles.push({ article_fournisseur_id: a, article_reference_id: 'r-ia', coefficient: 1, valide_le: null, valide_par: null, suggere_par_ia: true });
        return rep(200, { ok: true, suggestions: 2, groupes: 1, ignorees: 0, articles_envoyes: 2 });
      }
      etat.appels.push(corps);
      if (etat.refus[corps.action]) return rep(409, { erreur: etat.refus[corps.action], code: 'refus_essai' });
      const r = executer(corps.action, corps);
      return r.statut ? rep(r.statut, r.corps) : rep(200, r);
    };
    window.__accesBase = { jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-essai', email: moi }, fetchImpl };
  }, { anc: ancienne, unites, retardUnites, uniteBase: LISTE_UNITES, ia, tables, pannes, pannesUneFois, refus, delaiIA, retard: retardEcriture, retardsLecture, email, c3 });
}
