-- EJECUTAR UNA SOLA VEZ EN SUPABASE > SQL EDITOR
create table if not exists public.numbers (
  number integer primary key check (number between 0 and 199),
  status text not null default 'available' check (status in ('available','reserved','sold')),
  reservation_id text,
  buyer_name text,
  buyer_phone text,
  buyer_email text,
  expires_at timestamptz,
  payment_id text,
  sold_at timestamptz
);

create table if not exists public.orders (
  id text primary key,
  buyer_name text not null,
  buyer_phone text not null,
  buyer_email text,
  numbers integer[] not null,
  total integer not null,
  status text not null default 'pending',
  preference_id text,
  payment_id text unique,
  created_at timestamptz not null default now()
);


alter table public.numbers add column if not exists buyer_email text;
alter table public.orders add column if not exists buyer_email text;

insert into public.numbers(number)
select generate_series(0,199)
on conflict (number) do nothing;

alter table public.numbers enable row level security;
alter table public.orders enable row level security;
-- No se crean políticas públicas: el servidor usa exclusivamente service_role.

create or replace function public.cleanup_expired_reservations()
returns void language plpgsql security definer set search_path=public as $$
begin
  update numbers set status='available', reservation_id=null, buyer_name=null,
    buyer_phone=null, buyer_email=null, expires_at=null
  where status='reserved' and expires_at < now();
  update orders set status='expired'
  where status='pending' and created_at < now() - interval '10 minutes'
    and not exists(select 1 from numbers n where n.reservation_id=orders.id and n.status='reserved');
end; $$;

create or replace function public.reserve_numbers(
  p_order_id text, p_name text, p_phone text, p_email text, p_numbers integer[],
  p_total integer, p_expires_at timestamptz
) returns void language plpgsql security definer set search_path=public as $$
declare v_count integer;
begin
  perform cleanup_expired_reservations();
  if cardinality(p_numbers) < 1 or exists(select 1 from unnest(p_numbers) n where n<0 or n>199) then
    raise exception 'Hay un número inválido.';
  end if;
  perform 1 from numbers where number=any(p_numbers) for update;
  select count(*) into v_count from numbers where number=any(p_numbers) and status='available';
  if v_count <> cardinality(p_numbers) then raise exception 'Uno o más números ya no están disponibles.'; end if;
  insert into orders(id,buyer_name,buyer_phone,buyer_email,numbers,total,status,created_at)
  values(p_order_id,p_name,p_phone,p_email,p_numbers,p_total,'pending',now());
  update numbers set status='reserved',reservation_id=p_order_id,buyer_name=p_name,
    buyer_phone=p_phone,buyer_email=p_email,expires_at=p_expires_at where number=any(p_numbers);
end; $$;

create or replace function public.approve_order(p_order_id text,p_payment_id text)
returns void language plpgsql security definer set search_path=public as $$
begin
  update orders set status='approved',payment_id=p_payment_id where id=p_order_id;
  update numbers set status='sold',payment_id=p_payment_id,sold_at=now(),expires_at=null
    where reservation_id=p_order_id;
end; $$;

create or replace function public.release_order(p_order_id text,p_status text)
returns void language plpgsql security definer set search_path=public as $$
begin
  update orders set status=p_status where id=p_order_id;
  update numbers set status='available',reservation_id=null,buyer_name=null,buyer_phone=null,buyer_email=null,expires_at=null
    where reservation_id=p_order_id and status='reserved';
end; $$;

create or replace function public.import_approved_payment(
  p_order_id text,p_name text,p_phone text,p_email text,p_numbers integer[],p_total integer,
  p_payment_id text,p_created_at timestamptz
) returns void language plpgsql security definer set search_path=public as $$
declare conflict_count integer;
begin
  select count(*) into conflict_count from numbers
    where number=any(p_numbers) and status='sold' and coalesce(payment_id,'')<>p_payment_id;
  if conflict_count>0 then raise exception 'Conflicto: uno de los números ya pertenece a otro pago.'; end if;
  insert into orders(id,buyer_name,buyer_phone,buyer_email,numbers,total,status,payment_id,created_at)
  values(p_order_id,p_name,p_phone,p_email,p_numbers,p_total,'approved',p_payment_id,p_created_at)
  on conflict(id) do update set status='approved',payment_id=excluded.payment_id,
    buyer_name=excluded.buyer_name,buyer_phone=excluded.buyer_phone,buyer_email=excluded.buyer_email,
    numbers=excluded.numbers,total=excluded.total,created_at=excluded.created_at;
  update numbers set status='sold',reservation_id=p_order_id,buyer_name=p_name,buyer_phone=p_phone,
    buyer_email=p_email,expires_at=null,payment_id=p_payment_id,sold_at=p_created_at
    where number=any(p_numbers);
end; $$;


create or replace function public.assign_already_paid_numbers(
  p_order_id text,
  p_name text,
  p_phone text,
  p_email text,
  p_numbers integer[],
  p_total integer,
  p_payment_id text,
  p_created_at timestamptz default now()
) returns void language plpgsql security definer set search_path=public as $$
declare conflict_count integer;
begin
  if cardinality(p_numbers) < 1 or exists(select 1 from unnest(p_numbers) n where n<0 or n>199) then
    raise exception 'Hay un número inválido.';
  end if;

  perform 1 from numbers where number=any(p_numbers) for update;

  select count(*) into conflict_count
  from numbers
  where number=any(p_numbers) and status <> 'available';

  if conflict_count > 0 then
    raise exception 'Uno o más números ya no están disponibles.';
  end if;

  insert into orders(
    id,buyer_name,buyer_phone,buyer_email,numbers,total,status,payment_id,created_at
  ) values(
    p_order_id,p_name,p_phone,p_email,p_numbers,p_total,'approved',p_payment_id,p_created_at
  );

  update numbers set
    status='sold',
    reservation_id=p_order_id,
    buyer_name=p_name,
    buyer_phone=p_phone,
    buyer_email=p_email,
    expires_at=null,
    payment_id=p_payment_id,
    sold_at=p_created_at
  where number=any(p_numbers);
end; $$;
