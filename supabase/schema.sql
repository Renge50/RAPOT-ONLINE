-- Jalankan di Supabase > SQL Editor (sekali saja, SEBELUM seed_kelasX.sql). Mendukung kelas 1-6.
create table if not exists sekolah(id int primary key default 1, data jsonb not null);
create table if not exists kelas(id int primary key check (id between 1 and 6), nama text not null, fase text default '', walas text default '', ktam_walas text default '');
create table if not exists mapel(id int primary key, kelas_id int not null references kelas(id), nama text not null, labels jsonb not null default '[]');
create table if not exists siswa(id int primary key, kelas_id int not null references kelas(id), no int, nis text, nisn text, nama text not null, panggilan text default '', jk text default '', absen jsonb not null default '{}', catatan text default '');
create table if not exists tp(id serial primary key, mapel_id int references mapel(id) on delete cascade, slot int not null, lm text default '', teks text not null, unique(mapel_id, slot));
create table if not exists nilai(siswa_id int references siswa(id) on delete cascade, mapel_id int references mapel(id) on delete cascade, data jsonb not null default '{}', primary key(siswa_id, mapel_id));
-- role: admin (operator/kepala sekolah: semua kelas) | walas (semua mapel di kelas_ids) | guru (hanya mapel_ids, boleh lintas kelas)
create table if not exists profil(user_id uuid primary key references auth.users(id) on delete cascade, nama text, role text not null check (role in ('admin','walas','guru')), kelas_ids int[] not null default '{}', mapel_ids int[] not null default '{}');

insert into kelas(id,nama,fase) values (1,'I (satu)','A'),(2,'II (dua)','A'),(3,'III (tiga)','B'),(4,'IV (empat)','B'),(5,'V (lima)','C'),(6,'VI (enam)','C') on conflict do nothing;

create or replace function is_admin() returns boolean language sql stable security definer set search_path=public as
$$ select exists(select 1 from profil where user_id=auth.uid() and role='admin') $$;
create or replace function kelas_penuh(k int) returns boolean language sql stable security definer set search_path=public as
$$ select is_admin() or exists(select 1 from profil where user_id=auth.uid() and role='walas' and k = any(kelas_ids)) $$;
create or replace function mapel_boleh(m int) returns boolean language sql stable security definer set search_path=public as
$$ select is_admin() or exists(select 1 from profil p where p.user_id=auth.uid() and (m = any(p.mapel_ids)
   or (p.role='walas' and exists(select 1 from mapel x where x.id=m and x.kelas_id = any(p.kelas_ids))))) $$;
create or replace function kelas_lihat(k int) returns boolean language sql stable security definer set search_path=public as
$$ select kelas_penuh(k) or exists(select 1 from profil p join mapel x on x.id = any(p.mapel_ids) where p.user_id=auth.uid() and x.kelas_id=k) $$;

alter table sekolah enable row level security; alter table kelas enable row level security; alter table mapel enable row level security;
alter table siswa enable row level security;   alter table tp enable row level security;    alter table nilai enable row level security;
alter table profil enable row level security;

create policy sekolah_baca on sekolah for select to authenticated using (true);
create policy sekolah_tulis on sekolah for all to authenticated using (is_admin()) with check (is_admin());
create policy kelas_baca on kelas for select to authenticated using (true);
create policy kelas_tulis on kelas for all to authenticated using (is_admin()) with check (is_admin());
create policy mapel_baca on mapel for select to authenticated using (mapel_boleh(id));
create policy mapel_tulis on mapel for all to authenticated using (kelas_penuh(kelas_id)) with check (kelas_penuh(kelas_id));
create policy tp_baca on tp for select to authenticated using (mapel_boleh(mapel_id));
create policy tp_tulis on tp for all to authenticated using (kelas_penuh((select kelas_id from mapel where id=mapel_id))) with check (kelas_penuh((select kelas_id from mapel where id=mapel_id)));
create policy siswa_baca on siswa for select to authenticated using (kelas_lihat(kelas_id));
create policy siswa_tulis on siswa for all to authenticated using (kelas_penuh(kelas_id)) with check (kelas_penuh(kelas_id));
create policy nilai_baca on nilai for select to authenticated using (mapel_boleh(mapel_id));
create policy nilai_tulis on nilai for all to authenticated using (mapel_boleh(mapel_id)) with check (mapel_boleh(mapel_id));
create policy profil_baca on profil for select to authenticated using (user_id = auth.uid() or is_admin());
