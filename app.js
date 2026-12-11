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

  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) navigator.serviceWorker.register("sw.js").catch(() => {});
  fillForm(); renderProfileChips();
  if (profileEmpty()) state.tab = "match";
  load().then(() => LS.set("rr.lastVisit", todayStr()));
})();
