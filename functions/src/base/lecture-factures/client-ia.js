// Client OpenRouter générique (PR 7a) : sert au banc d'essai (7a) et à la lecture des factures de Courrier (PR 7b, base/lecture-courrier.js).
// PR 7b : `provider.data_collection = 'deny'` est ajouté à CHAQUE appel (OpenRouter n'envoie la facture qu'à des hébergeurs qui disent ne pas garder les données ; format de l'option NON VÉRIFIÉ avec le vrai service).
// ATTENTION (à dire à Jérôme) : de vraies factures partent chez des fournisseurs d'IA tiers lors du premier essai réel.
// `fetch` est injecté : les tests n'appellent jamais le vrai service. Le coût vient du champ d'usage de la RÉPONSE d'OpenRouter (en dollars), jamais d'un tarif recopié.
export const URL_OPENROUTER = 'https://openrouter.ai/api/v1/chat/completions';

export const CONSIGNE_EXTRACTION = [
  'Tu lis une facture d\'achat d\'un artisan du bâtiment et tu réponds par UN SEUL objet JSON, sans texte autour, avec exactement ces clés :',
  '{"fournisseur":texte,"numero":texte,"date":"AAAA-MM-JJ","echeance":"AAAA-MM-JJ" ou null,"iban":texte ou null,"total_ht":nombre,"total_tva":nombre,"total_ttc":nombre,',
  '"lignes":[{"designation":texte,"reference":texte ou null,"quantite":nombre,"unite":texte ou null,"prix_unitaire_ht":nombre,"total_ht":nombre}]}',
  'Montants en euros, nombres décimaux avec un point. Si une valeur est absente de la facture, mets null : n\'invente jamais rien.',
].join('\n');

/**
 * Contenu du message qui joint le PDF : pièce `file` avec `file_data` en data-URL, lue par le plugin `file-parser` d'OpenRouter. Format conforme à la documentation d'OpenRouter (lue le 07/12/2026 :
 * valable pour tout modèle, moteurs « native », « cloudflare-ai », « mistral-ocr ») ; JAMAIS ESSAYÉ AVEC LE VRAI SERVICE (isolé ici pour être corrigé à un seul endroit).
 */
export function contenuAvecPdf({ consigne, nomFichier, octets }) {
  return [
    { type: 'text', text: consigne },
    { type: 'file', file: { filename: nomFichier, file_data: `data:application/pdf;base64,${Buffer.from(octets).toString('base64')}` } },
  ];
}

export function creerClientIA({ cle, fetchImpl = globalThis.fetch, url = URL_OPENROUTER, delaiMs = 180000 }) {
  if (!cle) throw new Error('Clé OpenRouter absente.');
  return {
    /** Un appel. Rend { texte, jetons_entree, jetons_sortie, cout_dollars (null si absent), duree_ms }. Lève une Error sans jamais citer la clé. */
    async completer({ modele, messages, moteurPdf = null, extra = {}, delaiMs: delaiAppel = delaiMs }) {
      const corps = { model: modele, messages, usage: { include: true }, temperature: 0, provider: { data_collection: 'deny' }, ...extra };
      if (moteurPdf) corps.plugins = [{ id: 'file-parser', pdf: { engine: moteurPdf } }];
      const debut = Date.now();
      const rep = await fetchImpl(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${cle}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(corps),
        signal: AbortSignal.timeout(delaiAppel),
      });
      const duree_ms = Date.now() - debut;
      if (!rep.ok) { const e = new Error(`OpenRouter a répondu ${rep.status}.`); e.statut = rep.status; throw e; }
      const j = await rep.json();
      if (j.error) throw new Error(`OpenRouter : ${String(j.error.message ?? 'erreur').slice(0, 200)}`);
      const u = j.usage ?? {};
      return {
        texte: j.choices?.[0]?.message?.content ?? '',
        jetons_entree: u.prompt_tokens ?? null,
        jetons_sortie: u.completion_tokens ?? null,
        cout_dollars: typeof u.cost === 'number' ? u.cost : null,
        duree_ms,
        // PR 7b : l'identifiant de l'appel chez OpenRouter et le modèle réellement servi (ligne `couts_ia` : source_ref et modèle).
        id: typeof j.id === 'string' ? j.id.slice(0, 120) : null,
        modele: typeof j.model === 'string' ? j.model.slice(0, 120) : null,
      };
    },
  };
}

/** Extrait l'objet JSON d'une réponse (tolère des balises ``` autour). Rend null si illisible. */
export function jsonDeReponse(texte) {
  const t = String(texte ?? '').replace(/```(?:json)?/gi, '').trim();
  const a = t.indexOf('{'); const b = t.lastIndexOf('}');
  if (a < 0 || b < a) return null;
  try { return JSON.parse(t.slice(a, b + 1)); } catch { return null; }
}
