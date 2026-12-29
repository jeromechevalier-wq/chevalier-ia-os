// L'écran « Envoyer les achats » (rentabilite/envoyer, ou rentabilite/envoyer/<chantier>) : ce qui n'est pas encore parti, par chantier, facture, bon et ligne ; tout coché d'avance.
// Rien ne part sans le récapitulatif puis le bouton « Oui, envoyer… ». Le mode autonome n'a pas cet écran. Aucun nom de logiciel écrit ici.
import { h, icone, remplir, toast } from '../../os/ui.js';
import { naviguer } from '../../os/router.js';
import { actionsBase, verifierAcces } from '../../os/acces-base.js';
import { compteLecteur } from '../achatscommun/compte-lecteur.js';
import { euros } from './fiche-logique.js';
import { creerDonneesEnvoi } from './envoyer-donnees.js';
import { fenetreAvancement, fenetreDepart, fenetreHistorique, fenetreRecapitulatif } from './envoyer-fenetres.js';
import { CATEGORIES, TEXTES, arbre, bilan, chercher, clePart, cocher, dateFr, etatCase, issue, pasProposees, phraseBilan, pluriel, total } from './envoyer-logique.js';

const message = (e) => (e instanceof Error && e.message ? e.message : 'La base a un souci, réessaie dans un instant.');

