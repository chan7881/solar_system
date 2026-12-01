// 탐사선 목록과 마일스톤 — 화면 없는 자료·순수 함수. 근거는 탐사선목록.md(2026-11-30 확정), 테스트는 tests/probes.test.mjs.
//
// 마일스톤 시각: 「HH:MM」이 있는 것은 Horizons로 잰 최근접 시각(UTC). 날짜만 있는 것은 그날 12:00 UTC로 둔다.
// kind 'start'(발사·궤적 시작)는 궤적 첫 시각으로, 'end'(충돌·임무 끝)는 궤적 끝 10분 전으로 옮긴다(milestoneMs).
// look: 날아갈 천체 key — 'probe'는 탐사선 자신(천체 없는 사건). 소행성 6개는 2026-12-01부터 그 천체를 본다.

export const PROBES = [
  { key: 'voyager1', name: '보이저 1호', model: 'voyager.glb', size: 5.9, open: true, milestones: [
    ['1977-09-05', '발사', 'earth', 'start'],
    ['1979-03-05 12:04:35', '목성 최근접 (348,435km)', 'jupiter'],
    ['1980-11-12 05:40:22', '타이탄 근접 (6,587km)', 'titan'],
    ['1980-11-12 23:45:38', '토성 최근접 (184,030km)', 'saturn'],
    ['1990-02-14', '창백한 푸른 점(가족사진) 촬영', 'probe'],
    ['2004-12-16', '말단 충격파 통과', 'probe'],
    ['2012-08-25', '태양권계면 통과(성간 공간)', 'probe'],
  ] },
  { key: 'voyager2', name: '보이저 2호', model: 'voyager.glb', size: 5.9, open: true, milestones: [
    ['1977-08-20', '발사', 'earth', 'start'],
    ['1979-07-09 22:29:01', '목성 최근접 (721,376km)', 'jupiter'],
    ['1981-08-26 03:24:05', '토성 최근접 (160,691km)', 'saturn'],
    ['1986-01-24 17:58:51', '천왕성 최근접 (107,154km)', 'uranus'],
    ['1989-08-25 03:55:40', '해왕성 최근접 (29,236km)', 'neptune'],
    ['1989-08-25 09:10:07', '트리톤 근접 (39,734km)', 'triton'],
    ['2007-08-30', '말단 충격파 통과', 'probe'],
    ['2018-11-05', '태양권계면 통과', 'probe'],
  ] },
  { key: 'galileo', name: '갈릴레오', model: 'galileo.glb', size: 5.3, milestones: [
    ['1989-10-19', '발사(10-18) 다음 날 — 궤적 시작', 'earth', 'start'],
    ['1990-02-10 05:58:48', '금성 근접 (22,175km)', 'venus'],
    ['1990-12-08 20:34:34', '지구 근접 1 (7,334km)', 'earth'],
    ['1991-10-29 22:36:32', '가스프라 근접 (1,670km) — 첫 소행성 근접 비행', 'gaspra'],
    ['1992-12-08 15:09:25', '지구 근접 2 (6,675km)', 'earth'],
    ['1993-08-28 16:52:05', '이다 근접 (2,597km) — 위성 닥틸 발견', 'ida'],
    ['1995-12-07 21:55', '목성 최근접 · 궤도 진입 · 탐사체 대기 진입', 'jupiter'],
    ['1996-06-27 06:29:07', '가니메데 첫 근접 (3,469km)', 'ganymede'],
    ['2003-09-21', '목성 충돌(임무 끝)', 'jupiter', 'end'],
  ] },
  { key: 'cassini', name: '카시니', model: 'cassini_huygens.glb', modelAfter: [Date.UTC(2004, 11, 25, 2, 1), 'cassini.glb'], milestones: [
    ['1997-10-15', '발사', 'earth', 'start'],
    ['1998-04-26 13:44:41', '금성 근접 1 (6,336km)', 'venus'],
    ['1999-06-24 20:29:55', '금성 근접 2 (6,654km)', 'venus'],
    ['1999-08-18 03:28:26', '지구 근접 (7,550km)', 'earth'],
    ['2000-12-30 10:04:22', '목성 근접 (9,794,457km)', 'jupiter'],
    ['2004-06-11 19:33:41', '포이베 근접 (2,194km)', 'probe'],
    ['2004-07-01 02:38:26', '토성 궤도 진입(최근접 80,228km)', 'saturn'],
    ['2004-12-25', '하위헌스 분리', 'probe'], // 타이탄까지 21일 거리 — 타이탄으로 가면 둘 다 안 보인다
    ['2005-01-14 11:38', '하위헌스 타이탄 착륙', 'titan'],
    ['2005-07-14 19:55:21', '엔셀라두스 근접 (420km) — 남극 분출 발견', 'enceladus'],
    ['2007-09-10 14:15:45', '이아페투스 근접 (2,365km)', 'iapetus'],
    ['2013-07-19', '「지구가 웃던 날」 토성 뒤에서 지구 촬영', 'saturn'],
    ['2017-04-26', '그랜드 피날레 — 고리 안쪽 첫 통과', 'saturn'],
    ['2017-09-15', '토성 대기 진입(임무 끝)', 'saturn', 'end'],
  ] },
  { key: 'messenger', name: '메신저', model: 'messenger.glb', milestones: [
    ['2004-08-03', '발사', 'earth', 'start'],
    ['2005-08-02 19:13:08', '지구 근접 (8,714km)', 'earth'],
    ['2006-10-24 08:34:00', '금성 근접 1 (9,039km)', 'venus'],
    ['2007-06-05 23:08:19', '금성 근접 2 (6,390km)', 'venus'],
    ['2008-01-14 19:04:39', '수성 근접 1 (2,641km)', 'mercury'],
    ['2008-10-06 08:40:22', '수성 근접 2 (2,639km)', 'mercury'],
    ['2009-09-29 21:54:56', '수성 근접 3 (2,667km)', 'mercury'],
    ['2011-03-18', '수성 궤도 진입', 'mercury'],
    ['2015-04-30', '수성 충돌(임무 끝)', 'mercury', 'end'],
  ] },
  { key: 'dawn', name: '돈', model: 'dawn.glb', milestones: [
    ['2007-09-27', '발사', 'earth', 'start'],
    ['2009-02-18 00:27:58', '화성 근접 (3,939km)', 'mars'],
    ['2011-07-16', '베스타 도착', 'vesta'],
    ['2012-09-05', '베스타 떠남', 'vesta'],
    ['2015-03-06', '세레스 도착', 'ceres'],
    ['2018-11-01', '연료 소진(임무 끝) — 이 뒤는 마지막 궤도에 둠', 'ceres', 'end'],
  ] },
  { key: 'newhorizons', name: '뉴호라이즌스', model: 'newhorizons.glb', open: true, milestones: [
    ['2006-01-19', '발사', 'earth', 'start'],
    ['2007-02-28 05:43:40', '목성 근접 (2,304,505km)', 'jupiter'],
    ['2015-07-14 11:48:29', '명왕성 최근접 (13,676km)', 'pluto'],
    ['2019-01-01 05:33:22', '아로코스 근접 (3,537km)', 'arrokoth'],
  ] },
  { key: 'lro', name: 'LRO', model: 'lro.glb', size: 3.9, milestones: [
    ['2009-06-18', '발사', 'earth', 'start'],
    ['2009-06-23', '달 궤도 진입', 'moon'],
    ['2009-09-15', '지도 궤도(고도 약 50km)에서 관측 시작', 'moon'],
  ] },
  { key: 'rosetta', name: '로제타', model: 'rosetta.glb', milestones: [
    ['2004-03-02', '발사', 'earth', 'start'],
    ['2005-03-04 22:09:14', '지구 근접 1 (8,332km)', 'earth'],
    ['2007-02-25 01:44:18', '화성 근접 (3,650km)', 'mars'],
    ['2007-11-13 20:57:23', '지구 근접 2 (11,678km)', 'earth'],
    ['2008-09-05 18:34:08', '스테인스 근접 (588km)', 'steins'],
    ['2009-11-13 07:45:40', '지구 근접 3 (8,859km)', 'earth'],
    ['2010-07-10 15:44:54', '루테티아 근접 (3,174km)', 'lutetia'],
    ['2014-01-20', '동면에서 깨어남', 'probe'],
    ['2014-08-06', '67P 혜성 도착', 'churyumov'],
    ['2014-11-12', '착륙선 필레 착륙', 'churyumov'],
    ['2015-08-13', '혜성 근일점 통과(가장 활발)', 'churyumov'],
    ['2016-09-30', '혜성 표면에 착륙(임무 끝)', 'churyumov', 'end'],
  ] },
  { key: 'marsexpress', name: '마스 익스프레스', model: 'marsexpress.glb', milestones: [
    ['2003-06-02', '발사', 'earth', 'start'],
    ['2003-12-19', '착륙선 비글 2 분리', 'mars'],
    ['2003-12-25', '화성 궤도 진입', 'mars'],
    ['2010-03-03 20:55:40', '포보스 근접 (중심 77km, 표면 위 약 67km)', 'phobos'],
    ['2013-12-29 07:09:02', '포보스 근접 (중심 59km, 표면 위 약 45km — 가장 가까움)', 'phobos'],
  ] },
];

