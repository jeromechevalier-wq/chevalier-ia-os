-- 199 : LE MONTANT PAYÉ NE CHANGE PLUS (migration 199, T60 lot A). Données INVENTÉES seulement (espace-a, alice@exemple.test dans la liste, « Fournisseur A », montants à partir de 100 €).
-- Chaque message d'erreur commence par le numéro du critère (C1 à C16). Ces tests ne font PAS partie de la coche GitHub « Tests » : « node outils/base/tester.js » puis « --comme-cloudsql ».
\ir aides.inc
select pg_temp.loin_de_minuit();

-- ------------------------------------------------------------------ Aides
create or replace function pg_temp.devant(p_espace text, p_qui text, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, p_qui);
  perform set_config('app.par_ou', coalesce(p_par_ou, ''), false);
end $$;
-- routine(espace) : ce que fait la porte pour la routine du pont (personne et « par où » = robot:routine).
create or replace function pg_temp.routine(p_espace text) returns void language plpgsql as $$
begin
  perform pg_temp.devant(p_espace, 'robot:routine', 'robot:routine');
end $$;
create or replace function pg_temp.ouvrir(p_espace text, p_qui text) returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, 'migration');
  insert into public.tresorerie_acces (utilisateur) values (p_qui);
end $$;
create or replace function pg_temp.id_de(p jsonb) returns uuid language sql as $$ select (p ->> 'id')::uuid $$;
-- facture(nom, numéro, TTC, type, échéance lue, date de la facture) : une facture d'Achats, écrite par le robot (comme la vraie arrivée), dans l'espace de la séance.
create or replace function pg_temp.facture(p_nom text, p_num text, p_ttc numeric, p_type text, p_echeance text default null, p_date date default date '2026-11-02') returns uuid
language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_f uuid;
begin
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values (p_nom, p_num, p_date, p_ttc, case when p_ttc is null then null else 0 end, p_ttc, p_type,
          jsonb_strip_nulls(jsonb_build_object('numero', p_num, 'echeance', p_echeance, 'fournisseur', jsonb_build_object('siren', pg_temp.siren('7400001')))))
  returning id into v_f;
  -- M5 : le contrôle (a) ignore les factures arrivées depuis moins de 10 minutes : la facture « arrive » ici il y a 11 minutes (jamais de quoi changer de jour).
  reset role;
  alter table public.factures_identite disable trigger aa_socle_qui_et_quand;   -- ce déclencheur fige cree_le : on le coupe le temps de reculer l'heure d'arrivée
  update public.factures_identite set cree_le = cree_le - interval '11 minutes' where id = v_f;
  alter table public.factures_identite enable trigger aa_socle_qui_et_quand;
  perform pg_temp.redevenir(v_role, v_qui);
  return v_f;