export function rendreEnvoyer(conteneur, { chantierId = null } = {}) {
  let vivant = true;
  let lu = null;
  let decochees = new Set();
  let recherche = '';
  const ouverts = new Set();
  const donnees = creerDonneesEnvoi({ actions: actionsBase });
  const zone = h('div', { class: 'envoi-zone', dataset: { role: 'envoi-zone' } });
  conteneur.replaceChildren(h('div', { class: 'page page-envoi', dataset: { role: 'envoyer-achats' } },
    h('div', { class: 'envoi-titre' }, h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'retour' }, onclick: () => naviguer('rentabilite/liste') }, '← Rentabilité chantier'), h('h1', {}, TEXTES.titre)),
    zone));

  async function charger() {
    remplir(zone, h('div', { class: 'chargement-bloc', role: 'status' }, h('span', { class: 'rond-chargement' }), h('span', { class: 'aide' }, 'Lecture des achats…')));
    try {
      await verifierAcces(false); // charge les réglages de la connexion avant le premier appel
      lu = await donnees.lire();
    } catch (e) {
      if (!vivant) return;
      console.warn('Envoi des achats : lecture impossible', e?.code ?? e?.message);
      remplir(zone, h('div', { class: 'envoi-bloc', role: 'alert', dataset: { etat: 'erreur' } }, h('p', { class: 'envoi-erreur' }, e?.code === 'pas_installe' ? message(e) : TEXTES.illisible),
        h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'relire' }, onclick: () => { void charger(); } }, 'Réessayer')));
      return;
    }
    if (!vivant) return;
    if (lu.mode !== 'relie') { naviguer('rentabilite/liste', { remplacer: true }); return; }
    dessiner();
  }

  const caseA = (parts, libelle) => {
    const etat = etatCase(parts, decochees);
    return h('input', { type: 'checkbox', 'aria-label': libelle, checked: etat === 'tout', indeterminate: etat === 'partie', dataset: { etat },
      onclick: (e) => e.stopPropagation(), onchange: (e) => { decochees = cocher(decochees, parts, e.target.checked); dessiner(); } });
  };
  const fleche = (cle, libelle) => h('button', { type: 'button', class: 'bouton-icone', 'aria-expanded': String(ouverts.has(cle)), 'aria-label': `Déplier ${libelle}`, dataset: { deplier: cle },
    onclick: () => { if (ouverts.has(cle)) ouverts.delete(cle); else ouverts.add(cle); dessiner(); } }, icone(ouverts.has(cle) ? 'chevron-down' : 'chevron-right', { taille: 16 }));
  const categorieDe = (parts) => { const c = [...new Set(parts.map((p) => p.categorie))]; return c.length === 1 ? CATEGORIES[c[0]] ?? c[0] : 'Plusieurs'; };
  const montantCoche = (parts) => euros(total(parts.filter((p) => !decochees.has(clePart(p)))));

  function ligne(p) {
    const gardee = decochees.has(clePart(p));
    return h('tr', { class: 'envoi-ligne', dataset: { niveau: 'ligne', ligne: p.designation } }, h('td', {}, caseA([p], p.designation)),
      h('td', { class: 'envoi-retrait-3' }, `${p.bon ? `Bon ${p.bon} · ` : ''}${p.designation}`, p.tache_nom ? h('div', { class: 'aide', dataset: { role: 'tache' } }, `Tâche : ${p.tache_nom}`) : null), h('td', {}, p.quantite === null ? '' : String(p.quantite).replace('.', ',')),
      h('td', {}, CATEGORIES[p.categorie] ?? p.categorie), h('td', { class: 'montant' }, gardee ? `${euros(p.montant_ht)} · gardée pour plus tard` : euros(p.montant_ht)));
  }

  function facture(f) {
    const nom = `${f.fournisseur} ${f.numero}`;
    const cochees = f.parts.filter((p) => !decochees.has(clePart(p))).length;
    const rangees = [h('tr', { class: 'envoi-rangee-facture', dataset: { niveau: 'facture', numero: f.numero } }, h('td', {}, caseA(f.parts, nom)),
      h('td', { class: 'envoi-retrait-1' }, fleche(f.cle, nom), h('strong', {}, f.fournisseur), ` · ${f.numero} · ${dateFr(f.date)}`,
        cochees < f.parts.length || f.deja > 0 ? h('span', { class: 'envoi-pastille envoi-attention' }, 'en partie') : null),
      h('td', {}, cochees === f.parts.length ? pluriel(cochees, 'ligne') : `${pluriel(cochees, 'ligne')} sur ${f.parts.length}`), h('td', {}, categorieDe(f.parts)), h('td', { class: 'montant' }, h('strong', {}, montantCoche(f.parts))))];
    if (!ouverts.has(f.cle)) return rangees;
    for (const b of f.bons) {
      if (b.bon) rangees.push(h('tr', { class: 'envoi-rangee-bon', dataset: { niveau: 'bon', bon: b.bon } }, h('td', {}, caseA(b.parts, `Bon ${b.bon}`)), h('td', { class: 'envoi-retrait-2' }, `Bon ${b.bon}`), h('td', {}, pluriel(b.parts.length, 'ligne')), h('td', {}), h('td', { class: 'montant' }, montantCoche(b.parts))));
      rangees.push(...b.parts.map(ligne));
    }
    return rangees;
  }

  function chantier(c) {
    const cochees = c.parts.filter((p) => !decochees.has(clePart(p))).length;
    return h('section', { class: 'envoi-chantier', dataset: { chantier: c.nom } },
      h('div', { class: 'envoi-chantier-tete' }, fleche(c.cle, c.nom), caseA(c.parts, c.nom), h('strong', {}, c.nom), h('span', { class: 'aide' }, c.stock ? 'envoyé comme copie' : c.code),
        h('span', { class: 'envoi-compte aide' }, `${c.stock ? 'parts de ' : ''}${pluriel(c.factures.length, 'facture')} · ${cochees === c.parts.length ? pluriel(cochees, 'ligne') : `${cochees} lignes cochées sur ${c.parts.length}`}`),
        h('strong', { class: 'montant' }, montantCoche(c.parts))),
      ouverts.has(c.cle) ? h('table', { class: 'table envoi-tableau' }, h('thead', {}, h('tr', {}, h('th', {}), h('th', {}, 'Facture'), h('th', {}, 'Ce qui part'), h('th', {}, 'Catégorie'), h('th', { class: 'montant' }, 'Montant HT'))),
        h('tbody', {}, c.factures.flatMap(facture))) : null);
  }

  async function envoyer(choix) {
    let recap;
    try { recap = await donnees.recapituler(choix); } catch (e) { toast(message(e), { type: 'erreur' }); await charger(); return; }
    if (!(await fenetreRecapitulatif(recap)) || !vivant) return;
    const avant = lu.dernier_lot?.lot_id ?? null;
    let ne = null;
    let refus = null;
    // La réponse peut arriver tard, ou jamais : l'écran lit l'état du lot, il ne l'attend pas.
    donnees.lancer({ ...choix, empreinte: recap.empreinte, mots: recap.mots }).then((r) => { ne = r.lot_id; }, (e) => { refus = message(e); });
    await suivre({ lire: async () => { const l = await donnees.etat(ne); return l.lot_id && l.lot_id !== avant ? l : null; }, probleme: () => refus });
  }

  async function suivre(source) {
    const suite = await fenetreAvancement({ suivre: source, verifier: (id) => donnees.verifier(id) });
    if (!vivant) return;
    await charger();
    if (suite && vivant) await envoyer(suite);
  }

  const voirLot = (lotId) => suivre({ lire: () => donnees.etat(lotId), probleme: () => null });

  function blocPasProposees() {
    const raisons = pasProposees(lu.pas_proposees);
    const nb = raisons.reduce((n, r) => n + r.factures.length, 0) + lu.a_verifier.length;
    if (!nb) return null;
    const rangee = (cle, titre, detail, factures, boutons) => h('div', { class: 'envoi-raison', dataset: { raison: cle } },
      h('div', { class: 'envoi-raison-tete' }, h('span', {}, titre), h('span', { class: 'aide' }, `${pluriel(factures, 'facture')}${detail ? ` · ${detail}` : ''}`), boutons));
    return h('section', { class: 'envoi-bloc', dataset: { role: 'pas-proposees' } },
      h('h2', {}, 'Pas proposées pour l’instant'), h('p', { class: 'aide' }, 'Elles apparaîtront ici toutes seules dès qu’elles seront prêtes.'),
      raisons.map((r) => h('div', {}, rangee(r.raison, r.titre, r.detail, r.factures.length,
        h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'voir' }, onclick: () => { const cle = `r:${r.raison}`; if (ouverts.has(cle)) ouverts.delete(cle); else ouverts.add(cle); dessiner(); } }, 'Voir')),
      ouverts.has(`r:${r.raison}`) ? h('ul', {}, r.factures.map((f) => h('li', {}, h('a', { href: `#/achatsfactures/examiner/${encodeURIComponent(f.objetId)}` }, `${f.fournisseur} · ${f.numero}`)))) : null)),
      lu.a_verifier.map((e) => h('div', { class: 'envoi-raison', dataset: { raison: 'a_verifier', numero: e.numero_envoye } },
        h('div', { class: 'envoi-raison-tete' }, h('span', {}, `Envoi à vérifier · ${e.fournisseur} · ${e.numero_envoye}`), h('span', { class: 'aide' }, issue(e).quoi),
          h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'verifier' }, onclick: async () => {
            try { await donnees.verifier(e.envoi_id); } catch (err) { toast(message(err), { type: 'erreur' }); }
            await charger();
          } }, 'Vérifier de nouveau'),
          e.reessayable && !compteLecteur() ? h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer-envoi' }, onclick: () => envoyer({ remplace: e.envoi_id }) }, 'Réessayer l’envoi') : null))));
  }

  function dessiner() {
    if (!vivant || !lu) return;
    const toutes = chantierId ? lu.parts.filter((p) => p.cible_id === chantierId) : lu.parts;
    const vues = chercher(toutes, recherche);
    const groupes = arbre(vues);
    const b = bilan(toutes, decochees);
    const trop = lu.limites && b.nbFactures > lu.limites.factures;
    const bouton = h('button', { type: 'button', class: 'bouton bouton-principal', dataset: { action: 'envoyer' }, disabled: !lu.branche || b.nbLignes === 0 || trop,
      title: !lu.branche ? TEXTES.pasBranche : trop ? `${lu.limites.factures} factures au plus par envoi` : null,
      onclick: () => envoyer({ parts: b.cochees.map((p) => ({ objet_id: p.objet_id, cle: p.cle })) }) }, `Envoyer les achats cochés · ${pluriel(b.nbLignes, 'ligne')}`);
    const champ = h('input', { class: 'champ envoi-recherche', type: 'search', value: recherche, placeholder: 'Chercher une facture, un fournisseur, un chantier', 'aria-label': 'Chercher une facture, un fournisseur, un chantier',
      oninput: (e) => {
        const { value, selectionStart, selectionEnd } = e.target;
        recherche = value; dessiner(); // le champ est refait : le curseur reste là où il était
        const c = zone.querySelector('.envoi-recherche'); c.focus(); c.setSelectionRange(selectionStart, selectionEnd);
      } });
    remplir(zone,
      h('p', { class: 'aide' }, TEXTES.intro),
      h('p', { class: 'envoi-depart', dataset: { role: 'depart' } }, lu.depart ? `Date de départ : ${dateFr(lu.depart)}` : lu.peut_regler ? 'Choisis la date de départ : sans elle, rien n’est proposé.' : 'L’administrateur de l’appli doit choisir la date de départ : sans elle, rien n’est proposé.',
        lu.peut_regler ? h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'regler-depart' }, onclick: async () => { if (await fenetreDepart({ depart: lu.depart, enregistrer: (d) => donnees.reglerDepart(d) })) await charger(); } }, lu.depart ? 'Modifier' : 'Choisir la date') : null),
      lu.branche ? null : h('div', { class: 'envoi-avis', role: 'status', dataset: { role: 'pas-branche' } }, TEXTES.pasBranche, ' ', h('a', { href: '#/reglages/rentabilite' }, 'Voir les Réglages')),
      h('div', { class: 'envoi-barre-outils' }, champ,
        lu.dernier_lot ? h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'voir-dernier' }, onclick: () => voirLot(lu.dernier_lot.lot_id) }, lu.dernier_lot.termine ? 'Résultat du dernier envoi' : 'Envoi en cours : voir l’avancement') : null,
        h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'historique' }, onclick: async () => { try { await fenetreHistorique((await donnees.historique()).envois); } catch (e) { toast(message(e), { type: 'erreur' }); } } }, 'Historique des envois'),
        h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'tout-deplier' }, onclick: () => { for (const c of groupes) { ouverts.add(c.cle); for (const f of c.factures) ouverts.add(f.cle); } dessiner(); } }, 'Tout déplier'),
        h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'tout-cocher' }, onclick: () => { decochees = cocher(decochees, vues, b.nbLignes === 0); dessiner(); } }, b.nbLignes === 0 ? 'Tout cocher' : 'Tout décocher')),
      groupes.length ? groupes.map(chantier) : h('div', { class: 'envoi-bloc', dataset: { etat: 'vide' } }, recherche ? 'Aucun achat ne correspond à la recherche' : TEXTES.vide),
      toutes.length ? h('div', { class: 'envoi-bandeau', dataset: { role: 'bilan' } }, h('span', {}, phraseBilan(b)), trop ? h('span', { class: 'envoi-erreur' }, `${lu.limites.factures} factures au plus par envoi : décoches-en.`) : null, compteLecteur() ? null : bouton) : null,
      blocPasProposees());
  }

  void charger();
  return () => { vivant = false; };
}
