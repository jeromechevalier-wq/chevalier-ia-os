// Suggestions de l'IA par le serveur (brief SIA du 13/12/2026) : la CONSIGNE envoyée à l'IA et la lecture STRICTE de sa réponse. Du pur code, sans base ni réseau.
// Ce qui part chez l'IA : des désignations, des unités, un dernier prix, des numéros LOCAUX (1 à 30), jamais un identifiant, une adresse e-mail, un nom de personne ni un numéro de facture.
// Ce qui revient : des lignes JSON (une par groupe, une par ligne qui n'est pas un article). Tout ce qui sort du format est ÉCARTÉ et compté, jamais écrit.
import { motsSignificatifs, normaliser } from './suggestions-articles-lots.js';

export const MODELE_SUGGESTIONS = 'anthropic/claude-sonnet-5.5';
export const PARAMETRES_APPEL = Object.freeze({ max_tokens: 4000, reasoning: { effort: 'low' }, temperature: undefined });
export const DELAI_APPEL_MS = 45_000;
export const REFERENCES_MAX = 150;
export const EXEMPLES_MAX = 8;
export const REFUS_MAX_PAR_ARTICLE = 5;
export const REFUS_MAX_PAR_LOT = 100;
export const RAISON_MAX = 120;
export const CONFIANCES = Object.freeze(['haute', 'moyenne', 'basse']);
export const NATURES_HORS_ARTICLE = Object.freeze(['frais', 'charge']);

export const CONSIGNE = [
  'Tu aides un artisan du bâtiment à ranger ses achats. Tu reçois des articles tels que ses fournisseurs les écrivent (numéro local, désignation, unité, dernier prix) et tu les regroupes quand',
  'ce sont des FORMES DIFFÉRENTES DU MÊME PRODUIT (même produit, autre conditionnement : sac de 25 kg et sac de 35 kg ; autre longueur ou autre marque seulement si c\'est le même usage).',
  'Pour chaque groupe, donne : nom_reference (nom court et neutre du produit), unite_reference (l\'unité de comparaison : kg, m, m2, u, l…) et, pour chaque article, son coefficient',
  '= combien d\'unités de référence contient UNE unité de l\'article (un sac de 25 kg pour une référence en kg : 25).',
  'Prudence : deux produits qui se ressemblent mais n\'ont pas le même usage, la même matière, la même dimension ou la même qualité NE SONT PAS le même produit ; au moindre doute, ne regroupe pas.',
  'Attention aux dates, aux lieux, aux numéros de chantier ou de commande : ils ne font pas partie du produit. Attention aux dimensions et aux unités : 50 mm n\'est pas 100 mm.',
  'Tu peux reprendre le nom d\'une référence existante de la liste donnée si le produit y correspond. Les groupes déjà validés par l\'artisan sont donnés en exemples : inspire-toi de leur façon de ranger.',
  'Les regroupements que l\'artisan a déjà REFUSÉS sont donnés : ne les propose plus.',
  'Si une ligne n\'est manifestement PAS un article (frais de port, transport, assurance, loyer, cotisation…), signale-la dans une ligne à part. Au moindre doute, c\'est un article : ne la signale pas.',
  '',
  'Réponse : UNIQUEMENT des lignes JSON, une par ligne de texte, sans texte autour ni balises.',
  'Un groupe : {"nom_reference":texte,"unite_reference":texte,"raison":texte de 120 caractères au plus,"confiance":"haute"|"moyenne"|"basse","articles":[{"n":numéro local,"coefficient":nombre}]}',
  'Une ligne qui n\'est pas un article : {"hors_article":{"n":numéro local,"nature":"frais"|"charge","raison":texte de 120 caractères au plus}}',
  'Un groupe a au moins 2 articles. Un article n\'est que dans UN groupe. N\'invente aucun numéro. Si rien n\'est à regrouper, ne réponds rien.',
].join('\n');

/** Les mots d'une référence ou d'un article qui sont aussi dans le lot : sert à choisir les références et exemples utiles (jamais plus de REFERENCES_MAX / EXEMPLES_MAX). */
function pertinents(elements, motsDuLot, nom, max) {
  return elements.map((e, i) => ({ e, i, score: motsSignificatifs(nom(e)).filter((m) => motsDuLot.has(m)).length }))
    .filter((x) => x.score > 0).sort((a, b) => (b.score - a.score) || (a.i - b.i)).slice(0, max).map((x) => x.e);
}

/**
 * Le message de l'IA pour un lot. `lot` : [{ id, designation, unite, prix_unitaire_ht }] (au plus 30, numérotés 1 à N dans cet ordre) ;
 * `contexte` : { references: [{id, nom, unite_reference}], exemples: [{nom, unite_reference, membres: [{designation, unite, coefficient}]}], refus: [{article_fournisseur_id, reference_nom}] }.
 * Rend { messages, numeros } ; `numeros` : numéro local → id (reste côté serveur, ne part JAMAIS chez l'IA).
 */
