# GD Wiki

**GD Wiki는 Google 공유 드라이브에 있는 Markdown 문서를 팀 위키로 읽고 편집하는 오픈소스 웹 앱입니다.** Google 계정으로 로그인하고 공유 드라이브를 선택하면, 평소 쓰던 폴더에서 문서를 찾고 서로 연결할 수 있습니다.

Google Drive가 유일한 원본 저장소입니다. 위키에서 저장하면 같은 파일이 갱신되고, 공유 권한과 버전 기록은 Drive에서 관리합니다. 별도 데이터베이스를 운영하거나 문서를 위키로 옮길 필요가 없습니다.

**GD Wiki가 사라져도 모든 문서와 첨부파일은 Google Drive에 그대로 남습니다.** 언제든 Drive에서 파일을 열거나 다른 Markdown 편집기로 작업을 이어갈 수 있습니다.

[Google Drive 연결](#local에서-google-로그인-사용하기) · [팀용 배포](#cloud로-팀에-배포하기) · [Desktop 다운로드](https://github.com/BaeJin/gd-wiki/releases/latest/download/GD-Wiki.html) · [English](README.md)

[![GD Wiki에서 폴더와 전시 기획 문서를 함께 보는 화면](docs/cover-ko.png)](docs/preview.png)

## 팀에서 어떻게 쓰나요?

예를 들어 기획팀의 회의록에서 디자인팀의 작업 지침을 참조할 때, 두 문서가 서로 다른 공유 드라이브에 있어도 지침 원본으로 연결할 수 있습니다.

- **한 번만 수정합니다.** 지침을 업데이트하면 회의록의 링크로도 같은 원본을 읽습니다. 파일 ID로 연결하므로 파일 이름이 바뀌어도 링크가 유지됩니다.
- **권한은 Drive를 따릅니다.** 다른 드라이브로 이동하기 전에 대상과 이동 여부를 확인합니다. 링크를 추가해도 새 열람 권한이 생기지 않습니다.
- **관련 문서를 찾습니다.** 백링크로 지침을 인용한 회의록을 찾고, 지식 그래프로 프로젝트 문서의 연결을 살펴봅니다. 전체 관계를 보려면 선택 사항인 [공동 색인](#권한과-도구)을 설정하세요.

| Markdown 문서 편집 | 문서 연결 그래프 |
| --- | --- |
| [![Markdown 문서 편집](docs/editor.png)](docs/editor.png) | [![문서 연결 그래프](docs/graph.png)](docs/graph.png) |

### 폴더 만들기와 링크 공유

Local 또는 Cloud에서 공유 드라이브에 연결한 뒤 폴더 옆 **⋯ → 하위 폴더 만들기**를 선택합니다. 새 폴더는 비어 있어도 탐색 목록에 바로 나타납니다. 새 폴더의 **⋯** 메뉴에서 첫 문서를 만들 수 있습니다.

- **GD Wiki 링크 복사**로 복사한 주소를 열면 위키 탐색창에서 해당 폴더가 펼쳐집니다. 문서의 위키 링크는 상단 공유 아이콘으로 복사합니다.
- **Google Drive 링크 복사**를 누르면 폴더나 파일의 원본 주소가 복사됩니다. 문서에서는 상단 복사 아이콘이나 **⋯** 메뉴를 이용하세요.

위키 링크는 현재 접속한 주소를 사용합니다. Local에서는 localhost 주소가 복사되므로 팀원에게는 공용 Cloud 주소나 Drive 원본 링크를 공유하세요. 링크를 복사해도 Drive 접근 권한은 바뀌지 않습니다.

## 시작 방법 선택하기

| 하고 싶은 일 | 시작 방법 | 필요한 준비 |
| --- | --- | --- |
| 내 PC에서 공유 드라이브 연결 | [Local](#local에서-google-로그인-사용하기) | Node.js와 Google OAuth 클라이언트 |
| 팀원이 같은 URL로 접속 | [Cloud](#cloud로-팀에-배포하기) | Vercel과 Google OAuth 클라이언트 |
| 로그인 없이 예시나 로컬 폴더 열기 | [Desktop](#desktop으로-바로-시작하기) | Chrome 또는 Edge |
| Notion 자료를 Markdown으로 변환 | [Notion Importer](#notion에서-이전하기) | Notion HTML ZIP |

Local과 Cloud는 Google Drive API에 연결하는 독립 웹 앱입니다. Google Workspace Marketplace에 별도로 설치할 필요가 없습니다. 두 모드 모두 **공유 드라이브**를 지원하며 개인 ‘내 드라이브’는 목록에 표시하지 않습니다.

## Local에서 Google 로그인 사용하기

1. Google Cloud에서 Drive API를 켜고 OAuth 동의 화면과 테스트 사용자를 설정합니다. 웹 애플리케이션용 OAuth 클라이언트를 만듭니다.
2. 승인된 JavaScript 원본에 `http://localhost`와 `http://localhost:8790`을 등록합니다.
3. 프로젝트 루트에서 .env.example을 .env로 복사합니다. GD_CLIENT_ID에 발급받은 클라이언트 ID를 넣습니다. GD_DOMAIN은 선택 항목입니다. Cloud 전용 항목은 비워 둡니다.
4. Node.js 22 이상에서 `npm start`를 실행하고 [로컬 위키](http://localhost:8790)를 엽니다. 종료할 때 Ctrl+C를 누릅니다.
5. 로그인 후 **＋ 추가하기**로 공유 드라이브를 선택합니다. 토큰이 만료되면 다시 로그인합니다.

## Cloud로 팀에 배포하기

Vercel에서 프로젝트 루트를 가져오고 Other를 선택합니다. vercel.json의 빌드 명령과 출력 폴더를 사용합니다. 첫 배포 전에 아래 값을 Vercel 환경변수에 등록합니다.

- GD_ORIGIN에는 마지막 슬래시가 없는 운영 HTTPS 주소를 넣고 Google에 같은 JavaScript 원본을 등록합니다.
- GD_CLIENT_ID와 GD_GOOGLE_SECRET에는 웹 클라이언트의 ID와 보안 비밀을 넣습니다.
- GD_SESSION_KEY에는 `node -p "require('node:crypto').randomBytes(32).toString('hex')"`로 생성한 64자리 값을 넣습니다.
- GD_DOMAIN으로 Workspace 도메인을 제한할 수 있습니다. 비워 두면 앱에서 도메인을 제한하지 않습니다. GD_NAME은 표시 이름입니다. 로고는 public/logo.svg로 교체합니다.

환경변수 변경 후 재배포합니다. Cloud 세션은 최대 7일입니다. 확인 후 로그아웃하면 Google OAuth 권한 철회를 요청합니다. 운영용 비밀값을 public 폴더나 Git에 기록하지 마세요.

## Desktop으로 바로 시작하기

1. Chrome 또는 Edge에서 [GD Wiki Desktop](https://github.com/BaeJin/gd-wiki/releases/latest/download/GD-Wiki.html)을 엽니다. 소스만 받았다면 Node.js 22 이상으로 프로젝트 루트에서 `node desktop.cjs`를 실행하면 dist 폴더에 생성됩니다.
2. **예시 둘러보기**에서 문서 연결과 편집을 확인합니다. 예시 수정 내용은 새로고침하면 사라집니다.
3. **Markdown 폴더 열기**에서 UTF-8 형식의 .md 파일이 있는 폴더를 선택합니다. Google Drive 데스크톱 앱의 동기화 폴더도 선택할 수 있습니다.
4. **편집 → 원본 저장**을 누르면 브라우저가 쓰기 권한을 요청합니다. 동기화 폴더의 변경은 다른 사용자에게도 반영될 수 있습니다.

Desktop은 선택한 폴더에서 기존 문서를 편집합니다. 숨김 이름으로 시작하는 항목은 제외합니다. 변경된 파일 목록은 폴더를 다시 연결해 확인하세요. 저장 전 로컬 원문을 비교하지만 서버의 동시 편집 상태까지 확인할 수는 없습니다. 단일 HTML은 외부 이미지와 영상을 차단합니다. Drive ID 기반 위키 이동은 Local 또는 Cloud에서 사용하세요.

## Notion에서 이전하기

[GD Wiki Importer 다운로드](https://github.com/BaeJin/gd-wiki/releases/latest/download/GD-Wiki-Importer.html) · [출처 및 라이선스](importer/README.md#attribution)

1. Notion에서 하위 페이지와 첨부파일을 포함해 HTML로 내보냅니다.
2. 다운로드한 Importer HTML을 Chrome이나 Edge에서 열고 ZIP 파일과 새 빈 폴더를 선택합니다.
3. 변환 결과에서 누락된 문서와 첨부파일, 링크를 확인합니다. **Notion의 공유 권한은 이전되지 않습니다.** 대상 폴더의 접근 권한을 확인한 뒤 Google Drive에 올리세요.

이 도구는 MIT 라이선스의 [Obsidian Importer](https://github.com/obsidianmd/obsidian-importer)를 GD Wiki용으로 수정했습니다. 브라우저에서 별도로 실행되며 Google 로그인 없이 사용할 수 있습니다.

## 권한과 도구

기본 문서 탐색과 편집에는 공동 색인이 필요 없습니다. 공유 드라이브 전체의 관계를 분석하려면 Windows용 Indexer로 색인을 만들 수 있습니다.

Google 연동 모드는 전체 Drive 접근 권한과 앱 데이터 권한을 요청합니다. 목록 선택은 표시 설정이며 접근 권한은 Google Drive에서 관리합니다. 다른 드라이브로 연결할 때는 이동을 확인하고 대상 권한을 검사합니다. 공동 색인을 배포하면 파일명이나 연결 정보가 노출될 수 있으므로 접근 범위를 먼저 확인하세요.

Windows용 Linker와 Indexer 사용법은 [도구 안내](README.md#optional-tools)를 참고하세요. [보안 안내](SECURITY.md)도 함께 확인하세요.
