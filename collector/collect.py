#!/usr/bin/env python3
"""연구과제 공고 일일 수집기.

출처별 어댑터가 공고를 공통 스키마로 정규화한 뒤 data/projects.json 에 병합한다.
한 출처가 실패해도 다른 출처와 기존 데이터는 유지한다.

환경변수
  DATA_GO_KR_KEY  공공데이터포털 인증키 (과기정통부 사업공고 API)
  BIZINFO_KEY     기업마당 API 인증키 (중소벤처기업부 등 범부처 지원사업)
  NRF_URL / NTIS_URL  게시판 목록 주소 (기본값 아래 참고, 바뀌면 덮어쓰기)
"""
import hashlib
import json
import os
import re
import sys
import datetime as dt
from pathlib import Path
from urllib.parse import urljoin

import requests
from bs4 import BeautifulSoup

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
KST = dt.timezone(dt.timedelta(hours=9))
UA = "Mozilla/5.0 (compatible; rnd-radar/1.0; +https://github.com/)"
TIMEOUT = 25
KEEP_DAYS_AFTER_END = 30   # 마감 후 보관 일수
KEEP_DAYS_NO_END = 60      # 마감일 없는 공고: 마지막 확인 후 보관 일수

RND_RE = re.compile(
    r"R&D|연구개발|연구|기술개발|과제|신진|우수|기초|원천|실증|혁신|개발사업|지원사업|공모|"
    r"AI|인공지능|반도체|바이오|양자|소재|디지털|스마트", re.I)
NON_RND_RE = re.compile(r"소상공인|라이브커머스|수출바우처|판로|박람회|전시회 참가|마케팅|상세페이지")


def today():
    return dt.datetime.now(KST).date()


def clean(s):
    return re.sub(r"\s+", " ", (s or "")).strip()


def make_id(source, key):
    return hashlib.sha1(f"{source}|{key}".encode()).hexdigest()[:12]


DATE_RE = re.compile(r"(20\d{2})[.\-/]?\s?(\d{1,2})[.\-/]?\s?(\d{1,2})")


def parse_dates(text):
    """문자열 안의 날짜를 ISO 문자열 목록으로 반환."""
    out = []
    for y, m, d in DATE_RE.findall(text or ""):
        try:
            out.append(dt.date(int(y), int(m), int(d)).isoformat())
        except ValueError:
            pass
    return out


def split_period(text):
    """'20261001 ~ 20261023' 형태에서 (start, end)."""
    ds = parse_dates(text)
    if len(ds) >= 2:
        return ds[0], ds[1]
    if len(ds) == 1:
        return None, ds[0]
    return None, None


def is_rnd(title, text=""):
    t = f"{title} {text}"
    if NON_RND_RE.search(title) and not re.search(r"R&D|연구개발|기술개발", t, re.I):
        return False
    return bool(RND_RE.search(t))


def item(source, ministry, agency, title, url, posted=None, start=None, end=None,
         summary="", target="", category=""):
    title = clean(title)
    return {
        "id": make_id(source, url or title),
        "source": source,
        "ministry": clean(ministry),
        "agency": clean(agency),
        "title": title,
        "url": url or "",
        "posted": posted,
        "start": start,
        "end": end,
        "category": clean(category),
        "target": clean(target),
        "summary": clean(summary)[:1200],
        "rnd": is_rnd(title, summary),
    }


# --------------------------------------------------------------------------
# 어댑터 1: 기업마당 지원사업 API (중소벤처기업부 및 범부처 지원사업)
# --------------------------------------------------------------------------
def parse_bizinfo(payload):
    rows = payload.get("jsonArray") or payload.get("items") or []
    if isinstance(rows, dict):
        rows = [rows]
    out = []
    for r in rows:
        title = r.get("pblancNm") or r.get("title") or ""
        if not title:
            continue
        url = r.get("pblancUrl") or r.get("link") or ""
        if url and url.startswith("/"):
            url = "https://www.bizinfo.go.kr" + url
        start, end = split_period(r.get("reqstBeginEndDe") or "")
        posted = (parse_dates(r.get("creatPnttm") or "") or [None])[0]
        summary = re.sub(r"<[^>]+>", " ", r.get("bsnsSumryCn") or r.get("description") or "")
        out.append(item(
            "기업마당", r.get("jrsdInsttNm") or "", r.get("excInsttNm") or "", title, url,
            posted, start, end, summary, r.get("trgetNm") or "",
            r.get("pldirSportRealmLclasCodeNm") or ""))
    return out