// 하위헌스 — 목록에는 따로 두지 않고 카시니 마일스톤(분리~착륙) 동안 따로 보인다
export const HUYGENS = { key: 'huygens', name: '하위헌스', model: 'huygens.glb' };

// 모델 크기: NASA·ESA 모델 대부분은 m 단위라 장면(km)에는 0.001배. 단위가 다른 셋은 size(가장 긴 변, m)로 맞춘다 —
// 보이저는 고이득 안테나 지름 3.66m(모델의 둘째 변)에 맞춘 값, 갈릴레오는 높이 5.3m, LRO는 높이 3.9m(NASA 제원)
export const MODEL_SCALE = 0.001;

// 마일스톤 시각(ms). range: 그 탐사선 궤적의 [처음, 끝](ms)
const parseUtc = s => {
  const m = /^(\d{4})-(\d\d)-(\d\d)(?: (\d\d):(\d\d)(?::(\d\d))?)?$/.exec(s);
  if (!m) throw new Error(`날짜 형식: ${s}`);
  return Date.UTC(+m[1], +m[2] - 1, +m[3], m[4] === undefined ? 12 : +m[4], +(m[5] ?? 0), +(m[6] ?? 0));
};
export function milestoneMs([when, , , kind], range) {
  if (kind === 'start') return range[0];
  if (kind === 'end') return range[1] - 10 * 60e3;
  const ms = parseUtc(when);
  return Math.min(range[1], Math.max(range[0], ms));
}
// 하위헌스 착륙은 11:38:11 — 분 단위 표 대신 초까지
export const HUYGENS_LANDING_MS = Date.UTC(2005, 0, 14, 11, 38, 11);

// 모델 바꾸기(카시니: 하위헌스 분리 뒤에는 뗀 모델) — ms가 modelAfter[0] 이후면 modelAfter[1]
export const modelFileAt = (p, ms) => (p.modelAfter && ms >= p.modelAfter[0] ? p.modelAfter[1] : p.model);

// 목록 옆 기간 — 2050년까지 궤적이 이어지면 「1977~」, 아니면 「1989–2003」
export function yearsText(range, open) {
  const y0 = new Date(range[0]).getUTCFullYear(), y1 = new Date(range[1]).getUTCFullYear();
  return open ? `${y0}~` : `${y0}–${y1}`;
}

// 받은 모델의 잘못 든 재질 색(선형 RGB) — NASA Galileo.glb의 「bus:black」은 이름과 달리 파란색(0.235, 0.188, 0.945)이라
// 카시니 모델의 검은 단열재(black_krinkle 0.184)와 같은 회색으로 바꾼다
export const MATERIAL_FIX = { 'bus:black': [0.184, 0.184, 0.184] };
