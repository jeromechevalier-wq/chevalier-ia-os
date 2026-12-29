// « Envoyer les achats » : les fenêtres (récapitulatif, avancement et résultat, historique, date de départ). Les appels sont donnés par l'écran.
import { h, icone, remplir, dialogue, toast } from '../../os/ui.js';
import { euros } from './fiche-logique.js';
import { CATEGORIES, TEXTES, dateFr, etapes, issue, jourDe, pluriel, titreResultat, trierResultat } from './envoyer-logique.js';

const message = (e) => (e instanceof Error && e.message ? e.message : 'La base a un souci, réessaie dans un instant.');
// La couleur de la pastille d'un envoi ; « en cours » et « remplacé » restent neutres.
const COULEURS = { envoyee: 'envoi-ok', refuse: 'envoi-souci', different: 'envoi-souci', non_parti: 'envoi-souci', sans_reponse: 'envoi-attention', introuvable: 'envoi-attention' };
const tableau = (colonnes, rangees, role) => h('table', { class: 'table envoi-tableau', dataset: { role } },
  h('thead', {}, h('tr', {}, colonnes.map(([titre, classe]) => h('th', { class: classe }, titre)))), h('tbody', {}, rangees));

const VERIFICATION = { envoyee: 'retrouvé juste', different: 'différent', introuvable: 'introuvable', sans_reponse: 'sans réponse' };

/** Le récapitulatif ligne par ligne. Rend true si la personne dit oui. */
export async function fenetreRecapitulatif(recap) {
  const rangees = recap.factures.flatMap((f) => [
    h('tr', { class: 'envoi-rangee-facture', dataset: { numero: f.numero } }, h('td', { colspan: '4' }, h('strong', {}, f.fournisseur), ` · numéro envoyé ${f.numero} · ${dateFr(f.date)}`)),
    ...f.parts.map((p) => h('tr', {}, h('td', {}, p.designation), h('td', {}, p.cible_nom ?? '', p.tache_nom ? h('div', { class: 'aide', dataset: { role: 'tache' } }, p.tache_nom) : null), h('td', {}, CATEGORIES[p.categorie] ?? p.categorie), h('td', { class: 'montant' }, euros(p.montant_ht)))),
  ]);
  const r = await dialogue({
    titre: `Envoyer ${pluriel(recap.factures.length, 'facture')} au logiciel de chantier`, classe: 'dialogue-formulaire dialogue-envoi',
    contenu: h('div', { class: 'pile' }, h('p', {}, `${pluriel(recap.nb_lignes, 'ligne')} · ${euros(recap.total_ht)} HT. Rien n’est encore parti.`),
      tableau([['Ligne'], ['Chantier'], ['Catégorie'], ['Montant HT', 'montant']], rangees, 'recapitulatif')),
    boutons: [{ libelle: 'Annuler', valeur: false }, { libelle: recap.mots, valeur: true, style: 'principal' }],
  });
  return r === true;
}

function etape(numero, titre, detail, fait, total, etatPastille) {
  return h('div', { class: 'envoi-etape', dataset: { etape: String(numero), etat: etatPastille } },
    h('span', { class: 'envoi-rond', 'aria-hidden': 'true' }, etatPastille === 'fait' ? icone('circle-check', { taille: 22 }) : etatPastille === 'souci' ? '!' : etatPastille === 'cours' ? '…' : String(numero)),
    h('div', {}, h('strong', {}, `${numero}. ${titre}`), h('div', { class: 'aide' }, detail),
      total > 0 && etatPastille === 'cours' ? h('progress', { class: 'envoi-barre', max: total, value: fait }) : null));
}

