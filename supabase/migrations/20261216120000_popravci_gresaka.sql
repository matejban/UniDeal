-- Popravci nakon pregleda koda (PREGLED-GRESAKA.md): pravila koja je dosad provjeravala samo aplikacija
-- ili ih uopće nije bilo.

-- ---------------------------------------------------------------------------
-- „Danas” po zagrebačkom vremenu.
-- current_date je datum u vremenskoj zoni sesije (na Supabaseu UTC), pa je ponuda između ponoći i 1 h
-- (ljeti 2 h) vrijedila dan dulje nego što aplikacija prikazuje. Aplikacija računa isto (src/lib/dates.ts).
-- ---------------------------------------------------------------------------

create function private.today()
returns date
language sql
stable
set search_path = ''
as $$
  select (now() at time zone 'Europe/Zagreb')::date;
$$;

revoke execute on function private.today() from public;
grant execute on function private.today() to anon, authenticated;

alter policy "Svi čitaju javne ponude" on public.offers
  using (status = 'aktivna' and valid_until >= private.today() and private.partner_is_public(partner_id));
alter policy "Prijavljeni čitaju javne i svoje ponude" on public.offers
  using (
    (status = 'aktivna' and valid_until >= private.today() and private.partner_is_public(partner_id))
    or private.owns_partner(partner_id)
    or (select public.is_admin())
  );

create or replace view public.public_offers with (security_invoker = true) as
  select * from public.offers
  where status = 'aktivna' and valid_until >= private.today() and private.partner_is_public(partner_id);

