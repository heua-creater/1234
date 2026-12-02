# ARGUS v2.0 MVP

ARGUS는 Wazuh 이벤트를 SQLite에 모아 시간순으로 살펴보는 로컬 보안 관제 도구입니다. 처음에는 데모에서 로그 검색, 위험 근거 확인, 대응 모의 검토, 보고서 다운로드를 연습하세요. 데모는 Windows PC만으로 실행할 수 있습니다.

## 1. 이름과 저장 위치

Windows 바탕화면의 `SK-PROJECT`에 VMware Workstation Pro 17의 VM을 역할별로 저장합니다. `argus-sk-proj`는 아래 설치 명령을 실행할 소스 폴더입니다.

| 역할 | 바탕화면 `SK-PROJECT` 아래 VM 폴더 | Linux 호스트명 | 운영체제 | 실습 IP 예시 |
|---|---|---|---|---|
| Wazuh Manager, ARGUS | `Master-Ubuntu-sk-proj` | `ubuntu-master-sk-proj` | Ubuntu 18.04.5 LTS | `192.168.100.150` |
| 사용자 PC | `Client-Ubuntu-sk-proj` | `ubuntu-client-sk-proj` | Ubuntu 18.04.5 LTS | `192.168.100.128` |
| 보호 대상 서버 | `Rocky-Linux-sk-proj` | `rocky-linux-sk-proj` | Rocky Linux 8 | `192.168.100.130` |
| 실습용 VM | `Kali-Linux-sk-proj` | `kali-linux-sk-proj` | Kali Linux 2018.4 (이 PC의 실습용 ISO) | `192.168.100.134` |

공통 대역 예시는 `192.168.100.0/24`입니다. 각 Linux 터미널에서 `hostname`과 `ip -br address`로 이름과 주소를 확인하세요. Windows에서는 VMware의 Virtual Network Editor에서 실습 VMnet의 대역을 확인합니다. 아래 명령은 IP, 호스트명, VMware 설정을 변경하지 않습니다.

## 2. Windows에서 데모 열기

