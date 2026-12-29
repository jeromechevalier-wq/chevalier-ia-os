// Le faux réseau des comptes (migration 181), pour la fiche d'une facture (_faux-affectation.js, option `comptes`) et pour Réglages › Achats. Données et numéros INVENTÉS (dépôt public).
// La petite règle du jeu d'essai refait celle de la base en miniature : le choix d'une ligne, sinon celui de la facture, sinon le lien du carnet, sinon le compte habituel de la catégorie.
const C = (i, numero, libelle, utile = true, archive = false) => ({ id: `0000000${i}-0000-4000-8000-0000000000cc`, numero, libelle, utile, archive });
export const COMPTES = [C(1, '601000', 'Achats de matières'), C(2, '606300', 'Petit équipement'), C(3, '613500', 'Locations'), C(4, '624100', 'Transports sur achats'), C(5, '606100', 'Énergie et eau', false),
  C(6, '615000', 'Entretien et réparations', false), C(7, '609999', 'Ancien compte', false, true)];
export const [MATIERES, PETIT, LOCATIONS, TRANSPORTS, ENERGIE] = COMPTES.map((c) => c.id);

/** `depart` : { comptes, facture: { categorie, habituel, raison, lien (celui du fournisseur, 186 : { compte_id, mode_ia, validations_de_suite }), retenable (faux : fournisseur non reconnu, ou base avec 181 seule) }, lignes: { <position> : { categorie, habituel, raison, suggere (232 : le compte suggéré par la passe en service), lien: { compte_id, mode_ia, validations_de_suite } } }, panne, refus } */
export function poserFauxComptes(depart) {
  const e = { choix: {}, liens: {}, ordre: 0, ...depart };
  e.regle = depart.facture?.lien ? { id: 'lien-facture', validations_de_suite: 0, mode_ia: 'manuel', ...depart.facture.lien } : null;
  const retenable = depart.facture?.retenable !== false;
  window.__comptes = e;
  const lienDe = (l) => { const k = l.designation; if (!(k in e.liens)) e.liens[k] = depart.lignes?.[l.position]?.lien ? { id: `lien-${l.position}`, validations_de_suite: 0, mode_ia: 'manuel', ...depart.lignes[l.position].lien } : null; return e.liens[k]; };
  const rangees = (fid, lignes) => {
    const F = { categorie: null, habituel: null, raison: 'aucun', ...depart.facture };
    const cf = e.choix.facture?.reponse === 'revenir' ? { ...e.choix.facture, reponse: null } : e.choix.facture;   // 248 : « revenir » vaut « jamais répondu » pour le calcul
    const vide = { lien_id: null, lien_compte_id: null, mode_ia: null, validations_de_suite: 0, retenable: false, origine: null, choisi_par: null, reponse: null, ordre: null, source: null, raison: null, confirme: false, compte_id: null };
    const pose = (c) => ({ reponse: c?.reponse ?? null, ordre: c?.ordre ?? null, origine: c?.origine ?? null, choisi_par: c?.par ?? null });
    const regle = e.regle && e.regle.mode_ia !== 'sans_ia' ? e.regle : null;
    const lienF = { retenable, ...(e.regle ? { lien_id: e.regle.id, lien_compte_id: e.regle.compte_id, mode_ia: e.regle.mode_ia, validations_de_suite: e.regle.validations_de_suite } : {}) };
    const f = { ...vide, ...lienF, ...pose(cf), facture_id: fid, endroit: 'facture', ligne_id: null, position: null, designation: null, montant_ht: null, categorie: F.categorie,
      ...(cf?.reponse === 'compte' ? { etat: 'valide', compte_id: cf.compte, confirme: true } : regle ? { etat: 'propose', compte_id: regle.compte_id, source: 'fournisseur' } : e.regle ? { etat: 'a_choisir', raison: 'sans_ia' } : F.habituel && !cf ? { etat: 'propose', compte_id: F.habituel, source: 'habituel' } : { etat: 'a_choisir', raison: F.raison }) };
    const brut = (k) => e.choix[k]?.reponse ?? null;
    if (brut('facture') === 'revenir') f.reponse = 'revenir';
    return [f, ...lignes.map((l) => {
      const c = e.choix[l.id]?.reponse === 'revenir' ? { ...e.choix[l.id], reponse: null } : e.choix[l.id]; const D = depart.lignes?.[l.position] ?? {}; const lien = lienDe(l);
      const base = { ...vide, ...pose(c), reponse: brut(l.id), facture_id: fid, endroit: `ligne:${l.id}`, ligne_id: l.id, position: l.position, designation: l.designation, montant_ht: l.montant_ht, categorie: D.categorie ?? null, retenable: true,
        ...(lien ? { lien_id: lien.id, lien_compte_id: lien.compte_id, mode_ia: lien.mode_ia, validations_de_suite: lien.validations_de_suite } : {}) };
      if (c?.reponse === 'compte') return { ...base, etat: 'valide', compte_id: c.compte, confirme: true };
      if (c?.reponse === 'a_choisir') return { ...base, etat: 'a_choisir', raison: 'aucun' };
      const propose = c?.reponse === 'comme_au_dessus' ? null : lien && lien.mode_ia !== 'sans_ia' ? [lien.compte_id, 'carnet'] : !lien && !regle && D.habituel ? [D.habituel, 'habituel']
        : !lien && !regle && !(cf && cf.reponse) && D.suggere ? [D.suggere, 'suggestion'] : null;   // 232 : dernière source ; jamais sous une réponse pour toute la facture
      if (propose && propose[0] !== f.compte_id) return { ...base, etat: 'propose', compte_id: propose[0], source: propose[1] };
      if (D.raison && !regle && c?.reponse !== 'comme_au_dessus') return { ...base, etat: 'a_choisir', raison: D.raison };
      return { ...base, etat: 'herite', compte_id: f.compte_id, confirme: f.confirme };
    })];
  };
  /** Rend { statut, corps } ou null (pas une adresse des comptes). */
  window.__fauxComptes = (u, corps, lignes = {}) => {
    const eq = (k) => u.searchParams.get(k)?.replace(/^eq\./, '');
    const ok = (c, statut = 200) => ({ statut, corps: c });
    if (u.pathname === '/rest/v1/v_comptes_comptables') return e.panne ? ok({ message: 'panne' }, 500) : ok(depart.comptes);
    if (u.pathname === '/rest/v1/v_comptes_facture') { const id = eq('facture_id'); return ok(rangees(id, lignes[id] ?? [])); }
    // 248 : la vue neuve (option `revenir` ; sans elle, l'adresse n'existe pas, comme une base d'avant). La même règle que la base : une réponse posée ici, ou un compte « retenu ».
    if (u.pathname === '/rest/v1/v_comptes_revenir') {
      if (!depart.revenir) return ok({ code: '42P01', message: 'vue absente' }, 404);
      const id = eq('facture_id');
      return ok(rangees(id, lignes[id] ?? []).map((r) => ({ facture_id: id, endroit: r.endroit, revenir: ['compte', 'comme_au_dessus', 'a_choisir'].includes(r.reponse) || (r.etat === 'propose' && r.source === 'carnet') })));
    }
    if (u.pathname === '/rest/v1/v_carnet_comptes') return ok(e.carnet ?? []);
    if (u.pathname === '/rest/v1/v_comptes_montants') {
      const [du, avant] = u.searchParams.getAll('date_facture').map((x) => x.replace(/^(gte|lt)\./, ''));
      return ok((e.montants ?? []).filter((m) => m.date_facture >= du && m.date_facture < avant));
    }
    if (u.pathname === '/action/affecter_compte') {
      if (e.refus) return ok(e.refus, 409);
      const cle = corps.ligne_id ?? 'facture';
      if ((e.choix[cle]?.ordre ?? null) !== (corps.ordre_vu ?? null)) return ok({ code: 'a_change', message: 'Ce choix vient de changer. Recharge la page.' }, 409);
      e.ordre += 1;
      if (cle === 'facture' && retenable && corps.reponse === 'compte') {
        const propose = !e.choix.facture && depart.facture?.habituel === corps.compte_id;
        if (!e.regle) e.regle = { id: 'lien-facture-neuf', compte_id: corps.compte_id, mode_ia: 'manuel', validations_de_suite: propose ? 1 : 0 };
        else if (e.regle.mode_ia !== 'sans_ia') e.regle.validations_de_suite = e.regle.compte_id === corps.compte_id ? e.regle.validations_de_suite + 1 : 0;
      }
      // 248 : « revenir » oublie le souvenir de l'article (ligne), ou la règle née ici (toute la facture).
      if (corps.reponse === 'revenir') {
        if (corps.ligne_id) {
          const l = lignes[corps.facture_id].find((x) => x.id === corps.ligne_id); const avant = depart.lignes?.[l.position]?.lien;
          e.liens[l.designation] = avant && e.liens[l.designation]?.id.startsWith('lien-neuf') ? { id: `lien-${l.position}-remis`, validations_de_suite: 0, mode_ia: 'manuel', ...avant } : null;   // le souvenir d'avant revient, une fois
        }
        else if (e.regle?.id === 'lien-facture-neuf') e.regle = null;
      }
      e.choix[cle] = { reponse: corps.reponse, compte: corps.compte_id, ordre: e.ordre, origine: 'personne', par: 'personne@exemple.test' };
      if (corps.reponse === 'compte' && corps.ligne_id) {
        const l = lignes[corps.facture_id].find((x) => x.id === corps.ligne_id); const lien = lienDe(l);
        e.liens[l.designation] = lien && lien.compte_id === corps.compte_id ? { ...lien, validations_de_suite: lien.validations_de_suite + 1 } : { id: `lien-neuf-${l.position}`, compte_id: corps.compte_id, mode_ia: 'manuel', validations_de_suite: 1 };
      }
      return ok({ ok: true, resultat: 'ecrit', ordre: e.ordre, reponse: corps.reponse });
    }
    if (u.pathname === '/action/regler_mode_compte') {
      if (e.refusEtoile) return ok(e.refusEtoile, 409);
      for (const l of [e.regle, ...Object.values(e.liens), ...(e.carnet ?? [])]) if (l?.id === corps.id) l.mode_ia = corps.mode;
      return ok({ ok: true, lien_id: corps.id });
    }
    if (u.pathname === '/action/supprimer_lien_compte') {
      if (e.refus) return ok(e.refus, 404);
      e.carnet = e.carnet.filter((l) => l.id !== corps.id);
      return ok({ ok: true, lien_id: corps.id });
    }
    return null;
  };
}
