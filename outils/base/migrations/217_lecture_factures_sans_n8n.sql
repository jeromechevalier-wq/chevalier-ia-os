-- 217 : LA LECTURE DES FACTURES N'A PLUS QU'UN CHEMIN, NOTRE CODE (26/12/2026). L'interrupteur `lecture_factures_moteur` de 058 ne propose plus « n8n ».
-- PAS ENCORE INSTALLÉE. À installer AVANT la mise en ligne du code qui va avec : sauvegarde, répétition à blanc, UNE transaction (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s').
-- Rejouable. Ne supprime rien. Modifie des données existantes : OUI, les seules lignes de réglage encore sur « n8n » (dans tous les espaces), une ligne au journal pour chacune.
-- Effet à annoncer : un espace qui était sur « n8n » (avec ou sans ligne) gagne « Joindre le PDF », la saisie à la main avec PDF et « oui, c'est la même facture » avec PDF.
-- Les fonctions des 128, 191 et 194 ne changent pas : elles lisent moteur_lecture_factures(). Un espace neuf n'a besoin de rien.
-- Retour arrière (avant la fusion du code seulement) : scripts/217-revenir.sql. Preuve : tests/217_lecture_sans_n8n.sql.
do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.reglages_lecture_factures') is null then
    raise exception '217 demande la migration 058 (lecture des factures) : installer 058 d''abord';
  end if;
  perform set_config('lock_timeout', '5s', true);
end $$;

-- 1. Les réglages déjà posés sur « n8n » passent à « notre_code », espace par espace ; la trace au journal (qui = « migration ») est écrite par le déclencheur du socle.
-- Espace par espace : la sécurité par ligne forcée s'applique aussi au compte propriétaire (Cloud SQL, sans superutilisateur) ; sans espace posé, il ne verrait aucune ligne.
do $$
declare v_e text; v_id uuid;
begin
  foreach v_e in array public.espaces_connus() loop
    perform set_config('app.espace_id', v_e, true);
    for v_id in select r.id from public.reglages_lecture_factures r where r.espace_id = v_e and r.lecture_factures_moteur = 'n8n' loop
      perform set_config('app.reglage_lecture_par_fonction', 'oui', true);
      update public.reglages_lecture_factures set lecture_factures_moteur = 'notre_code' where id = v_id;
      perform set_config('app.reglage_lecture_par_fonction', '', true);
    end loop;
  end loop;
  perform set_config('app.espace_id', '', true);
end $$;

-- 2. Le défaut, la liste fermée et la lecture du réglage : « notre_code », avec ou sans ligne.
alter table public.reglages_lecture_factures alter column lecture_factures_moteur set default 'notre_code';
create or replace function public.liste_moteurs_lecture() returns text[] language sql immutable parallel safe as $$ select array['notre_code']::text[] $$;
create or replace function public.moteur_lecture_factures() returns text
language sql stable as $$
  select coalesce((select r.lecture_factures_moteur from public.reglages_lecture_factures r
                    where r.espace_id = public.espace_courant() and r.archive_le is null
                    order by r.cree_le limit 1), 'notre_code')
$$;

-- 3. Le texte du registre (modèle, puis les espaces).
select public.structure_debut();
update public.registre_tables set explication = 'Le moteur qui lit les factures : notre code, seul chemin depuis le 26/12/2026. Au plus une ligne par espace.'
 where espace_id = public.espace_courant() and nom_table = 'reglages_lecture_factures';
select public.structure_fin();

select public.preparer_espaces();
do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
