// Prévisionnel PR 2 : reconnaître les lignes d'un fichier redéposé. Code PUR (objets simples, aucun réseau, aucune base).
//
//   rapprocher(classeur, connu) → { rubriques, inchanges, nouveaux, disparus, douteux, questions, casesChangees, ancienFichier }
//   repondre(question, reponse) → réponse ENREGISTRABLE (à ranger dans connu.reponses ; rejouée, elle redonne la ligne reconnue sans question)
//   appliquerReponses(connu, reponses) → connu mis à jour (le nouveau nom devient la clé ; id, corrections et correspondances suivent la ligne)
//
// `classeur` = le résultat de lireClasseur (rubriques, lignes). `connu` = ce que l'application sait déjà, en objets simples :
//   { rubriques: [{ id, titre }], lignes: [{ id, rubriqueId, libelle, compte, calculee?, valeurs: { 1..12 → centimes | null } }], moisValides: [1, 2…], reponses: [réponses enregistrées] }
// Montants en CENTIMES entiers, comparés à l'égalité stricte. On ne se fie JAMAIS au numéro de ligne du fichier pour reconnaître une ligne : la clé est
// rubrique + libellé normalisé + compte. Rien n'est écrit ici : on dit seulement ce qu'on a reconnu et ce qu'on demande.