end $$;
-- lecture_tardive(facture, échéance) : la lecture arrive APRÈS la ligne : un nouveau scan, que la vue factures affiche (le dernier tant que la facture n'est pas décidée).
create or replace function pg_temp.lecture_tardive(p_facture uuid, p_echeance text) returns void language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur');
begin
  perform pg_temp.robot('n8n');
  insert into public.factures_scans (source_nom, source_ref, facture_id, fournisseur, numero, date_facture, montant_ttc, type_document, extraction)
  select 'relecture', 'relecture-' || gen_random_uuid()::text, p_facture, f.fournisseur, f.numero, f.date_facture, f.montant_ttc, f.type_document,
         jsonb_strip_nulls(jsonb_build_object('numero', f.numero, 'echeance', p_echeance, 'fournisseur', jsonb_build_object('siren', pg_temp.siren('7400001'))))
    from public.factures f where f.id = p_facture;
  perform pg_temp.redevenir(v_role, v_qui);
end $$;
-- La première échéance active d'une ligne, et la ligne vue par l'écran.
create or replace function pg_temp.ech(p_ligne uuid) returns public.tresorerie_echeances language sql as $$
  select e.* from public.tresorerie_echeances e where e.ligne_id = p_ligne and e.remplacee_le is null order by e.rang limit 1 $$;
create or replace function pg_temp.montant_vu(p_ligne uuid) returns numeric language sql as $$
  select v.montant from public.tresorerie_v_echeances v where v.ligne_id = p_ligne order by v.rang limit 1 $$;
create or replace function pg_temp.nb_ecarts(p_ligne uuid) returns integer language sql as $$
  select count(*)::int from public.tresorerie_v_ecarts_payes x where x.ligne_id = p_ligne $$;
-- « Note » : montant_regle|avoir_regle de la première échéance, « – » si rien.
create or replace function pg_temp.note(p_ligne uuid) returns text language sql as $$
  select coalesce((pg_temp.ech(p_ligne)).montant_regle::text || '|' || (pg_temp.ech(p_ligne)).avoir_regle::text, '-') $$;
-- corriger(facture, montant, type) : une correction dans les Achats (vue factures), comme la fiche de la facture.
create or replace function pg_temp.corriger(p_facture uuid, p_ttc numeric, p_type text default null) returns void language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur');
begin
  reset role;
  perform set_config('app.utilisateur', 'bob@exemple.test', false);
  update public.factures set montant_ttc = p_ttc, montant_ht = p_ttc, type_document = coalesce(p_type, type_document) where id = p_facture;
  perform pg_temp.redevenir(v_role, v_qui);
end $$;
create or replace function pg_temp.id(p_cle text) returns uuid language plpgsql as $$ begin return (select id from t199 where cle = p_cle); end $$;
create or replace function pg_temp.pay(p_cle text) returns void language plpgsql as $$
begin perform public.tresorerie_regler((pg_temp.ech(pg_temp.id(p_cle))).id, public.tresorerie_aujourdhui(), 'cheque'); end $$;
create or replace function pg_temp.dernier(p_ligne uuid, p_action text) returns public.tresorerie_historique language sql as $$
  select h.* from public.tresorerie_historique h where h.ligne_id = p_ligne and h.action = p_action order by h.ordre desc limit 1 $$;
create or replace function pg_temp.essai(p_sql text) returns text language plpgsql as $$
declare v text;
begin
  begin execute p_sql; exception when others then get stacked diagnostics v = pg_exception_detail; return 'refus:' || coalesce(nullif(v, ''), sqlstate); end;
  return 'fait';
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Mise en place
select pg_temp.ouvrir('espace-a', 'alice@exemple.test');
select pg_temp.entrer('espace-a', 'bob@exemple.test');
create temp table t199 (cle text primary key, id uuid);
grant select, insert, update on t199 to public;
do $$
begin
  insert into t199 values
    ('f1', pg_temp.facture('Fournisseur A', 'FA-1', 1200, 'facture')), ('f2', pg_temp.facture('Fournisseur A', 'FA-2', 1150, 'facture')),
    ('f3', pg_temp.facture('Fournisseur A', 'FA-3', null, 'facture')), ('f4', pg_temp.facture('Fournisseur A', 'FA-4', 300, 'facture')),
    ('f5', pg_temp.facture('Fournisseur A', 'FA-5', 500, 'facture')), ('f6', pg_temp.facture('Fournisseur A', 'FA-6', 600, 'facture'));
end $$;
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare k text; s uuid;
begin
  foreach k in array array['f1', 'f2', 'f3', 'f4', 'f5', 'f6'] loop
    insert into t199 values ('a_' || k, pg_temp.id_de(public.tresorerie_ajouter_ligne_facture(pg_temp.id(k))));
  end loop;
  perform public.tresorerie_saisir_solde(5000, public.tresorerie_aujourdhui());
end $$;

-- ------------------------------------------------------------------ C1 à C4, C7 : payer note le montant ; une correction ne le change plus ; l'écart est dit
do $$
declare a uuid := pg_temp.id('a_f1'); s_avant numeric; p_avant numeric; h public.tresorerie_historique;
begin
  perform pg_temp.egal(pg_temp.note(a), '-', 'C1 : à payer : rien de noté');
  perform pg_temp.pay('a_f1');
  perform pg_temp.egal(pg_temp.note(a), '1200.00|false', 'C1 : payée : 1 200 € et « facture » notés');
  h := pg_temp.dernier(a, 'regler');
  perform pg_temp.egal((h.apres ->> 'montant_regle')::numeric, 1200::numeric, 'C1 : l''historique porte le montant noté');
  perform pg_temp.egal(h.avant ? 'montant_regle', false, 'C1 : rien avant la première coche');
  perform pg_temp.egal(pg_temp.nb_ecarts(a), 0, 'C3 : pas d''écart tant que la facture n''a pas bougé');
  s_avant := (select solde_calcule from public.tresorerie_v_prevision);
  p_avant := (select paye_depuis from public.tresorerie_v_prevision);
  perform pg_temp.corriger(pg_temp.id('f1'), 1100);
  perform pg_temp.egal(pg_temp.montant_vu(a), 1200::numeric, 'C2 : la facture est corrigée à 1 100 € : le montant payé reste 1 200 €');
  perform pg_temp.egal((select montant_signe from public.tresorerie_v_echeances where ligne_id = a), -1200::numeric, 'C2 : montant signé inchangé');
  perform pg_temp.egal((select montant_piece from public.tresorerie_v_echeances where ligne_id = a), 1100::numeric, 'C2 : le montant de la pièce suit les Achats');
  perform pg_temp.egal((select solde_calcule from public.tresorerie_v_prevision), s_avant, 'C2 : le solde calculé ne bouge pas');
  perform pg_temp.egal((select paye_depuis from public.tresorerie_v_prevision), p_avant, 'C2 : « payé depuis » ne bouge pas');
  perform pg_temp.egal((select montant_paye::text || '|' || total_ligne || '|' || montant_facture || '|' || ecart || '|' || nb_parts || '|' || sens_change
                          from public.tresorerie_v_ecarts_payes where ligne_id = a), '1200.00|1200.00|1100.00|100.00|1|false', 'C4 : l''écart dit payé, facture et différence');
  perform pg_temp.corriger(pg_temp.id('f1'), 1200);
  perform pg_temp.egal(pg_temp.nb_ecarts(a), 0, 'C7 : la facture revient à 1 200 € : plus d''alerte');
  -- Une échéance à payer suit toujours la facture.
  perform pg_temp.corriger(pg_temp.id('f4'), 350);
  perform pg_temp.egal(pg_temp.montant_vu(pg_temp.id('a_f4')), 350::numeric, 'C2 : à payer : le montant suit la facture');
  perform pg_temp.egal(pg_temp.nb_ecarts(pg_temp.id('a_f4')), 0, 'C3 : à payer : jamais d''écart');
end $$;

-- ------------------------------------------------------------------ C9, C10 : la facture devient un avoir, puis n'a plus de montant
do $$
declare a uuid := pg_temp.id('a_f1');
begin
  perform pg_temp.corriger(pg_temp.id('f1'), 1200, 'avoir');
  perform pg_temp.egal((select avoir::text || '|' || montant_signe from public.tresorerie_v_echeances where ligne_id = a), 'false|-1200.00', 'C9 : devenue un avoir : la ligne payée garde son sens');
  perform pg_temp.egal((select sens_change from public.tresorerie_v_ecarts_payes where ligne_id = a), true, 'C9 : et l''écart le dit');
  perform pg_temp.corriger(pg_temp.id('f1'), null, 'facture');
  perform pg_temp.egal(pg_temp.montant_vu(a), 1200::numeric, 'C10 : plus de montant sur la facture : le montant payé reste');
  perform pg_temp.egal((select sans_montant from public.tresorerie_v_echeances where ligne_id = a), false, 'C10 : la ligne payée n''est pas « sans montant »');
  perform pg_temp.egal((select (montant_facture is null)::text || '|' || (ecart is null)::text from public.tresorerie_v_ecarts_payes where ligne_id = a), 'true|true', 'C10 : alerte « plus de montant », sans écart calculé');
  perform pg_temp.corriger(pg_temp.id('f1'), 1200);
end $$;

-- ------------------------------------------------------------------ C8 : en plusieurs parts, on compare le total des parts à la facture
do $$
declare a uuid := pg_temp.id('a_f2'); d date := public.tresorerie_aujourdhui(); v jsonb;
begin
  perform public.tresorerie_decouper(a, jsonb_build_array(jsonb_build_object('date', (d + 5)::text, 'montant', 1000), jsonb_build_object('date', (d + 35)::text, 'montant', 150)));
  perform pg_temp.pay('a_f2');
  perform pg_temp.egal(pg_temp.note(a), '1000.00|false', 'C8 : une part payée note le montant de la part');
  perform pg_temp.egal(pg_temp.nb_ecarts(a), 0, 'C8 : 1 000 + 150 = 1 150 : pas d''écart');
  perform pg_temp.corriger(pg_temp.id('f2'), 1000);
  perform pg_temp.egal((select montant_paye::text || '|' || total_ligne || '|' || montant_facture || '|' || ecart || '|' || nb_parts from public.tresorerie_v_ecarts_payes where ligne_id = a),
    '1000.00|1150.00|1000.00|150.00|2', 'C8 : parts 1 150 €, facture 1 000 € : écart de 150 €');
  v := public.tresorerie_redecouper_reste(a, '[{"montant": 100}]');
  perform pg_temp.egal(jsonb_array_length(coalesce(v -> 'avertissements', '[]'::jsonb)), 1, 'C8 : redécouper compte la part payée à son montant noté (1 000 + 100 contre 1 000 : un avertissement)');
end $$;

-- ------------------------------------------------------------------ C5, C6 : remettre à payer, repayer, défaire
do $$
declare a uuid := pg_temp.id('a_f5');
begin
  perform pg_temp.pay('a_f5');
  perform public.tresorerie_remettre_a_payer((pg_temp.ech(a)).id);
  perform pg_temp.egal(pg_temp.note(a), '-', 'C5 : remise à payer : plus de montant noté');
  perform pg_temp.egal(((pg_temp.dernier(a, 'remettre_a_payer')).avant ->> 'montant_regle')::numeric, 500::numeric, 'C5 : l''historique garde le montant d''avant');
  perform pg_temp.corriger(pg_temp.id('f5'), 450);
  perform pg_temp.egal(pg_temp.montant_vu(a), 450::numeric, 'C5 : de nouveau à payer : le montant suit la facture');
  perform public.tresorerie_defaire((pg_temp.dernier(a, 'remettre_a_payer')).id);
  perform pg_temp.egal(pg_temp.note(a), '500.00|false', 'C6 : « Défaire » le « Remettre à payer » rend le montant d''avant (500), pas celui du jour (450)');
  perform public.tresorerie_remettre_a_payer((pg_temp.ech(a)).id);
  perform pg_temp.pay('a_f5');
  perform pg_temp.egal(pg_temp.note(a), '450.00|false', 'C5 : repayée : le montant du jour');
  perform public.tresorerie_defaire((pg_temp.dernier(a, 'regler')).id);
  perform pg_temp.egal(pg_temp.note(a), '-', 'C6 : défaire la coche : à payer, rien de noté');
end $$;

-- ------------------------------------------------------------------ C13, C14, C6 : la routine note le montant d'une facture payée sans montant, une seule fois, et « Défaire » marche encore
do $$
declare a uuid := pg_temp.id('a_f3');
begin
  perform pg_temp.pay('a_f3');
  perform pg_temp.egal(pg_temp.note(a), '-', 'C13 : montant inconnu au paiement : rien de noté');
  perform public.tresorerie_regler((pg_temp.ech(a)).id, public.tresorerie_aujourdhui() - 1, 'virement');   -- correction de la date (payée avant et après)
end $$;
select pg_temp.routine('espace-a');
do $$ begin perform pg_temp.egal((select count(*)::int from public.tresorerie_pont_a_figer()), 0, 'C13 : montant inconnu : rien à noter'); end $$;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$ begin perform pg_temp.corriger(pg_temp.id('f3'), 700); end $$;
select pg_temp.routine('espace-a');
do $$
declare a uuid := pg_temp.id('a_f3'); v jsonb; e uuid;
begin
  perform pg_temp.egal((select string_agg(cible_id::text, ',') from public.tresorerie_pont_a_figer()), a::text, 'C13 : la seule ligne à noter (ni les autres payées déjà notées, ni les à payer)');
  -- C14 : la routine ne peut rien écrire d'autre que le montant de la facture, sur une échéance payée et active.
  perform public.tresorerie_entrer_pont();
  e := (pg_temp.ech(a)).id;
  perform pg_temp.egal(pg_temp.essai(format('update public.tresorerie_echeances set montant_regle = 999, avoir_regle = false where id = %L', e)), 'refus:pont_borne', 'C14 : un autre montant que la facture : refusé');
  perform pg_temp.egal(pg_temp.essai(format('update public.tresorerie_echeances set montant_regle = 700, avoir_regle = true where id = %L', e)), 'refus:pont_borne', 'C14 : un autre sens : refusé');
  perform pg_temp.egal(pg_temp.essai(format('update public.tresorerie_echeances set montant_regle = 700, avoir_regle = false, moyen = %L where id = %L', 'cb', e)), 'refus:pont_borne', 'C14 : rien d''autre avec le montant');
  perform pg_temp.egal(pg_temp.essai(format('update public.tresorerie_echeances set montant_regle = 350, avoir_regle = false where id = %L', (pg_temp.ech(pg_temp.id('a_f4'))).id)), 'refus:pont_borne', 'C14 : échéance non payée : refusé');
  perform pg_temp.egal(pg_temp.essai(format('update public.tresorerie_echeances set montant_regle = 999 where id = %L', (pg_temp.ech(pg_temp.id('a_f1'))).id)), 'refus:montant_regle_fige', 'C14 : un montant déjà noté ne change pas (voie de la routine)');
  perform public.tresorerie_sortir();
  v := public.tresorerie_pont_figer(a);
  perform pg_temp.egal((v ->> 'fait') || '|' || (v ->> 'nb') || '|' || (v ->> 'corrigees_apres'), 'true|1|1', 'C13 : une échéance notée, corrigée après le paiement');
  v := public.tresorerie_pont_figer(a);
  perform pg_temp.egal((v ->> 'fait') || '|' || (v ->> 'nb'), 'false|0', 'C13 : un second passage ne fait rien');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_pont_a_figer()), 0, 'C13 : plus rien à noter');
