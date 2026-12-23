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

/** Refus de configuration (demande, clé, crédit, droit, modèle ou hébergeur absent) : rien ne se lira tant que ce n'est pas réparé. */
export const STATUTS_REFUS = Object.freeze([400, 401, 402, 403, 404]);

export function creerClientIA({ cle, fetchImpl = globalThis.fetch, url = URL_OPENROUTER, delaiMs = 180000 }) {
  if (!cle) throw new Error('Clé OpenRouter absente.');
  const api = {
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
      if (j.error) {   // un refus peut arriver dans une réponse HTTP 200 : l'erreur porte alors son statut
        const e = new Error(`OpenRouter : ${String(j.error.message ?? 'erreur').slice(0, 200)}`);
        if (Number.isInteger(Number(j.error.code))) e.statut = Number(j.error.code);
        throw e;
      }
      const u = j.usage ?? {};
      return {
        texte: j.choices?.[0]?.message?.content ?? '',
        jetons_entree: u.prompt_tokens ?? null,
        jetons_sortie: u.completion_tokens ?? null,
        cout_dollars: typeof u.cost === 'number' ? u.cost : null,
        duree_ms,
        // Réponse COUPÉE par le plafond de sortie : le JSON est incomplet, à ne jamais ranger.
        tronquee: j.choices?.[0]?.finish_reason === 'length' || j.choices?.[0]?.native_finish_reason === 'max_tokens',
        // PR 7b : l'identifiant de l'appel chez OpenRouter et le modèle réellement servi (ligne `couts_ia` : source_ref et modèle).
        id: typeof j.id === 'string' ? j.id.slice(0, 120) : null,
        modele: typeof j.model === 'string' ? j.model.slice(0, 120) : null,
      };
    },
    /**
     * Le contrôle d'avant lecture : un appel minuscule (quelques jetons). Rend { refus: statut ou null, appel: la réponse ou null }.
     * Seuls un refus de configuration et « trop de demandes » (429) comptent ; une panne passagère (délai, 5xx) laisse la lecture continuer.
     */
    async sonder({ modele, delaiMs: delaiAppel }) {
      try {
        const appel = await api.completer({ modele, messages: [{ role: 'user', content: 'Réponds « ok ».' }], delaiMs: delaiAppel, extra: { max_tokens: 16, reasoning: { effort: 'none' }, temperature: undefined } });
        return { refus: null, appel };
      } catch (e) {
        return { refus: STATUTS_REFUS.includes(e?.statut) || e?.statut === 429 ? e.statut : null, appel: null };
      }
    },
  };
  return api;
}

/** Extrait l'objet JSON d'une réponse (tolère des balises ``` autour et, 23/12/2026, une virgule de trop avant « ] » ou « } », hors des textes). Rend null si illisible. */
export function jsonDeReponse(texte) {
  const t = String(texte ?? '').replace(/```(?:json)?/gi, '').trim();
  const a = t.indexOf('{'); const b = t.lastIndexOf('}');
  if (a < 0 || b < a) return null;
  const brut = t.slice(a, b + 1);
  try { return JSON.parse(brut); } catch { /* une virgule de trop : second essai */ }
  try { return JSON.parse(brut.replace(/("(?:[^"\\]|\\.)*")|,(?=\s*[\]}])/g, (_, texteEntier) => texteEntier ?? '')); } catch { return null; }
}
