"""Local ARGUS operations dashboard."""
import os
from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path

import altair as alt
import pandas as pd
import streamlit as st

from core import LEVELS
from demo import append_demo
from exports import csv_bytes, json_bytes, pdf_bytes
from response import (
    IntegrationError, Policy, ResponseStore, analyze_with_claude, notify_shuffle,
)
from runtime import DEMO, STATE, collect, database


STATUS = {
    "ready": "읽기 가능",
    "missing": "파일 없음",
    "permission_denied": "읽기 권한 없음",
    "read_error": "읽기 오류",
}
ACTION = {
    "pending": "승인 대기",
    "approved": "승인됨",
    "verified": "모의 검증 완료",
    "expired": "만료",
    "policy_denied": "정책 거부",
}

st.set_page_config(page_title="ARGUS v2.0", page_icon="🛡️", layout="wide")

with st.sidebar:
    st.header("관제 설정")
    dark = st.session_state.get("dark_theme", False)
    if st.button("밝은 화면" if dark else "검은 화면", key="theme-switch"):
        dark = not dark
        st.session_state["dark_theme"] = dark
        st.rerun()
    mode = st.radio("데이터 환경", ("demo", "live"),
                    format_func={"demo": "데모", "live": "실제 Wazuh"}.get)
    label = "데모" if mode == "demo" else "실제 Wazuh"
    auto = st.toggle("3초마다 갱신", value=True)
    st.button("지금 새로고침")
    if mode == "demo" and st.button("샘플 로그 추가"):
        append_demo(DEMO, 8)
    st.caption("시간은 UTC 기준입니다.")

style = Path(__file__).with_name("dashboard.css").read_text(encoding="utf-8")
theme = "dark" if dark else "light"
st.html(f'<style>{style}</style><span hidden data-argus-theme="{theme}"></span>')

st.html(f"""
<div class="argus-header">
<div class="argus-mark">ARGUS / 2.0</div>
<h1>보안 이벤트 관제</h1>
<p>{label} · 로컬 분석 · 모의 대응</p>
</div>
""")


def investigation(event, store):
    st.subheader("이벤트 조사")
    score = event["score"]
    tone, risk = ("danger", "고위험") if score >= 70 else (
        ("warning", "주의") if score >= 40 else ("normal", "낮음")
    )
    with st.container(key=f"risk-{tone}"):
        st.metric(f"위험 점수 · {risk}", f"{score} / 100")
        st.progress(score / 100)
    st.text(f"{event['level']} · {event['host']} · {event['source']}")
    st.text(f"{event['timestamp']} · 규칙 {event['rule_id']}")
    st.text(f"출발지 {event['src_ip'] or '미기록'} · 사용자 {event['user'] or '미기록'}")
    for reason in event["reasons"]:
        st.text(reason)
    with st.expander("이벤트 메시지"):
        st.code(event["message"], language=None)
    event_key = f"{mode}-{event['source']}-{event['fingerprint']}"
    if store is not None and st.button("모의 대응 검토 요청", key=f"propose-{event_key}"):
        try:
            action = store.propose(event)
            st.success(ACTION.get(action["status"], action["status"]))
        except ValueError as exc:
            st.warning(str(exc))


def response_queue(store):
    st.subheader("모의 대응 기록")
    st.caption("승인자 이름은 로컬 검토 기록에 저장됩니다. 실제 차단은 실행되지 않습니다.")
    actions = store.list()
    if not actions:
        st.info("아직 검토 요청이 없습니다.")
        return
    st.dataframe([{
        "요청": a["id"], "출발지": a["src_ip"], "위험": a["score"],
        "상태": ACTION.get(a["status"], a["status"]), "만료(UTC)": a["expires_at"],
        "승인자": a["reviewer"], "근거": a["note"],
    } for a in actions], hide_index=True)
    if result := st.session_state.pop(f"action-result-{mode}", None):
        st.info(result)
    selected = st.selectbox("검토할 요청", [a["id"] for a in actions], index=None, key=f"queue-{mode}")
    if selected is not None:
        with st.form(f"approval-{mode}-{selected}"):
            reviewer = st.text_input("승인자 이름")
            review = st.form_submit_button("모의 승인")
        verify = st.button("정책·만료 재검증", key=f"verify-{mode}-{selected}")
        if review or verify:
            try:
                changed = store.approve(selected, reviewer) if review else store.verify(selected)
                st.session_state[f"action-result-{mode}"] = ACTION.get(changed["status"], changed["status"])
                st.rerun()
            except ValueError as exc:
                st.warning(str(exc))


