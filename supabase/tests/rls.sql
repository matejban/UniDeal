-- Test RLS pravila (#3, NF-03): za svaku ulogu pokušava dopuštene i nedopuštene radnje.
-- Pokreće se nad bazom s podacima iz seed.sql (psql ili SQL Editor), a radi i kad baza ima dodatne partnere,
-- ponude i kupone: očekivane brojeve skripta računa bez RLS-a (tablica ocekivano) i uspoređuje ih s onim što
-- vidi pojedina uloga. Sve se poništava na kraju (rollback).
-- Ako neki test padne, skripta završava greškom s nazivima palih testova.

begin;

create temp table rezultati (test text, ok boolean) on commit drop;
grant insert on rezultati to anon, authenticated;
-- Očekivane vrijednosti izračunate kao vlasnik baze (bez RLS-a), neposredno prije provjere koja ih koristi.
create temp table ocekivano (kljuc text primary key, n bigint) on commit drop;
grant select on ocekivano to anon, authenticated;

-- Probni korisnici; okidač handle_new_user stvara im profile.
insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data, aud, role) values
  ('00000000-0000-4000-8000-0000000000a1', 'test.student@fer.hr', '{"provider":"azure"}', '{}', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000a2', 'test.partner@example.com', '{"provider":"email"}', '{}', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000a3', 'test.neodobren@example.com', '{"provider":"email"}', '{}', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000a4', 'test.admin@example.com', '{"provider":"email"}', '{}', 'authenticated', 'authenticated');
update public.profiles set role = 'admin' where id = '00000000-0000-4000-8000-0000000000a4';

-- test.partner preuzima demo partnera Kafić Kampus; test.neodobren ima profil na čekanju s nacrtom ponude.
update public.partners set owner_id = '00000000-0000-4000-8000-0000000000a2'
  where id = 'a1000000-0000-4000-8000-000000000001';
insert into public.partners (id, owner_id, name, oib, category_id, address, city, phone)
  select 'a1000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000a3', 'Neodobreni partner',
         '00000000044', id, 'Ilica 1, Zagreb', 'Zagreb', '01 000 0000'
  from public.categories where name = 'Hrana';
insert into public.offers (id, partner_id, category_id, title, description, discount_type, discount_value, valid_until, status)
  select 'b1000000-0000-4000-8000-0000000000f1', 'a1000000-0000-4000-8000-0000000000f1', id, 'Skrivena ponuda',
         'Partner nije odobren.', 'postotak', 50, '2027-12-31', 'aktivna'
  from public.categories where name = 'Hrana';

-- Javno je ono što određuju private.partner_is_public i uvjet za javne ponude; s podacima iz seeda to su 3 i 3.
insert into ocekivano values
  ('javne_ponude', (select count(*) from public.offers
                    where status = 'aktivna' and valid_until >= private.today() and private.partner_is_public(partner_id))),
  ('javni_partneri', (select count(*) from public.partners where private.partner_is_public(id)));

-- ---------------------------------------------------------------- posjetitelj (anon)
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';

insert into rezultati select 'anon vidi samo javne ponude', count(*) = (select n from ocekivano where kljuc = 'javne_ponude')
  and not coalesce(bool_or(id = 'b1000000-0000-4000-8000-0000000000f1'), false) from public.offers;
insert into rezultati select 'anon vidi samo javne partnere', count(*) = (select n from ocekivano where kljuc = 'javni_partneri')
  and not coalesce(bool_or(id = 'a1000000-0000-4000-8000-0000000000f1'), false) from public.partners;
insert into rezultati select 'anon ne vidi pretplate', count(*) = 0 from public.subscriptions;
insert into rezultati select 'anon ne vidi kupone', count(*) = 0 from public.coupons;
do $$ begin
  insert into public.categories (name) values ('Hakirano');
  insert into rezultati values ('anon ne može dodati kategoriju', false);
exception when insufficient_privilege then
  insert into rezultati values ('anon ne može dodati kategoriju', true);
end $$;

-- ---------------------------------------------------------------- student
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated"}';

insert into rezultati select 'student ne vidi nacrte ni ponude neodobrenih', count(*) = 3 from public.offers;
do $$ begin
  insert into public.coupons (offer_id, student_id, code)
    values ('b1000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000a1', 'TESTKUPA22');
  insert into rezultati values ('student generira kupon za aktivnu ponudu', true);
exception when others then
  insert into rezultati values ('student generira kupon za aktivnu ponudu', false);
end $$;
do $$ begin
  insert into public.coupons (offer_id, student_id, code)
    values ('b1000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-0000000000a1', 'TESTKUPB22');
  insert into rezultati values ('student ne može kupon za nacrt', false);
exception when insufficient_privilege then
  insert into rezultati values ('student ne može kupon za nacrt', true);
end $$;
do $$ begin
  insert into public.coupons (offer_id, student_id, code)
    values ('b1000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000a2', 'TESTKUPC22');
  insert into rezultati values ('student ne može kupon u tuđe ime', false);
exception when insufficient_privilege then
  insert into rezultati values ('student ne može kupon u tuđe ime', true);
end $$;
do $$ begin
  insert into public.reviews (coupon_id, student_id, partner_id, rating)
    select id, student_id, 'a1000000-0000-4000-8000-000000000001', 5 from public.coupons where code = 'TESTKUPA22';
  insert into rezultati values ('student ne može recenzirati neiskorišten kupon', false);
exception when insufficient_privilege then
  insert into rezultati values ('student ne može recenzirati neiskorišten kupon', true);
end $$;
do $$ begin
  insert into public.offers (partner_id, category_id, title, description, discount_type, discount_value, valid_until)
    select 'a1000000-0000-4000-8000-000000000001', id, 'Lažna', 'Lažna', 'postotak', 99, '2027-01-01'
    from public.categories limit 1;
  insert into rezultati values ('student ne može dodati ponudu', false);
exception when insufficient_privilege then
  insert into rezultati values ('student ne može dodati ponudu', true);
end $$;

-- ---------------------------------------------------------------- partner bez odobrenja
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a3","role":"authenticated"}';

insert into rezultati select 'neodobreni partner vidi javne i svoje ponude', count(*) = 4 from public.offers;
insert into rezultati select 'neodobreni partner ne vidi tuđe kupone', count(*) = 0 from public.coupons;
do $$ begin
  update public.partners set approval_status = 'odobren' where id = 'a1000000-0000-4000-8000-0000000000f1';
  insert into rezultati values ('partner ne može sam odobriti profil', false);
exception when insufficient_privilege then
  insert into rezultati values ('partner ne može sam odobriti profil', true);
end $$;
do $$ begin
  perform public.set_partner_approval('a1000000-0000-4000-8000-0000000000f1', 'odobren');
  insert into rezultati values ('partner ne može odobriti profil funkcijom', false);
exception when insufficient_privilege then
  insert into rezultati values ('partner ne može odobriti profil funkcijom', true);
end $$;
do $$ begin
  insert into public.offers (partner_id, category_id, title, description, discount_type, discount_value, valid_until)
    select 'a1000000-0000-4000-8000-000000000001', id, 'Tuđa', 'Tuđa', 'postotak', 10, '2027-01-01'
    from public.categories limit 1;
  insert into rezultati values ('partner ne može dodati ponudu drugom partneru', false);
exception when insufficient_privilege then
  insert into rezultati values ('partner ne može dodati ponudu drugom partneru', true);
end $$;
do $$ declare n int; begin
  update public.coupons set status = 'iskoristen', redeemed_at = now() where code = 'TESTKUPA22';
  get diagnostics n = row_count;
  insert into rezultati values ('partner ne može potvrditi tuđi kupon', n = 0);
end $$;

-- ---------------------------------------------------------------- partner vlasnik ponude
-- Svi kuponi ponuda partnera Kafić Kampus, uključujući TESTKUPA22; s podacima iz seeda samo TESTKUPA22.
reset role;
insert into ocekivano select 'kuponi_kafic_kampus', count(*)
  from public.coupons c join public.offers o on o.id = c.offer_id
  where o.partner_id = 'a1000000-0000-4000-8000-000000000001';
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a2","role":"authenticated"}';

insert into rezultati select 'partner vidi kupone svojih ponuda, i samo njih',
    count(*) = (select n from ocekivano where kljuc = 'kuponi_kafic_kampus')
    and coalesce(bool_or(code = 'TESTKUPA22'), false)
  from public.coupons;
do $$ declare n int; begin
  update public.coupons set status = 'iskoristen', redeemed_at = now() where code = 'TESTKUPA22';
  get diagnostics n = row_count;
  insert into rezultati values ('partner potvrđuje kupon svoje ponude', n = 1);
end $$;

-- ---------------------------------------------------------------- student nakon iskorištenja
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated"}';

do $$ begin
  insert into public.reviews (coupon_id, student_id, partner_id, rating, comment)
    select id, student_id, 'a1000000-0000-4000-8000-000000000001', 5, 'Odlično' from public.coupons where code = 'TESTKUPA22';
  insert into rezultati values ('student recenzira iskorišteni kupon', true);
exception when others then
  insert into rezultati values ('student recenzira iskorišteni kupon', false);
end $$;
do $$ begin
  insert into public.reviews (coupon_id, student_id, partner_id, rating)
    select id, student_id, 'a1000000-0000-4000-8000-000000000001', 1 from public.coupons where code = 'TESTKUPA22';
  insert into rezultati values ('student ne može dvaput recenzirati isti kupon', false);
exception when unique_violation then
  insert into rezultati values ('student ne može dvaput recenzirati isti kupon', true);
end $$;
do $$ begin
  insert into public.subscriptions (partner_id, plan, status, valid_until)
    values ('a1000000-0000-4000-8000-0000000000f1', 'godisnja', 'aktivna', '2030-01-01');
  insert into rezultati values ('korisnik ne može sam upisati pretplatu', false);
exception when insufficient_privilege then
  insert into rezultati values ('korisnik ne može sam upisati pretplatu', true);
end $$;

-- ---------------------------------------------------------------- administrator
-- Administrator vidi sve retke; s podacima iz seeda 5 ponuda i 4 partnera.
reset role;
insert into ocekivano values
  ('sve_ponude', (select count(*) from public.offers)),
  ('svi_partneri', (select count(*) from public.partners));
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a4","role":"authenticated"}';

insert into rezultati select 'administrator vidi sve ponude', count(*) = (select n from ocekivano where kljuc = 'sve_ponude')
  from public.offers;
insert into rezultati select 'administrator vidi sve partnere', count(*) = (select n from ocekivano where kljuc = 'svi_partneri')
  from public.partners;

-- Odobravanje partnera (F-025, #37).
insert into rezultati select 'administrator vidi partnera na čekanju', count(*) = 1
  from public.partners where approval_status = 'na_cekanju';
select public.set_partner_approval('a1000000-0000-4000-8000-0000000000f1', 'odobren');
insert into rezultati select 'administrator odobrava partnera', approval_status = 'odobren'
  from public.partners where id = 'a1000000-0000-4000-8000-0000000000f1';
select public.set_partner_approval('a1000000-0000-4000-8000-0000000000f1', 'odbijen');
insert into rezultati select 'administrator mijenja odluku u odbijen', approval_status = 'odbijen'
  from public.partners where id = 'a1000000-0000-4000-8000-0000000000f1';
do $$ begin
  perform public.set_partner_approval('a1000000-0000-4000-8000-0000000000f1', 'na_cekanju');
  insert into rezultati values ('neispravan status odobrenja se odbija', false);
exception when invalid_parameter_value then
  insert into rezultati values ('neispravan status odobrenja se odbija', true);
end $$;
do $$ begin
  perform public.set_partner_approval('a1000000-0000-4000-8000-00000000dead', 'odobren');
  insert into rezultati values ('odobravanje nepostojećeg partnera se odbija', false);
exception when no_data_found then
  insert into rezultati values ('odobravanje nepostojećeg partnera se odbija', true);
end $$;

-- ---------------------------------------------------------------- kategorije (F-027, #39)
do $$ declare n int; begin
  insert into public.categories (name) values ('Probna');
  get diagnostics n = row_count;
  insert into rezultati values ('administrator dodaje kategoriju', n = 1);
  update public.categories set name = 'Probna nova' where name = 'Probna';
  get diagnostics n = row_count;
  insert into rezultati values ('administrator preimenuje kategoriju', n = 1);
end $$;
do $$ begin
  insert into public.categories (name) values ('Hrana');
  insert into rezultati values ('nova kategorija ne smije imati zauzet naziv', false);
exception when unique_violation then
  insert into rezultati values ('nova kategorija ne smije imati zauzet naziv', true);
end $$;
do $$ begin
  update public.categories set name = 'Hrana' where name = 'Probna nova';
  insert into rezultati values ('preimenovanje ne smije uzeti zauzet naziv', false);
exception when unique_violation then
  insert into rezultati values ('preimenovanje ne smije uzeti zauzet naziv', true);
end $$;
do $$ begin
  delete from public.categories where name = 'Hrana';
  insert into rezultati values ('kategorija koju koriste ponude ne može se obrisati', false);
exception when foreign_key_violation then
  insert into rezultati values ('kategorija koju koriste ponude ne može se obrisati', true);
end $$;

-- Student i partner: RLS ne javlja grešku pri mijenjanju i brisanju, nego ne dira nijedan redak.
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated"}';
do $$ begin
  insert into public.categories (name) values ('Hakirano');
  insert into rezultati values ('student ne može dodati kategoriju', false);
exception when insufficient_privilege then
  insert into rezultati values ('student ne može dodati kategoriju', true);
end $$;
do $$ declare n int; begin
  update public.categories set name = 'Hakirano' where name = 'Probna nova';
  get diagnostics n = row_count;
  insert into rezultati values ('student ne može preimenovati kategoriju', n = 0);
  delete from public.categories where name = 'Probna nova';
  get diagnostics n = row_count;
  insert into rezultati values ('student ne može obrisati kategoriju', n = 0);
end $$;

set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a2","role":"authenticated"}';
do $$ begin
  insert into public.categories (name) values ('Hakirano');
  insert into rezultati values ('partner ne može dodati kategoriju', false);
exception when insufficient_privilege then
  insert into rezultati values ('partner ne može dodati kategoriju', true);
end $$;
do $$ declare n int; begin
  update public.categories set name = 'Hakirano' where name = 'Probna nova';
  get diagnostics n = row_count;
  insert into rezultati values ('partner ne može preimenovati kategoriju', n = 0);
  delete from public.categories where name = 'Probna nova';
  get diagnostics n = row_count;
  insert into rezultati values ('partner ne može obrisati kategoriju', n = 0);
end $$;

set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
do $$ declare n int; begin
  update public.categories set name = 'Hakirano' where name = 'Probna nova';
  get diagnostics n = row_count;
  insert into rezultati values ('anon ne može preimenovati kategoriju', n = 0);
exception when insufficient_privilege then
  insert into rezultati values ('anon ne može preimenovati kategoriju', true);
end $$;
do $$ declare n int; begin
  delete from public.categories where name = 'Probna nova';
  get diagnostics n = row_count;
  insert into rezultati values ('anon ne može obrisati kategoriju', n = 0);
exception when insufficient_privilege then
  insert into rezultati values ('anon ne može obrisati kategoriju', true);
end $$;

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a4","role":"authenticated"}';
insert into rezultati select 'odbijeni pokušaji nisu promijenili kategoriju', count(*) = 1
  from public.categories where name = 'Probna nova';
do $$ declare n int; begin
  delete from public.categories where name = 'Probna nova';
  get diagnostics n = row_count;
  insert into rezultati values ('administrator briše nekorištenu kategoriju', n = 1);
end $$;

-- ---------------------------------------------------------------- vlastiti profil (F-005)
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated"}';

do $$ declare n int; begin
  update public.profiles set full_name = 'Novo Ime' where id = '00000000-0000-4000-8000-0000000000a1';
  get diagnostics n = row_count;
  insert into rezultati values ('korisnik mijenja svoje ime', n = 1);
end $$;
do $$ declare n int; begin
  update public.profiles set full_name = 'Tuđe Ime' where id = '00000000-0000-4000-8000-0000000000a2';
  get diagnostics n = row_count;
  insert into rezultati values ('korisnik ne može mijenjati tuđi profil', n = 0);
end $$;
do $$ begin
  update public.profiles set role = 'admin' where id = '00000000-0000-4000-8000-0000000000a1';
  insert into rezultati values ('korisnik ne može sam promijeniti ulogu', false);
exception when insufficient_privilege then
  insert into rezultati values ('korisnik ne može sam promijeniti ulogu', true);
end $$;

-- ---------------------------------------------------------------- uvjeti korištenja (F-032)
do $$ begin
  update public.profiles set terms_accepted_at = now() where id = '00000000-0000-4000-8000-0000000000a1';
  insert into rezultati values ('korisnik ne može sam upisati vrijeme prihvaćanja', false);
exception when insufficient_privilege then
  insert into rezultati values ('korisnik ne može sam upisati vrijeme prihvaćanja', true);
end $$;
select public.accept_terms();
insert into rezultati select 'korisnik prihvaća uvjete', terms_accepted_at is not null
  from public.profiles where id = '00000000-0000-4000-8000-0000000000a1';

set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
do $$ begin
  perform public.accept_terms();
  insert into rezultati values ('anon ne može prihvatiti uvjete', false);
exception when insufficient_privilege then
  insert into rezultati values ('anon ne može prihvatiti uvjete', true);
end $$;
insert into rezultati select 'anon vidi recenziju aktivnog studenta', count(*) = 1 from public.reviews;

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated"}';
select public.deactivate_own_account();
do $$ begin
  update public.profiles set is_active = true where id = '00000000-0000-4000-8000-0000000000a1';
  insert into rezultati values ('korisnik ne može sam ponovno aktivirati račun', false);
exception when insufficient_privilege then
  insert into rezultati values ('korisnik ne može sam ponovno aktivirati račun', true);
end $$;

set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
insert into rezultati select 'recenzija deaktiviranog studenta nije javna', count(*) = 0 from public.reviews;
do $$ begin
  perform public.deactivate_own_account();
  insert into rezultati values ('anon ne može pozvati deaktivaciju', false);
exception when insufficient_privilege then
  insert into rezultati values ('anon ne može pozvati deaktivaciju', true);
end $$;
do $$ begin
  perform public.set_partner_approval('a1000000-0000-4000-8000-0000000000f1', 'odobren');
  insert into rezultati values ('anon ne može odobriti partnera', false);
exception when insufficient_privilege then
  insert into rezultati values ('anon ne može odobriti partnera', true);
end $$;

-- ---------------------------------------------------------------- statistika (F-030, #42)
-- Do ovdje je iskorišten kupon TESTKUPA22, ponuda partnera Kafić Kampus iz kategorije Hrana u Zagrebu.
-- Očekivani brojevi računaju se bez RLS-a za isto razdoblje (po zagrebačkom vremenu, kao platform_statistics);
-- s podacima iz seeda to je samo TESTKUPA22 i 3 odobrena partnera.
reset role;
insert into ocekivano
  select 'iskoristeni', count(*) from public.coupons
  where status = 'iskoristen'
    and redeemed_at >= (private.today() - 1)::timestamp at time zone 'Europe/Zagreb'
    and redeemed_at < (private.today() + 2)::timestamp at time zone 'Europe/Zagreb';
insert into ocekivano
  select 'iskoristeni_' || g.kljuc, count(c.id)
  from (values ('hrana'), ('zagreb')) g (kljuc)
  left join (
    public.coupons c
    join public.offers o on o.id = c.offer_id
    join public.categories cat on cat.id = o.category_id
    join public.partners p on p.id = o.partner_id
  ) on c.status = 'iskoristen'
    and c.redeemed_at >= (private.today() - 1)::timestamp at time zone 'Europe/Zagreb'
    and c.redeemed_at < (private.today() + 2)::timestamp at time zone 'Europe/Zagreb'
    and ((g.kljuc = 'hrana' and cat.name = 'Hrana') or (g.kljuc = 'zagreb' and p.city = 'Zagreb'))
  group by g.kljuc;
insert into ocekivano values
  ('odobreni_partneri', (select count(*) from public.partners
                         where approval_status = 'odobren'
                           and created_at < (private.today() + 1)::timestamp at time zone 'Europe/Zagreb')),
  ('aktivne_ponude', (select count(*) from public.offers
                      where status = 'aktivna' and valid_until >= private.today() and private.partner_is_public(partner_id)));
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a4","role":"authenticated"}';

insert into rezultati select 'statistika broji iskorišteni kupon u razdoblju',
    (select n from ocekivano where kljuc = 'iskoristeni') >= 1
    and (s ->> 'redeemed_coupons')::int = (select n from ocekivano where kljuc = 'iskoristeni')
    and s -> 'by_category' @> jsonb_build_array(jsonb_build_object(
          'name', 'Hrana', 'count', (select n from ocekivano where kljuc = 'iskoristeni_hrana')))
    and s -> 'by_city' @> jsonb_build_array(jsonb_build_object(
          'name', 'Zagreb', 'count', (select n from ocekivano where kljuc = 'iskoristeni_zagreb')))
  from public.platform_statistics(private.today() - 1, private.today() + 1) s;
insert into rezultati select 'statistika ne broji kupon izvan razdoblja',
    (s ->> 'redeemed_coupons')::int = 0 and s -> 'by_category' = '[]' and s -> 'by_city' = '[]'
  from public.platform_statistics('2020-01-01', '2020-01-31') s;
insert into rezultati select 'statistika broji samo odobrene partnere',
    (s ->> 'partners')::int = (select n from ocekivano where kljuc = 'odobreni_partneri')
  from public.platform_statistics(private.today(), private.today()) s;
insert into rezultati select 'statistika broji aktivne ponude kao javni popis',
    (s ->> 'active_offers')::int = (select n from ocekivano where kljuc = 'aktivne_ponude')
  from public.platform_statistics(private.today(), private.today()) s;
insert into rezultati select 'statistika ne broji studente i partnere nastale nakon razdoblja',
    (s ->> 'students')::int = 0 and (s ->> 'partners')::int = 0
  from public.platform_statistics('2020-01-01', '2020-01-31') s;
do $$ begin
  perform public.platform_statistics('2026-02-01', '2026-01-01');
  insert into rezultati values ('statistika odbija početak nakon kraja', false);
exception when invalid_parameter_value then
  insert into rezultati values ('statistika odbija početak nakon kraja', true);
end $$;

set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated"}';
do $$ begin
  perform public.platform_statistics(private.today(), private.today());
  insert into rezultati values ('student ne može vidjeti statistiku', false);
exception when insufficient_privilege then
  insert into rezultati values ('student ne može vidjeti statistiku', true);
end $$;

set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a2","role":"authenticated"}';
do $$ begin
  perform public.platform_statistics(private.today(), private.today());
  insert into rezultati values ('partner ne može vidjeti statistiku', false);
exception when insufficient_privilege then
  insert into rezultati values ('partner ne može vidjeti statistiku', true);
end $$;

set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
do $$ begin
  perform public.platform_statistics(private.today(), private.today());
  insert into rezultati values ('anon ne može vidjeti statistiku', false);
exception when insufficient_privilege then
  insert into rezultati values ('anon ne može vidjeti statistiku', true);
end $$;

-- ---------------------------------------------------------------- kuponi: ograničenja u bazi (F-021, NF-07)
-- Probni student je gore deaktivirao svoj račun; ovdje ga ponovno aktivira vlasnik baze.
reset role;
update public.profiles set is_active = true where id = '00000000-0000-4000-8000-0000000000a1';
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated"}';

do $$ begin
  insert into public.coupons (offer_id, student_id, code)
    values ('b1000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000a1', 'moj-kod');
  insert into rezultati values ('student ne može upisati kod proizvoljnog oblika', false);
exception when check_violation then
  insert into rezultati values ('student ne može upisati kod proizvoljnog oblika', true);
end $$;
do $$ begin
  insert into public.coupons (offer_id, student_id, code, status, redeemed_at)
    values ('b1000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000a1', 'TESTKUPE22',
            'iskoristen', now());
  insert into rezultati values ('student ne može sam upisati status kupona', false);
exception when insufficient_privilege then
  insert into rezultati values ('student ne može sam upisati status kupona', true);
end $$;
-- Mjesečna članarina (Fit Zona) vrijedi jednom po studentu.
do $$ begin
  insert into public.coupons (offer_id, student_id, code)
    values ('b1000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-0000000000a1', 'TESTKUPF22');
  insert into rezultati values ('student dobiva prvi kupon ponude jednom po studentu', true);
exception when others then
  insert into rezultati values ('student dobiva prvi kupon ponude jednom po studentu', false);
end $$;
do $$ begin
  insert into public.coupons (offer_id, student_id, code)
    values ('b1000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-0000000000a1', 'TESTKUPG22');
  insert into rezultati values ('drugi kupon ponude jednom po studentu se odbija', false);
exception when exclusion_violation then
  insert into rezultati values ('drugi kupon ponude jednom po studentu se odbija', true);
end $$;
do $$ begin
  insert into public.coupons (offer_id, student_id, code)
    values ('b1000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000a1', 'TESTKUPH22');
  insert into rezultati values ('neograničena ponuda dopušta novi kupon', true);
exception when others then
  insert into rezultati values ('neograničena ponuda dopušta novi kupon', false);
end $$;

-- Partner vlasnik: potvrda samo izdanog kupona, vrijeme potvrde određuje baza.
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a2","role":"authenticated"}';
do $$ declare n int; begin
  update public.coupons set status = 'iskoristen', redeemed_at = '2000-01-01' where code = 'TESTKUPH22';
  get diagnostics n = row_count;
  insert into rezultati select 'vrijeme potvrde kupona upisuje baza', n = 1 and redeemed_at = now()
    from public.coupons where code = 'TESTKUPH22';
  update public.coupons set status = 'iskoristen', redeemed_at = now() where code = 'TESTKUPH22';
  get diagnostics n = row_count;
  insert into rezultati values ('iskorišteni kupon ne može se ponovno potvrditi', n = 0);
end $$;

-- Ponuda Kava + kroasan ima iskorištene kupone; nacrt Ručak dana nema nijedan.
do $$ declare n int; begin
  delete from public.offers where id = 'b1000000-0000-4000-8000-000000000001';
  get diagnostics n = row_count;
  insert into rezultati values ('partner ne briše ponudu s iskorištenim kuponima', n = 0);
  delete from public.offers where id = 'b1000000-0000-4000-8000-000000000004';
  get diagnostics n = row_count;
  insert into rezultati values ('partner briše ponudu bez iskorištenih kupona', n = 1);
end $$;
do $$ begin
  update public.partners set oib = '00000000052' where id = 'a1000000-0000-4000-8000-000000000001';
  insert into rezultati values ('partner ne mijenja OIB nakon registracije', false);
exception when insufficient_privilege then
  insert into rezultati values ('partner ne mijenja OIB nakon registracije', true);
end $$;
do $$ declare n int; begin
  update public.partners set hours = 'Svaki dan 8–20' where id = 'a1000000-0000-4000-8000-000000000001';
  get diagnostics n = row_count;
  insert into rezultati values ('partner i dalje mijenja ostale podatke profila', n = 1);
end $$;

-- ---------------------------------------------------------------- status studenta i prijava Microsoftom
reset role;
insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data, aud, role) values
  ('00000000-0000-4000-8000-0000000000b1', 'test.student@novo-uciliste.hr', '{"provider":"azure"}', '{}', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000b2', 'test.netko@example.org', '{"provider":"azure"}', '{}', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000b3', 'test.drugi@fer.hr', '{"provider":"email"}', '{}', 'authenticated', 'authenticated');
insert into auth.identities (user_id, provider, provider_id, identity_data) values
  ('00000000-0000-4000-8000-0000000000b3', 'email', '00000000-0000-4000-8000-0000000000b3', '{}'),
  ('00000000-0000-4000-8000-0000000000b3', 'azure', 'test-azure-b3', '{}');

insert into rezultati select 'student nepoznate domene čeka potvrdu', student_status = 'nepotvrden'
  from public.profiles where id = '00000000-0000-4000-8000-0000000000b1';
insert into public.allowed_student_domains (domain, institution) values ('novo-uciliste.hr', 'Novo učilište');
insert into rezultati select 'nova domena potvrđuje postojećeg studenta',
    student_status = 'potvrden' and institution = 'Novo učilište'
  from public.profiles where id = '00000000-0000-4000-8000-0000000000b1';
insert into rezultati select 'nova domena ne dira ostale studente na čekanju', student_status = 'nepotvrden'
  from public.profiles where id = '00000000-0000-4000-8000-0000000000b2';

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a2","role":"authenticated"}';
insert into rezultati select 'partner ne može obrisati svoj račun kao nepotvrđeni student',
  not public.discard_unverified_student();
insert into rezultati select 'partner s registriranim profilom ne postaje student', not public.claim_student_role();
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000b2","role":"authenticated"}';
insert into rezultati select 'nepotvrđeni student briše svoj račun', public.discard_unverified_student();
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000b3","role":"authenticated"}';
insert into rezultati select 'partner bez profila s Microsoft identitetom postaje student', public.claim_student_role();

reset role;
insert into rezultati select 'obrisani račun više ne postoji', count(*) = 0
  from auth.users where id = '00000000-0000-4000-8000-0000000000b2';
insert into rezultati select 'drugi računi nisu obrisani', count(*) = 1
  from auth.users where id = '00000000-0000-4000-8000-0000000000a2';
insert into rezultati select 'preuzeta uloga studenta je potvrđena',
    role = 'student' and student_status = 'potvrden' and institution is not null
  from public.profiles where id = '00000000-0000-4000-8000-0000000000b3';

do $$ begin
  set local role anon;
  perform public.claim_student_role();
  insert into rezultati values ('anon ne može preuzeti ulogu studenta', false);
exception when insufficient_privilege then
  insert into rezultati values ('anon ne može preuzeti ulogu studenta', true);
end $$;

-- ---------------------------------------------------------------- rezultat
reset role;

-- Provjera bez RLS-a: prihvaćanje uvjeta nije promijenilo profile drugih probnih korisnika.
insert into rezultati select 'prihvaćanje ne mijenja tuđi profil', count(*) = 0 from public.profiles
  where terms_accepted_at is not null and id in ('00000000-0000-4000-8000-0000000000a2',
    '00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000a4');

do $$ begin
  if exists (select 1 from rezultati where not ok) then
    raise exception 'Pali testovi: %', (select string_agg(test, '; ') from rezultati where not ok);
  end if;
end $$;

select * from rezultati;

rollback;
