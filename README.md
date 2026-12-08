# 1234

## T05 인수인계 검증

과제 4 서울 기온 관측소의 실제 일별 기록 CSV 다운로드 기능을 두 AI 세션에서 이어서 구현했습니다.

- [공개 비교 보고서](https://heua-creater.github.io/1234/t05-handoff/)
- [고정 검사 및 공통 상한](t05/fixed.md)
- [A의 7항목 인수인계 문서](t05/handoff.md)
- [A 검사 결과](t05/a-results.txt)와 [B 검사 결과](t05/b-results.txt)
- [B 패치 재현 및 증거 범위](t05/b-receipt.txt)

저장소 루트에서 Node.js로 `node t05/check.mjs`를 실행하면 고정 검사 10개를 재현할 수 있습니다.
