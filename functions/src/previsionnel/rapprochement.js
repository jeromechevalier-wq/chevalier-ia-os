// Prévisionnel PR 2 : reconnaître les lignes d'un fichier redéposé. Code PUR (objets simples, aucun réseau, aucune base).
//
//   rapprocher(classeur, connu) → { rubriques, inchanges, nouveaux, disparus, douteux, ignorees, questions, casesChangees, ancienFichier, nouvelleAnnee, avertissements }
//   repondre(question, reponse) → réponse ENREGISTRABLE (à ranger dans connu.reponses ; rejouée, elle redonne la ligne reconnue sans question)
//   appliquerReponses(connu, reponses) → connu mis à jour (le nouveau nom devient la clé ; id, corrections et correspondances suivent la ligne)
//
// `classeur` = le résultat de lireClasseur (rubriques, lignes, annee). `connu` = ce que l'application sait déjà, en objets simples :
//   { annee?, rubriques: [{ id, titre }], lignes: [{ id, rubriqueId, libelle, compte, calculee?, valeurs: { 1..12 → centimes | null } }], moisValides: [1, 2…], reponses: [réponses enregistrées] }
// Montants en CENTIMES entiers (un entier écrit en chaîne, venu d'une base, est converti), comparés à l'égalité stricte. On ne se fie JAMAIS au numéro de ligne du fichier
// pour reconnaître une ligne : la clé est rubrique + libellé normalisé + compte. Rien n'est écrit ici : on dit seulement ce qu'on a reconnu et ce qu'on demande.
// Le signal « ancien fichier » ne regarde que les lignes reconnues.
import { ErreurPrevisionnel } from '../excel-commun/erreurs.js';

const PLAFOND_RESTANTES = 200; // au-delà, pas de recherche de ressemblance dans la rubrique
const LONGUEUR_COMPAREE = 80;

const invalide = (message) => new ErreurPrevisionnel('entree_invalide', message);
const exiger = (ok, message) => { if (!ok) throw invalide(message); };
const objet = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

/** Sans accents, minuscules, espaces simples, sans espaces au bord. */
export function normaliser(texte) {
  return String(texte ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}
const normCompte = (c) => String(c ?? '').replace(/\s+/g, '');
const sousCle = (libelle, compte) => `${normaliser(libelle)}|${normCompte(compte)}`;
/** Clé complète d'une ligne : clé de rubrique (son titre normalisé) + libellé normalisé + compte (vide s'il n'y en a pas). */
export function cleLigne(titreRubrique, libelle, compte) { return `${normaliser(titreRubrique)}|${sousCle(libelle, compte)}`; }

/** Un montant : null, entier sûr, ou entier écrit en texte / bigint (converti). Tout le reste est refusé. */
function montant(v, ou) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') { exiger(Number.isSafeInteger(v), `Montant invalide (${ou}) : il faut des centimes entiers.`); return v; }
  if (typeof v === 'bigint' || (typeof v === 'string' && /^-?\d+$/.test(v.trim()))) { const n = Number(v); exiger(Number.isSafeInteger(n), `Montant invalide (${ou}).`); return n; }
  throw invalide(`Montant invalide (${ou}) : il faut des centimes entiers.`);
}
function valeursNormalisees(o, ou) {
  if (o === undefined || o === null) return {};
  exiger(objet(o), `Les valeurs (${ou}) doivent être un objet mois → montant.`);
  const s = {};
  for (const [m, v] of Object.entries(o)) s[m] = montant(v, ou);
  return s;
}

const TYPES_REPONSE = new Set(['rubrique', 'rubrique-distincte', 'rubrique-liee', 'ligne', 'ligne-distincte', 'doublon']);
function verifierReponses(reponses) {
  exiger(Array.isArray(reponses), 'Les réponses déjà données doivent être une liste.');
  for (const r of reponses) {
    exiger(objet(r) && TYPES_REPONSE.has(r.type), 'Une réponse enregistrée est illisible.');
    if (r.type === 'doublon' || r.type === 'rubrique-liee') exiger(Array.isArray(r.ordre), 'Une réponse enregistrée n\'a pas son ordre.');
    if (r.type === 'ligne' || r.type === 'ligne-distincte') exiger(r.ligneId !== undefined && r.ligneId !== null, 'Une réponse enregistrée n\'a pas sa ligne.');
  }
}