end $$;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare a uuid := pg_temp.id('a_f3'); h public.tresorerie_historique; e uuid;
begin
  perform pg_temp.egal(pg_temp.note(a), '700.00|false', 'C13 : noté');
  h := pg_temp.dernier(a, 'figer_montant');
  perform pg_temp.egal(h.qui || '|' || (h.apres ->> 'corrigee_apres') || '|' || (h.apres ->> 'montant_regle'), 'robot:routine|true|700.00', 'C13 : l''historique dit la routine, le montant et « corrigée après »');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_historique where ligne_id = a and action = 'figer_montant'), 1, 'C13 : une seule ligne d''historique');
  e := (pg_temp.ech(a)).id;
  perform public.tresorerie_entrer();
  perform pg_temp.egal(pg_temp.essai(format('update public.tresorerie_echeances set montant_regle = 999 where id = %L', e)), 'refus:montant_regle_fige', 'C14 : voie de l''écran : le montant noté ne change pas');
  perform public.tresorerie_sortir();
  -- « Défaire » la correction de date faite AVANT le passage de la routine : accepté, et le montant noté reste.
  h := pg_temp.dernier(a, 'regler');
  perform public.tresorerie_defaire(h.id);
  perform pg_temp.egal(pg_temp.note(a), '700.00|false', 'C6 : défaire une correction de date après la routine : le montant noté reste, aucun refus');
  perform pg_temp.egal((pg_temp.ech(a)).regle_le, public.tresorerie_aujourdhui(), 'C6 : la date d''avant est rendue');
