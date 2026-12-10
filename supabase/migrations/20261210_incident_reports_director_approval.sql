-- 경위서 부장 승인 단계 (2026-12-10)
-- 팀장 승인 뒤 부장 승인을 한 번 더 받는다(팀장 = 부장이면 한 번). 새 상태 pending_director 와
-- 부장 메일 칼럼 director_email, 팀장 승인 시각 team_approved_at 을 더한다.
--
-- director_email 은 결재 칸이라 authenticated 에 grant 하지 않는다 — 쓰기 잠금
-- (20261126_incident_reports_write_lock.sql)대로 서버(service_role)만 쓴다.
--
-- ★ 앱보다 먼저 적용한다. 더하기만 해서 옛 앱은 영향이 없고, 새 앱이 먼저 나가면
--   pending_director 를 쓰는 순간 CHECK 위반이 난다.
-- 설계: docs/superpowers/specs/2026-12-10-incident-report-director-approval-design.md

begin;

alter table public.incident_reports
  drop constraint if exists incident_reports_status_check;
alter table public.incident_reports
  add constraint incident_reports_status_check
  check (status in ('draft','pending_approval','pending_director','approved','rejected','sent'));

alter table public.incident_reports
  add column if not exists director_email text;

-- 팀장 승인 시각 — 감사 추적용(활동 로그만으로는 DB 에서 못 본다). 결재 칸이라 grant 없음.
alter table public.incident_reports
  add column if not exists team_approved_at timestamptz;

-- 기존 행: 결재선에 이름만 있던 부장을 운영자 메일로 채운다. 승인 대기 중인 경위서가
-- 팀장 승인 뒤 부장에게 넘어가야 하기 때문이다. 영업팀 부장은 결재선에 들지 않는다.
-- 결재가 끝난 행(approved·sent)은 채우지 않는다 — 서명한 적 없는 부장에게 승인 취소 권한이 생긴다.
update public.incident_reports r
   set director_email = o.email
  from public.operators o
 where o.name = r.director_name
   and o.role = '부장'
   and coalesce(o.team, '') <> '영업팀'
   and r.director_email is null
   and r.status in ('draft', 'pending_approval', 'rejected');

notify pgrst, 'reload schema';

commit;