@st.fragment(run_every="3s" if auto else None)
def dashboard():
    db = database(mode)
    status = collect(db, mode)
    rows = db.events()
    protected = tuple(part.strip() for part in os.environ.get("ARGUS_PROTECTED_IPS", "").split(",")
                      if part.strip())
    try:
        store = ResponseStore(STATE / f"{mode}-response.sqlite3", Policy(protected=protected))
    except ValueError:
        store = None
        st.error("ARGUS_PROTECTED_IPS의 IP/CIDR 형식을 확인하세요. 모의 대응이 중지되었습니다.")

    events_tab, sources_tab, response_tab, export_tab = st.tabs(
        ["이벤트 탐색", "수집 상태", "대응 기록", "보고서 및 연동"]
    )
    with events_tab:
        first, second, third, fourth = st.columns([3, 1.3, 2, 1.5])
        needle = first.text_input("IP·사용자·이벤트 검색", key=f"search-{mode}").strip().casefold()
        minimum = second.selectbox("최소 레벨", LEVELS, key=f"level-{mode}")
        hosts = third.multiselect("발생 시스템", sorted({r["host"] for r in rows}),
                                  key=f"host-{mode}", placeholder="전체 시스템")
        inputs = fourth.multiselect("수집 원본", ["alerts", "archives"],
                                   key=f"source-{mode}", placeholder="전체 원본")
        limit = st.selectbox("시간 범위", [0, 1, 24, 168], format_func=lambda h: f"최근 {h}시간" if h else "전체")
        cutoff = (datetime.now(timezone.utc) - timedelta(hours=limit)).timestamp()
        visible = [
            r for r in rows if LEVELS.index(r["level"]) >= LEVELS.index(minimum)
            and (not hosts or r["host"] in hosts) and (not inputs or r["source"] in inputs)
            and (not limit or r["epoch"] >= cutoff)
            and (not needle or any(needle in str(r[k]).casefold()
                                   for k in ("src_ip", "user", "host", "rule_id", "message")))
        ]
        overview = st.columns(4)
        high_risk = sum(r["score"] >= 70 for r in visible)
        ready = sum(r["status"] == "ready" for r in status)
        metrics = [
            ("normal", "필터 결과", len(visible)),
            ("danger" if high_risk else "success", "고위험 · 70점 이상", high_risk),
            ("normal", "발생 시스템", len({r["host"] for r in visible})),
            ("success" if ready == 2 else "warning", "수집 파일", f"{ready} / 2"),
        ]
        descriptions = {"danger": "조사 필요", "success": "정상", "warning": "파일 상태 확인"}
        for index, (column, (tone, title, value)) in enumerate(zip(overview, metrics)):
            with column, st.container(key=f"summary-{tone}-{index}"):
                st.metric(title, value)
                if tone != "normal":
                    st.caption(descriptions[tone])
        st.caption("최근 저장 이벤트 최대 5,000건을 표시합니다. Alerts와 Archives의 행은 각각 집계합니다.")
        if visible:
            left, right = st.columns([2.45, 1], gap="large")
            with left:
                st.subheader("이벤트 스트림")
                table = [{
                    "시간(UTC)": r["timestamp"][:19].replace("T", " "),
                    "등급": r["level"], "위험": r["score"], "이벤트": r["message"],
                    "시스템": r["host"], "출발지": r["src_ip"], "사용자": r["user"], "원본": r["source"],
                } for r in visible]
                st.dataframe(table, hide_index=True, height=360)
                with st.expander("로그 레벨·사용자별 통계"):
                    counts = Counter(r["level"] for r in visible)
                    severity = pd.DataFrame([{"등급": level, "이벤트": counts[level]} for level in LEVELS])
                    colors = (["#8292aa", "#70a4ff", "#6cceca", "#f2bd62", "#ff9b70", "#fa8792",
                               "#f18aba", "#c6a0ff"] if dark else
                              ["#64748b", "#315dc2", "#117b77", "#a15b00", "#bd430a", "#c42c44",
                               "#a42c66", "#6b42b7"])
                    ink = "#e2e8f0" if dark else "#25344a"
                    chart = alt.Chart(severity).mark_bar(cornerRadiusTopLeft=4, cornerRadiusTopRight=4).encode(
                        x=alt.X("등급:N", sort=list(LEVELS), axis=alt.Axis(labelAngle=-35)),
                        y=alt.Y("이벤트:Q", axis=alt.Axis(tickMinStep=1)),
                        tooltip=["등급:N", "이벤트:Q"],
                        color=alt.Color("등급:N", scale=alt.Scale(domain=list(LEVELS), range=colors), legend=None),
                    ).configure(background="transparent").configure_axis(
                        labelColor=ink, titleColor=ink, gridColor="#28313c" if dark else "#e2e8f0",
                    )
                    st.altair_chart(chart, width="stretch", theme=None)
                    users = Counter(r["user"] for r in visible if r["user"])
                    if users:
                        st.dataframe([{"사용자": u, "이벤트": n} for u, n in users.most_common(20)],
                                     hide_index=True)
            with right:
                by_id = {f"{r['source']}:{r['fingerprint']}": r for r in visible}
                picked = st.selectbox(
                    "조사할 이벤트", list(by_id), index=None, key=f"event-{mode}",
                    placeholder="이벤트를 선택하세요",
                    format_func=lambda key: (
                        f"{by_id[key]['timestamp']} · {by_id[key]['host']} · "
                        f"{by_id[key]['level']} · {by_id[key]['source']} · {by_id[key]['fingerprint'][:12]}"
                    ),
                )
                if picked in by_id:
                    investigation(by_id[picked], store)
                else:
                    st.caption("현재 결과에서 위험 점수가 가장 높은 이벤트")
                    investigation(max(visible, key=lambda r: r["score"]), None)
        else:
            st.info("조건에 맞는 이벤트가 없습니다.")

    with sources_tab:
        st.subheader("Wazuh JSONL 읽기 상태")
        for source in status:
            show = st.success if source["status"] == "ready" else (
                st.warning if source["status"] == "missing" else st.error
            )
            show(f"{source['source']} · {STATUS[source['status']]}")
        st.caption("이 화면은 파일 읽기 상태를 표시합니다. 에이전트 연결은 Wazuh Dashboard에서 확인하세요.")
        st.dataframe([{
            "원본": r["source"], "상태": STATUS[r["status"]], "파일": r["path"],
            "최근 읽기(UTC)": r["checked_at"], "최근 이벤트(UTC)": r["last_event"],
            "이번 수집": r["added"], "건너뜀": r["skipped"], "남은 바이트": r["backlog"],
            "파일 교체 감지": bool(r["rotated"]),
        } for r in status], hide_index=True)

    with response_tab:
        if store is not None:
            response_queue(store)

    with export_tab:
        st.subheader("필터 결과 내보내기")
        st.caption(f"{label} · {len(visible):,}건 · 다운로드 파일에 로그와 식별자가 포함될 수 있습니다.")
        buttons = st.columns(2)
        if buttons[0].button("CSV·JSON 생성"):
            st.session_state[f"data-export-{mode}"] = (len(visible), csv_bytes(visible), json_bytes(visible))
        if buttons[1].button("PDF 생성"):
            st.session_state[f"pdf-{mode}"] = (len(visible), pdf_bytes(visible, mode=label))
        if snapshot := st.session_state.get(f"data-export-{mode}"):
            count, csv, json_data = snapshot
            st.caption(f"CSV·JSON 생성 시점 · {count:,}건")
            columns = st.columns(2)
            columns[0].download_button("CSV 다운로드", csv, f"argus-{mode}.csv", "text/csv", on_click="ignore")
            columns[1].download_button("JSON 다운로드", json_data, f"argus-{mode}.json",
                                       "application/json", on_click="ignore")
        if report := st.session_state.get(f"pdf-{mode}"):
            count, data = report
            st.download_button(f"생성 시점 PDF 다운로드 · {count:,}건", data,
                               f"argus-{mode}.pdf", "application/pdf", on_click="ignore")
        with st.expander("Claude 분석 · Shuffle 알림"):
            st.caption("원본 로그, 호스트, IP, 사용자 이름을 제외한 집계 데이터만 전송합니다.")
            consent = st.checkbox("현재 필터 결과의 집계 전송을 확인합니다.", key=f"send-{mode}")
            claude = st.button("Claude 분석 요청", disabled=not consent or not visible)
            shuffle = st.button("Shuffle 알림 전송", disabled=not consent or not visible)
            try:
                if claude:
                    st.session_state[f"claude-{mode}"] = (len(visible), analyze_with_claude(visible))
                if shuffle:
                    notify_shuffle(visible)
                    st.success("Shuffle에 집계 알림을 전송했습니다.")
            except IntegrationError as exc:
                st.error(str(exc))
            if answer := st.session_state.get(f"claude-{mode}"):
                st.caption(f"요청 시점 분석 · {answer[0]:,}건")
                st.text(answer[1])


dashboard()
