(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 저장 불가 환경 */ } },
  };
  const state = {
    projects: [], meta: {}, tab: "match",
    profile: LS.get("rr.profile", { regions: [], sources: [] }),
    saved: new Set(LS.get("rr.saved", [])),
    lastVisit: LS.get("rr.lastVisit", null),
  };
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const todayStr = () => new Date().toISOString().slice(0, 10);

  async function load() {
    try {
      const [p, m] = await Promise.all([
        fetch("data/projects.json", { cache: "no-cache" }).then(r => r.json()),
        fetch("data/meta.json", { cache: "no-cache" }).then(r => r.json()).catch(() => ({})),
      ]);
      state.projects = p; state.meta = m;
    } catch (e) {
      $("#list").innerHTML = `<li class="empty">공고 데이터를 불러오지 못했습니다. (${esc(e.message)})</li>`;
    }
    afterData();
  }

  function afterData() {
    const u = state.meta.updatedAt;
    $("#updated").textContent = u ? `마지막 갱신 ${u.replace("T", " ").slice(0, 16)} · 총 ${state.projects.length}건` : "갱신 정보 없음";
    $("#sampleBanner").hidden = !state.projects.some(p => p.sample);
    const srcs = [...new Set(state.projects.map(p => p.source))].sort();
    $("#fSource").innerHTML = `<option value="">전체 출처</option>` + srcs.map(s => `<option>${esc(s)}</option>`).join("");
    $("#srcPrefs").innerHTML = srcs.filter(s => s !== "샘플").concat(["한국연구재단", "기업마당", "과기정통부", "NTIS"]).filter((v, i, a) => a.indexOf(v) === i)
      .map(s => chip("sources", s)).join("");
    renderProfileChips();
    render();
  }

  function chip(group, val) {
    const on = (state.profile[group] || []).includes(val);
    return `<button type="button" class="chip${on ? " on" : ""}" data-group="${group}" data-val="${esc(val)}">${esc(val)}</button>`;
  }
  function renderProfileChips() {
    $("#regions").innerHTML = Matcher.REGIONS.map(r => chip("regions", r)).join("");
    $$("#srcPrefs .chip").forEach(b => b.classList.toggle("on", (state.profile.sources || []).includes(b.dataset.val)));
  }

  function profileEmpty() {
    const p = state.profile;
    return !(p.affiliationType || p.org || p.position || p.interests || p.fields || p.phdYear);
  }

  function scored() {
    return state.projects.map(p => ({ p, m: Matcher.match(p, state.profile) }));
  }

  function render() {
    $("#profileBanner").hidden = !(profileEmpty() && state.tab !== "profile");
    $("#savedCount").textContent = state.saved.size ? `(${state.saved.size})` : "";
    const profileTab = state.tab === "profile";
    $("#view-list").hidden = profileTab; $("#view-profile").hidden = !profileTab;
    $$(".tabs button").forEach(b => b.classList.toggle("on", b.dataset.tab === state.tab));
    if (profileTab) { updateMeter(); return; }

    const q = $("#q").value.trim().toLowerCase();
    const src = $("#fSource").value, dead = $("#fDead").value, rndOnly = $("#fRnd").checked, showHard = $("#fHard").checked;
    const t = state.tab;
    $("#hardWrap").hidden = t !== "match";
    let rows = scored().filter(({ p, m }) => {
      if (rndOnly && p.rnd === false) return false;
      if (src && p.source !== src) return false;
      if (t === "saved" && !state.saved.has(p.id)) return false;
      if (q && !`${p.title} ${p.agency} ${p.ministry} ${p.summary}`.toLowerCase().includes(q)) return false;
      if (t !== "saved") {
        if (dead !== "all" && m.closed) return false;
        if (dead === "soon" && !(m.dday !== null && m.dday <= 7)) return false;
        if (dead === "new" && !isNew(p)) return false;
      }
      if (t === "match" && !showHard && m.hard) return false;
      return true;
    });
    if (t === "match" && !profileEmpty()) rows.sort((a, b) => b.m.score - a.m.score || ddaySort(a, b));
    else rows.sort((a, b) => ddaySort(a, b));
    $("#count").textContent = `${rows.length}건`;
    $("#list").innerHTML = rows.length ? rows.map(card).join("") : `<li class="empty">조건에 맞는 공고가 없습니다.</li>`;
  }

  function ddaySort(a, b) {
    const x = a.m.dday, y = b.m.dday;
    if (x === null && y === null) return 0; if (x === null) return 1; if (y === null) return -1;
    if (a.m.closed !== b.m.closed) return a.m.closed ? 1 : -1;
    return x - y;
  }
  function isNew(p) {
    const d = (new Date(todayStr()) - new Date(p.firstSeen || "2000-01-01")) / 86400000;
    return d <= 3;
  }

  function card({ p, m }) {
    const showScore = !profileEmpty() && state.tab === "match";
    const dd = m.dday === null ? `<span class="tag">상시·미정</span>`
      : m.closed ? `<span class="tag gray">마감</span>`
      : m.dday <= 7 ? `<span class="tag red">D-${m.dday}</span>` : `<span class="tag">D-${m.dday}</span>`;
    const period = p.start || p.end ? `${p.start || ""} ~ ${p.end || ""}` : "";
    const link = p.url ? `<a class="open" href="${esc(p.url)}" target="_blank" rel="noopener">공고 원문 ↗</a>` : "";
    return `<li class="card ${m.hard ? "hard" : ""}" data-id="${esc(p.id)}">
      <div class="head">
        ${showScore ? `<span class="score ${m.level}">${m.score}</span>` : ""}
        <div class="tags">${dd}${isNew(p) ? '<span class="tag blue">NEW</span>' : ""}<span class="tag line">${esc(p.source)}</span>${p.ministry ? `<span class="tag line">${esc(p.ministry)}</span>` : ""}</div>
        <button class="star${state.saved.has(p.id) ? " on" : ""}" data-star="${esc(p.id)}" aria-label="저장">${state.saved.has(p.id) ? "★" : "☆"}</button>
      </div>
      <h3>${esc(p.title)}</h3>
      <p class="meta">${esc([p.agency, period].filter(Boolean).join(" · "))}</p>
      ${p.summary ? `<p class="sum">${esc(p.summary.slice(0, 160))}${p.summary.length > 160 ? "…" : ""}</p>` : ""}
      ${showScore && m.reasons.length ? `<ul class="why">${m.reasons.map(r => `<li>✓ ${esc(r)}</li>`).join("")}</ul>` : ""}
      ${m.warnings.length && !profileEmpty() ? `<ul class="warn">${m.warnings.map(r => `<li>⚠ ${esc(r)}</li>`).join("")}</ul>` : ""}
      ${link}
    </li>`;
  }

  // ---- 프로필 폼 ----
  function fillForm() {
    const f = $("#profileForm");
    for (const el of f.elements) if (el.name && state.profile[el.name] !== undefined) el.value = state.profile[el.name];
  }
  function updateMeter() {
    const c = Matcher.profileCompleteness(state.profile);
    $("#meterBar").style.width = c + "%";
    $("#meterText").textContent = `프로필 완성도 ${c}%`;
  }
  function saveProfile() { LS.set("rr.profile", state.profile); updateMeter(); }

  $("#profileForm").addEventListener("input", e => {
    if (!e.target.name) return;
    state.profile[e.target.name] = e.target.value; saveProfile();
  });
  document.addEventListener("click", e => {
    const t = e.target;
    const chipEl = t.closest(".chip");
    if (chipEl) {
      const g = chipEl.dataset.group, v = chipEl.dataset.val;
      const arr = state.profile[g] = state.profile[g] || [];
      const i = arr.indexOf(v); i >= 0 ? arr.splice(i, 1) : arr.push(v);
      chipEl.classList.toggle("on"); saveProfile(); return;
    }
    const star = t.closest("[data-star]");
    if (star) {
      const id = star.dataset.star;
      state.saved.has(id) ? state.saved.delete(id) : state.saved.add(id);
      LS.set("rr.saved", [...state.saved]); render(); return;
    }
    const tab = t.closest("[data-tab]");
    if (tab) { state.tab = tab.dataset.tab; render(); window.scrollTo(0, 0); return; }
    const go = t.closest("[data-go]");
    if (go) { e.preventDefault(); state.tab = go.dataset.go; render(); }
  });
  ["#q", "#fSource", "#fDead", "#fRnd", "#fHard"].forEach(s => $(s).addEventListener("input", render));
  $("#btnDone").addEventListener("click", () => { state.tab = "match"; render(); window.scrollTo(0, 0); });
  $("#btnClear").addEventListener("click", () => {
    if (!confirm("저장된 프로필을 모두 지울까요?")) return;
    state.profile = { regions: [], sources: [] }; saveProfile(); $("#profileForm").reset(); renderProfileChips(); updateMeter();
  });
  $("#btnExport").addEventListener("click", () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(state.profile, null, 2)], { type: "application/json" }));
    a.download = "rnd-radar-profile.json"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  });
  $("#fileImport").addEventListener("change", async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const o = JSON.parse(await f.text());
      if (typeof o !== "object" || Array.isArray(o)) throw new Error("형식 오류");
      state.profile = Object.assign({ regions: [], sources: [] }, o); saveProfile(); fillForm(); renderProfileChips();
    } catch (err) { alert("가져오기 실패: " + err.message); }
    e.target.value = "";
  });
  $("#btnSources").addEventListener("click", () => {
    const s = state.meta.sources || {};
    $("#sourcesBody").innerHTML = Object.keys(s).length ? Object.entries(s).map(([k, v]) =>
      `<div class="src ${v.ok ? "ok" : "bad"}"><b>${esc(k)}</b> — ${v.ok ? `${v.count}건 수집` : esc(v.error || "실패")}<br><small>${esc(v.note || "")}</small></div>`).join("")
      : "<p>아직 실제 수집 기록이 없습니다. GitHub Actions의 daily-collect 워크플로를 한 번 실행하세요.</p>";
    $("#dlgSources").showModal();
  });


  // ---- 즉시 수집: GitHub Actions 워크플로 실행 → 완료 대기 → 결과 반영 ----
  const WF = "daily.yml";
  function guessRepo() {
    const h = location.hostname;
    if (h.endsWith(".github.io")) { const r = location.pathname.split("/")[1]; if (r) return `${h.split(".")[0]}/${r}`; }
    return "";
  }
  const cfg = () => LS.get("rr.gh", {});
  let toastT;
  function toast(msg, err, keep) {
    const t = $("#toast"); t.textContent = msg; t.className = "toast" + (err ? " err" : ""); t.hidden = false;
    clearTimeout(toastT); if (!keep) toastT = setTimeout(() => { t.hidden = true; }, err ? 7000 : 3500);
  }
  function ghErr(res) {
    if (res.status === 401) return "토큰이 올바르지 않거나 만료되었습니다. ⚙에서 다시 입력하세요.";
    if (res.status === 403) return "권한 부족: 토큰에 Actions(Read and write)·Contents(Read) 권한이 필요합니다.";
    if (res.status === 404) return "저장소·워크플로(daily.yml)를 찾지 못했습니다. 저장소 이름과 토큰의 저장소 선택을 확인하세요.";
    if (res.status === 422) return "브랜치 이름이 올바른지 확인하세요.";
    return `GitHub 응답 오류 (${res.status})`;
  }
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  async function ghFetch(path, c, opts = {}) {
    return fetch("https://api.github.com" + path, Object.assign({}, opts, {
      headers: Object.assign({ Accept: "application/vnd.github+json", Authorization: "Bearer " + c.token, "X-GitHub-Api-Version": "2022-11-28" }, opts.headers || {}),
    }));
  }
  let collecting = false;
  async function collectNow() {
    const c = cfg();
    if (!c.repo || !c.token) { openCfg(); return; }
    if (collecting) return;
    collecting = true; $("#btnCollect").disabled = true;
    try {
      const t0 = Date.now() - 60000; // 시계 오차 여유
      toast("수집 워크플로 실행 요청 중…", false, true);
      const d = await ghFetch(`/repos/${c.repo}/actions/workflows/${WF}/dispatches`, c,
        { method: "POST", body: JSON.stringify({ ref: c.branch || "main" }) });
      if (d.status !== 204) throw new Error(ghErr(d));
      let run = null;
      for (let i = 0; i < 75; i++) {              // 최대 약 5분
        await sleep(4000);
        const r = await ghFetch(`/repos/${c.repo}/actions/workflows/${WF}/runs?event=workflow_dispatch&per_page=5`, c);
        if (!r.ok) throw new Error(ghErr(r));
        const j = await r.json();
        run = (j.workflow_runs || []).find(x => new Date(x.created_at).getTime() >= t0) || null;
        if (!run) { toast("실행 대기 중…", false, true); continue; }
        if (run.status === "completed") break;
        toast(`수집 중… (${Math.round((Date.now() - t0 - 60000) / 1000)}초)`, false, true);
      }
      if (!run || run.status !== "completed") throw new Error("시간 초과: 잠시 뒤 새로고침하거나 GitHub Actions 탭에서 진행 상황을 확인하세요.");
      if (run.conclusion !== "success") throw new Error(`수집 워크플로가 실패했습니다(${run.conclusion}). Actions 로그를 확인하세요: ${run.html_url}`);
      const ref = encodeURIComponent(c.branch || "main");
      const raw = { Accept: "application/vnd.github.raw+json" };
      const [rp, rm] = await Promise.all([
        ghFetch(`/repos/${c.repo}/contents/data/projects.json?ref=${ref}`, c, { headers: raw }),
        ghFetch(`/repos/${c.repo}/contents/data/meta.json?ref=${ref}`, c, { headers: raw }),
      ]);
      if (!rp.ok) throw new Error(ghErr(rp));
      state.projects = await rp.json(); state.meta = rm.ok ? await rm.json() : state.meta;
      afterData();
      const bad = Object.values(state.meta.sources || {}).filter(s => !s.ok).length;
      toast(bad ? `수집 완료 · ${state.projects.length}건 (출처 ${bad}곳 실패 — '출처'에서 확인)` : `수집 완료 · 총 ${state.projects.length}건`, !!bad && !state.projects.length);
    } catch (e) {
      toast(e.message || String(e), true);
    } finally { collecting = false; $("#btnCollect").disabled = false; }
  }
  function openCfg() {
    const c = cfg();
    $("#cfgRepo").value = c.repo || guessRepo(); $("#cfgBranch").value = c.branch || "main"; $("#cfgToken").value = c.token || "";
    $("#dlgCfg").showModal();
  }
  $("#btnCollect").addEventListener("click", collectNow);
  $("#btnCfg").addEventListener("click", openCfg);
  $("#cfgSave").addEventListener("click", () => {
    const repo = $("#cfgRepo").value.trim().replace(/^https?:\/\/github\.com\//, "").replace(/\.git$/, "").replace(/\/$/, "");
    const token = $("#cfgToken").value.trim();
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) { alert("저장소는 '소유자/이름' 형식으로 입력하세요."); return; }
    if (!token) { alert("토큰을 입력하세요."); return; }
    LS.set("rr.gh", { repo, branch: $("#cfgBranch").value.trim() || "main", token });
    $("#dlgCfg").close(); toast("설정을 저장했습니다. 이제 「지금 수집」을 누르세요.");
  });
  $("#cfgClear").addEventListener("click", () => {
    try { localStorage.removeItem("rr.gh"); } catch { /* 무시 */ }
    $("#cfgToken").value = ""; toast("저장된 토큰을 삭제했습니다.");
  });

  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) navigator.serviceWorker.register("sw.js").catch(() => {});
  fillForm(); renderProfileChips();
  if (profileEmpty()) state.tab = "match";
  load().then(() => LS.set("rr.lastVisit", todayStr()));
})();