export function construireMessage(lot, contexte = {}) {
  const numeros = new Map();
  const lignes = lot.map((a, i) => {
    const n = i + 1;
    numeros.set(n, a.id);
    const prix = a.prix_unitaire_ht === null || a.prix_unitaire_ht === undefined ? 'prix inconnu' : `dernier prix ${Number(a.prix_unitaire_ht).toFixed(2)} euros`;
    return `${n} | ${String(a.designation ?? '').replace(/\s+/g, ' ').trim().slice(0, 200)} | unité : ${String(a.unite ?? '?').slice(0, 20)} | ${prix}`;
  });
  const motsDuLot = new Set(lot.flatMap((a) => motsSignificatifs(a.designation)));
  const references = pertinents(contexte.references ?? [], motsDuLot, (r) => r.nom, REFERENCES_MAX);
  const exemples = pertinents((contexte.exemples ?? []).filter((x) => Array.isArray(x.membres) && x.membres.length >= 2), motsDuLot, (x) => x.nom, EXEMPLES_MAX);
  const idVersNumero = new Map([...numeros].map(([n, id]) => [id, n]));
  const refus = [];
  const parArticle = new Map();
  for (const r of contexte.refus ?? []) {
    const n = idVersNumero.get(r.article_fournisseur_id);
    if (!n || refus.length >= REFUS_MAX_PAR_LOT) continue;
    const k = parArticle.get(n) ?? 0;
    if (k >= REFUS_MAX_PAR_ARTICLE) continue;
    parArticle.set(n, k + 1);
    refus.push(`${n} refusé dans « ${String(r.reference_nom ?? '').slice(0, 120)} »`);
  }
  const morceaux = [`ARTICLES À REGARDER :\n${lignes.join('\n')}`];
  if (references.length) morceaux.push(`RÉFÉRENCES EXISTANTES (nom | unité) :\n${references.map((r) => `${String(r.nom).slice(0, 120)} | ${String(r.unite_reference ?? '?').slice(0, 20)}`).join('\n')}`);
  if (exemples.length) {
    morceaux.push(`EXEMPLES DE GROUPES VALIDÉS PAR L'ARTISAN :\n${exemples.map((x) => `${String(x.nom).slice(0, 120)} (${String(x.unite_reference ?? '?').slice(0, 20)}) : ${x.membres.slice(0, 6)
      .map((m) => `${String(m.designation ?? '').slice(0, 80)} [${String(m.unite ?? '?').slice(0, 12)}, x${Number(m.coefficient) || 1}]`).join(' ; ')}`).join('\n')}`);
  }
  if (refus.length) morceaux.push(`REGROUPEMENTS DÉJÀ REFUSÉS (ne les propose plus) :\n${refus.join('\n')}`);
  return { messages: [{ role: 'system', content: CONSIGNE }, { role: 'user', content: morceaux.join('\n\n') }], numeros };
}

const texteSimple = (v, min, max) => typeof v === 'string' && v.trim().length >= min && v.trim().length <= max && !/[\u0000-\u001f\u007f]/.test(v);

/**
 * Lit la réponse de l'IA, STRICTEMENT. `numeros` : la table du message (numéro → id). `refusParArticle` : Map id → Set des noms de référence refusés (normalisés).
 * Rend { groupes: [{ nom, unite, raison, confiance, membres: [{ article_fournisseur_id, coefficient }] }], hors_articles: [{ article_fournisseur_id, nature, raison }], ecartes }.
 * Écarté (et compté) : une ligne qui n'est pas du JSON, un champ hors format, une raison vide, une confiance inconnue, un numéro inventé ou en double, un coefficient absurde,
 * un groupe de moins de 2 articles valides, un groupe qui contient une paire déjà refusée. « même renommé » n'est PAS testable (C10) : seul le nom normalisé est comparé.
 */
export function lireReponse(texte, numeros, refusParArticle = new Map()) {
  const groupes = [];
  const hors = [];
  let ecartes = 0;
  const pris = new Set();
  const lignes = String(texte ?? '').replace(/```(?:json)?/gi, '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (const ligne of lignes) {
    let o = null;
    try { o = JSON.parse(ligne); } catch { ecartes += 1; continue; }
    if (!o || typeof o !== 'object' || Array.isArray(o)) { ecartes += 1; continue; }
    if (o.hors_article !== undefined) {
      const h = o.hors_article;
      const id = h && Number.isInteger(h.n) ? numeros.get(h.n) : undefined;
      if (!id || pris.has(id) || !NATURES_HORS_ARTICLE.includes(h.nature) || !texteSimple(h.raison, 1, 400)) { ecartes += 1; continue; }
      pris.add(id);
      hors.push({ article_fournisseur_id: id, nature: h.nature, raison: h.raison.trim().slice(0, RAISON_MAX) });
      continue;
    }
    if (!texteSimple(o.nom_reference, 2, 120) || !texteSimple(o.unite_reference, 1, 20) || !texteSimple(o.raison, 1, 400)
      || !CONFIANCES.includes(o.confiance) || !Array.isArray(o.articles)) { ecartes += o.articles?.length || 1; continue; }
    const membres = [];
    for (const a of o.articles) {
      const id = a && Number.isInteger(a.n) ? numeros.get(a.n) : undefined;
      const c = a?.coefficient;
      if (!id || pris.has(id) || membres.some((m) => m.article_fournisseur_id === id) || typeof c !== 'number' || !Number.isFinite(c) || c <= 0 || c > 1_000_000) { ecartes += 1; continue; }
      membres.push({ article_fournisseur_id: id, coefficient: c });
    }
    const nom = o.nom_reference.trim();
    const refuse = membres.some((m) => refusParArticle.get(m.article_fournisseur_id)?.has(normaliser(nom)));
    if (membres.length < 2 || refuse) { ecartes += membres.length || 1; continue; }
    for (const m of membres) pris.add(m.article_fournisseur_id);
    groupes.push({ nom, unite: o.unite_reference.trim(), raison: o.raison.trim().slice(0, RAISON_MAX), confiance: o.confiance, membres });
  }
  return { groupes, hors_articles: hors, ecartes };
}
