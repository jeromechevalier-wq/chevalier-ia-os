// Faux PostgreSQL du module Prévisionnel (PR 5) : rejoue EN MÉMOIRE ce que fait la migration 081 (vue v_previsionnel_cases, fonctions previsionnel_*), pour les requêtes de
// functions/src/base/previsionnel-sql.js (reconnues par leur texte exact). Aucune base réelle, aucun réseau. Les mêmes scénarios (tests/_previsionnel-scenarios.js) tournent
// contre le VRAI PostgreSQL avec outils/base/tester-previsionnel-porte.mjs : c'est ce qui prouve que ce faux est fidèle. Données INVENTÉES.
import { randomUUID } from 'node:crypto';
import { SQL } from '../functions/src/base/previsionnel-sql.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { ErreurConnexionBase } from '../functions/src/base/cloudsql.js';
import { centimes, euros } from '../functions/src/base/previsionnel-gestes.js';

const PAR_SQL = new Map(Object.entries(SQL).map(([cle, texte]) => [texte, cle]));
const erreurBase = (detail, code = 'P0001') => Object.assign(new Error('détail interne 100,00 € Salarié 1'), { code, detail });
const num = (t) => (t === null || t === undefined ? null : centimes(t));
const txt = (c) => euros(c);

export function fausseBase({ installe = true, panne = null, migration086 = true, migration125 = true, echecReperes = false } = {}) {
  let etat = { fichiers: [], rubriques: [], lignes: [], mois: [], documents: [], soldes: [], valeursLues: [], changements: [], confirmations: [], correspondances: [], questions: [], gestes: [], couts: [], reperes: [], ordre: 0 };
  let sauvegarde = null;
  const session = { role: null, utilisateur: null, par_ou: null };
  let ouvertures = 0;
  const requetes = [];
  // Au format RÉEL de la base (timestamptz::text) : « 2026-12-12 10:00:01.000000+00 », pas un ISO avec T et Z.
  const horodatage = () => new Date(Date.UTC(2026, 11, 12, 10, 0, 0) + (++etat.ordre) * 1000).toISOString().replace('T', ' ').replace('Z', '000+00');

  // ---------- la vue des cases (migration 081, section 4)
  const lueActive = (l, m) => etat.valeursLues
    .filter((v) => v.ligne_id === l.id && v.mois === m)
    .filter((v) => etat.documents.find((d) => d.id === v.document_id)?.etat === 'actif' && (!v.document_precedent_id || etat.documents.find((d) => d.id === v.document_precedent_id)?.etat === 'actif'))
    .sort((a, b) => b.ordre - a.ordre)[0] ?? null;
  const cases = (l, m) => {
    const ch = etat.changements.filter((c) => c.ligne_id === l.id && c.mois === m).sort((a, b) => b.ordre - a.ordre);
    const d = ch[0] ?? null;
    const lu = lueActive(l, m);
    const montant = (!d || ['document', 'vide'].includes(d.origine)) ? (lu?.montant ?? null) : d.nouvelle;
    const origine = montant === null ? 'vide' : (!d || ['document', 'vide'].includes(d.origine)) ? 'document' : d.origine;
    return { ligne_id: l.id, annee: l.annee, mois: m, montant, origine, valeur_lue: lu?.montant ?? null, lue_doc: lu?.document_id ?? null, lue_doc_prec: lu?.document_precedent_id ?? null, lue_id: lu?.id ?? null, nb_changements: ch.length, dernier: d, connue: ch.length > 0 || lu !== null,
      question_ouverte: etat.questions.some((q) => q.ligne_id === l.id && q.mois === m && q.etat === 'ouverte' && !q.archive_le) };
  };
  const originAvant = (dernierOrigine, origine) => (['main', 'fichier_client'].includes(dernierOrigine) ? dernierOrigine : origine);
  const ligne = (id) => etat.lignes.find((l) => l.id === id);
  const personne = () => typeof session.utilisateur === 'string' && session.utilisateur.includes('@');
  const verifVoie = () => { if (session.role !== 'porte' || session.par_ou !== 'ecran') throw erreurBase('voie_refusee'); };
  const verifMontant = (c, negatifOk = true) => { if (c !== null && (Math.abs(c) > 99_999_999_999_999 || (!negatifOk && c < 0))) throw erreurBase('montant_invalide'); };
  const moisDe = (annee, m) => etat.mois.find((x) => x.annee === annee && x.mois === m);
  const marquerModifie = (annee, m, av) => { const x = moisDe(annee, m); if (x?.etat === 'valide') { av.push('mois_valide'); x.modifie_apres_validation = true; } };
  const stamp = () => ({ cree_le: horodatage(), cree_par: session.utilisateur, par_ou: session.par_ou });

  const lecture = (rows) => (session.role === 'porte' && session.par_ou === 'ecran' ? rows : []);   // la sécurité par ligne de la migration 081
  const H = {
    installe: () => [{ installe }],
    annee_courante: () => lecture([{ annee: etat.fichiers.length ? Math.max(...etat.fichiers.map((f) => f.annee)) : null }]),
    annees_fichiers: () => lecture([...new Set(etat.fichiers.map((f) => f.annee))].sort((x, y) => y - x).map((annee) => ({ annee }))),
    fichiers_annee: ([a]) => lecture(etat.fichiers.filter((f) => f.annee === Number(a)).sort((x, y) => (y.cree_le < x.cree_le ? -1 : 1)).map((f) => ({ ...f, taille: String(f.taille), cases_changees: f.cases_changees_client }))),
    rubriques: ([a]) => lecture(etat.rubriques.filter((r) => r.annee === Number(a) && !r.archive_le).sort((x, y) => x.ordre - y.ordre || (x.cle < y.cle ? -1 : 1))),
    lignes: ([a]) => lecture(etat.lignes.filter((l) => l.annee === Number(a) && !l.archive_le).sort((x, y) => x.ordre - y.ordre || (x.cle < y.cle ? -1 : 1))),
    ligne_une: ([id]) => lecture(etat.lignes.filter((l) => l.id === id && !l.archive_le)),
    cases_connues: ([a]) => lecture(etat.lignes.filter((l) => l.annee === Number(a) && !l.archive_le).flatMap((l) => Array.from({ length: 12 }, (_, i) => cases(l, i + 1)).filter((c) => c.connue)
      .map((c) => ({ ligne_id: c.ligne_id, mois: c.mois, montant: txt(c.montant), origine: c.origine, valeur_lue: txt(c.valeur_lue), nb_changements: c.nb_changements, question_ouverte: c.question_ouverte, valeur_lue_document_id: c.lue_doc, valeur_lue_document_precedent_id: c.lue_doc_prec })))),
    valeur_lue_une: ([lid, m]) => { const l = ligne(lid); const v = l ? etat.valeursLues.find((x) => x.id === cases(l, Number(m)).lue_id) : null; return lecture(v ? [{ id: v.id, document_id: v.document_id, document_precedent_id: v.document_precedent_id ?? null, montant: txt(v.montant), comptes: v.comptes ?? null }] : []); },
    mois_etat_verrou: ([a, m]) => lecture(etat.mois.filter((x) => x.annee === Number(a) && x.mois === Number(m)).map((x) => ({ mois: x.mois, etat: x.etat }))),
    verrou_annee: () => [],
    // PR 11 (migration 086)
    balance_pdf_installe: () => [{ installe: migration086 }],
    document_noter_lecture: ([id, comptes, modele, nonLus]) => { verifVoie(); if (!migration086) throw erreurBase('colonne_absente', '42703'); if (![...(comptes ?? []), ...(nonLus ?? [])].every((c) => /^[67][0-9]{2,11}$/.test(c))) throw erreurBase('comptes_ia_invalides', '23514'); Object.assign(etat.documents.find((d) => d.id === id), { comptes_lus_par_ia: comptes ?? null, modele_lecture: modele, comptes_non_lus: nonLus ?? null }); return []; },
    documents_lecteurs: ([ids]) => lecture(etat.documents.filter((d) => ids.includes(d.id)).map((d) => ({ id: d.id, comptes_lus_par_ia: d.comptes_lus_par_ia ?? null, comptes_non_lus: d.comptes_non_lus ?? null, modele_lecture: d.modele_lecture ?? null }))),
    // PR 11 : le coût de chaque appel à l'IA, écrit SOUS LE RÔLE `robot_lecture` (le seul qui peut écrire cette table)
    changement_un: ([id]) => lecture(etat.changements.filter((c) => c.id === id).map((c) => ({ id: c.id, ligne_id: c.ligne_id, mois: c.mois, annee: ligne(c.ligne_id).annee, genre: c.genre }))),
    mois_etats: ([a]) => lecture(etat.mois.filter((m) => m.annee === Number(a)).map((m) => ({ ...m }))),
    questions: () => lecture(etat.questions.filter((q) => !q.archive_le).map((q) => ({ ...q }))),
    documents_annee: ([a]) => lecture(etat.documents.filter((d) => !d.archive_le && d.periode && Number(d.periode.slice(0, 4)) === Number(a)).map((d) => ({ ...d, lue: etat.soldes.some((x) => x.document_id === d.id) || etat.valeursLues.some((x) => x.document_id === d.id) })).sort((x, y) => (x.periode < y.periode ? -1 : x.periode > y.periode ? 1 : 0) || (x.cree_le < y.cree_le ? -1 : 1))),
    document_un: ([id]) => lecture(etat.documents.filter((d) => d.id === id && !d.archive_le)),
    document_meme_empreinte: ([e]) => lecture(etat.documents.filter((d) => d.empreinte === e && !d.archive_le).map((d) => ({ id: d.id, etat: d.etat }))),
    document_changer_etat: ([id, e]) => { verifVoie(); etat.documents.find((d) => d.id === id).etat = e; return []; },
    soldes: ([id]) => lecture(etat.soldes.filter((s) => s.document_id === id).sort((x, y) => (x.compte < y.compte ? -1 : 1)).map((s) => ({ compte: s.compte, debit: txt(s.debit), credit: txt(s.credit) }))),
    correspondances: ([a]) => lecture(etat.correspondances.filter((c) => !c.archive_le && c.annee_debut <= Number(a))),
    changements_case: ([id, m]) => lecture(etat.changements.filter((c) => c.ligne_id === id && c.mois === Number(m)).sort((x, y) => y.ordre - x.ordre).map((c) => ({ ...c, ancienne: txt(c.ancienne), nouvelle: txt(c.nouvelle) }))),
    changements_mois: ([a, m]) => lecture(etat.changements.filter((c) => c.mois === Number(m) && ligne(c.ligne_id)?.annee === Number(a)).sort((x, y) => y.ordre - x.ordre).map((c) => ({ ...c, libelle: ligne(c.ligne_id)?.libelle ?? null, ancienne: txt(c.ancienne), nouvelle: txt(c.nouvelle) }))),
    recapitulatif: ([a]) => lecture(etat.changements.filter((c) => c.genre === 'fichier_client' && ligne(c.ligne_id)?.annee === Number(a) && !etat.confirmations.some((k) => k.changement_id === c.id))
      .map((c) => ({ changement_id: c.id, ligne_id: c.ligne_id, mois: c.mois, ancienne: txt(c.ancienne), nouvelle: txt(c.nouvelle) }))),

    f_ajouter_fichier: ([annee, nom, sha, chemin, taille, cases_]) => {
      verifVoie();
      const av = etat.fichiers.some((f) => f.annee === Number(annee) && f.sha256 === sha) ? ['fichier_deja_depose'] : [];
      const f = { id: randomUUID(), annee: Number(annee), nom, sha256: sha, chemin, taille: Number(taille), cases_changees_client: Number(cases_ ?? 0), ...stamp() };
      etat.fichiers.push(f);
      return [{ r: { ok: true, avertissements: av, fichier_id: f.id } }];
    },
    f_ajouter_rubrique: ([annee, cle, titre, role, ordre]) => {
      verifVoie();
      let r = etat.rubriques.find((x) => x.annee === Number(annee) && x.cle === cle);
      if (r) Object.assign(r, { titre, role, ordre: Number(ordre), archive_le: null });
      else { r = { id: randomUUID(), annee: Number(annee), cle, titre, role, ordre: Number(ordre), archive_le: null, ...stamp() }; etat.rubriques.push(r); }
      return [{ r: { ok: true, avertissements: [], rubrique_id: r.id } }];
    },
    f_ajouter_ligne: ([annee, cle, rubCle, libelle, compte, calculee, ordre]) => {
      verifVoie();
      if (!/^[a-z0-9_]{1,60}$/.test(cle) || (compte !== null && !/^[0-9]{2,12}$/.test(compte)) || !libelle || libelle.length > 200) throw erreurBase('', '23514');
      const rub = etat.rubriques.find((x) => x.annee === Number(annee) && x.cle === rubCle && !x.archive_le);
      if (!rub) throw erreurBase('rubrique_introuvable');
      let l = etat.lignes.find((x) => x.annee === Number(annee) && x.cle === cle);
      if (l) Object.assign(l, { rubrique_id: rub.id, libelle, compte, calculee: calculee === true, ordre: Number(ordre), etat: 'active' });
      else { l = { id: randomUUID(), annee: Number(annee), cle, rubrique_id: rub.id, libelle, compte, calculee: calculee === true, etat: 'active', ordre: Number(ordre), archive_le: null, ...stamp() }; etat.lignes.push(l); }
      return [{ r: { ok: true, avertissements: [], ligne_id: l.id } }];
    },
    f_changer_etat_ligne: ([id, e]) => { verifVoie(); const l = ligne(id); if (!l) throw erreurBase('ligne_introuvable'); l.etat = e; return [{ r: { ok: true, avertissements: [] } }]; },
    // PR 10 : le coût d'un appel IA (couts_ia). Seule la voie robot_lecture l'écrit (comme la vraie base : le rôle porte n'a aucun droit sur cette table).
    cout_ia: ([piece, etape, nb, modele, ent, sor, cle, cout, taux, dateTaux, ref]) => {
      if (session.role !== 'robot_lecture') throw erreurBase('droit_refuse', '42501');
      if (etat.couts.some((c) => c.source_ref === ref)) throw erreurBase('doublon', '23505');
      etat.couts.push({ piece_jointe: piece, workflow: 'previsionnel', etape, nb_elements: nb, modele, jetons_entree: ent, jetons_sortie: sor, cle_openrouter: cle, cout_eur: cout, taux_usd_eur: taux, date_taux: dateTaux, source_ref: ref });
      return [];
    },
    f_ajouter_document: ([genre, nom, emp, chemin, mime, periode, matricule, etatDepart]) => {
      verifVoie();
      let e = etatDepart ?? 'actif'; const av = [];
      if (etat.documents.some((d) => d.empreinte === emp && d.etat === 'actif')) { e = 'ecarte_doublon'; av.push('doublon_ecarte'); } else if (e === 'autre_mois') av.push('autre_mois');
      const d = { id: randomUUID(), genre, nom, empreinte: emp, chemin, mime, etat: e, periode, matricule_lu: matricule, retire_le: null, retire_par: null, archive_le: null, ...stamp() };
      etat.documents.push(d);
      return [{ r: { ok: true, avertissements: av, document_id: d.id, etat: e } }];
    },
    f_retirer_document: ([id]) => {
      verifVoie(); if (!personne()) throw erreurBase('personne_requise');
      const d = etat.documents.find((x) => x.id === id); if (!d) throw erreurBase('document_introuvable');
      const av = [];
      if (d.etat === 'retire') return [{ r: { ok: true, avertissements: ['deja_retire'] } }];
      d.etat = 'retire'; d.retire_le = horodatage(); d.retire_par = session.utilisateur;
      if (d.periode) marquerModifie(Number(d.periode.slice(0, 4)), Number(d.periode.slice(5, 7)), av);
      return [{ r: { ok: true, avertissements: av } }];
    },
    f_ajouter_solde: ([doc, compte, debit, credit]) => {
      verifVoie();
      if (!/^[67][0-9]{1,11}$/.test(compte)) throw erreurBase('compte_hors_classes_6_7');
      const s = { id: randomUUID(), document_id: doc, compte, debit: num(debit) ?? 0, credit: num(credit) ?? 0, ...stamp() };
      etat.soldes.push(s);
      return [{ r: { ok: true, avertissements: [], solde_id: s.id } }];
    },
    f_ajouter_valeur_lue: ([lid, mois, montant, doc, lecteur, modele, page, pos, docPrec, solde, soldePrec, comptes]) => {
      verifVoie();
      const l = ligne(lid); if (!l) throw erreurBase('ligne_introuvable');
      const d = etat.documents.find((x) => x.id === doc); if (!d) throw erreurBase('document_introuvable');
      const av = [];
      const m = Number(mois);
      const avant = cases(l, m);
      const idLue = randomUUID();
      etat.valeursLues.push({ id: idLue, ordre: ++etat.ordre, ligne_id: lid, mois: m, montant: num(montant), lecteur, modele, document_id: doc, document_precedent_id: docPrec, comptes, ...stamp() });
      const apres = cases(l, m);
      if (['main', 'fichier_client'].includes(avant.dernier?.origine) && d.etat === 'actif' && num(montant) !== avant.montant && num(montant) !== avant.valeur_lue) {
        if (!etat.questions.some((q) => q.ligne_id === lid && q.mois === m && q.genre === 'correction_ou_nouveau_chiffre' && q.etat === 'ouverte')) {
          etat.questions.push({ id: randomUUID(), genre: 'correction_ou_nouveau_chiffre', objet: 'case', texte: 'Un nouveau document donne un autre chiffre pour cette case : garder la correction ou prendre le nouveau chiffre ?', ligne_id: lid, mois: m, etat: 'ouverte', reponse: null, archive_le: null, ...stamp() });
        }
        av.push('question_posee');
      }
      if (apres.montant !== avant.montant) marquerModifie(l.annee, m, av);
      return [{ r: { ok: true, avertissements: av, valeur_lue_id: idLue } }];
    },
    f_changer_montant: ([lid, mois, nouvelle, genre, vue, fichierVal, fichierId, docId]) => {
      verifVoie();
      const m = Number(mois); const n = num(nouvelle), vueC = num(vue), fic = num(fichierVal);
      verifMontant(n); verifMontant(vueC); verifMontant(fic);
      if (!['saisie', 'correction', 'fichier_client', 'doublon_tranche'].includes(genre)) throw erreurBase('genre_refuse');
      const l = ligne(lid); if (!l) throw erreurBase('ligne_introuvable');
      const av = [];
      if (l.etat === 'partie') av.push('ligne_partie');
      if (l.calculee) av.push('ligne_calculee');
      marquerModifie(l.annee, m, av);
      const c = cases(l, m);
      let ancienne, avant;
      if (c.connue) { ancienne = c.montant; avant = originAvant(c.dernier?.origine, c.origine); if ((vueC ?? null) !== (c.montant ?? null)) av.push('valeur_changee_entre_temps'); }
      else { ancienne = fic; avant = fic === null ? 'vide' : 'fichier_client'; if (genre !== 'fichier_client' && (vueC ?? null) !== (fic ?? null)) av.push('valeur_changee_entre_temps'); }
      if ((n ?? null) === (ancienne ?? null)) av.push('inchange');
      let fich = fichierId;
      if (genre === 'fichier_client' && !fich) fich = etat.fichiers.filter((f) => f.annee === l.annee).sort((a, b) => (b.cree_le < a.cree_le ? -1 : 1))[0]?.id ?? null;
      const ch = { id: randomUUID(), ordre: ++etat.ordre, ligne_id: lid, mois: m, ancienne, nouvelle: n, genre, origine: genre === 'fichier_client' ? 'fichier_client' : 'main', origine_avant: avant, document_id: docId, fichier_id: genre === 'fichier_client' ? fich : null, ...stamp() };
      etat.changements.push(ch);
      return [{ r: { ok: true, avertissements: av, changement_id: ch.id, ancienne: txt(ancienne), nouvelle: txt(n) } }];
    },
    f_revenir_valeur_lue: ([lid, mois]) => {
      verifVoie();
      const m = Number(mois); const l = ligne(lid); if (!l) throw erreurBase('ligne_introuvable');
      const av = []; marquerModifie(l.annee, m, av);
      const c = cases(l, m);
      if (c.valeur_lue === null) av.push('aucune_valeur_lue');
      const ch = { id: randomUUID(), ordre: ++etat.ordre, ligne_id: lid, mois: m, ancienne: c.montant, nouvelle: c.valeur_lue, genre: 'retour_valeur_lue', origine: 'document', origine_avant: originAvant(c.dernier?.origine, c.origine), document_id: null, fichier_id: null, ...stamp() };
      etat.changements.push(ch);
      for (const q of etat.questions) if (q.ligne_id === lid && q.mois === m && q.genre === 'correction_ou_nouveau_chiffre' && q.etat === 'ouverte' && personne()) Object.assign(q, { etat: 'repondue', reponse: { choix: 'nouveau_chiffre' }, repondu_le: horodatage(), repondu_par: session.utilisateur });
      return [{ r: { ok: true, avertissements: av, changement_id: ch.id, ancienne: txt(c.montant), nouvelle: txt(c.valeur_lue) } }];
    },
    f_confirmer_fichier: ([chId, reponse]) => {
      verifVoie();
      if (!['c_est_bon', 'revenir'].includes(reponse)) throw erreurBase('reponse_inconnue');
      const ch = etat.changements.find((x) => x.id === chId); if (!ch) throw erreurBase('changement_introuvable');
      if (ch.genre !== 'fichier_client') throw erreurBase('changement_pas_du_fichier');
      if (etat.confirmations.some((k) => k.changement_id === chId)) throw erreurBase('deja_repondu');
      const conf = { id: randomUUID(), changement_id: chId, reponse, ...stamp() };
      etat.confirmations.push(conf);
      const av = []; let idRetour = null;
      if (reponse === 'revenir') {
        const l = ligne(ch.ligne_id); const c = cases(l, ch.mois);
        if (c.montant !== ch.nouvelle) av.push('valeur_changee_entre_temps');
        marquerModifie(l.annee, ch.mois, av);
        const r = { id: randomUUID(), ordre: ++etat.ordre, ligne_id: ch.ligne_id, mois: ch.mois, ancienne: c.montant, nouvelle: ch.ancienne, genre: 'retour_ancien', origine: ch.origine_avant, origine_avant: originAvant(c.dernier?.origine, c.origine), document_id: null, fichier_id: null, ...stamp() };
        etat.changements.push(r); idRetour = r.id;
      }
      return [{ r: { ok: true, avertissements: av, confirmation_id: conf.id, changement_id: idRetour } }];
    },
    f_valider_mois: ([annee, mois]) => {
      verifVoie(); if (!personne()) throw erreurBase('personne_requise');
      const a = Number(annee), m = Number(mois); const av = [];
      let x = moisDe(a, m);
      if (x?.etat === 'valide') av.push('mois_deja_valide');
      if (etat.questions.some((q) => q.etat === 'ouverte' && !q.archive_le && ((q.mois === m && ligne(q.ligne_id)?.annee === a) || !q.ligne_id))) av.push('questions_ouvertes');
      if (!x) { x = { id: randomUUID(), annee: a, mois: m }; etat.mois.push(x); }
      Object.assign(x, { etat: 'valide', valide_le: horodatage(), valide_par: session.utilisateur, modifie_apres_validation: false });
      etat.gestes.push({ annee: a, mois: m, geste: 'valide', ...stamp() });
      return [{ r: { ok: true, avertissements: av, mois_id: x.id } }];
    },
    f_rouvrir_mois: ([annee, mois]) => {
      verifVoie(); if (!personne()) throw erreurBase('personne_requise');
      const x = moisDe(Number(annee), Number(mois));
      if (!x || x.etat === 'ouvert') return [{ r: { ok: true, avertissements: ['mois_deja_ouvert'] } }];
      Object.assign(x, { etat: 'ouvert', modifie_apres_validation: false });
      etat.gestes.push({ annee: x.annee, mois: x.mois, geste: 'rouvert', ...stamp() });
      return [{ r: { ok: true, avertissements: [], mois_id: x.id } }];
    },
    f_ajouter_correspondance: ([genre, cle, lid, annee]) => {
      verifVoie();
      const l = ligne(lid); if (!l) throw erreurBase('ligne_introuvable');
      const ex = etat.correspondances.find((c) => c.genre === genre && c.cle === cle && c.annee_debut === Number(annee) && !c.archive_le);
      if (ex) { if (ex.ligne_id !== lid) throw erreurBase('correspondance_autre_ligne'); return [{ r: { ok: true, avertissements: ['deja_presente'], correspondance_id: ex.id } }]; }
      const c = { id: randomUUID(), genre, cle, ligne_id: lid, annee_debut: Number(annee), archive_le: null, ...stamp() };
      etat.correspondances.push(c);
      return [{ r: { ok: true, avertissements: [], correspondance_id: c.id } }];
    },
    f_archiver_correspondance: ([id]) => {
      verifVoie();
      if (!personne()) throw erreurBase('personne_requise');
      const c = etat.correspondances.find((x) => x.id === id); if (!c) throw erreurBase('correspondance_introuvable');
      if (!c.archive_le) c.archive_le = horodatage();
      return [{ r: { ok: true, avertissements: [] } }];
    },
    f_poser_question: ([genre, objet, texte, lid, mois]) => {
      verifVoie();
      if (lid) { const ex = etat.questions.find((q) => q.ligne_id === lid && q.mois === (mois === null ? null : Number(mois)) && q.genre === genre && q.etat === 'ouverte'); if (ex) return [{ r: { ok: true, avertissements: ['question_deja_ouverte'], question_id: ex.id } }]; }
      const q = { id: randomUUID(), genre, objet, texte, ligne_id: lid, mois: mois === null ? null : Number(mois), etat: 'ouverte', reponse: null, repondu_le: null, repondu_par: null, archive_le: null, ...stamp() };
      etat.questions.push(q);
      return [{ r: { ok: true, avertissements: [], question_id: q.id } }];
    },
    // PR 12b (migration 125) : les repères du surlignage (une table par module, un seul cadre actif par chiffre, archivage seul).
    reperes_installee: () => [{ installe: migration125 }],
    reperes_point_reprise: () => { etat.pointReperes = JSON.stringify(etat.reperes); return []; },
    reperes_liberer_point: () => { etat.pointReperes = null; return []; },
    reperes_retour_point: () => { if (etat.pointReperes) etat.reperes = JSON.parse(etat.pointReperes); etat.pointReperes = null; return []; },
    f_noter_reperes: ([doc, json, remplacer]) => {
      verifVoie();
      if (!migration125) throw erreurBase('table_absente', '42P01');
      if (echecReperes) throw erreurBase('echec_essai_reperes');
      const liste = JSON.parse(json);
      if (!Array.isArray(liste) || liste.length > 5000) throw erreurBase('reperes_invalides');
      if (!etat.documents.some((d) => d.id === doc && !d.archive_le)) throw erreurBase('document_introuvable');
      let notes = 0, archives = 0;
      const archiver = (r) => { r.archive_le = horodatage(); r.archive_par = session.utilisateur; archives += 1; };
      if (remplacer === true || remplacer === 'true') etat.reperes.filter((r) => r.document_id === doc && !r.archive_le).forEach(archiver);
      for (const r of liste) {
        if (!['brut', 'charges', 'debit', 'credit'].includes(r.nature)) throw erreurBase('reperes_invalides');
        const cle = r.cle ?? null, vl = r.valeur_lue_id ?? null;
        const coherent = (['brut', 'charges'].includes(r.nature) && cle === null && vl !== null) || (['debit', 'credit'].includes(r.nature) && /^[67][0-9]{1,11}$/.test(cle ?? '') && vl === null);
        if (!coherent || !(r.page >= 1 && r.page <= 10000) || ![r.x, r.y, r.largeur, r.hauteur].every((v) => v >= 0 && v <= 1) || r.x + r.largeur > 1.0000001 || r.y + r.hauteur > 1.0000001) throw erreurBase('contrainte');
        if (vl !== null && !etat.valeursLues.some((v) => v.id === vl && v.document_id === doc)) throw erreurBase('valeur_lue_autre_document');
        if (vl !== null) etat.reperes.filter((a) => a.document_id === doc && !a.archive_le && a.nature === r.nature && a.valeur_lue_id !== null && a.valeur_lue_id !== vl).forEach(archiver);
        const actif = etat.reperes.find((a) => a.document_id === doc && !a.archive_le && a.nature === r.nature && a.cle === cle && a.valeur_lue_id === vl);
        if (actif) {
          if (actif.page === r.page && actif.x === r.x && actif.y === r.y && actif.largeur === r.largeur && actif.hauteur === r.hauteur) continue;
          archiver(actif);
        }
        etat.reperes.push({ id: randomUUID(), document_id: doc, valeur_lue_id: vl, nature: r.nature, cle, page: r.page, x: r.x, y: r.y, largeur: r.largeur, hauteur: r.hauteur, archive_le: null, ...stamp() });
        notes += 1;
      }
      return [{ r: { ok: true, notes, archives } }];
    },
    reperes_lire: ([doc, vl, comptes]) => lecture(etat.reperes
      .filter((r) => r.document_id === doc && !r.archive_le && etat.documents.find((d) => d.id === doc)?.etat === 'actif' && ((vl && r.valeur_lue_id === vl) || (r.valeur_lue_id === null && (comptes ?? []).includes(r.cle))))
      .sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x).map((r) => ({ nature: r.nature, page: r.page, x: String(r.x), y: String(r.y), largeur: String(r.largeur), hauteur: String(r.hauteur) }))),
    valeurs_lues_document: ([doc]) => lecture(etat.valeursLues.filter((v) => v.document_id === doc).sort((a, b) => b.ordre - a.ordre).map((v) => ({ id: v.id, ligne_id: v.ligne_id, mois: v.mois, montant: txt(v.montant), lecteur: v.lecteur }))),
    f_repondre_question: ([id, e, reponse]) => {
      verifVoie();
      if (!['repondue', 'sans_objet'].includes(e)) throw erreurBase('etat_refuse');
      if (!personne()) throw erreurBase('personne_requise');
      const q = etat.questions.find((x) => x.id === id); if (!q) throw erreurBase('question_introuvable');
      if (q.etat !== 'ouverte') throw erreurBase('question_deja_repondue');
      Object.assign(q, { etat: e, reponse: reponse ? JSON.parse(reponse) : null, repondu_le: horodatage(), repondu_par: session.utilisateur });
      return [{ r: { ok: true, avertissements: [] } }];
    },
  };
  for (const t of ['fichiers', 'rubriques', 'lignes', 'cases', 'valeurs_lues', 'changements', 'confirmations', 'documents', 'mois', 'gestes', 'questions', 'correspondances']) {
    H[`export_${t}`] = () => lecture(t === 'fichiers' ? etat.fichiers.map((f) => ({ ...f, taille: String(f.taille), cases_changees: f.cases_changees_client })) : t === 'cases' ? etat.lignes.flatMap((l) => Array.from({ length: 12 }, (_, i) => cases(l, i + 1)).filter((c) => c.connue).map((c) => ({ ...c, montant: txt(c.montant), valeur_lue: txt(c.valeur_lue) })))
      : (etat[t === 'valeurs_lues' ? 'valeursLues' : t] ?? []).map((r) => ({ ...r, ...(r.ancienne !== undefined ? { ancienne: txt(r.ancienne), nouvelle: txt(r.nouvelle) } : {}), ...(t === 'valeurs_lues' ? { montant: txt(r.montant) } : {}) })));
  }

  let verrou = Promise.resolve();   // une transaction à la fois (comme le verrou de ligne de la vraie base)
  async function ouvrir() {
    ouvertures += 1;
    if (panne === 'connexion') throw new ErreurConnexionBase('08006');
    let liberer = null;
    return {
      async interroger(sql, valeurs = []) {
        requetes.push({ sql, valeurs });
        if (sql === SQL_CATALOGUE_RELATIONS || sql === SQL_CATALOGUE_FONCTIONS) return { rows: [] };
        if (/^begin/.test(sql)) { const avant = verrou; verrou = new Promise((r) => { liberer = r; }); await avant; sauvegarde = structuredClone(etat); return { rows: [] }; }
        if (sql === 'commit') { sauvegarde = null; liberer?.(); liberer = null; return { rows: [] }; }
        if (sql === 'rollback') { if (sauvegarde) etat = sauvegarde; sauvegarde = null; liberer?.(); liberer = null; return { rows: [] }; }
        const r = /^set local role (\w+)/.exec(sql);
        if (r) { session.role = r[1]; return { rows: [] }; }
        if (sql.startsWith("select set_config('app.espace_id'")) { session.espace = valeurs[0]; session.utilisateur = valeurs[1]; session.par_ou = valeurs[4]; return { rows: [] }; }
        const cle = PAR_SQL.get(sql);
        if (!cle) throw new Error(`requête inattendue : ${sql.slice(0, 120)}`);
        if (panne === 'erreur_base' && cle === 'cases_connues') throw erreurBase('inconnu', '57014');
        const rows = H[cle](valeurs);
        return { rows, rowCount: rows.length };
      },
      liberer() { if (liberer) { if (sauvegarde) { etat = sauvegarde; sauvegarde = null; } liberer(); liberer = null; } },
    };
  }
  return { ouvrir, couts: () => etat.couts, mettrePanne: (p) => { panne = p; }, session, requetes, ouvertures: () => ouvertures, etat: () => etat, sqls: () => requetes.map((q) => q.sql), cases: (lid, m) => cases(ligne(lid), m) };
}