end $$;

-- ------------------------------------------------------------------ C13 : ligne retirée : jamais notée ; ligne figée par une personne : notée
do $$
declare a uuid := pg_temp.id('a_f6');
begin
  perform pg_temp.corriger(pg_temp.id('f6'), null);
  perform pg_temp.pay('a_f6');
  perform pg_temp.corriger(pg_temp.id('f6'), 650);
  perform public.tresorerie_retirer_ligne(a, 'Essai');
end $$;
select pg_temp.routine('espace-a');
do $$
declare v jsonb;
begin
  perform pg_temp.egal((select count(*)::int from public.tresorerie_pont_a_figer()), 0, 'C13 : une ligne retirée n''est pas dans la liste');
  v := public.tresorerie_pont_figer(pg_temp.id('a_f6'));
  perform pg_temp.egal(v ->> 'fait', 'false', 'C13 : ni notée');
end $$;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$ begin perform public.tresorerie_remettre_ligne(pg_temp.id('a_f6')); end $$;
reset role;

-- ------------------------------------------------------------------ C16 : le retour arrière (deux fois), puis 199 : les montants notés sont intacts
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/199-revenir.sql
\ir ../scripts/199-revenir.sql
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal(to_regclass('public.tresorerie_v_ecarts_payes') is null, true, 'C16 : plus de vue des écarts');
  perform pg_temp.corriger(pg_temp.id('f3'), 750);
  perform pg_temp.egal(pg_temp.montant_vu(pg_temp.id('a_f3')), 750::numeric, 'C16 : revenu : le montant suit de nouveau la facture');
  perform pg_temp.egal(pg_temp.note(pg_temp.id('a_f3')), '700.00|false', 'C16 : la valeur notée reste dans la colonne');
  perform pg_temp.pay('a_f4');
  perform pg_temp.egal(pg_temp.note(pg_temp.id('a_f4')), '350.00|false', 'C16 : un paiement fait pendant le retour arrière est noté quand même');