def fetch_bizinfo():
    key = os.environ.get("BIZINFO_KEY")
    if not key:
        raise SkipSource("BIZINFO_KEY 없음")
    res = requests.get(
        "https://www.bizinfo.go.kr/uss/rss/bizinfoApi.do",
        params={"crtfcKey": key, "dataType": "json", "searchCnt": "500"},
        headers={"User-Agent": UA}, timeout=TIMEOUT)
    res.raise_for_status()
    return parse_bizinfo(res.json())


# --------------------------------------------------------------------------
# 어댑터 2: 공공데이터포털 과학기술정보통신부 사업공고
# --------------------------------------------------------------------------
def _find_dict_rows(node, key="subject"):
    """중첩 JSON 어디에 있든 key 를 가진 dict 목록을 찾는다 (응답 래핑 차이 흡수)."""
    found = []
    if isinstance(node, dict):
        if key in node:
            found.append(node)
        else:
            for v in node.values():
                found.extend(_find_dict_rows(v, key))
    elif isinstance(node, list):
        for v in node:
            found.extend(_find_dict_rows(v, key))
    return found


def parse_msit(payload):
    out = []
    for r in _find_dict_rows(payload, "subject"):
        title = r.get("subject")
        if not title:
            continue
        posted = (parse_dates(str(r.get("pressDt") or r.get("regDt") or "")) or [None])[0]
        out.append(item("과기정통부", "과학기술정보통신부", r.get("deptName") or "",
                        title, r.get("viewUrl") or r.get("url") or "", posted))
    return out


def fetch_msit():
    key = os.environ.get("DATA_GO_KR_KEY")
    if not key:
        raise SkipSource("DATA_GO_KR_KEY 없음")
    res = requests.get(
        "https://apis.data.go.kr/1721000/msitannouncementinfo/businessAnnouncMentList",
        params={"serviceKey": key, "numOfRows": "100", "pageNo": "1", "returnType": "json"},
        headers={"User-Agent": UA}, timeout=TIMEOUT)
    res.raise_for_status()
    return parse_msit(res.json())


# --------------------------------------------------------------------------
# 어댑터 3: 게시판 HTML (한국연구재단, NTIS) - 표 행 기반 범용 파서
# --------------------------------------------------------------------------
def parse_board_html(html, base_url, source, ministry, agency=""):
    soup = BeautifulSoup(html, "html.parser")
    out = []
    rows = soup.select("table tbody tr") or soup.select("table tr") or soup.select("ul li")
    for tr in rows:
        a = tr.find("a")
        if not a:
            continue
        title = clean(a.get_text())
        if len(title) < 4:
            continue
        href = a.get("href") or ""
        if href.startswith("javascript") or href in ("", "#"):
            onclick = a.get("onclick") or href
            m = re.search(r"['\"]([\w\-]{4,})['\"]", onclick)
            url = f"{base_url}#{m.group(1)}" if m else base_url
        else:
            url = urljoin(base_url, href)
        row_text = clean(tr.get_text(" "))
        period = re.search(r"(20\d{2}[.\-/]\d{1,2}[.\-/]\d{1,2})[^0-9]{1,12}(20\d{2}[.\-/]\d{1,2}[.\-/]\d{1,2})", row_text)
        start = end = None
        rest = row_text
        if period:
            start, end = parse_dates(period.group(1))[0], parse_dates(period.group(2))[0]
            rest = row_text.replace(period.group(0), " ")
        posted = (parse_dates(rest) or [None])[0]
        out.append(item(source, ministry, agency, title, url, posted, start, end))
    return out


def fetch_board(env_name, default_url, source, ministry, agency=""):
    url = os.environ.get(env_name) or default_url
    res = requests.get(url, headers={"User-Agent": UA}, timeout=TIMEOUT)
    res.raise_for_status()
    res.encoding = res.apparent_encoding or res.encoding
    return parse_board_html(res.text, url, source, ministry, agency)


