import datetime as dt
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import collect as c  # noqa: E402

BIZ = {"jsonArray": [
    {"pblancNm": "2026년 중소기업 기술개발 R&D 지원사업 모집 공고", "pblancUrl": "/web/view?id=1",
     "jrsdInsttNm": "중소벤처기업부", "excInsttNm": "중소기업기술정보진흥원",
     "reqstBeginEndDe": "20261201 ~ 20261231", "creatPnttm": "2026-11-28 10:00:00",
     "bsnsSumryCn": "<p>창업 7년 이내 중소기업 대상</p>", "trgetNm": "중소기업",
     "pldirSportRealmLclasCodeNm": "기술"},
    {"pblancNm": "[충남] 소상공인 라이브커머스 참가기업 모집", "pblancUrl": "https://x/2",
     "jrsdInsttNm": "충청남도", "reqstBeginEndDe": "20261201 ~ 20261210"},
]}

MSIT = {"response": {"body": {"items": [{"item": {
    "subject": "2026년 신진연구자 기초연구 지원 공고", "viewUrl": "https://msit/1",
    "deptName": "연구개발정책과", "pressDt": "2026-12-01"}}]}}}

HTML = """<table><tbody>
<tr><td>1</td><td><a href="/biz/notice/view?id=77">2027년 신진연구 지원사업 신규과제 공고</a></td>
<td>2026.12.01 ~ 2026.12.31</td><td>2026.11.30</td></tr>
<tr><td>2</td><td><a href="javascript:fn_view('A1234')">우수신진연구 안내</a></td><td>2026-11-20</td></tr>
<tr><td>3</td><td>링크없음</td></tr></tbody></table>"""


class T(unittest.TestCase):
    def test_bizinfo(self):
        out = c.parse_bizinfo(BIZ)
        self.assertEqual(len(out), 2)
        a = out[0]
        self.assertEqual((a["start"], a["end"]), ("2026-12-01", "2026-12-31"))
        self.assertEqual(a["posted"], "2026-11-28")
        self.assertTrue(a["url"].startswith("https://www.bizinfo.go.kr/"))
        self.assertNotIn("<p>", a["summary"])
        self.assertTrue(a["rnd"])
        self.assertFalse(out[1]["rnd"])  # 소상공인 라이브커머스는 R&D 아님

    def test_msit_nested(self):
        out = c.parse_msit(MSIT)
        self.assertEqual(len(out), 1)
        self.assertEqual(out[0]["posted"], "2026-12-01")
        self.assertEqual(out[0]["ministry"], "과학기술정보통신부")

    def test_board(self):
        out = c.parse_board_html(HTML, "https://www.nrf.re.kr/biz/notice/list", "한국연구재단", "과기정통부")
        self.assertEqual(len(out), 2)
        self.assertEqual((out[0]["start"], out[0]["end"], out[0]["posted"]),
                         ("2026-12-01", "2026-12-31", "2026-11-30"))
        self.assertEqual(out[0]["url"], "https://www.nrf.re.kr/biz/notice/view?id=77")
        self.assertIn("A1234", out[1]["url"])
        self.assertEqual(out[1]["posted"], "2026-11-20")

    def test_merge(self):
        now = dt.date(2026, 12, 11)
        old = [
            {"id": "s", "source": "sample", "sample": True, "title": "s", "firstSeen": "2026-12-01", "end": "2027-01-01"},
            {"id": "old", "source": "기업마당", "title": "o", "firstSeen": "2026-10-01", "lastSeen": "2026-12-01", "end": "2026-12-05"},
            {"id": "expired", "source": "기업마당", "title": "e", "firstSeen": "2026-08-01", "lastSeen": "2026-09-01", "end": "2026-09-30"},
        ]
        new = c.item("기업마당", "m", "a", "새 R&D 공고", "https://n/1")
        res = c.merge(old, {"기업마당": [new]}, {"기업마당"}, now)
        ids = {p["id"] for p in res}
        self.assertIn(new["id"], ids)
        self.assertIn("old", ids)          # 마감 6일 -> 보관
        self.assertNotIn("expired", ids)   # 마감 70일 -> 삭제
        self.assertNotIn("s", ids)         # 샘플은 실데이터 수집 성공 시 제거
        self.assertEqual([p for p in res if p["id"] == new["id"]][0]["firstSeen"], "2026-12-11")

    def test_merge_keeps_firstseen_and_sample_on_total_failure(self):
        now = dt.date(2026, 12, 11)
        old = [{"id": "s", "source": "sample", "sample": True, "title": "s", "firstSeen": "2026-12-01", "end": "2027-01-01"}]
        res = c.merge(old, {}, set(), now)   # 모든 출처 실패 -> 샘플 유지
        self.assertEqual(len(res), 1)


if __name__ == "__main__":
    unittest.main()
