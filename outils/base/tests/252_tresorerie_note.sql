-- 252 : LA « NOTE » D'UNE LIGNE DE LA TRÉSORERIE (migration 252). Données INVENTÉES seulement (espace-a, alice@exemple.test dans la liste, « Fournisseur A », montants à partir de 100 €).
-- Chaque message d'erreur commence par le numéro du critère de la recette (N1 à N8).
\ir aides.inc
select pg_temp.loin_de_minuit();

create or replace function pg_temp.devant(p_espace text, p_qui text) returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, p_qui);
  perform set_config('app.par_ou', 'ecran', false);
end $$;
create or replace function pg_temp.facture(p_num text, p_ttc numeric) returns uuid language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_f uuid;
begin
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values ('Fournisseur A', p_num, date '2026-11-02', p_ttc, 0, p_ttc, 'facture', jsonb_build_object('numero', p_num, 'fournisseur', jsonb_build_object('siren', pg_temp.siren('7400001'))))
  returning id into v_f;
  perform pg_temp.redevenir(v_role, v_qui);
  return v_f;
end $$;
create or replace function pg_temp.note(p_ligne uuid) returns text language sql as $$ select note from public.tresorerie_lignes where id = p_ligne $$;
create or replace function pg_temp.histo(p_ligne uuid) returns public.tresorerie_historique language sql as $$
  select h.* from public.tresorerie_historique h where h.ligne_id = p_ligne and h.action = 'corriger' order by h.ordre desc limit 1 $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

select pg_temp.entrer('espace-a', 'migration');
insert into public.tresorerie_acces (utilisateur) values ('alice@exemple.test');
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');

