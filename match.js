/* 프로필 ↔ 공고 매칭 (브라우저/Node 공용). 규칙 기반이며 모든 판단 근거를 reasons/warnings 로 남긴다. */
(function (root) {
  const REGIONS = {
    서울: ["서울"], 부산: ["부산"], 대구: ["대구"], 인천: ["인천"], 광주: ["광주"], 대전: ["대전"],
    울산: ["울산"], 세종: ["세종"], 경기: ["경기"], 강원: ["강원"], 충북: ["충북", "충청북도"],
    충남: ["충남", "충청남도"], 전북: ["전북", "전라북도", "전북특별"], 전남: ["전남", "전라남도"],
    경북: ["경북", "경상북도"], 경남: ["경남", "경상남도"], 제주: ["제주"],
  };
  const AUD = {
    company: /중소기업|중견기업|벤처|스타트업|창업기업|기업부설|소상공인|참여기업|주관기업|컨소시엄/,
    univ: /대학(?!원생)|교수|산학|연구책임자|신진연구|박사후|기초연구|이공/,
    inst: /출연\(?연\)?|연구기관|연구소|출연연/,
    student: /대학원생|학부생|석사|박사과정|학생/,
  };
  const AUD_LABEL = { company: "기업", univ: "대학", inst: "연구기관", student: "학생" };

  function today(now) { const d = now ? new Date(now) : new Date(); d.setHours(0, 0, 0, 0); return d; }
  function daysBetween(a, b) { return Math.round((b - a) / 86400000); }
  function toDate(s) { return s ? new Date(s + "T00:00:00") : null; }
  function kws(s) { return (Array.isArray(s) ? s : String(s || "").split(/[,\n]/)).map(x => x.trim().toLowerCase()).filter(Boolean); }

  function profileAudiences(p) {
    const a = new Set();
    if (p.affiliationType === "university") a.add("univ");
    if (p.affiliationType === "institute") a.add("inst");
    if (p.affiliationType === "company") a.add("company");
    if (["undergrad", "master", "phd_student"].includes(p.position)) a.add("student");
    return a;
  }

  function projectRegions(pr) {
    const head = `${(pr.title.match(/^\s*\[([^\]]+)\]/) || [])[1] || ""} ${pr.agency} ${pr.ministry}`;
    return Object.keys(REGIONS).filter(r => REGIONS[r].some(alias => head.includes(alias)));
  }

  function match(pr, prof, now) {
    const t0 = today(now);
    const yr = t0.getFullYear();
    const title = pr.title || "";
    const text = `${title} ${pr.target || ""} ${pr.summary || ""} ${pr.category || ""}`;
    const low = text.toLowerCase();
    const reasons = [], warnings = [];
    let score = 25;
    let hard = false; // 명백한 자격 불일치

    // 마감
    const end = toDate(pr.end);
    const dday = end ? daysBetween(t0, end) : null;
    const closed = dday !== null && dday < 0;

    // 대상 구분
    const pa = new Set(); for (const k in AUD) if (AUD[k].test(text)) pa.add(k);
    const ma = profileAudiences(prof);
    if (pa.size && ma.size) {
      const hit = [...pa].filter(k => ma.has(k));
      if (hit.length) { score += 20; reasons.push(`대상 일치: ${hit.map(k => AUD_LABEL[k]).join("·")}`); }
      else { score -= 25; warnings.push(`대상이 ${[...pa].map(k => AUD_LABEL[k]).join("·")} 중심 — 자격 확인 필요`); }
    } else if (!ma.size) { /* 프로필 미입력 */ }

    // 키워드
    let ks = 0; const hits = [];
    for (const k of [...kws(prof.interests), ...kws(prof.fields)]) {
      if (title.toLowerCase().includes(k)) { ks += 14; hits.push(k); }
      else if (low.includes(k)) { ks += 6; hits.push(k); }
    }
    ks = Math.min(ks, 50);
    if (ks) { score += ks; reasons.push(`관심 키워드: ${[...new Set(hits)].slice(0, 5).join(", ")}`); }
    for (const k of kws(prof.exclude)) {
      if (low.includes(k)) { score -= 40; warnings.push(`제외 키워드 '${k}' 포함`); }
    }

    // 선호 출처
    if ((prof.sources || []).includes(pr.source)) { score += 5; reasons.push(`선호 출처(${pr.source})`); }

    // 박사 취득 연차
    const phdYear = Number(prof.phdYear) || null;
    const m1 = text.match(/박사\s*학위\s*(?:를\s*)?(?:취득|수여)?\s*(?:후|이후)?\s*(\d+)\s*년\s*(?:이내|미만)/);
    const newbie = /신진연구|신진\s*교수|박사후\s*연수|포닥/.test(text);
    if (m1 || newbie) {
      const lim = m1 ? Number(m1[1]) : 7;
      if (phdYear) {
        const age = yr - phdYear;
        if (age <= lim) { score += 20; reasons.push(`박사 취득 ${age}년차 (기준 ${lim}년 이내${m1 ? "" : ", 추정"})`); }
        else { score -= 40; hard = true; warnings.push(`박사 취득 ${age}년차 — 기준 ${lim}년 이내${m1 ? "" : "(추정)"} 초과`); }
      } else warnings.push(`박사 취득 연차 조건(${lim}년 이내${m1 ? "" : " 추정"}) — 프로필에 취득연도 입력 시 판정`);
    }

    // 나이
    const birth = Number(prof.birthYear) || null;
    const m2 = text.match(/만\s*(\d+)\s*세\s*(?:이하|미만)/);
    const youth = /청년/.test(title) && !m2;
    if (m2 || youth) {
      const lim = m2 ? Number(m2[1]) : 39;
      if (birth) {
        const age = yr - birth;
        if (age <= lim) { score += 6; reasons.push(`연령 조건 충족(만 ${lim}세 이하${m2 ? "" : ", 청년 기준 추정"})`); }
        else { score -= 30; hard = true; warnings.push(`연령 조건 만 ${lim}세 이하${m2 ? "" : "(청년 기준 추정)"} — 출생연도 기준 초과 가능`); }
      } else warnings.push(`연령 조건(만 ${lim}세 이하) — 출생연도 입력 시 판정`);
    }

    // 업력
    const m3 = text.match(/(?:창업|업력)\s*(\d+)\s*년\s*(?:이내|미만)/);
    if (m3 && (prof.affiliationType === "company")) {
      const lim = Number(m3[1]); const fy = Number(prof.foundedYear) || null;
      if (fy) {
        const age = yr - fy;
        if (age <= lim) { score += 10; reasons.push(`업력 ${age}년 (기준 ${lim}년 이내)`); }
        else { score -= 35; hard = true; warnings.push(`업력 ${age}년 — 기준 ${lim}년 이내 초과`); }
      } else warnings.push(`업력 ${lim}년 이내 조건 — 설립연도 입력 시 판정`);
    }

    // 성별 한정
    if (/여성/.test(title) && prof.gender && prof.gender !== "female") {
      score -= 30; hard = true; warnings.push("여성 대상 공고");
    } else if (/여성/.test(title) && prof.gender === "female") { score += 6; reasons.push("여성 대상 공고 해당"); }

    // 지역
    const prs = projectRegions(pr), mine = prof.regions || [];
    if (prs.length) {
      if (!mine.length) warnings.push(`지역 한정(${prs.join("·")}) — 프로필 지역 미입력`);
      else if (prs.some(r => mine.includes(r))) { score += 8; reasons.push(`지역 일치(${prs.join("·")})`); }
      else { score -= 35; hard = true; warnings.push(`지역 한정(${prs.join("·")}) — 내 지역과 다름`); }
    }

    score = Math.max(0, Math.min(100, Math.round(score)));
    const level = hard ? "low" : score >= 60 ? "high" : score >= 40 ? "mid" : "low";
    return { score, level, reasons, warnings, closed, dday, hard };
  }

  function profileCompleteness(p) {
    const f = [p.affiliationType, p.org, p.position, (kws(p.interests).length ? 1 : ""), (p.regions || []).length ? 1 : "",
      p.affiliationType === "company" ? p.foundedYear : p.phdYear, p.birthYear];
    return Math.round(f.filter(Boolean).length / f.length * 100);
  }

  const api = { match, profileCompleteness, projectRegions, REGIONS: Object.keys(REGIONS) };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.Matcher = api;
})(typeof window !== "undefined" ? window : globalThis);
