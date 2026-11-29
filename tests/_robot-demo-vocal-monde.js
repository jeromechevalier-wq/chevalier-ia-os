// Monde factice du robot « démo du devis vocal » (tests R1 à R14) : site, serveur public, webhook n8n, Google et nodemailer inventés.
// Toutes les adresses sont sur des domaines réservés aux essais (.test) et contiennent « piege » : un test vérifie qu'elles n'atteignent
// jamais le journal public en dehors des ordres de masquage.
import { creerJournal } from '../scripts/robots/commun/journal.js';
import { lireSecretsDemo } from '../scripts/robots/demo-vocal/secrets.js';

export const BASE = 'https://site-piege.exemple.test/solutions/devis-vocal/';
export const API = 'https://api-piege.exemple.test';
export const WEBHOOK = 'https://hote-webhook-piege.exemple.test/webhook/chemin-piege';
export const ENTETE = 'X-Entete-Piege';
export const SECRET = 'secret-partage-piege-123';
export const PROJET = 'projet-piege-demo';
export const SMTP = { hote: 'smtp-piege.exemple.test', port: 465, utilisateur: 'charles-piege@exemple.test', mot_de_passe: 'motdepasse-piege', de: 'Charles <charles-piege@exemple.test>' };
export const SECRETS = { SMTP_ROBOT: JSON.stringify(SMTP), RECAP_DESTINATAIRE: 'jerome-piege@exemple.test', OS_DEMO_VOCAL_PROJET: PROJET };
export const ENV = { OS_DEMO_VOCAL_PAGE: BASE, ROBOT_METIER: 'electricien' };
export const DATE = new Date(Date.UTC(2026, 11, 1, 9, 0)); // 1er décembre 2026

export const CATALOGUE = {
  metier: 'Électricien',
  metier_id: 'electricien',
  articles: [],
  articles_composes: [
    { ref: 'ELE-C01', nom: 'Prise piège encastrée', unite: 'u', composition: [] },
    { ref: 'ELE-C02', nom: 'Goulotte piège', unite: 'ml', composition: [] },
  ],
};

export const pageHtml = ({ api = API, demoChat = true, turnstile = true } = {}) => `<!doctype html><html><head><meta charset="utf-8">
<meta name="demo-api" content="${api}"></head><body>${demoChat ? '<section id="demo-chat"></section>' : ''}${turnstile ? '<div id="turnstile"></div>' : ''}</body></html>`;

const LIGNE1 = { ref: 'ELE-C01', label: 'Prise piège encastrée', quantity: 1, unit: 'u', unit_price_ht: 372.8, total_ht: 372.8 };
const LIGNE2 = { ref: 'ELE-C02', label: 'Goulotte piège', quantity: 8, unit: 'ml', unit_price_ht: 35.4125, total_ht: 283.3 };
export const REPONSE1 = { reply: 'La ligne est ajoutée (réponse-piège). Le total du devis est de 372,80 € HT. Que souhaitez-vous ajouter ?', quote: { lines: [LIGNE1], total_ht: 372.8 }, draft: null };
export const REPONSE2 = { reply: 'La ligne est ajoutée. Le total du devis est maintenant de 656,10 € HT.', quote: { lines: [LIGNE1, LIGNE2], total_ht: 656.1 }, draft: { subject: 'Votre devis', body: 'Bonjour, voici le devis.', attachments: [] } };

const reponse = (status, corps) => ({ status, text: async () => (typeof corps === 'string' ? corps : JSON.stringify(corps)) });

/**
 * Faux fetch : note chaque appel { url, method, headers, body } et répond selon l'adresse.
 * `n8n` : liste de réponses successives du webhook ; chaque élément est { status, corps } ou une Error (levée) ou une fonction.
 */
export function fauxFetch({ page = { status: 200, corps: pageHtml() }, sante = { status: 200, corps: { n8nConnected: true, turnstileSitekey: 'cle-publique-piege', metiers: 19 } },
  catalogue = { status: 200, corps: CATALOGUE }, n8n = [{ status: 200, corps: REPONSE1 }, { status: 200, corps: REPONSE2 }] } = {}) {
  const appels = [];
  const file = [...n8n];
  const fetch = async (adresse, opts = {}) => {
    const url = String(adresse);
    appels.push({ url, method: opts.method || 'GET', headers: opts.headers || {}, body: opts.body, redirect: opts.redirect });
    const servir = (x) => { if (x instanceof Error) throw x; if (typeof x === 'function') return x(); return reponse(x.status, x.corps); };
    if (url === WEBHOOK) {
      if (!file.length) throw new Error('faux n8n : appel en trop');
      return servir(file.shift());
    }
    if (url === `${API}/api/health`) return servir(sante);
    if (url.startsWith('https://site-piege.exemple.test/solutions/devis-vocal/catalogues/')) return servir(catalogue);
    if (url.startsWith(BASE)) return servir(page);
    throw new Error(`faux fetch : adresse inattendue ${url}`);
  };
  return { fetch, appels };
}

/** Faux client Google : rend le secret partagé et le JSON { adresse, entete } du webhook. */
export function fauxGoogle({ webhook = JSON.stringify({ adresse: WEBHOOK, entete: ENTETE }), secret = SECRET, panne = null } = {}) {
  const lus = [];
  return {
    lus,
    client: async () => ({
      async accessSecretVersion({ name }) {
        lus.push(name);
        if (panne) throw panne;
        const v = name.includes('/secrets/n8n-secret-partage/') ? secret : webhook;
        return [{ payload: { data: Buffer.from(v, 'utf8') } }];
      },
    }),
  };
}

/** Faux nodemailer : note les transports et les envois. */
export function fauxNodemailer({ panne = null, acceptes = true } = {}) {
  const transports = [], envois = [];
  let fermetures = 0;
  return {
    transports, envois, get fermetures() { return fermetures; },
    createTransport(opts) {
      transports.push(opts);
      return {
        async sendMail(m) { if (panne) throw panne; envois.push(m); return { accepted: acceptes ? [m.to] : [] }; },
        close() { fermetures += 1; },
      };
    },
  };
}

/** Journal qui garde les lignes. */
export function journalMemoire() {
  const lignes = [];
  return { lignes, journal: creerJournal({ ecrire: (l) => lignes.push(l) }) };
}

/** Paramètres d'un passage complet dans le monde factice. */
export function passage({ monde = fauxFetch(), google = fauxGoogle(), nodemailer = fauxNodemailer(), env = ENV, secrets = SECRETS, argv = [] } = {}) {
  const { lignes, journal } = journalMemoire();
  let t = 0;
  return {
    lignes, monde, google, nodemailer,
    parametres: {
      argv, env, secrets, journal, fetch: monde.fetch,
      lireSecrets: (o) => lireSecretsDemo({ ...o, client: google.client }),
      chargerNodemailer: async () => nodemailer,
      maintenant: () => DATE,
      horloge: () => (t += 250),
      uuid: () => '00000000-0000-4000-8000-000000000001',
    },
  };
}