end $$;
select pg_temp.routine('espace-a');
do $$ begin perform pg_temp.egal((select count(*)::int from public.tresorerie_pont_a_figer()), 0, 'C16 : la routine passe sans rien noter et sans refus'); end $$;
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/199_tresorerie_montant_paye_fige.sql
\ir ../migrations/199_tresorerie_montant_paye_fige.sql
\ir ../migrations/252_tresorerie_note.sql   -- APRÈS un rejeu de 199 : rejouer 252 (il reprend « Défaire »)
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal(pg_temp.montant_vu(pg_temp.id('a_f3')), 700::numeric, 'C16 : 199 réinstallée : le montant payé est retrouvé');
  perform pg_temp.egal(pg_temp.nb_ecarts(pg_temp.id('a_f3')), 1, 'C16 : et l''alerte');
end $$;
select pg_temp.routine('espace-a');
do $$ begin perform pg_temp.egal((select count(*)::int from public.tresorerie_pont_a_figer()), 1, 'C16 : la routine retrouve son vrai corps (la ligne remise, payée sans montant noté)'); end $$;
reset role;

-- ------------------------------------------------------------------ Droits : porte seulement sur les objets neufs
do $$
declare f text; r text;
begin
  foreach f in array array['public.tresorerie_montant_du_jour(uuid)', 'public.tresorerie_pont_a_figer(timestamptz,uuid,integer)', 'public.tresorerie_pont_figer(uuid)'] loop
    foreach r in array array['porte', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
      perform pg_temp.egal(has_function_privilege(r, f, 'execute'), r = 'porte', 'C14 : ' || f || ' pour ' || r);
    end loop;
  end loop;
  foreach r in array array['porte', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    perform pg_temp.egal(has_table_privilege(r, 'public.tresorerie_v_ecarts_payes', 'select'), r = 'porte', 'C14 : la vue des écarts pour ' || r);
  end loop;
  perform pg_temp.egal(has_table_privilege('porte', 'public.tresorerie_v_ecarts_payes', 'insert'), false, 'C14 : lecture seule');
end $$;