-- Isto kao 20261109100000_statistika.sql, samo s private.today() za aktivne ponude.
create or replace function public.platform_statistics(date_from date, date_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  period_start timestamptz;
  period_end timestamptz;
begin
  if not public.is_admin() then
    raise exception 'Samo administrator može vidjeti statistiku' using errcode = '42501';
  end if;
  if date_from is null or date_to is null or date_from > date_to then
    raise exception 'Razdoblje nije ispravno' using errcode = '22023';
  end if;

  period_start := date_from::timestamp at time zone 'Europe/Zagreb';
  period_end := (date_to + 1)::timestamp at time zone 'Europe/Zagreb';

  return (
    with redeemed as (
      select cat.name as category, par.city
      from public.coupons cou
      join public.offers off on off.id = cou.offer_id
      join public.categories cat on cat.id = off.category_id
      join public.partners par on par.id = off.partner_id
      where cou.status = 'iskoristen'
        and cou.redeemed_at >= period_start
        and cou.redeemed_at < period_end
    ),
    per_category as (
      select category as name, count(*) as n from redeemed group by category
    ),
    per_city as (
      select city as name, count(*) as n from redeemed group by city
    )
    select jsonb_build_object(
      'students', (
        select count(*) from public.profiles
        where role = 'student' and is_active and created_at < period_end
      ),
      'partners', (
        select count(*) from public.partners
        where approval_status = 'odobren' and created_at < period_end
      ),
      'active_offers', (
        select count(*) from public.offers
        where status = 'aktivna' and valid_until >= private.today() and private.partner_is_public(partner_id)
      ),
      'redeemed_coupons', (select count(*) from redeemed),
      'by_category', (
        select coalesce(jsonb_agg(jsonb_build_object('name', name, 'count', n) order by n desc, name), '[]'::jsonb)
        from per_category
      ),
      'by_city', (
        select coalesce(jsonb_agg(jsonb_build_object('name', name, 'count', n) order by n desc, name), '[]'::jsonb)
        from per_city
      )
    )
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Kuponi: ograničenje „jednom po studentu” (F-021) i oblik koda (NF-07) u bazi.
-- Dosad ih je provjeravala samo aplikacija, pa su dvostruki klik ili izravan poziv API-ja stvarali više
-- kupona za istu ponudu, a student je preko API-ja mogao upisati vlastiti kod.
-- ---------------------------------------------------------------------------

-- Znakovi kao u generateCouponCode (src/domain/Coupon.ts): bez 0, O, 1 i I. NOT VALID: postojeći se redovi
-- ne provjeravaju, ali svaki novi i promijenjeni mora odgovarati.
alter table public.coupons
  add constraint coupons_code_format check (code ~ '^[A-HJ-NP-Z2-9]{10}$') not valid;

-- Student upisuje samo ponudu, sebe i kod; status i vremena određuje baza.
revoke insert on public.coupons from anon, authenticated;
grant insert (offer_id, student_id, code) on public.coupons to authenticated;

-- Zaključavanje po paru student–ponuda: dva istodobna zahtjeva čekaju jedan drugoga, pa drugi vidi prvi kupon.
-- Šifra 23P01 (exclusion_violation) aplikaciji javlja da kupon već postoji (CouponLimitError).
create function private.enforce_coupon_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.offers where id = new.offer_id and usage_limit = 'jednom_po_studentu') then
    perform pg_advisory_xact_lock(hashtextextended(new.student_id::text || ':' || new.offer_id::text, 0));
    if exists (
      select 1 from public.coupons
      where student_id = new.student_id and offer_id = new.offer_id and status in ('izdan', 'iskoristen')
    ) then
      raise exception 'Student već ima kupon za ovu ponudu' using errcode = '23P01';
    end if;
  end if;
  return new;
end;
$$;

revoke execute on function private.enforce_coupon_limit() from public, anon, authenticated;

create trigger enforce_coupon_limit
  before insert on public.coupons
  for each row execute function private.enforce_coupon_limit();

-- Partner potvrđuje samo izdani kupon (ne istekli ni već iskorišteni), a vrijeme potvrde upisuje baza.
alter policy "Partner potvrđuje kupone svojih ponuda" on public.coupons
  using (private.owns_offer(offer_id) and status = 'izdan');

create function private.stamp_coupon_redemption()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'iskoristen' then
    new.redeemed_at := case when old.status = 'iskoristen' then old.redeemed_at else now() end;
  else
    new.redeemed_at := null;
  end if;
  return new;
end;
$$;

revoke execute on function private.stamp_coupon_redemption() from public, anon, authenticated;

create trigger stamp_coupon_redemption
  before update on public.coupons
  for each row execute function private.stamp_coupon_redemption();

-- ---------------------------------------------------------------------------
-- Ponuda s iskorištenim kuponima ne briše se: brisanje bi kaskadno uklonilo kupone, recenzije i statistiku.
-- Partner je može skratiti rokom trajanja; administrator (moderacija, #40) i dalje briše.
-- ---------------------------------------------------------------------------

create function private.offer_has_redeemed_coupons(oid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.coupons where offer_id = oid and status = 'iskoristen');
$$;

revoke execute on function private.offer_has_redeemed_coupons(uuid) from public, anon;
grant execute on function private.offer_has_redeemed_coupons(uuid) to authenticated;

alter policy "Partner i administrator brišu ponude" on public.offers
  using (
    (private.owns_partner(partner_id) and not private.offer_has_redeemed_coupons(id))
    or (select public.is_admin())
  );

-- ---------------------------------------------------------------------------
-- Partner nakon registracije ne mijenja OIB ni kategoriju (aplikacija ih ionako ne mijenja); OIB je
-- provjeren pri registraciji, a odobrenje je dano za tu tvrtku i djelatnost.
-- ---------------------------------------------------------------------------

revoke update on public.partners from anon, authenticated;
grant update (name, address, city, lat, lng, phone, hours, description, logo_url)
  on public.partners to authenticated;

-- ---------------------------------------------------------------------------
-- Status studenta prati popis domena (AS-01): nova domena potvrđuje studente koji su se njome već prijavili.
-- ---------------------------------------------------------------------------

create function private.confirm_students_for_domains()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles p
  set student_status = 'potvrden', institution = public.student_institution(u.email)
  from auth.users u
  where u.id = p.id
    and p.role = 'student'
    and p.student_status = 'nepotvrden'
    and public.student_institution(u.email) is not null;
  return null;
end;
$$;

revoke execute on function private.confirm_students_for_domains() from public, anon, authenticated;

create trigger confirm_students_for_domains
  after insert or update on public.allowed_student_domains
  for each statement execute function private.confirm_students_for_domains();

-- Jednokratno za studente koji čekaju na domene dodane prije ove migracije.
update public.profiles p
set student_status = 'potvrden', institution = public.student_institution(u.email)
from auth.users u
where u.id = p.id
  and p.role = 'student'
  and p.student_status = 'nepotvrden'
  and public.student_institution(u.email) is not null;

-- ---------------------------------------------------------------------------
-- Prijava Microsoftom (src/app/auth/callback/route.ts).
-- ---------------------------------------------------------------------------

-- Microsoft prijava s nedopuštenom domenom: okidač handle_new_user već je stvorio račun studenta na čekanju.
-- Da ta adresa ne ostane zauzeta (pa se kasnije ne bi mogla registrirati kao partner), aplikacija ga briše.
-- Briše se samo vlastiti račun i samo dok je nepotvrđeni student, koji ne može imati kupone ni recenzije.
create function public.discard_unverified_student()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
begin
  if not exists (
    select 1 from public.profiles where id = uid and role = 'student' and student_status = 'nepotvrden'
  ) then
    return false;
  end if;
  delete from auth.users where id = uid;
  return true;
end;
$$;

revoke execute on function public.discard_unverified_student() from public, anon;
grant execute on function public.discard_unverified_student() to authenticated;

-- Korisnik koji se prvo prijavio Googleom ili e-mailom (pa dobio ulogu partner), a zatim Microsoftom
-- sa studentskom adresom, postaje student. Samo ako još nije registrirao partnera.
create function public.claim_student_role()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  inst text;
begin
  select public.student_institution(u.email) into inst from auth.users u where u.id = uid;
  if inst is null
    or not exists (select 1 from auth.identities where user_id = uid and provider = 'azure')
    or not exists (select 1 from public.profiles where id = uid and role = 'partner')
    or exists (select 1 from public.partners where owner_id = uid)
  then
    return false;
  end if;
  update public.profiles
  set role = 'student', student_status = 'potvrden', institution = inst
  where id = uid;
  return true;
end;
$$;

revoke execute on function public.claim_student_role() from public, anon;
grant execute on function public.claim_student_role() to authenticated;
