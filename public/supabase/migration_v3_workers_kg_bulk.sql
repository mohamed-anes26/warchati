-- 1. إضافة رقم العامل لكل مستخدم (يسمح بأرقام غير متتالية ويمنع التكرار)
alter table public.workers
add column if not exists worker_number integer;

with numbered_workers as (
  select
    id,
    row_number() over (partition by user_id order by created_at asc, id asc) as seq_num
  from public.workers
  where worker_number is null
)
update public.workers w
set worker_number = n.seq_num
from numbered_workers n
where w.id = n.id;

alter table public.workers
alter column worker_number set not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'workers_worker_number_positive'
  ) then
    alter table public.workers
    add constraint workers_worker_number_positive check (worker_number > 0);
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'workers_user_worker_number_unique'
  ) then
    alter table public.workers
    add constraint workers_user_worker_number_unique unique (user_id, worker_number);
  end if;
end $$;

-- 2. إضافة الكيلوغرامات (حتى منزلتين عشريتين) واعتبار السجلات القديمة 0
alter table public.production_entries
add column if not exists kilograms numeric(10,2) not null default 0;

update public.production_entries
set kilograms = 0
where kilograms is null;

-- 3. السماح بأن تصبح boxes >= 0 و kilograms >= 0 (لتمكين تحديث سجل موجود إلى صفر)
do $$
declare
  c_name text;
begin
  for c_name in
    select con.conname
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'public'
      and rel.relname = 'production_entries'
      and con.contype = 'c'
      and pg_get_constraintdef(con.oid) ilike '%boxes%'
  loop
    execute format('alter table public.production_entries drop constraint %I', c_name);
  end loop;
end $$;

alter table public.production_entries
add constraint production_entries_boxes_non_negative check (boxes >= 0);

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'production_entries_kilograms_non_negative'
  ) then
    alter table public.production_entries
    add constraint production_entries_kilograms_non_negative check (kilograms >= 0);
  end if;
end $$;

-- 4. التأكد من وجود قيد التفرد المطابق لـ schema.sql
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'unique_worker_daily_entry'
  ) then
    alter table public.production_entries
    add constraint unique_worker_daily_entry unique (user_id, period_id, worker_id, work_date);
  end if;
end $$;

-- 5. دالة حفظ جماعي داخل معاملة واحدة (Transaction) تحترم RLS
create or replace function public.save_bulk_production_entries(
  p_period_id uuid,
  p_work_date date,
  p_items jsonb
)
returns integer
language plpgsql
security invoker
as $$
declare
  v_uid uuid := auth.uid();
  v_elem jsonb;
  v_worker_id uuid;
  v_boxes integer;
  v_kilograms numeric(10,2);
  v_count integer := 0;
begin
  if v_uid is null then
    raise exception 'المستخدم غير مسجل الدخول';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    return 0;
  end if;

  for v_elem in select * from jsonb_array_elements(p_items)
  loop
    v_worker_id := (v_elem->>'worker_id')::uuid;
    v_boxes := coalesce((v_elem->>'boxes')::integer, 0);
    v_kilograms := round(coalesce((v_elem->>'kilograms')::numeric, 0), 2);

    if v_boxes < 0 or v_kilograms < 0 then
      raise exception 'لا يُسمح بقيم سالبة';
    end if;

    insert into public.production_entries (user_id, period_id, worker_id, work_date, boxes, kilograms)
    values (v_uid, p_period_id, v_worker_id, p_work_date, v_boxes, v_kilograms)
    on conflict (user_id, period_id, worker_id, work_date)
    do update set
      boxes = excluded.boxes,
      kilograms = excluded.kilograms;

    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;