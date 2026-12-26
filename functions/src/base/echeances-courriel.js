// Module « Échéances » (E4) : l'e-mail de rappel, une fois par semaine. Interrupteur ÉTEINT à l'installation (table `echeances_reglages`, réglée à l'écran seulement).
// Toutes les heures (fonction planifiée) ; ne fait quelque chose que le lundi à 7 h de Paris, module allumé, interrupteur allumé, au moins une adresse, secret d'envoi présent et au moins une échéance à traiter.
// La base borne ce que la routine voit (migration 211) : des nombres, et les lignes qui ne sont PAS de salariés ; aucun nom de salarié ni document du personnel ne peut entrer dans l'e-mail.
// Un seul e-mail par semaine et par espace : la ligne de `echeances_envois` est écrite AVANT l'envoi mais n'est VALIDÉE qu'APRÈS, dans la même transaction. Un second passage simultané attend ou échoue sur
// l'unicité ; si rien n'a pu partir, la transaction est annulée : la trace ne dit jamais « parti » pour un e-mail qui n'est pas parti. Dans le doute (coupure pendant l'envoi), la ligne est gardée.
// L'envoi passe par le seul fichier du serveur qui parle à un serveur d'envoi (tresorerie-courriel-envoi.js, injecté). Journal : des codes et des nombres, jamais une adresse ni un contenu.
import { creerAccesBase, UTILISATEUR_ROUTINE } from './porte-base.js';
import { momentParis } from './tresorerie-courriel.js';
import { lireReglageEnvoi, CODES_ENVOI, PREFIXE_ID_ECHEANCES } from './tresorerie-courriel-envoi.js';
import { nomPourNommer } from '../securite/nom-espace.js';

export const MESSAGE_ALERTE_ECHEANCES = 'echeances courriel de la semaine : echec';
export const JOUR_ENVOI = 1;   // lundi
export const HEURE_ENVOI = 7;
export const ESSAIS_ENVOI = 3;
/** La transaction reste ouverte pendant l'envoi : délai d'inactivité élargi, sous les 300 s de la fonction. */
export const DELAI_ENVOI_MS = 280_000;
const ROUTINE = Object.freeze({ voie: 'routine', utilisateur: UTILISATEUR_ROUTINE });
const PAS_INSTALLE = new Set(['42883', '42P01', '3F000']);
/** Rien n'a pu partir : la transaction (et avec elle la ligne de la semaine) doit être annulée. */
class RienParti extends Error {
  constructor(code) { super(code); this.code = code; }
}

/** La même boîte que l'e-mail du lundi de la Trésorerie (décision du 26/12/2026) : son secret d'envoi. Absent = « pas branché » : rien ne part. */
export const nomSecretEnvoiEcheances = (espace) => `${nomPourNommer(String(espace), { majuscules: true }) ?? 'ESPACE_INVALIDE'}_TRESORERIE_SMTP`;

/** Vrai si le secret d'envoi existe et se lit (l'écran grise l'interrupteur sinon). */
export async function courrielEcheancesBranche({ lireSecret, espace }) {
  try { return lireReglageEnvoi(await lireSecret(nomSecretEnvoiEcheances(espace))) !== null; } catch { return false; }
}

export function ligneDeJournalEcheancesCourriel(entree) {
  const ligne = { severity: entree?.severity === 'ERROR' ? 'ERROR' : (entree?.severity === 'WARNING' ? 'WARNING' : 'INFO') };
  if (typeof entree?.message === 'string') ligne.message = entree.message.slice(0, 120);
  for (const c of ['evenement', 'motif', 'code', 'destinataires', 'a_traiter', 'acceptes', 'rejetes']) {
    const v = entree?.[c];
    if (v !== undefined && v !== null) ligne[c] = typeof v === 'string' ? v.slice(0, 40) : v;
  }
  return JSON.stringify(ligne);
}

const echapper = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const dateFr = (d) => String(d ?? '').replace(/^(\d{4})-(\d{2})-(\d{2}).*$/, '$3/$2/$1');
const delai = (jours) => (jours < 0 ? 'expirée' : jours === 0 ? "expire aujourd'hui" : `dans ${jours} jour${jours > 1 ? 's' : ''}`);
const pluriel = (n) => (n > 1 ? 's' : '');

/** L'objet et le corps. `comptes` : { a_traiter, dont_salarie } ; `lignes` : celles de `echeances_lignes_courriel()` (jamais un salarié, 20 au plus). */
export function construireCourrielEcheances({ comptes, lignes, lien }) {
  const n = comptes.a_traiter;
  const s = comptes.dont_salarie;
  const objet = `Échéances : ${n} à traiter`;
  const resume = `${n} échéance${pluriel(n)} à traiter${s > 0 ? `, dont ${s} de salariés` : ''}.`;
  const detail = lignes.map((l) => [l.document, l.concerne, dateFr(l.date_fin), delai(l.jours)].filter((x) => x !== null && x !== undefined && x !== '').join(' · '));
  const autres = n - s - lignes.length;
  if (autres > 0) detail.push(`et ${autres} autre${pluriel(autres)}`);
  const invite = 'Ouvre la liste « À traiter » :';
  const texte = [resume, ...(detail.length ? ['', ...detail.map((d) => `- ${d}`)] : []), '', invite, lien].join('\n');
  const html = `<p>${echapper(resume)}</p>${detail.length ? `<ul>${detail.map((d) => `<li>${echapper(d)}</li>`).join('')}</ul>` : ''}<p>${echapper(invite)} <a href="${echapper(lien)}">${echapper(lien)}</a></p>`;
  return { objet, texte, html };
}

