# GD Wiki

**GD Wiki가 사라져도 모든 문서와 첨부파일은 Google Drive에 그대로 남습니다.**

GD Wiki는 팀이 쓰던 Google 공유 드라이브를 위키로 만듭니다. **Google Drive가 유일한 원본 저장소입니다.** 편집한 내용은 원래 Markdown 파일에 바로 저장됩니다. 별도 데이터베이스 없이 운영할 수 있고, 언제든 같은 파일을 다른 편집기에서 열 수 있습니다.

- **기존 폴더와 공유 권한을 그대로 씁니다.** Google 계정으로 로그인하면 팀이 정한 폴더 구조에서 각자 권한이 있는 파일을 읽고 편집할 수 있습니다.
- **공유 드라이브가 달라도 원본을 연결합니다.** 파일 ID로 문서를 연결하고, 링크를 열 때 대상 문서의 열람 권한을 확인합니다.
- **문서 사이의 관계를 살펴봅니다.** 백링크로 현재 문서를 인용한 글을 찾고, 지식 그래프로 관련 문서를 탐색합니다.
- **실행 환경을 선택합니다.** 내 PC에서 Google Drive에 연결하거나 Vercel에 직접 배포할 수 있습니다. Desktop은 오프라인에서도 로컬 Markdown 폴더를 열 수 있습니다.

**[GD Wiki Desktop 다운로드](https://github.com/BaeJin/gd-wiki/releases/latest/download/GD-Wiki.html)** · [릴리스 노트](https://github.com/BaeJin/gd-wiki/releases/latest) · [English](README.md)

받은 HTML 파일을 Chrome이나 Edge로 열고 **예시 둘러보기**를 누르세요. 설치나 Google 로그인 없이 시작할 수 있습니다.

[![GD Wiki에서 폴더와 전시 기획 문서를 함께 보는 화면](docs/cover-ko.png)](docs/preview.png)

## 화면 둘러보기

가상의 전시 기획팀 문서로 촬영했습니다. 이미지를 누르면 크게 볼 수 있습니다.

| Markdown 문서 편집 | 문서 연결 그래프 |
| --- | --- |
| [![Markdown 문서 편집](docs/editor.png)](docs/editor.png) | [![문서 연결 그래프](docs/graph.png)](docs/graph.png) |

## Desktop으로 바로 시작하기

1. Chrome 또는 Edge에서 **GD Wiki.html**을 엽니다. 소스만 받았다면 Node.js 22 이상으로 프로젝트 루트에서 `node desktop.cjs`를 실행하면 dist 폴더에 생성됩니다.
2. **예시 둘러보기**에서 문서 연결과 편집을 확인합니다. 예시 수정 내용은 새로고침하면 사라집니다.
3. **Markdown 폴더 열기**에서 UTF-8 형식의 .md 파일이 있는 폴더를 선택합니다. Google Drive 데스크톱 앱의 동기화 폴더도 선택할 수 있습니다.
4. **편집 → 원본 저장**을 누르면 브라우저가 쓰기 권한을 요청합니다. 동기화 폴더의 변경은 다른 사용자에게도 반영될 수 있습니다.

Desktop은 선택한 폴더에서 기존 문서를 편집합니다. 숨김 이름으로 시작하는 항목은 제외합니다. 변경된 파일 목록은 폴더를 다시 연결해 확인하세요. 저장 전 로컬 원문을 비교하지만 서버의 동시 편집 상태까지 확인할 수는 없습니다. 단일 HTML은 외부 이미지와 영상을 차단합니다. Drive ID 기반 위키 이동은 아래 두 모드에서 사용하세요.

## Local에서 Google 로그인 사용하기

1. Google Cloud에서 Drive API를 켜고 OAuth 동의 화면과 테스트 사용자를 설정합니다. 웹 애플리케이션용 OAuth 클라이언트를 만듭니다.
2. 승인된 JavaScript 원본에 `http://localhost`와 `http://localhost:8790`을 등록합니다.
3. 프로젝트 루트에서 .env.example을 .env로 복사합니다. GD_CLIENT_ID에 발급받은 클라이언트 ID를 넣습니다. GD_DOMAIN은 선택 항목입니다. Cloud 전용 항목은 비워 둡니다.
4. Node.js 22 이상에서 `npm start`를 실행하고 [로컬 위키](http://localhost:8790)를 엽니다. 종료할 때 Ctrl+C를 누릅니다.
5. 로그인 후 **＋ 추가하기**로 공유 드라이브를 선택합니다. 개인 내 드라이브는 목록에 표시되지 않습니다. 토큰이 만료되면 다시 로그인합니다.

## Cloud로 팀에 배포하기

Vercel에서 프로젝트 루트를 가져오고 Other를 선택합니다. vercel.json의 빌드 명령과 출력 폴더를 사용합니다. 첫 배포 전에 아래 값을 Vercel 환경변수에 등록합니다.

- GD_ORIGIN에는 마지막 슬래시가 없는 운영 HTTPS 주소를 넣고 Google에 같은 JavaScript 원본을 등록합니다.
- GD_CLIENT_ID와 GD_GOOGLE_SECRET에는 웹 클라이언트의 ID와 보안 비밀을 넣습니다.
- GD_SESSION_KEY에는 `node -p "require('node:crypto').randomBytes(32).toString('hex')"`로 생성한 64자리 값을 넣습니다.
- GD_DOMAIN으로 Workspace 도메인을 제한할 수 있습니다. 비워 두면 앱에서 도메인을 제한하지 않습니다. GD_NAME은 표시 이름입니다. 로고는 public/logo.svg로 교체합니다.

환경변수 변경 후 재배포합니다. Cloud 세션은 최대 7일입니다. 확인 후 로그아웃하면 Google OAuth 권한 철회를 요청합니다. 운영용 비밀값을 public 폴더나 Git에 기록하지 마세요.

## 권한과 도구

Google 연동 모드는 전체 Drive 접근 권한과 앱 데이터 권한을 요청합니다. 목록 선택은 표시 설정이며 접근 권한은 Google Drive에서 관리합니다. 다른 드라이브로 연결할 때는 이동을 확인하고 대상 권한을 검사합니다. 공동 색인을 배포하면 파일명이나 연결 정보가 노출될 수 있으므로 접근 범위를 먼저 확인하세요.

Windows용 Linker와 Indexer 사용법은 [도구 안내](README.md#optional-tools)를 참고하세요. [보안 안내](SECURITY.md)도 함께 확인하세요.