function corpsResultat(lot, gestes) {
  const x = etapes(lot.envois);
  const fini = lot.termine;
  const etape1 = x.traitees >= x.n;
  const tete = h('div', { class: 'envoi-tete' },
    h('h3', { dataset: { role: 'envoi-titre' } }, fini ? titreResultat(x) : `Envoi de ${pluriel(x.n, 'facture')} au logiciel de chantier`),
    fini ? h('span', { class: 'aide' }, `${euros(x.montantVerifie)} envoyés et vérifiés sur ${euros(x.montant)}`) : null);
  const deux = [
    etape(1, 'Envoi des données', !etape1 ? `${pluriel(x.traitees, 'facture')} sur ${x.n}${x.courante ? ` · en cours : ${x.courante}` : ''}` : `${pluriel(x.aRelire, 'facture partie', 'factures parties')}${x.refusees ? ` · ${pluriel(x.refusees, 'refusée')}` : ''}${x.pasParties ? ` · ${pluriel(x.pasParties, 'pas partie', 'pas parties')}` : ''}`,
      x.traitees, x.n, !etape1 ? 'cours' : x.refusees || x.pasParties ? 'souci' : 'fait'),
    etape(2, 'Vérification là-bas', !etape1 ? 'commence quand tout est parti' : !fini ? `${pluriel(x.relues, 'facture relue', 'factures relues')} sur ${x.aRelire}` : `${pluriel(x.justes, 'retrouvée juste', 'retrouvées justes')}${x.aVerifier ? ` · ${x.aVerifier} à vérifier` : ''}`,
      x.relues, x.aRelire, !etape1 ? 'attente' : !fini ? 'cours' : x.aVerifier ? 'souci' : x.justes ? 'fait' : 'attente'),
  ];
  if (!fini) return [tete, ...deux, h('p', { class: 'aide' }, 'Les factures partent l’une après l’autre. Tu peux fermer cette fenêtre : l’envoi continue, et le résultat t’attend sur cet écran.')];
  const rangees = trierResultat(lot.envois).map((e) => {
    const i = issue(e);
    return h('tr', { dataset: { envoi: e.numero_envoye, issue: i.genre } },
      h('td', {}, h('strong', {}, `${e.fournisseur} · ${e.numero_envoye}`)),
      h('td', { class: 'montant' }, euros(e.montant_ht)),
      h('td', { dataset: { colonne: 'envoi' } }, e.etat === 'refuse' ? 'refusé' : e.etat === 'non_parti' ? 'pas parti' : 'parti'),
      h('td', { dataset: { colonne: 'verification' } }, VERIFICATION[i.genre] ?? 'pas faite'),
      h('td', {}, h('span', { class: `envoi-pastille ${COULEURS[i.genre] ?? 'envoi-neutre'}` }, i.etat)),
      h('td', {}, i.quoi, ['different', 'sans_reponse', 'introuvable'].includes(i.genre) ? h('div', {}, h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'verifier' }, onclick: () => gestes.verifier(e) }, 'Vérifier de nouveau'),
        e.reessayable ? h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer-envoi' }, onclick: () => gestes.reessayer({ remplace: e.envoi_id }) }, 'Réessayer l’envoi') : null) : null));
  });
  const refusees = lot.envois.filter((e) => e.etat === 'refuse');
  return [tete, ...deux, tableau([['Facture'], ['Montant HT', 'montant'], ['1. Envoi'], ['2. Vérification'], ['État'], ['Quoi faire']], rangees, 'resultat'),
    refusees.length ? h('div', { class: 'envoi-pied' }, h('button', { type: 'button', class: 'bouton bouton-principal', dataset: { action: 'reessayer-refusees' },
      onclick: () => gestes.reessayer({ parts: refusees.flatMap((e) => e.parts.map((p) => ({ objet_id: e.objet_id, cle: p.cle }))) }) }, `Réessayer · ${pluriel(refusees.length, 'facture refusée', 'factures refusées')}`)) : null];
}

/**
 * L'avancement puis le résultat d'un lot, lu en boucle tant qu'il n'est pas fini (l'écran ne dépend jamais de la réponse de « lancer »).
 * suivre : { lire() → état du lot ou null s'il n'est pas encore né, probleme() → phrase d'un refus du lancement }.
 */