/** Injecté : lireConfiguration, ouvrirConnexion, lireModulesActifs, lireSecret(nom), envoyer(args), adresseApp(), maintenant, dormir, journal. Rend `{ passage() }`. */
export function creerServiceCourrielEcheances({ lireConfiguration, ouvrirConnexion, lireModulesActifs, lireSecret, envoyer, adresseApp = () => '', maintenant = Date.now, dormir = (ms) => new Promise((f) => { setTimeout(f, ms); }), journal = () => {} }) {
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });

  async function passage() {
    const dire = (motif, severity = 'INFO', plus = {}) => { journal({ severity, message: `echeances courriel de la semaine : ${motif}`, evenement: 'echeances_courriel', motif, ...plus }); return { motif }; };
    const echec = (code, plus = {}) => { journal({ severity: 'ERROR', message: MESSAGE_ALERTE_ECHEANCES, evenement: 'echeances_courriel', code, ...plus }); return { motif: 'echec', code }; };
    const ms = maintenant();
    const m = momentParis(ms);
    if (m.jour !== JOUR_ENVOI || m.heure !== HEURE_ENVOI) return { motif: 'pas_l_heure' };
    const semaine = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date(ms));   // le lundi de Paris

    // Module éteint d'abord : rien d'autre n'est lu (ni configuration ni base).
    try { if (!(await lireModulesActifs()).includes('echeances')) return { motif: 'module_eteint' }; } catch { return echec('modules_illisibles'); }
    let config;
    try { config = await lireConfiguration(); } catch { return dire('porte_non_branchee'); }

    let lu;
    try {
      lu = await acces.dansTransaction(config, ROUTINE, true, async (cx) => {
        await cx.interroger('select public.echeances_entrer_courriel()');
        const r = (await cx.interroger('select r.courriel_actif, r.courriel_adresses from public.echeances_reglages r order by r.ordre desc limit 1')).rows[0];
        const adresses = r?.courriel_adresses ?? [];
        if (r?.courriel_actif !== true || adresses.length === 0) return { actif: r?.courriel_actif === true, adresses };
        const comptes = (await cx.interroger('select public.echeances_compter_a_traiter() as r')).rows[0].r;
        const lignes = comptes.a_traiter > 0 ? (await cx.interroger('select * from public.echeances_lignes_courriel()')).rows : [];
        return { actif: true, adresses, comptes, lignes };
      }, null, { repeatableRead: true });
    } catch (e) {
      if (PAS_INSTALLE.has(e?.code)) return dire('pas_installe');
      return echec('lecture');
    }
    if (!lu.actif) return { motif: 'eteint' };
    if (lu.adresses.length === 0) return dire('aucun_destinataire');
    if (!(lu.comptes.a_traiter > 0)) return dire('rien_a_traiter');

    let reglage = null;
    try { reglage = await lireSecret(nomSecretEnvoiEcheances(config.espace)); } catch { reglage = null; }
    if (lireReglageEnvoi(reglage) === null) return dire('pas_branche', 'WARNING');

    let contenu;
    try { contenu = construireCourrielEcheances({ comptes: lu.comptes, lignes: lu.lignes, lien: adresseApp() }); } catch { return echec('contenu'); }

    // La ligne de la semaine (le verrou) et l'envoi dans UNE transaction : validée si l'e-mail est parti (ou a pu partir), annulée sinon.
    let issue = null;
    try {
      await acces.dansTransaction(config, ROUTINE, false, async (cx) => {
        await cx.interroger("select set_config('idle_in_transaction_session_timeout', $1, true)", [String(DELAI_ENVOI_MS)]);
        await cx.interroger('select public.echeances_noter_envoi($1::date, $2::integer, $3::integer)', [semaine, lu.adresses.length, lu.comptes.a_traiter]);
        issue = await expedier({ reglage, a: lu.adresses, ...contenu, jour: semaine, prefixeId: PREFIXE_ID_ECHEANCES, marque: config.espace });
        if (issue.rienParti) throw new RienParti(issue.code);
      }, null, { sansSuite: true });
    } catch (e) {
      if (e instanceof RienParti) return echec(e.code, { destinataires: lu.adresses.length });
      if (e?.detail === 'deja_envoye') return dire('deja_envoye');
      return echec(issue ? 'trace_non_ecrite' : 'verrou');
    }
    if (issue.code) return echec(issue.code, { destinataires: lu.adresses.length });
    dire('envoye', 'INFO', { destinataires: lu.adresses.length, a_traiter: lu.comptes.a_traiter, acceptes: issue.acceptes, rejetes: issue.rejetes });
    return issue.rejetes > 0 ? echec('smtp_refuse', { rejetes: issue.rejetes }) : { motif: 'envoye' };
  }

  /** L'envoi et ses nouveaux essais (seulement si rien n'a pu partir). Ne lève jamais : { acceptes, rejetes } ou { code, rienParti }. */
  async function expedier(args) {
    for (let essai = 1; ; essai += 1) {
      try {
        const r = await envoyer(args);
        return { acceptes: Number.isInteger(r?.acceptes) ? r.acceptes : 0, rejetes: Number.isInteger(r?.rejetes) ? r.rejetes : 0 };
      } catch (e) {
        const code = CODES_ENVOI.includes(e?.code) ? e.code : 'autre';
        // Avant le contenu, ou refus du serveur d'envoi : rien n'est parti. Toute autre panne : le doute.
        if (e?.avantContenu !== true) return { code, rienParti: code === 'smtp_refuse' || code === 'reglage_smtp' };
        if (essai >= ESSAIS_ENVOI) return { code, rienParti: true };
        await dormir(2000 * essai);
      }
    }
  }

  return { passage };
}