1. Windows용 uv를 준비합니다. 설치 후 PowerShell을 새로 열고 `uv --version`이 출력되는지 확인합니다. [uv 공식 설치 안내](https://docs.astral.sh/uv/getting-started/installation/)
2. 파일 탐색기에서 `argus-sk-proj`를 열고 주소 표시줄에 `powershell`을 입력한 뒤 Enter를 누릅니다. 열린 창에서 아래 명령을 순서대로 실행합니다.

```powershell
uv python install 3.12
uv venv --managed-python --python 3.12 .venv-sk-proj
uv pip sync --python .venv-sk-proj\Scripts\python.exe --only-binary :all: --require-hashes requirements-windows.lock
.\.venv-sk-proj\Scripts\python.exe -m streamlit run app.py --server.address 127.0.0.1 --browser.gatherUsageStats false
```

3. 브라우저에서 [ARGUS 데모](http://127.0.0.1:8501)를 엽니다. 종료하려면 PowerShell에서 `Ctrl+C`를 누릅니다. 포트가 이미 사용 중이면 실행 명령 끝에 `--server.port 8502`를 붙이고 브라우저에서도 포트를 바꿉니다.

## 3. Ubuntu 18.04.5에서 데모 열기

ARGUS에는 uv가 내려받는 별도의 Python 3.12를 사용합니다. Ubuntu 기본 Python은 운영체제에서 계속 사용합니다. 이 절차의 대상은 `x86_64` VM입니다. `uname -m`에서 `x86_64`, `getconf GNU_LIBC_VERSION`에서 Ubuntu 18.04 계열의 `glibc 2.27`을 확인하세요. uv와 관리형 Python의 x86_64 바이너리는 glibc 2.17 이상을 지원합니다. [uv 플랫폼 지원](https://docs.astral.sh/uv/reference/policies/platforms/) · [관리형 Python 실행 요구사항](https://github.com/astral-sh/python-build-standalone/blob/main/docs/running.rst) · [Ubuntu glibc 보안 공지](https://ubuntu.com/security/notices/USN-8005-1)

소스 폴더를 VM으로 복사한 후 [uv 공식 설치 안내](https://docs.astral.sh/uv/getting-started/installation/)의 Linux 절차를 실행합니다. 터미널을 다시 열고 `uv --version`을 확인한 다음 소스 폴더에서 아래를 실행하세요. 첫 설치에는 인터넷 접속이 필요합니다.

```bash
uv python install 3.12
uv venv --managed-python --python 3.12 .venv-sk-proj
uv pip sync --python .venv-sk-proj/bin/python --only-binary :all: \
  --require-hashes requirements-ubuntu.lock
.venv-sk-proj/bin/python -c 'import streamlit, pyarrow, reportlab, ssl, sqlite3; print(streamlit.__version__, pyarrow.__version__, sqlite3.sqlite_version)'
.venv-sk-proj/bin/python -m streamlit run app.py --server.address 127.0.0.1 --browser.gatherUsageStats false
```

VM 브라우저에서 [ARGUS 데모](http://127.0.0.1:8501)를 엽니다. VM에 브라우저가 없고 기존 SSH 접속이 가능하면 Windows의 다른 PowerShell에서 `ssh -N -L 8501:127.0.0.1:8501 사용자명@실제_Master_IP`를 실행한 뒤 Windows 브라우저에서 같은 주소를 엽니다.

Windows와 Ubuntu용 잠금 파일에 패키지 버전과 해시를 고정했습니다. Ubuntu 잠금은 Python 3.12와 `x86_64-manylinux_2_17` 바이너리를 기준으로 생성했습니다. 실제 Ubuntu VMware에서 위 import 명령으로 최종 점검하세요. [uv 명령 참조](https://docs.astral.sh/uv/reference/cli/) · [Streamlit 1.52.2](https://pypi.org/project/streamlit/1.52.2/) · [ReportLab 4.4.7](https://pypi.org/project/reportlab/4.4.7/)

## 4. 데모 확인 순서

기본 테마는 밝은 화면입니다. 사이드바에서 **검은 화면**을 누르면 전환되고, **밝은 화면**을 누르면 돌아옵니다.

1. 데모 모드에서 데이터가 나타나는지 확인합니다. 최초 실행에서 샘플 JSONL이 생성됩니다.
2. 검색에 `192.168.100.134`를 넣고 Rocky와 높은 심각도를 선택합니다. 이벤트를 골라 위험 점수와 근거를 확인합니다.
3. 점수가 높은 alerts 이벤트를 선택해 대응을 제안하고 승인한 뒤 검증합니다. 기본 정책은 70점 이상, 15분 이내입니다. 검증은 정책과 승인 상태를 다시 검사하는 dry-run입니다. 실제 방화벽이나 Wazuh에는 규칙을 추가하지 않습니다.
4. **보고서 및 연동**에서 **CSV·JSON 생성** 또는 **PDF 생성**을 누른 뒤 내려받습니다. 저장한 보고서에는 생성 시점의 필터 결과가 담깁니다. 한글 PDF에 사용할 글꼴을 지정하려면 GUI 실행 전에 `ARGUS_PDF_FONT`에 한글 TTF의 전체 경로를 설정합니다.

SQLite는 `state-sk-proj/demo.sqlite3`와 `state-sk-proj/live.sqlite3`로 분리됩니다. 샘플 로그는 `state-sk-proj/demo-sk-proj`에 저장됩니다. 통계와 점수는 조사 우선순위 참고용입니다. Wazuh 0~15 레벨이 ARGUS의 DEBUG, INFO, NOTICE, WARNING, ERROR, CRITICAL, ALERT, EMERGENCY로 정규화되고, 규칙 레벨이 없는 이벤트는 INFO입니다. 위험 점수는 원본 레벨과 같은 IP·호스트의 직전 5분 반복도를 사용합니다.

## 5. 이미 설치된 Wazuh 읽기

ARGUS는 Wazuh Manager가 제공하는 JSONL 파일을 읽습니다. 기본 경로는 `/var/ossec/logs/alerts/alerts.json`과 `/var/ossec/logs/archives/archives.json`입니다. 아카이브 파일은 Manager에서 JSON 아카이빙을 활성화한 경우 생성되며, 해당 운영자가 용량과 보존 정책을 확인해야 합니다. [Wazuh 이벤트 로그 설정](https://documentation.wazuh.com/current/user-manual/manager/event-logging.html)

기존 읽기 권한이 있는 일반 계정을 사용하세요. 권한이 없다면 승인된 읽기 전용 복사본부터 확인합니다. JSONL은 한 줄에 JSON 객체 하나가 들어 있으며 마지막 줄에도 줄바꿈이 필요합니다. 원본에서 경로를 바꿔 읽으려면 실행 전에 환경 변수를 지정합니다.

```bash
export ARGUS_ALERTS_PATH="$HOME/wazuh-copy-sk-proj/alerts.json"
export ARGUS_ARCHIVES_PATH="$HOME/wazuh-copy-sk-proj/archives.json"
.venv-sk-proj/bin/python runtime.py --mode live
```

경로는 복사본이 실제로 있는 곳으로 바꾸세요. 출력의 `ready`는 파일을 읽었다는 뜻입니다. Wazuh Agent가 현재 접속 중인지 여부는 Manager에서 따로 확인합니다. `missing`이면 경로와 아카이빙 설정을, `permission_denied`면 계정의 읽기 권한을 확인하세요. GUI를 실행할 때도 같은 터미널 환경을 사용하고 실제 로그 모드를 선택합니다.

브라우저를 닫은 상태에서도 수집하려면 `runtime.py --mode live --watch`로 실행합니다. 수집기는 현재 파일에서 읽었던 위치를 SQLite에 저장하고 파일 교체나 잘림을 감지하면 새 파일 처음부터 이어갑니다. 이미 교체된 파일의 미수집 과거 줄은 자동으로 찾지 않습니다. 실제 Wazuh 로그와 내보내기 파일에는 IP, 사용자명, 이벤트 문자열이 포함될 수 있으므로 공유 전 내용을 확인하세요.

## 6. 선택 연동과 정책 범위

- Claude 분석에 필요한 환경 변수는 `ANTHROPIC_API_KEY`와 `ARGUS_CLAUDE_MODEL`입니다. 결과는 관제자가 보는 분석 텍스트입니다. [Claude API 키](https://platform.claude.com/docs/en/manage-claude/api-keys)
- Shuffle 알림에는 `ARGUS_SHUFFLE_WEBHOOK`에 HTTPS 주소를 지정합니다. 웹훅이 인증 헤더를 요구하면 `ARGUS_SHUFFLE_AUTHORIZATION`을 사용합니다. 알림 전용 워크플로만 연결하세요. [Shuffle 트리거](https://shuffler.io/docs/triggers)
- 연동에는 버튼으로 요청한 집계만 전송합니다. 원본 메시지, IP, 호스트명, 사용자명과 식별자는 전송 항목에서 제외합니다. 키와 웹훅 주소는 저장소나 화면 캡처에 넣지 마세요.
- 기본 보호 목록에는 루프백과 링크 로컬 주소, 예시 게이트웨이 `.1`, `.2`, Client `.128`, Rocky `.130`, Master `.150`이 포함됩니다. 실제 관리자 PC나 게이트웨이 주소도 `ARGUS_PROTECTED_IPS`에 쉼표로 구분한 IP 또는 CIDR로 추가하세요. 승인자 이름은 모의 대응의 로컬 감사 기록입니다. 다중 사용자 인증과 실제 차단 집행은 MVP의 범위 밖입니다.

## 7. 테스트 실행

```powershell
.\.venv-sk-proj\Scripts\python.exe -m unittest discover -v
```

```bash
.venv-sk-proj/bin/python -m unittest discover -v
```

테스트는 임시 파일과 모의 외부 호출로 수집, 위험 점수, 대응 승인·만료, 집계 전송, 내보내기와 GUI 흐름을 확인합니다. VMware Workstation Pro 17, Ubuntu 18.04.5 게스트, 실제 Wazuh Manager·Agent, 실제 Claude·Shuffle 서비스 연결은 현장 검증이 필요합니다.