export async function fenetreAvancement({ suivre, verifier, pause = 1500 }) {
  let ouverte = true;
  let suite = null;
  let fermer = () => {};
  const zone = h('div', { class: 'pile', dataset: { role: 'envoi-avancement' } }, h('p', {}, 'Préparation de l’envoi…'));
  const dessiner = (lot) => remplir(zone, corpsResultat(lot, {
    verifier: async (e) => {
      try { await verifier(e.envoi_id); dessiner(await suivre.lire()); } catch (err) { toast(message(err), { type: 'erreur' }); }
    },
    reessayer: (choix) => { suite = choix; fermer(); },
  }));
  const boucle = async () => {
    while (ouverte) {
      const refus = suivre.probleme();
      try {
        const lot = await suivre.lire();
        if (!ouverte) return;
        if (lot) { dessiner(lot); if (lot.termine) return; }
        else if (refus) { remplir(zone, h('p', { class: 'envoi-avis envoi-refus', role: 'alert' }, refus)); return; }
      } catch (e) {
        if (ouverte && refus) { remplir(zone, h('p', { class: 'envoi-avis envoi-refus', role: 'alert' }, refus)); return; }
      }
      await new Promise((r) => setTimeout(r, pause));
    }
  };
  await dialogue({
    titre: 'Envoi des achats', classe: 'dialogue-formulaire dialogue-envoi', contenu: zone,
    boutons: [{ libelle: 'Fermer', valeur: true }],
    auMontage: (m) => { fermer = () => m.fermer(null, true); void boucle(); },
  });
  ouverte = false;
  return suite;
}

export function fenetreHistorique(envois) {
  const lots = new Map();
  for (const e of envois) { if (!lots.has(e.lot_id)) lots.set(e.lot_id, []); lots.get(e.lot_id).push(e); }
  const rangees = [...lots.values()].flatMap((l) => [
    h('tr', { class: 'envoi-rangee-facture' }, h('td', { colspan: '4' }, h('strong', {}, `${jourDe(l[0].quand)} · ${l[0].qui}`), ` · ${pluriel(l.length, 'facture')}`)),
    ...l.map((e) => h('tr', {}, h('td', {}, `${e.fournisseur} · ${e.numero_envoye}`), h('td', { class: 'montant' }, euros(e.montant_ht)), h('td', {}, issue(e).etat), h('td', {}, (e.parts ?? []).length ? [...new Set(e.parts.map((p) => p.cible_nom))].join(', ') : ''))),
  ]);
  return dialogue({ titre: 'Historique des envois', classe: 'dialogue-formulaire dialogue-envoi', boutons: [{ libelle: 'Fermer', valeur: true }],
    contenu: envois.length ? tableau([['Facture et numéro envoyé'], ['Montant HT', 'montant'], ['Résultat'], ['Chantier']], rangees, 'historique') : h('p', {}, 'Aucun envoi pour l’instant.') });
}

export async function fenetreDepart({ depart, enregistrer }) {
  const champ = h('input', { class: 'champ', type: 'date', value: depart ?? '', dataset: { champ: 'depart' } });
  const refus = h('p', { class: 'envoi-avis envoi-refus', role: 'alert', hidden: true });
  const r = await dialogue({
    titre: 'Date de départ des envois', classe: 'dialogue-formulaire',
    contenu: h('div', { class: 'pile' }, h('label', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, 'Envoyer les achats datés à partir du'), champ), h('p', { class: 'aide' }, 'Les factures plus anciennes ne seront jamais proposées.'), refus),
    boutons: [{ libelle: 'Annuler', valeur: false }, { libelle: 'Enregistrer', valeur: true, style: 'principal', avantFermeture: async () => {
      if (!champ.value) return false;
      try { await enregistrer(champ.value); return true; } catch (e) { refus.textContent = message(e); refus.hidden = false; return false; }
    } }],
  });
  return r === true;
}
export { TEXTES };
