-- Retour arrière de 217, AVANT la fusion du code qui va avec : remettre UN espace sur l'ancienne lecture, à la main.
-- Ne redonne JAMAIS « n8n » par défaut : ni la colonne, ni moteur_lecture_factures() (sans ligne, un espace reste sur « notre_code »). Ne fait que rouvrir la liste à deux valeurs
-- et, si un espace est nommé, poser SA ligne sur « n8n » (avec sa trace). Ne supprime rien. UNE transaction, compte propriétaire :
--   psql -X -1 -v ON_ERROR_STOP=1 -c "set app.espace_a_remettre = '<espace>'" -f 217-revenir.sql
create or replace function public.liste_moteurs_lecture() returns text[] language sql immutable parallel safe as $$ select array['n8n', 'notre_code']::text[] $$;

do $$
declare
  v_espace text := nullif(btrim(coalesce(current_setting('app.espace_a_remettre', true), '')), '');
  v_id uuid; v_avant text;
begin
  if v_espace is null then return; end if;   -- aucun espace nommé : la liste seule est rouverte
  perform set_config('app.utilisateur', 'migration', true);
  perform set_config('app.par_ou', 'migration', true);
  perform set_config('app.espace_id', v_espace, true);
  select r.id, r.lecture_factures_moteur into v_id, v_avant from public.reglages_lecture_factures r
    where r.espace_id = v_espace and r.archive_le is null order by r.cree_le limit 1 for update;
  if v_avant = 'n8n' then return; end if;
  perform set_config('app.reglage_lecture_par_fonction', 'oui', true);
  if v_id is null then
    insert into public.reglages_lecture_factures (lecture_factures_moteur) values ('n8n') returning id into v_id;
  else
    update public.reglages_lecture_factures set lecture_factures_moteur = 'n8n' where id = v_id;
  end if;
  perform set_config('app.reglage_lecture_par_fonction', '', true);
  perform public.journaliser_modification('reglages_lecture_factures', v_id, case when v_avant is null then 'creation' else 'modification' end, 'migration', null::uuid,
    case when v_avant is not null then jsonb_build_object('lecture_factures_moteur', v_avant) end, jsonb_build_object('lecture_factures_moteur', 'n8n'));
  perform set_config('app.espace_id', '', true);
end $$;