/** Le connu vérifié et copié (montants convertis). */
function connuNormalise(c) {
  exiger(objet(c) && Array.isArray(c.rubriques) && Array.isArray(c.lignes), 'Ce que l\'application connaît est illisible (rubriques et lignes attendues).');
  const rubriques = c.rubriques.map((r) => { exiger(objet(r) && r.id !== undefined && r.id !== null, 'Une rubrique connue n\'a pas d\'identifiant.'); return { ...r, titre: String(r.titre ?? '') }; });
  const lignes = c.lignes.map((l) => { exiger(objet(l) && l.id !== undefined && l.id !== null, 'Une ligne connue n\'a pas d\'identifiant.'); return { ...l, libelle: String(l.libelle ?? ''), valeurs: valeursNormalisees(l.valeurs, 'ligne connue') }; });
  const moisValides = [...new Set(c.moisValides ?? [])].sort((a, b) => a - b);
  exiger(moisValides.every((m) => Number.isInteger(m) && m >= 1 && m <= 12), 'Les mois validés doivent être des numéros de 1 à 12.');
  const reponses = c.reponses ?? [];
  verifierReponses(reponses);
  return { ...c, rubriques, lignes, moisValides, reponses };
}
function classeurNormalise(c) {
  exiger(objet(c) && Array.isArray(c.rubriques) && Array.isArray(c.lignes), 'Le fichier lu est illisible (rubriques et lignes attendues).');
  for (const r of c.rubriques) exiger(objet(r) && Array.isArray(r.lignes) && Number.isInteger(r.ligne), 'Une rubrique du fichier lu est illisible.');
  const lignes = c.lignes.map((l) => { exiger(objet(l) && Number.isInteger(l.ligne), 'Une ligne du fichier lu est illisible.'); return { ...l, libelle: String(l.libelle ?? ''), valeurs: valeursNormalisees(l.valeurs, 'fichier') }; });
  return { ...c, lignes };
}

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
/** « Nom très proche » : l'un contient l'autre, ou au moins 80 % de ressemblance, et les mêmes nombres (« Poste 1 » et « Poste 2 » ne sont pas proches). Longueur comparée bornée. */
function nomProche(a, b) {
  const x = normaliser(a).slice(0, LONGUEUR_COMPAREE), y = normaliser(b).slice(0, LONGUEUR_COMPAREE);
  if (!x || !y) return false;
  if ((x.match(/\d+/g) ?? []).join(',') !== (y.match(/\d+/g) ?? []).join(',')) return false;
  if (Math.min(x.length, y.length) >= 4 && (x.includes(y) || y.includes(x))) return true;
  return 1 - distance(x, y) / Math.max(x.length, y.length) >= 0.8;
}

/** Réponses enregistrées → connu mis à jour (sans modifier l'original). */
export function appliquerReponses(connuBrut, reponses) {
  const connu = connuNormalise(connuBrut);
  if (reponses !== undefined) verifierReponses(reponses);
  const liste = reponses ?? connu.reponses;
  const rubriques = connu.rubriques.map((r) => ({ ...r }));
  const lignes = connu.lignes.map((l) => ({ ...l }));
  for (const r of liste) {
    if (r.type === 'rubrique') { const k = rubriques.find((x) => x.id === r.rubriqueId); if (k) k.titre = r.titre; }
    else if (r.type === 'ligne') { const l = lignes.find((x) => x.id === r.ligneId); if (l) { l.libelle = r.libelle; l.compte = r.compte ?? null; } }
  }
  return { ...connu, rubriques, lignes };
}

/** Une question → la réponse enregistrable. `reponse` : 'oui' | 'non' (renommée / même ligne ?) ; pour un doublon ou deux rubriques au même titre, { ordre: [id | null, …] } (une entrée par occurrence du fichier, dans l'ordre où elles apparaissent). */
export function repondre(question, reponse) {
  exiger(objet(question), 'Cette question est illisible.');
  const ouiNon = () => { exiger(reponse === 'oui' || reponse === 'non', 'La réponse doit être « oui » ou « non ».'); return reponse === 'oui'; };
  if (question.type === 'rubrique-renommee') {
    return ouiNon() ? { type: 'rubrique', rubriqueId: question.rubriqueId, titre: question.titreFichier } : { type: 'rubrique-distincte', rubriqueId: question.rubriqueId, titre: question.titreFichier };
  }
  if (question.type === 'meme-ligne') {
    const base = { rubriqueId: question.rubriqueId, ligneId: question.ligneId, libelle: question.libelleFichier, compte: question.compteFichier ?? null };
    return ouiNon() ? { type: 'ligne', ...base } : { type: 'ligne-distincte', ...base, sousCle: sousCle(question.libelleFichier, question.compteFichier) };
  }
  if (question.type === 'doublon' || question.type === 'rubrique-ambigue') {
    const ordre = objet(reponse) ? reponse.ordre : null;
    const attendu = question.type === 'doublon' ? question.lignesFichier.length : question.rubriquesFichier.length;
    exiger(Array.isArray(ordre) && ordre.length === attendu, 'Il faut une réponse par occurrence du fichier.');
    return question.type === 'doublon' ? { type: 'doublon', rubriqueId: question.rubriqueId, sousCle: question.sousCle, ordre } : { type: 'rubrique-liee', titre: question.titreNormalise, ordre };
  }
  throw invalide('Question inconnue.');
}