/** Sans accents, minuscules, espaces simples, sans espaces au bord. */
export function normaliser(texte) {
  return String(texte ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}
const normCompte = (c) => String(c ?? '').replace(/\s+/g, '');
const sousCle = (libelle, compte) => `${normaliser(libelle)}|${normCompte(compte)}`;
/** Clé complète d'une ligne : clé de rubrique (son titre normalisé) + libellé normalisé + compte (vide s'il n'y en a pas). */
export function cleLigne(titreRubrique, libelle, compte) { return `${normaliser(titreRubrique)}|${sousCle(libelle, compte)}`; }

function distance(a, b) {
  const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
  let prec = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prec[j] + 1, cur[j - 1] + 1, prec[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prec = cur;
  }
  return prec[n];
}
/** « Nom très proche » : l'un contient l'autre, ou au moins 80 % de ressemblance, et les mêmes nombres (« Produit 1 » et « Produit 2 » ne sont pas proches). */
function nomProche(a, b) {
  const x = normaliser(a), y = normaliser(b);
  if (!x || !y) return false;
  if ((x.match(/\d+/g) ?? []).join(',') !== (y.match(/\d+/g) ?? []).join(',')) return false;
  if (Math.min(x.length, y.length) >= 4 && (x.includes(y) || y.includes(x))) return true; // l'un contient l'autre (« Produit B » / « Produit B bis »)
  return 1 - distance(x, y) / Math.max(x.length, y.length) >= 0.8;
}

/** Réponses enregistrées → connu mis à jour (sans modifier l'original). */
export function appliquerReponses(connu, reponses = connu.reponses ?? []) {
  const rubriques = connu.rubriques.map((r) => ({ ...r }));
  const lignes = connu.lignes.map((l) => ({ ...l }));
  for (const r of reponses) {
    if (r.type === 'rubrique') { const k = rubriques.find((x) => x.id === r.rubriqueId); if (k) k.titre = r.titre; }
    else if (r.type === 'ligne') { const l = lignes.find((x) => x.id === r.ligneId); if (l) { l.libelle = r.libelle; l.compte = r.compte ?? null; } }
  }
  return { ...connu, rubriques, lignes, reponses: connu.reponses ?? [] };
}

/** Une question → la réponse enregistrable. `reponse` : 'oui' | 'non' (renommée / même ligne ?) ; pour un doublon, { ordre: [ligneId | null, …] } (une entrée par occurrence du fichier, dans l'ordre où elles apparaissent). */
export function repondre(question, reponse) {
  if (question.type === 'rubrique-renommee') {
    return reponse === 'oui' ? { type: 'rubrique', rubriqueId: question.rubriqueId, titre: question.titreFichier } : { type: 'rubrique-distincte', rubriqueId: question.rubriqueId, titre: question.titreFichier };
  }
  if (question.type === 'meme-ligne') {
    const base = { rubriqueId: question.rubriqueId, ligneId: question.ligneId, libelle: question.libelleFichier, compte: question.compteFichier ?? null };
    return reponse === 'oui' ? { type: 'ligne', ...base } : { type: 'ligne-distincte', ...base, sousCle: sousCle(question.libelleFichier, question.compteFichier) };
  }
  if (question.type === 'doublon') {
    const ordre = reponse?.ordre;
    if (!Array.isArray(ordre) || ordre.length !== question.lignesFichier.length) throw new Error('Il faut une réponse par ligne du fichier.');
    return { type: 'doublon', rubriqueId: question.rubriqueId, sousCle: question.sousCle, ordre };
  }
  throw new Error('Question inconnue.');
}

const egal = (a, b) => (a ?? null) === (b ?? null);
/** Montants passés : les mois validés où l'application a une valeur ; identiques dans le fichier = « mêmes montants passés ». */
function memesPasses(connue, fichier, moisValides) {
  let un = false;
  for (const m of moisValides) {
    const v = connue.valeurs?.[m] ?? null;
    if (v === null) continue;
    un = true;
    if (!egal(v, fichier.valeurs?.[m])) return false;
  }
  return un;
}
const aDesPasses = (l, moisValides) => moisValides.some((m) => (l.valeurs?.[m] ?? null) !== null);

/** Tout le rapprochement. Ne modifie rien. */
export function rapprocher(classeur, connuBrut) {
  const connu = appliquerReponses(connuBrut);
  const reponses = connuBrut.reponses ?? [];
  const moisValides = [...new Set(connu.moisValides ?? [])].sort((a, b) => a - b);
  const sortie = {
    rubriques: { reconnues: [], renommees: [], nouvelles: [], disparues: [] },
    inchanges: [], nouveaux: [], disparus: [], douteux: [], questions: [], casesChangees: [],
    ancienFichier: { signal: false, mois: [] },
  };
  const lignesFichier = new Map(classeur.lignes.map((l) => [l.ligne, l]));
  const paires = []; // { fichier, connue } reconnues, à comparer

  // ---- 1. Les rubriques : par leur titre, puis (celles qui restent) par leur contenu.
  const rubConnues = connu.rubriques;
  const prisesConnues = new Set();
  const resolution = new Map(); // ligne de la rubrique du fichier → { id, provisoire }
  const restantes = [];
  for (const rf of classeur.rubriques) {
    const k = rubConnues.find((x) => !prisesConnues.has(x.id) && normaliser(x.titre) === normaliser(rf.titre));
    if (k) { prisesConnues.add(k.id); resolution.set(rf.ligne, { id: k.id, provisoire: false }); sortie.rubriques.reconnues.push({ ligne: rf.ligne, id: k.id }); }
    else restantes.push(rf);
  }
  const corps = (rf) => rf.lignes.map((n) => lignesFichier.get(n)).filter((l) => l && !l.calculee);
  const candidatesRub = [];
  for (const rf of restantes) {
    const lf = corps(rf);
    for (const k of rubConnues) {
      if (prisesConnues.has(k.id)) continue;
      if (reponses.some((r) => r.type === 'rubrique-distincte' && r.rubriqueId === k.id && normaliser(r.titre) === normaliser(rf.titre))) continue;
      const cles = new Set(connu.lignes.filter((l) => l.rubriqueId === k.id && !l.calculee).map((l) => sousCle(l.libelle, l.compte)));
      const commun = lf.filter((l) => cles.has(sousCle(l.libelle, l.compte))).length;
      if (commun > 0 && commun * 2 > lf.length) candidatesRub.push({ rf, k, commun });
    }
  }
  candidatesRub.sort((a, b) => b.commun - a.commun);
  const rfPris = new Set();
  for (const c of candidatesRub) {
    if (rfPris.has(c.rf.ligne) || prisesConnues.has(c.k.id)) continue;
    rfPris.add(c.rf.ligne); prisesConnues.add(c.k.id);
    resolution.set(c.rf.ligne, { id: c.k.id, provisoire: true });
    sortie.rubriques.renommees.push({ ligne: c.rf.ligne, id: c.k.id, ancienTitre: c.k.titre, nouveauTitre: c.rf.titre });
    sortie.questions.push({
      id: `rub:${normaliser(c.rf.titre)}`, type: 'rubrique-renommee', rubriqueId: c.k.id, ligneFichier: c.rf.ligne, titreFichier: c.rf.titre, titreConnu: c.k.titre,
      texte: `La rubrique « ${c.k.titre} » s'appelle-t-elle maintenant « ${c.rf.titre} » ?`,
    });
  }
  for (const rf of restantes) if (!rfPris.has(rf.ligne)) sortie.rubriques.nouvelles.push({ ligne: rf.ligne, titre: rf.titre });
  for (const k of rubConnues) if (!prisesConnues.has(k.id)) sortie.rubriques.disparues.push({ id: k.id, titre: k.titre });

  // ---- 2. Les lignes, rubrique par rubrique.
  const nouveauDe = (l, rf) => ({ ligne: l.ligne, rubriqueLigne: rf.ligne, libelle: l.libelle, compte: l.compte ?? null });
  const connuesParRub = (id) => connu.lignes.filter((l) => l.rubriqueId === id && !l.calculee);
  for (const rf of classeur.rubriques) {
    const res = resolution.get(rf.ligne);
    const lf = corps(rf);
    if (!res) { for (const l of lf) sortie.nouveaux.push(nouveauDe(l, rf)); continue; }
    const kl = connuesParRub(res.id);
    const groupe = (liste, f) => { const g = new Map(); for (const l of liste) { const k = f(l); if (!g.has(k)) g.set(k, []); g.get(k).push(l); } return g; };
    const gf = groupe(lf, (l) => sousCle(l.libelle, l.compte));
    const gk = groupe(kl, (l) => sousCle(l.libelle, l.compte));
    const restF = [], restK = [];
    const poser = (f, k) => { sortie.inchanges.push({ ligne: f.ligne, id: k.id }); paires.push({ fichier: f, connue: k }); };
    for (const [cle, F] of gf) {
      const K = gk.get(cle) ?? [];
      if (F.length === 1 && K.length === 1) { poser(F[0], K[0]); continue; }
      if (!K.length && F.length === 1) { restF.push(F[0]); continue; }
      if (F.length === 1 && K.length >= 1) {
        // un seul nom dans le fichier, plusieurs lignes connues au même nom : les montants passés tranchent, sinon on demande
        const bons = K.filter((k) => memesPasses(k, F[0], moisValides));
        if (bons.length === 1) { poser(F[0], bons[0]); continue; }
      }
      // plusieurs lignes au même nom (ou un nom en double côté connu)
      const rep = reponses.find((r) => r.type === 'doublon' && r.rubriqueId === res.id && r.sousCle === cle && r.ordre.length === F.length);
      if (rep) {
        F.forEach((f, i) => { const k = K.find((x) => x.id === rep.ordre[i]); if (k) poser(f, k); else restF.push(f); });
        continue;
      }
      let ok = F.length > 0;
      const choix = F.map((f) => K.filter((k) => memesPasses(k, f, moisValides)));
      for (const c of choix) if (c.length !== 1) ok = false;
      if (ok && new Set(choix.map((c) => c[0].id)).size === F.length) { F.forEach((f, i) => poser(f, choix[i][0])); continue; }
      const idQ = `dbl:${res.id}:${cle}`;
      sortie.questions.push({
        id: idQ, type: 'doublon', rubriqueId: res.id, sousCle: cle, libelle: F[0].libelle,
        lignesFichier: F.map((f, i) => ({ ligne: f.ligne, ordre: i + 1 })), candidats: K.map((k) => k.id),
        texte: `La ligne « ${F[0].libelle} » apparaît ${F.length} fois dans la rubrique « ${rf.titre} » : laquelle est laquelle ?`,
      });
      for (const f of F) sortie.douteux.push({ ligne: f.ligne, question: idQ, candidats: K.map((k) => k.id) });
    }
    for (const [cle, K] of gk) if (!gf.has(cle)) restK.push(...K);

    // ceux qui restent : une QUESTION si deux lignes se ressemblent (montants passés, compte, nom proche) ou s'il ne reste qu'une paire
    const exclu = (f, k) => reponses.some((r) => r.type === 'ligne-distincte' && r.rubriqueId === res.id && r.ligneId === k.id && r.sousCle === sousCle(f.libelle, f.compte));
    const candidats = [];
    const seule = restF.length === 1 && restK.length === 1;
    for (const f of restF) for (const k of restK) {
      if (exclu(f, k)) continue;
      const indices = [];
      if (memesPasses(k, f, moisValides)) indices.push('montants');
      if (normCompte(f.compte) && normCompte(f.compte) === normCompte(k.compte)) indices.push('compte');
      if (nomProche(f.libelle, k.libelle)) indices.push('nom');
      if (!indices.length && seule) indices.push('seule-paire');
      if (indices.length) candidats.push({ f, k, indices, score: (indices.includes('montants') ? 4 : 0) + (indices.includes('compte') ? 2 : 0) + (indices.includes('nom') ? 1 : 0) });
    }
    candidats.sort((a, b) => b.score - a.score);
    const fPris = new Set(), kPris = new Set();
    for (const c of candidats) {
      if (fPris.has(c.f.ligne) || kPris.has(c.k.id)) continue;
      fPris.add(c.f.ligne); kPris.add(c.k.id);
      const idQ = `lig:${res.id}:${sousCle(c.f.libelle, c.f.compte)}`;
      sortie.questions.push({
        id: idQ, type: 'meme-ligne', rubriqueId: res.id, ligneFichier: c.f.ligne, libelleFichier: c.f.libelle, compteFichier: c.f.compte ?? null,
        ligneId: c.k.id, libelleConnu: c.k.libelle, compteConnu: c.k.compte ?? null, indices: c.indices,
        texte: `Dans « ${rf.titre} », la ligne « ${c.f.libelle} » est-elle la même que « ${c.k.libelle} » ?`,
      });
      sortie.douteux.push({ ligne: c.f.ligne, question: idQ, candidats: [c.k.id] });
    }
    for (const f of restF) if (!fPris.has(f.ligne)) sortie.nouveaux.push(nouveauDe(f, rf));
    for (const k of restK) if (!kPris.has(k.id)) sortie.disparus.push({ id: k.id, rubriqueId: k.rubriqueId, libelle: k.libelle, compte: k.compte ?? null });
  }
  for (const k of connu.lignes) {
    if (k.calculee) continue;
    if (sortie.rubriques.disparues.some((r) => r.id === k.rubriqueId)) sortie.disparus.push({ id: k.id, rubriqueId: k.rubriqueId, libelle: k.libelle, compte: k.compte ?? null });
  }

  // ---- 3. Mois validés absents (ancien fichier) et cases retouchées. Les lignes douteuses et les cases calculées ne sont jamais comparées.
  const moisConnus = new Set(moisValides);
  for (const k of connu.lignes) for (const m of Object.keys(k.valeurs ?? {})) if ((k.valeurs[m] ?? null) !== null) moisConnus.add(Number(m));
  const absents = new Set();
  for (const m of moisValides) {
    const remplies = paires.filter((p) => (p.connue.valeurs?.[m] ?? null) !== null);
    if (remplies.length && remplies.every((p) => (p.fichier.valeurs?.[m] ?? null) === null)) absents.add(m);
  }
  sortie.ancienFichier = { signal: absents.size > 0, mois: [...absents] };
  for (const p of paires) {
    if (p.fichier.calculee || p.connue.calculee) continue;
    for (const m of [...moisConnus].sort((a, b) => a - b)) {
      if (absents.has(m)) continue;
      const ancien = p.connue.valeurs?.[m] ?? null, nouveau = p.fichier.valeurs?.[m] ?? null;
      if (!egal(ancien, nouveau)) sortie.casesChangees.push({ ligne: p.fichier.ligne, id: p.connue.id, mois: m, ancien, nouveau });
    }
  }
  return sortie;
}
