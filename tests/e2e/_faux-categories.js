// Le faux réseau de la mémoire des catégories (migration 190), pour la fiche d'une facture (_faux-affectation.js, option `categories`) et pour Réglages › Achats. Données INVENTÉES (dépôt public).
// La petite règle du jeu d'essai refait celle de la base en miniature (categories_de_facture, retenir_categorie_du_geste) ; la vraie est prouvée par outils/base/tests/190_memoire_categories.sql.

/** `depart` : { liens: { <désignation> : { categorie, mode_ia, suite } }, deduites: { <désignation> : catégorie } (232 : déduite du compte de l'article, proposée SANS lien), fournisseurInconnu, sansCle: [désignations], retenues: [rangées de v_carnet_categories], refusEtoile, refus, panne, automatique }. */
export function poserFauxCategories(depart) {
  const e = { liens: {}, sansCle: [], archives: [], comptes: new Set(), nes: new Set(), n: 0, ...depart };
  for (const [nom, l] of Object.entries(e.liens)) e.liens[nom] = { id: `cat-${nom}`, mode_ia: 'manuel', suite: 0, ...l };
  window.__categories = e;
  const cleDe = (l) => (e.fournisseurInconnu || !l.designation || e.sansCle.includes(l.designation) ? null : l.designation);
  /** Ce que chaque ligne montre : sa catégorie, d'où elle vient, si elle a un chantier. */
  const vues = (f, o) => (o.faux.lignes[f.id] ?? []).map((l) => {
    const parts = o.lignesAffectees(f).filter((r) => r.ligne_id === l.id);
    const lien = e.liens[cleDe(l)] ?? null;
    const utile = parts[0].categorie_utile;
    const reponse = o.poses(f.id, 'quoi').find((x) => x.niveau === 'ligne' && x.ligne_id === l.id)?.reponse ?? null;
    return { l, lien, utile, bon: (f.extraction?.bons ?? []).length ? o.bonDe(l.position) : null, recue: parts[0].categorie, vient: parts[0].categorie_vient_de, propre: parts[0].categorie_vient_de === 'ligne', suit: reponse === 'comme_au_dessus',
      sansChantier: parts.some((p) => p.ou === 'a_choisir'), habitude: utile && lien && lien.mode_ia !== 'sans_ia' ? lien.categorie
        : utile && !lien && !reponse && !parts[0].categorie ? (e.deduites?.[cleDe(l)] ?? null) : null };   // 232 : pas de lien, pas de réponse, rien reçu d'au-dessus
  });
  const commune = (lignes) => (lignes.length && lignes.every((x) => x.habitude && x.habitude === lignes[0].habitude) ? lignes[0].habitude : null);
  function rangees(f, o) {
    const v = vues(f, o);
    const q = o.poses(f.id, 'quoi'); const ou = o.poses(f.id);
    const base = { facture_id: f.id, bon_numero: null, ligne_id: null, position: null, designation: null, raison: null, cle: null, lien_id: null, lien_categorie: null, mode_ia: null, validations_de_suite: 0, retenable: false };
    const etat = (choisie, propose, recue) => ({ etat: choisie ? 'valide' : propose ? 'propose' : recue ? 'herite' : 'a_choisir', categorie: choisie ?? propose ?? recue ?? null, categorie_sans_clic: choisie ?? recue ?? null });
    const ouF = o.valeurFacture(f).ou;
    const choixF = q.find((x) => x.niveau === 'facture' && x.reponse === 'categorie')?.categorie ?? null;
    const proposeF = !choixF && !['a_choisir', 'aucun'].includes(ouF) ? commune(v.filter((x) => !x.propre && x.utile && ['facture', 'rien'].includes(x.vient))) : null;
    const sortie = [{ ...base, endroit: 'facture', ...etat(choixF, proposeF, null) }];
    const proposeBon = new Map();
    for (const { numero } of f.extraction?.bons ?? []) {
      const eb = q.find((x) => x.niveau === 'bon' && x.bon_numero === numero);
      const choix = eb?.reponse === 'categorie' ? eb.categorie : null;
      const chantier = ou.find((x) => x.niveau === 'bon' && x.bon_numero === numero && x.reponse !== 'comme_au_dessus')?.reponse ?? ouF;
      const c = commune(v.filter((x) => x.bon === numero && !x.propre && x.utile));
      const p = !choix && c && c !== choixF && c !== proposeF && !['a_choisir', 'aucun'].includes(chantier) && !(eb?.reponse === 'comme_au_dessus' && choixF) ? c : null;
      proposeBon.set(numero, p);
      sortie.push({ ...base, endroit: `bon:${numero}`, bon_numero: numero, ...etat(choix, p, choixF) });
    }
    for (const x of v) {
      const plusHaut = x.habitude && (x.habitude === proposeBon.get(x.bon) || (x.habitude === proposeF && ['facture', 'rien'].includes(x.vient)));
      const p = !x.propre && x.habitude && x.habitude !== x.recue && !(x.suit && x.recue) && !x.sansChantier && !plusHaut ? x.habitude : null;
      sortie.push({ ...base, endroit: `ligne:${x.l.id}`, bon_numero: x.bon, ligne_id: x.l.id, position: x.l.position, designation: x.l.designation, ...etat(x.propre ? x.recue : null, p, x.recue), raison: x.lien?.mode_ia === 'sans_ia' ? 'sans_ia' : null,
        cle: cleDe(x.l), retenable: Boolean(cleDe(x.l)) && x.utile, ...(x.lien ? { lien_id: x.lien.id, lien_categorie: x.lien.categorie, mode_ia: x.lien.mode_ia, validations_de_suite: x.lien.suite } : {}) });
    }
    return sortie;
  }
  /** Rend { statut, corps } ou null (pas une adresse des catégories). */
  window.__fauxCategories = (u, corps, o = null) => {
    const ok = (c, statut = 200) => ({ statut, corps: c });
    if (u.pathname === '/rest/v1/v_categories_facture') {
      if (e.panne) return ok({ message: 'panne' }, 500);
      const f = o?.faux.factures.find((x) => x.id === u.searchParams.get('facture_id')?.replace(/^eq\./, ''));
      return ok(f ? rangees(f, o) : []);
    }
    if (u.pathname === '/rest/v1/v_categories_auto' && e.automatique) return ok([{ installee: true }]); // base avec 197
    if (u.pathname === '/rest/v1/v_carnet_categories') return e.panne ? ok({ message: 'panne' }, 500) : ok(e.retenues ?? []);
    if (u.pathname === '/action/regler_mode_categorie') {
      if (e.refusEtoile) return ok(e.refusEtoile, 409);
      const l = [...Object.values(e.liens), ...(e.retenues ?? [])].find((x) => x.id === corps.id);
      if (!l || l.mode_ia !== corps.mode_vu) return ok({ code: 'a_change', message: 'Ce réglage vient de changer. Recharge la page.' }, 409);
      l.mode_ia = corps.mode;
      if (corps.mode === 'manuel') l.suite = 0;
      return ok({ ok: true, lien_id: corps.id });
    }
    if (u.pathname === '/action/supprimer_lien_categorie') {
      if (e.refus) return ok(e.refus, 404);
      e.retenues = e.retenues.filter((l) => l.id !== corps.id);
      return ok({ ok: true, lien_id: corps.id });
    }
    return null;
  };
  /** Après un geste « Quoi » : ce que la base retient (une ligne : le dernier choix gagne ; un bon, toute la facture : jamais contre une autre habitude, sauf née sur cette facture). */
  window.__fauxCategories.apprendre = (f, corps, o) => {
    if (corps.reponse === 'a_choisir') return;
    for (const x of vues(f, o)) {
      const cle = cleDe(x.l);
      if (!cle || !x.recue || !x.utile) continue;
      if (corps.niveau === 'ligne' ? x.l.id !== corps.ligne_id : corps.niveau === 'bon' ? x.propre || x.bon !== corps.bon_numero : x.vient !== 'facture') continue;
      const lien = e.liens[cle];
      if (lien?.mode_ia === 'sans_ia') continue;
      if (lien && lien.categorie === x.recue) { const c = `${lien.id}/${f.id}`; if (!e.nes.has(c) && !e.comptes.has(c)) { e.comptes.add(c); lien.suite += 1; } continue; }
      const neIci = lien && e.nes.has(`${lien.id}/${f.id}`) && ![...e.comptes].some((c) => c.startsWith(`${lien.id}/`)); // une erreur de clic se corrige au même endroit
      if (lien && corps.niveau !== 'ligne' && !neIci) continue;
      if (lien) e.archives.push(lien);
      e.n += 1;
      e.liens[cle] = { id: `cat-neuf-${e.n}`, categorie: x.recue, mode_ia: 'manuel', suite: 0 };
      e.nes.add(`cat-neuf-${e.n}/${f.id}`);
    }
  };
}