const egal = (a, b) => (a ?? null) === (b ?? null);
/** Montants passés : les mois validés où l'application a une valeur ; identiques dans le fichier = « mêmes montants passés ». */
function memesPasses(connue, fichier, moisValides) {
  let un = false;
  for (const m of moisValides) {
    const v = connue.valeurs[m] ?? null;
    if (v === null) continue;
    un = true;
    if (!egal(v, fichier.valeurs[m])) return false;
  }
  return un;
}
const groupe = (liste, f) => { const g = new Map(); for (const l of liste) { const k = f(l); if (!g.has(k)) g.set(k, []); g.get(k).push(l); } return g; };

/** Tout le rapprochement. Ne modifie rien. */
export function rapprocher(classeurBrut, connuBrut) {
  const classeur = classeurNormalise(classeurBrut);
  const connu = appliquerReponses(connuBrut);
  const reponses = connuNormalise(connuBrut).reponses;
  const moisValides = connu.moisValides;
  const sortie = {
    rubriques: { reconnues: [], renommees: [], nouvelles: [], disparues: [] },
    inchanges: [], nouveaux: [], disparus: [], douteux: [], ignorees: [], questions: [], casesChangees: [],
    ancienFichier: { signal: false, mois: [] }, nouvelleAnnee: false, avertissements: [],
  };
  const paires = []; // { fichier, connue, provisoire }
  const corps = (rf) => classeur.lignes.filter((l) => l.rubriqueLigne === rf.ligne && !l.calculee);
  const communes = (rf, k, lf) => {
    const cles = new Set(connu.lignes.filter((l) => l.rubriqueId === k.id && !l.calculee).map((l) => sousCle(l.libelle, l.compte)));
    return lf.filter((l) => cles.has(sousCle(l.libelle, l.compte))).length;
  };

  // ---- 0. Les lignes qui ne sont dans aucune rubrique : rendues à part, jamais ignorées en silence.
  const lignesRub = new Set(classeur.rubriques.map((r) => r.ligne));
  for (const l of classeur.lignes) if (!l.calculee && !lignesRub.has(l.rubriqueLigne)) sortie.ignorees.push({ ligne: l.ligne, libelle: l.libelle, compte: l.compte ?? null, raison: 'Cette ligne n\'est dans aucune rubrique.' });

  // ---- 1. Les rubriques : par leur titre (deux rubriques au même titre : par leur contenu, sinon une question), puis celles qui restent par leur contenu.
  const pris = new Set(), enAttente = new Set();
  const resolution = new Map(); // ligne de la rubrique du fichier → { id, provisoire }
  const ambigues = new Map(); // ligne de la rubrique du fichier → id de la question
  const restantes = [];
  const reconnue = (rf, k, provisoire = false) => { pris.add(k.id); resolution.set(rf.ligne, { id: k.id, provisoire }); sortie.rubriques.reconnues.push({ ligne: rf.ligne, id: k.id }); };
  for (const [t, F] of groupe(classeur.rubriques, (r) => normaliser(r.titre))) {
    const K = connu.rubriques.filter((k) => normaliser(k.titre) === t && !pris.has(k.id));
    if (!K.length) { restantes.push(...F); continue; }
    if (F.length === 1 && K.length === 1) { reconnue(F[0], K[0]); continue; }
    const rep = reponses.find((r) => r.type === 'rubrique-liee' && r.titre === t && r.ordre.length === F.length);
    if (rep) {
      F.forEach((rf, i) => { const k = K.find((x) => x.id === rep.ordre[i] && !pris.has(x.id)); if (k) reconnue(rf, k); else restantes.push(rf); });
      continue;
    }
    const cand = [];
    for (const rf of F) { const lf = corps(rf); for (const k of K) { const c = communes(rf, k, lf); if (c > 0 && c * 2 > lf.length) cand.push({ rf, k, c }); } }
    cand.sort((a, b) => b.c - a.c);
    const rfPris = new Set();
    for (const x of cand) { if (rfPris.has(x.rf.ligne) || pris.has(x.k.id)) continue; rfPris.add(x.rf.ligne); reconnue(x.rf, x.k); }
    const resteF = F.filter((rf) => !rfPris.has(rf.ligne)), resteK = K.filter((k) => !pris.has(k.id));
    if (!resteF.length) continue;
    if (!resteK.length) { restantes.push(...resteF); continue; }
    const idQ = `rubdbl:${t}`;
    sortie.questions.push({
      id: idQ, type: 'rubrique-ambigue', titreNormalise: t, titre: F[0].titre, rubriquesFichier: F.map((rf, i) => ({ ligne: rf.ligne, ordre: i + 1 })), candidats: resteK.map((k) => k.id),
      texte: `Il y a plusieurs rubriques « ${F[0].titre} » : laquelle est laquelle ?`,
    });
    for (const rf of resteF) ambigues.set(rf.ligne, idQ);
    for (const k of resteK) enAttente.add(k.id);
  }
  const candidatesRub = [];
  for (const rf of restantes) {
    const lf = corps(rf);
    for (const k of connu.rubriques) {
      if (pris.has(k.id) || enAttente.has(k.id)) continue;
      if (reponses.some((r) => r.type === 'rubrique-distincte' && r.rubriqueId === k.id && normaliser(r.titre) === normaliser(rf.titre))) continue;
      const commun = communes(rf, k, lf);
      if (commun > 0 && commun * 2 > lf.length) candidatesRub.push({ rf, k, commun });
    }
  }
  candidatesRub.sort((a, b) => b.commun - a.commun);
  const rfPris = new Set();
  for (const c of candidatesRub) {
    if (rfPris.has(c.rf.ligne) || pris.has(c.k.id)) continue;
    rfPris.add(c.rf.ligne); pris.add(c.k.id);
    resolution.set(c.rf.ligne, { id: c.k.id, provisoire: true });
    sortie.rubriques.renommees.push({ ligne: c.rf.ligne, id: c.k.id, ancienTitre: c.k.titre, nouveauTitre: c.rf.titre });
    sortie.questions.push({
      id: `rub:${c.k.id}:${normaliser(c.rf.titre)}`, type: 'rubrique-renommee', rubriqueId: c.k.id, ligneFichier: c.rf.ligne, titreFichier: c.rf.titre, titreConnu: c.k.titre,
      texte: `La rubrique « ${c.k.titre} » s'appelle-t-elle maintenant « ${c.rf.titre} » ?`,
    });
  }
  for (const rf of restantes) if (!rfPris.has(rf.ligne)) sortie.rubriques.nouvelles.push({ ligne: rf.ligne, titre: rf.titre });
  for (const k of connu.rubriques) if (!pris.has(k.id) && !enAttente.has(k.id)) sortie.rubriques.disparues.push({ id: k.id, titre: k.titre });

  // ---- 2. Les lignes, rubrique par rubrique.
  const nouveauDe = (l, rf) => ({ ligne: l.ligne, rubriqueLigne: rf.ligne, libelle: l.libelle, compte: l.compte ?? null });
  const disparuDe = (k) => ({ id: k.id, rubriqueId: k.rubriqueId, libelle: k.libelle, compte: k.compte ?? null });
  for (const rf of classeur.rubriques) {
    const res = resolution.get(rf.ligne);
    const lf = corps(rf);
    if (ambigues.has(rf.ligne)) { for (const l of lf) sortie.douteux.push({ ligne: l.ligne, question: ambigues.get(rf.ligne), candidats: [] }); continue; }
    if (!res) { for (const l of lf) sortie.nouveaux.push(nouveauDe(l, rf)); continue; }
    const kl = connu.lignes.filter((l) => l.rubriqueId === res.id && !l.calculee);
    const gf = groupe(lf, (l) => sousCle(l.libelle, l.compte));
    const gk = groupe(kl, (l) => sousCle(l.libelle, l.compte));
    const restF = [], priseK = new Set(), attenteK = new Set();
    const poser = (f, k) => { priseK.add(k.id); sortie.inchanges.push({ ligne: f.ligne, id: k.id, ...(res.provisoire ? { provisoire: true } : {}) }); paires.push({ fichier: f, connue: k, provisoire: res.provisoire }); };
    for (const [cle, F] of gf) {
      const K = gk.get(cle) ?? [];
      if (!K.length) { restF.push(...F); continue; } // deux nouvelles homonymes sans connue : deux nouvelles, sans question
      if (F.length === 1 && K.length === 1) { poser(F[0], K[0]); continue; }
      if (F.length === 1) {
        const bons = K.filter((k) => memesPasses(k, F[0], moisValides));
        if (bons.length === 1) { poser(F[0], bons[0]); continue; }
      }
      const rep = reponses.find((r) => r.type === 'doublon' && r.rubriqueId === res.id && r.sousCle === cle && r.ordre.length === F.length);
      if (rep) {
        F.forEach((f, i) => { const k = K.find((x) => x.id === rep.ordre[i] && !priseK.has(x.id)); if (k) poser(f, k); else restF.push(f); });
        continue;
      }
      const choix = F.map((f) => K.filter((k) => memesPasses(k, f, moisValides)));
      if (choix.every((c) => c.length === 1) && new Set(choix.map((c) => c[0].id)).size === F.length) { F.forEach((f, i) => poser(f, choix[i][0])); continue; }
      const idQ = `dbl:${res.id}:${cle}`;
      sortie.questions.push({
        id: idQ, type: 'doublon', rubriqueId: res.id, sousCle: cle, libelle: F[0].libelle,
        lignesFichier: F.map((f, i) => ({ ligne: f.ligne, ordre: i + 1 })), candidats: K.map((k) => k.id),
        texte: `La ligne « ${F[0].libelle} » apparaît ${F.length} fois dans la rubrique « ${rf.titre} » : laquelle est laquelle ?`,
      });
      for (const k of K) attenteK.add(k.id);
      for (const f of F) sortie.douteux.push({ ligne: f.ligne, question: idQ, candidats: K.map((k) => k.id) });
    }
    // les lignes connues qui n'ont pas trouvé de ligne (y compris homonymes perdues) restent à examiner
    const restK = kl.filter((k) => !priseK.has(k.id) && !attenteK.has(k.id));

    // ceux qui restent : une QUESTION si deux lignes se ressemblent (montants passés, compte, nom proche) ou s'il ne reste qu'une paire
    const exclu = (f, k) => reponses.some((r) => r.type === 'ligne-distincte' && r.rubriqueId === res.id && r.ligneId === k.id && r.sousCle === sousCle(f.libelle, f.compte));
    const candidats = [];
    const trop = restF.length > PLAFOND_RESTANTES || restK.length > PLAFOND_RESTANTES;
    if (trop) sortie.avertissements.push(`Dans la rubrique « ${rf.titre} », il reste trop de lignes à comparer (${restF.length} nouvelles, ${restK.length} disparues) : je ne cherche pas de ressemblance, tout est « nouveau » ou « disparu ».`);
    const seule = restF.length === 1 && restK.length === 1;
    if (!trop) for (const f of restF) for (const k of restK) {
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
    for (const k of restK) if (!kPris.has(k.id)) sortie.disparus.push(disparuDe(k));
  }
  for (const k of connu.lignes) if (!k.calculee && sortie.rubriques.disparues.some((r) => r.id === k.rubriqueId)) sortie.disparus.push(disparuDe(k));

  // ---- 3. Année nouvelle, mois validés absents (ancien fichier) et cases retouchées. Les lignes douteuses, les cases calculées et les formules ne sont jamais comparées.
  if (connu.annee != null && classeur.annee != null && connu.annee !== classeur.annee) { sortie.nouvelleAnnee = true; return sortie; }
  const moisConnus = new Set(moisValides);
  for (const k of connu.lignes) for (const m of Object.keys(k.valeurs)) if (k.valeurs[m] !== null) moisConnus.add(Number(m));
  const absents = new Set();
  for (const m of moisValides) {
    const remplies = paires.filter((p) => p.connue.valeurs[m] != null);
    if (remplies.length && remplies.every((p) => (p.fichier.valeurs[m] ?? null) === null)) absents.add(m);
  }
  sortie.ancienFichier = { signal: absents.size > 0, mois: [...absents] };
  for (const p of paires) {
    if (p.provisoire || p.fichier.calculee || p.connue.calculee) continue; // titre en attente de réponse : rien n'est rendu
    for (const m of [...moisConnus].sort((a, b) => a - b)) {
      if (absents.has(m) || p.fichier.formules?.[m] != null) continue;
      const ancienne = p.connue.valeurs[m] ?? null, nouvelle = p.fichier.valeurs[m] ?? null;
      if (!egal(ancienne, nouvelle)) sortie.casesChangees.push({ ligne: p.fichier.ligne, mois: m, ancienne, nouvelle });
    }
  }
  return sortie;
}