do $$
declare v_s uuid; v_l uuid; v_a uuid; v_f uuid; v_e uuid; v_old uuid; v_avant record; v_parts jsonb;
begin
  v_s := (public.tresorerie_creer_societe('Société A', 'fournisseur') ->> 'id')::uuid;
  v_l := (public.tresorerie_ajouter_ligne(v_s, 'F-252', public.tresorerie_aujourdhui(), 600, false, public.tresorerie_aujourdhui() + 5, 'virement', false) ->> 'id')::uuid;

  -- Une correction faite « avant 252 » (sans note dans son « avant »), à défaire plus loin.
  perform public.tresorerie_corriger_ligne(v_l, '{"montant_ttc": 700}');
  v_old := (pg_temp.histo(v_l)).id;
  perform pg_temp.egal((pg_temp.histo(v_l)).avant -> 'ligne' ? 'note', false, 'N7 : une correction sans note ne parle pas de la note');

  -- N1 : saisie, espaces retirés autour.
  perform public.tresorerie_corriger_ligne(v_l, jsonb_build_object('note', '  Situation de chantier n° 5  '));
  perform pg_temp.egal(pg_temp.note(v_l), 'Situation de chantier n° 5', 'N1 : note enregistrée');
  perform pg_temp.egal((pg_temp.histo(v_l)).avant -> 'ligne' ->> 'note', null::text, 'N7 : ancienne note (vide)');
  perform pg_temp.egal((pg_temp.histo(v_l)).apres ->> 'note', 'Situation de chantier n° 5', 'N7 : nouvelle note');
  perform public.tresorerie_corriger_ligne(v_l, jsonb_build_object('note', 'Situation 6'));
  perform pg_temp.egal((pg_temp.histo(v_l)).avant -> 'ligne' ->> 'note', 'Situation de chantier n° 5', 'N7 : l''ancienne note est gardée');
  -- Défaire rend l'ancienne.
  perform public.tresorerie_defaire((pg_temp.histo(v_l)).id);
  perform pg_temp.egal(pg_temp.note(v_l), 'Situation de chantier n° 5', 'N7 : « Défaire » rend l''ancienne note');

  -- N2 : 300 passe, 301 est refusé et rien n'est écrit (accents et signes comptés en caractères).
  perform public.tresorerie_corriger_ligne(v_l, jsonb_build_object('note', repeat('é', 300)));
  perform pg_temp.egal(char_length(pg_temp.note(v_l)), 300, 'N2 : 300 caractères acceptés');
  perform pg_temp.doit_echouer(format($q$select public.tresorerie_corriger_ligne(%L, jsonb_build_object('note', repeat('é', 301), 'montant_ttc', 999))$q$, v_l), 'note_trop_longue');
  perform pg_temp.egal((select montant_ttc from public.tresorerie_lignes where id = v_l), 700.00::numeric, 'N2 : rien n''est écrit');
  perform pg_temp.egal(char_length(pg_temp.note(v_l)), 300, 'N2 : la note d''avant reste');

  -- N3 : vide = nulle (chaîne vide, espaces, null), sans rien changer d'autre.
  perform public.tresorerie_corriger_ligne(v_l, '{"note": "   "}');
  perform pg_temp.egal(pg_temp.note(v_l), null::text, 'N3 : des espaces = pas de note');
  perform public.tresorerie_corriger_ligne(v_l, '{"note": "Un mot"}');
  perform public.tresorerie_corriger_ligne(v_l, '{"note": null}');
  perform pg_temp.egal(pg_temp.note(v_l), null::text, 'N3 : null vide la note');
  perform pg_temp.egal((select montant_ttc::text || '|' || numero from public.tresorerie_lignes where id = v_l), '700.00|F-252', 'N3 : rien d''autre ne change');

  -- N5 : découpée en 6, la note reste sur la ligne ; on la corrige aussi sur une ligne à plusieurs parts et payée.
  perform public.tresorerie_corriger_ligne(v_l, '{"note": "Partagée"}');
  select jsonb_agg(jsonb_build_object('montant', case when i < 6 then 116.66 else 116.70 end, 'date', (public.tresorerie_aujourdhui() + i * 30)::text)) into v_parts from generate_series(1, 6) i;
  perform public.tresorerie_decouper(v_l, v_parts);
  perform pg_temp.egal((select count(*)::int || '|' || count(distinct l.note) || '|' || min(l.note) from public.tresorerie_v_echeances v join public.tresorerie_lignes l on l.id = v.ligne_id where v.ligne_id = v_l),
    '6|1|Partagée', 'N5 : la note sur les 6 parts');
  select e.id into v_e from public.tresorerie_echeances e where e.ligne_id = v_l and e.remplacee_le is null order by e.rang limit 1;
  perform public.tresorerie_regler(v_e, public.tresorerie_aujourdhui(), 'virement');
  perform public.tresorerie_corriger_ligne(v_l, '{"note": "Après paiement"}');
  perform pg_temp.egal(pg_temp.note(v_l), 'Après paiement', 'N5 : ligne payée et découpée : la note se corrige');

  -- N8 : une ligne des Achats : la note s'enregistre, la facture est inchangée, les champs des Achats restent refusés.
  v_f := pg_temp.facture('FA-252', 100);
  v_a := (public.tresorerie_ajouter_ligne_facture(v_f) ->> 'id')::uuid;
  select to_jsonb(f) as j into v_avant from public.factures f where f.id = v_f;
  perform public.tresorerie_corriger_ligne(v_a, '{"note": "Chantier B"}');
  perform pg_temp.egal(pg_temp.note(v_a), 'Chantier B', 'N8 : note enregistrée sur la ligne des Achats');
  perform pg_temp.egal((select to_jsonb(f) from public.factures f where f.id = v_f), v_avant.j, 'N8 : facture inchangée');
  perform pg_temp.doit_echouer(format($q$select public.tresorerie_corriger_ligne(%L, '{"numero": "X", "note": "n"}')$q$, v_a), 'champ_achats');

  -- Défaire une vieille correction (sans « note » dans son « avant ») n'efface pas la note.
  v_l := (public.tresorerie_ajouter_ligne(v_s, 'F-253', public.tresorerie_aujourdhui(), 100, false, public.tresorerie_aujourdhui() + 5, null, false) ->> 'id')::uuid;
  perform public.tresorerie_corriger_ligne(v_l, '{"montant_ttc": 150}');
  v_old := (pg_temp.histo(v_l)).id;
  update public.tresorerie_lignes set note = 'Gardée' where id = v_l and false;   -- (rien : la table ne s'écrit que par les boutons)
  perform pg_temp.egal((pg_temp.histo(v_l)).avant -> 'ligne' ? 'note', false, 'N7 : ancien « avant » sans note');
  perform set_config('app.tresorerie_porte', '1', false);
  update public.tresorerie_lignes set note = 'Gardée' where id = v_l;
  perform set_config('app.tresorerie_porte', '', false);
  perform public.tresorerie_defaire(v_old);
  perform pg_temp.egal((select montant_ttc::text || '|' || note from public.tresorerie_lignes where id = v_l), '100.00|Gardée', 'N7 : défaire une vieille correction n''efface pas la note');
end $$;

-- La règle de la colonne : jamais vide, jamais d'espaces autour, 300 au plus (même pour une écriture directe par la porte).
do $$
declare v_l uuid; v_q text;
begin
  select id into v_l from public.tresorerie_lignes where numero = 'F-253';
  perform set_config('app.tresorerie_porte', '1', false);
  foreach v_q in array array['''''', ''' x''', 'repeat(''a'', 301)'] loop
    begin
      execute format('update public.tresorerie_lignes set note = %s where id = %L', v_q, v_l);
      raise exception 'N2 : la règle de la colonne aurait dû refuser %', v_q;
    exception when check_violation then null;
    end;
  end loop;
  perform set_config('app.tresorerie_porte', '', false);
end $$;
reset role;

-- ------------------------------------------------------------------ N° et date de facture d'un mouvement saisi à la main (30/12/2026) : « Corriger » les pose, les vide, « Défaire » les remet.
select pg_temp.devant('espace-a', 'alice@exemple.test');
set role porte;
do $$
declare v_f uuid; v_o uuid; v_m uuid; v_a uuid; v_d date := public.tresorerie_aujourdhui();
  v_lire text := 'select coalesce(numero, ''-'') || ''|'' || coalesce(date_piece::text, ''-'') from public.tresorerie_lignes where id = $1'; v_vu text;
begin
  v_f := pg_temp.facture('FA-NUM', 100);
  perform public.crmsql_poser_etiquettes_protegees();
  v_o := public.crmsql_creer_organisation('Organisation A', null, null, null, null, null, null, null, null,
           array[(select e.id from public.crmsql_etiquettes e where e.code = 'organisme')], false, 'alice@exemple.test');
  v_m := (public.tresorerie_ajouter_mouvement('fournisseur', null, null, v_o, 100, v_d + 5) ->> 'id')::uuid;
  perform public.tresorerie_corriger_ligne(v_m, jsonb_build_object('numero', 'F-900', 'date_piece', v_d - 2));
  execute v_lire into v_vu using v_m;
  perform pg_temp.egal(v_vu, 'F-900|' || (v_d - 2)::text, 'spec 1 : numéro et date posés sur un mouvement saisi');
  perform public.tresorerie_corriger_ligne(v_m, '{"numero": null, "date_piece": null}');
  execute v_lire into v_vu using v_m;
  perform pg_temp.egal(v_vu, '-|-', 'spec 3 : numéro et date vidés');
  perform pg_temp.egal((pg_temp.histo(v_m)).avant -> 'ligne' ->> 'numero', 'F-900', 'spec 3 : l''historique garde l''ancien numéro');
  perform public.tresorerie_defaire((pg_temp.histo(v_m)).id);
  execute v_lire into v_vu using v_m;
  perform pg_temp.egal(v_vu, 'F-900|' || (v_d - 2)::text, 'spec 3 : « Défaire » remet numéro et date');
  -- Ligne venue des Achats : la facture fait foi (spec 4).
  v_a := (public.tresorerie_ajouter_ligne_facture(v_f) ->> 'id')::uuid;
  perform pg_temp.doit_echouer(format($q$select public.tresorerie_corriger_ligne(%L, '{"numero": "X"}')$q$, v_a), 'champ_achats');
  perform pg_temp.doit_echouer(format($q$select public.tresorerie_corriger_ligne(%L, '{"date_piece": null}')$q$, v_a), 'champ_achats');
end $$;
reset role;