def fetch_nrf():
    return fetch_board("NRF_URL", "https://www.nrf.re.kr/biz/notice/list?menu_no=362",
                       "한국연구재단", "과학기술정보통신부", "한국연구재단")


def fetch_ntis():
    return fetch_board("NTIS_URL", "https://www.ntis.go.kr/rndgate/eg/un/ra/mng.do",
                       "NTIS", "범부처", "NTIS 통합공고")


class SkipSource(Exception):
    pass


# status: 필드/주소를 공식 문서·화면으로 직접 검증했는지 (첫 실행 로그로 확인 필요)
SOURCES = [
    ("기업마당", fetch_bizinfo, "공식 API · 필드명은 가이드 기준, 첫 실행 확인 필요"),
    ("과기정통부", fetch_msit, "공식 API · 필드명은 가이드 기준, 첫 실행 확인 필요"),
    ("한국연구재단", fetch_nrf, "HTML 파싱 · 주소/구조 변경 가능, 실패 시 NRF_URL 수정"),
    ("NTIS", fetch_ntis, "HTML 파싱 · 주소/구조 변경 가능, 실패 시 NTIS_URL 수정"),
]


# --------------------------------------------------------------------------
# 병합
# --------------------------------------------------------------------------
def merge(existing, fetched_by_source, ok_sources, now):
    """기존 목록에 새 수집분을 병합. 새 공고는 firstSeen 을 오늘로."""
    today_s = now.isoformat()
    old = {p["id"]: p for p in existing}
    merged = {}
    for src, items in fetched_by_source.items():
        for p in items:
            prev = old.get(p["id"])
            p["firstSeen"] = prev["firstSeen"] if prev else today_s
            p["lastSeen"] = today_s
            merged[p["id"]] = p
    for pid, p in old.items():
        if pid in merged:
            continue
        if p.get("sample"):
            if ok_sources:      # 실데이터가 들어오면 샘플 제거
                continue
        elif p["source"] in ok_sources:
            # 해당 출처는 성공했는데 목록에서 빠짐 -> 마감/삭제 기준으로 보관 판단
            pass
        end = p.get("end")
        try:
            if end:
                keep = (now - dt.date.fromisoformat(end)).days <= KEEP_DAYS_AFTER_END
            else:
                keep = (now - dt.date.fromisoformat(p.get("lastSeen", today_s))).days <= KEEP_DAYS_NO_END
        except ValueError:
            keep = True
        if keep:
            merged[pid] = p
    out = list(merged.values())
    out.sort(key=lambda p: (p.get("posted") or p["firstSeen"]), reverse=True)
    return out


def main():
    DATA.mkdir(exist_ok=True)
    pj = DATA / "projects.json"
    existing = json.loads(pj.read_text("utf-8")) if pj.exists() else []
    now = today()
    fetched, status, ok = {}, {}, set()
    for name, fn, note in SOURCES:
        try:
            items = fn()
            fetched[name] = items
            ok.add(name)
            status[name] = {"ok": True, "count": len(items), "note": note}
            print(f"[OK]   {name}: {len(items)}건")
        except SkipSource as e:
            status[name] = {"ok": False, "count": 0, "error": f"건너뜀: {e}", "note": note}
            print(f"[SKIP] {name}: {e}")
        except Exception as e:  # 한 출처 실패가 전체를 막지 않도록
            status[name] = {"ok": False, "count": 0, "error": f"{type(e).__name__}: {e}"[:300], "note": note}
            print(f"[FAIL] {name}: {e}", file=sys.stderr)
    # R&D 무관 항목은 제외
    for k in fetched:
        fetched[k] = [p for p in fetched[k] if p["rnd"]]
    merged = merge(existing, fetched, ok, now)
    pj.write_text(json.dumps(merged, ensure_ascii=False, indent=1), "utf-8")
    meta = {"updatedAt": dt.datetime.now(KST).isoformat(timespec="seconds"),
            "total": len(merged), "sources": status}
    (DATA / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1), "utf-8")
    print(f"저장: {len(merged)}건")
    if not ok:
        print("성공한 출처가 없습니다. 키/주소 설정을 확인하세요.", file=sys.stderr)


if __name__ == "__main__":
    main()
