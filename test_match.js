const assert = require("assert");
const { match } = require("./match.js");
const NOW = "2026-12-11";
const P = (o) => Object.assign({ affiliationType: "university", position: "prof_assist", interests: "인공지능, 임베디드", regions: ["경기"], phdYear: 2022, birthYear: 1990, gender: "male" }, o);
const base = { id: "x", source: "샘플", title: "", agency: "", ministry: "", summary: "", target: "", end: "2026-12-31" };
const R = (o, p) => match(Object.assign({}, base, o), p, NOW);

// 1. 신진연구자(7년): 박사 2022 -> 4년차 충족
let r = R({ title: "신진연구자 지원 (박사학위 취득 후 7년 이내)", summary: "대학 신진연구자 인공지능" }, P());
assert(r.reasons.some(x => x.includes("박사 취득 4년차")), r.reasons);
assert(r.level === "high", JSON.stringify(r));

// 2. 연차 초과 -> hard low
r = R({ title: "신진연구자 지원 (박사학위 취득 후 7년 이내)", summary: "대학 인공지능" }, P({ phdYear: 2010 }));
assert(r.hard && r.level === "low" && r.warnings.some(x => x.includes("초과")));

// 3. 취득연도 미입력 -> 경고만
r = R({ title: "신진연구 지원", summary: "대학" }, P({ phdYear: "" }));
assert(!r.hard && r.warnings.some(x => x.includes("취득연도 입력")));

// 4. 지역 한정: 충남 공고 vs 경기 거주 -> 감점
r = R({ title: "[충남] 대학 산학 R&D", agency: "충남테크노파크" }, P());
assert(r.hard && r.warnings.some(x => x.includes("지역")));
r = R({ title: "[충남] 대학 산학 R&D", agency: "충남테크노파크" }, P({ regions: ["충남"] }));
assert(!r.hard && r.reasons.some(x => x.includes("지역 일치")));

// 5. 대상 불일치: 기업 대상 vs 대학
r = R({ title: "중소기업 기술개발", summary: "중소기업 대상" }, P());
assert(r.warnings.some(x => x.includes("자격 확인")));
// 기업 프로필이면 일치 + 업력
r = R({ title: "창업 7년 이내 중소기업 R&D", summary: "중소기업" }, P({ affiliationType: "company", foundedYear: 2022 }));
assert(r.reasons.some(x => x.includes("업력 4년")) && r.reasons.some(x => x.includes("대상 일치")));
r = R({ title: "창업 3년 이내 중소기업 R&D", summary: "중소기업" }, P({ affiliationType: "company", foundedYear: 2018 }));
assert(r.hard);

// 6. 여성 / 연령 / 제외 키워드
r = R({ title: "여성과학기술인 연구 지원", summary: "연구자" }, P());
assert(r.hard);
r = R({ title: "만 39세 이하 연구자 지원", summary: "대학" }, P({ birthYear: 1980 }));
assert(r.hard);
r = R({ title: "해양 연구", summary: "대학 해양" }, P({ exclude: "해양" }));
assert(r.warnings.some(x => x.includes("제외 키워드")));

// 7. 마감/ D-day
r = R({ end: "2026-12-05" }, P()); assert(r.closed);
r = R({ end: "2026-12-14" }, P()); assert(r.dday === 3 && !r.closed);
r = R({ end: null }, P()); assert(r.dday === null && !r.closed);

// 8. 프로필 비었을 때도 예외 없이 동작
r = R({ title: "아무 공고" }, {}); assert(r.score >= 0 && r.score <= 100);
console.log("match tests OK");
