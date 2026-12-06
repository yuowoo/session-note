# 세션노트

한국어 TRPG 시나리오 리뷰·완주자 커뮤니티. SvelteKit + TypeScript 프런트엔드를 정적으로 제공하고, Supabase Auth와 PostgreSQL RPC가 사용자 식별과 서버 측 쓰기 권한 검사를 담당합니다. 익명 사용자에게 배포되는 키는 publishable key 한 개입니다.

## 바로 실행

Node.js 24와 npm을 사용합니다. 압축을 풀고 package.json이 있는 폴더에서 실행하세요.

```sh
npm ci
npm run dev
```

터미널에 표시된 주소를 여세요. 환경 변수가 비어 있으면 창작 시나리오 6개와 예시 리뷰가 있는 읽기 전용 견본이 열립니다. 검색, 필터, 정렬, 항목별 통계, 키워드 막대 클릭, 스포일러 열기와 작성 양식을 시연할 수 있습니다. 견본에는 회원 계정과 공개 채팅 기록이 없으며 쓰기 동작은 비활성화됩니다. 키를 연결하면 DB 데이터를 사용합니다. 운영 DB에는 예시 리뷰를 넣지 않습니다.

## Supabase 연결

1. 기존 Supabase 프로젝트 `trpg-review` (ref `poumtvsummvuxvyhrdah`)를 사용합니다. Data API를 켜고 public을 노출 스키마로 둡니다. archive는 API 노출 목록에서 제외합니다.
2. 운영 DB에는 001~018이 반영되어 있습니다. 이번 호스팅 이전에는 SQL 실행이 필요 없습니다. 019_guest_password.sql(비회원 닉네임·비밀번호 작성)은 새로 적용해야 합니다. 적용 전에 pgcrypto가 extensions 스키마에 있는지 확인합니다. 향후 스키마 변경은 새 마이그레이션으로 관리합니다.
3. Auth에서 Email 가입 및 이메일 확인을 활성화합니다. 이메일 OTP 유효시간 600초, 재요청 간격 60초, 비밀번호 최소 8자와 서비스 규모에 맞는 요청 제한을 설정합니다. **Confirm signup 이메일 템플릿**에 supabase/templates/code.html의 내용을 넣습니다. 링크 대신 코드 입력을 사용하는 앱입니다.
4. 실제 외부 사용자에게 보내려면 Supabase Auth에 발송 가능한 SMTP를 설정하고 발신 주소를 검증합니다. SMTP 자격증명은 공급자 대시보드에만 입력합니다. Realtime 설정에서 비공개 채널을 사용합니다. 메시지 변경 알림에는 본문이 들어가지 않습니다.
5. .env.example을 .env.local로 복사합니다. 아래 두 값을 프로젝트의 Connect/API Keys에서 복사한 값으로 채우고 개발 서버를 재시작합니다.

```dotenv
PUBLIC_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
PUBLIC_SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLISHABLE_KEY
```

6. 회원가입 → 이메일 코드 확인 → 비밀번호 로그인까지 진행하면 프로필이 생성됩니다. 가입 직후 확인 세션은 커뮤니티에 접근할 수 없습니다.
7. 최초 관리자는 SQL Editor에서 아래 SQL의 UUID를 Auth Users에서 확인한 본인 UUID로 교체하여 지정합니다. 이후 새로고침하면 상단에 관리 메뉴가 표시됩니다.

```sql
update archive.profiles set admin = true
where id = '00000000-0000-0000-0000-000000000000';
```

Docker와 Supabase CLI가 있는 PC에서는 프로젝트 루트에서 `supabase start`로 로컬 Auth·Postgres·Realtime을 함께 실행할 수 있습니다. `supabase status`의 API URL과 공개 키를 사용하세요. 로컬 확인 메일은 포트 54324의 메일함에서 확인합니다. 제공한 CLI 설정은 호스팅 대시보드에 자동 적용되지 않습니다. 이 결과물의 자동 검증은 아래의 PGlite 테스트로 수행했습니다.

## GitHub 및 Vercel 배포

현재 운영 주소는 https://session-note.earlydumpling9.chatgpt.site/ 입니다. 같은 Supabase 프로젝트를 두 사이트에서 사용할 수 있습니다.

1. GitHub 개인 계정에 빈 **Private** 저장소를 만듭니다. 소스 ZIP을 풀고 `package.json`이 있는 폴더에서 아래 명령을 실행합니다. 커밋 전에 `git status --short`로 파일 목록을 확인합니다. 프로젝트에 포함된 `.gitignore`는 `.env.local`, 빌드 결과와 의존성을 제외합니다.
2. Vercel에서 **New Project → Import Git Repository**로 저장소를 선택합니다. Root Directory는 `package.json`이 있는 폴더, Framework Preset은 **Other**, Node.js는 **24.x**입니다. 프로젝트의 `vercel.json`이 설치 `npm ci`, 빌드 `npm run build`, 출력 `dist`를 지정합니다.
3. 첫 배포 전에 Vercel **Environment Variables → Production**에 `PUBLIC_SUPABASE_URL=https://poumtvsummvuxvyhrdah.supabase.co`와 `PUBLIC_SUPABASE_PUBLISHABLE_KEY`를 등록합니다. 키 값은 기존 trpg-review 프로젝트의 Publishable key입니다. 두 값은 빌드에 포함됩니다. 변경 후 재배포하고, Google Client Secret은 Supabase 공급자 설정에만 둡니다. 기존 DB의 마이그레이션을 다시 적용할 필요가 없습니다.
4. 배포할 시점에 Deploy를 누르고 배정된 고정 Production 도메인을 확인합니다. Supabase **Authentication → URL Configuration → Redirect URLs**에 그 도메인의 HTTPS 주소를 끝의 `/`까지 추가합니다. 예시는 `https://YOUR-PROJECT.vercel.app/`입니다. 현재 Sites 주소도 허용하고, 주 운영 주소를 실제로 이전할 때만 Site URL을 변경합니다. Preview에서 로그인을 시험한다면 해당 환경에도 두 변수를 설정하고 시험할 Preview 주소를 별도로 허용합니다.
5. Google Cloud의 승인된 리디렉션 URI는 `https://poumtvsummvuxvyhrdah.supabase.co/auth/v1/callback`입니다. Google에서 Supabase로 돌아오는 주소입니다. Supabase에서 앱으로 돌아올 때는 앱이 보낸 `location.origin + "/"`을 사용하며, 앱 루트에서 PKCE 코드를 세션으로 교환합니다.
6. Production 주소를 새 창에서 열고 화면의 링크를 통해 로그인 화면과 시나리오 상세로 이동합니다. `/#/login` 및 실제 상세 주소를 복사해 직접 열고 새로고침합니다. 해시 뒤 경로는 서버로 전송되지 않으므로 정적 서버는 두 경우 모두 루트의 `index.html`을 제공합니다. 일반 경로 `/login`은 이 앱의 공유 주소 형식이 아닙니다. 별도 SPA rewrite는 필요하지 않습니다.
7. Vercel 주소에서 기존 Google 계정으로 로그인한 뒤 같은 주소로 복귀하는지, 기존 내 리뷰가 보이는지, 리뷰 저장 후 새로고침해도 남는지 확인합니다. 완주 동의 후 커뮤니티도 확인합니다. 도메인이 달라 첫 로그인은 새로 진행합니다. 키가 빠지면 읽기 전용 견본이 열리므로 목록 표시만으로 연결 여부를 판단하지 않습니다.

```sh
git init -b main
git add .
git status --short
git commit -m "Add Session Note TRPG review archive"
git remote add origin https://github.com/YOUR_ACCOUNT/YOUR_REPOSITORY.git
git push -u origin main
```

## 데이터 설계와 권한

| 기능 | 저장 및 검증 방식 |
| --- | --- |
| 회원 | Auth 사용자 UUID를 프로필과 연결합니다. 비밀번호 인증 AMR과 프로필이 모두 필요합니다. 프로필 닉네임 변경은 이후 작성에 적용되며 과거 리뷰의 작성 닉네임은 보존합니다. |
| 비회원 | 닉네임과 비밀번호(4자 이상·72바이트 이하)로 리뷰를 작성합니다. 비밀번호는 pgcrypto bcrypt 해시로만 저장하며 어떤 조회 응답에도 포함하지 않습니다. 수정·삭제 때 글 없음과 비밀번호 틀림은 같은 응답을 돌려줍니다. 회원 닉네임과 같은 이름(공백·대소문자 무시)은 쓸 수 없습니다. 요청 제한은 IP별(x-forwarded-for의 마지막 항목, 해시로 저장), 글별 비밀번호 시도, IP와 무관한 전체 작성량 상한을 함께 씁니다. 작성 양식에는 honeypot 입력칸과 최소 작성 시간(5초) 검사가 있습니다. |
| 시나리오 | scenarios와 scenario_tags를 classifications로 연결합니다. 관리자만 등록·수정합니다. 표지와 소개는 이 프로젝트의 창작 예시입니다. |
| 항목별 평가 | criteria에서 이름·설명·표시 순서·활성 상태를 관리합니다. 각 별의 왼쪽과 오른쪽을 눌러 0.5~5점을 0.5점 단위로 입력합니다. 미평가는 scores 행을 만들지 않습니다. 각 항목은 해당 점수를 입력한 리뷰 수와 평균을 표시합니다. 시나리오 전체 평점은 공개 리뷰의 전체 만족도 평균입니다. 비활성 항목의 과거 점수는 보존합니다. |
| 리뷰 키워드 | keywords와 selections로 다대다 관계를 저장합니다. 키워드 비율의 분모는 해당 시나리오 전체 리뷰 수입니다. 복수 선택으로 비율의 합은 100%를 넘을 수 있습니다. 수정·삭제 후 원본 행에서 다시 집계합니다. |
| 스포일러 | review_list RPC가 표시 여부에 따라 제목과 본문을 비웁니다. 사용자가 열기를 누르면 open_review로 그 리뷰만 가져옵니다. 스포일러 지정은 작성자 책임이며 커뮤니티는 별도 권한을 사용합니다. |
| 커뮤니티 | admissions에 시나리오별 자기 신고 동의 시각을 기록합니다. 회원·동의 확인을 거쳐 최근 메시지 100개를 반환합니다. 메시지 쓰기는 입장 기록 FK를 만족해야 합니다. 본문은 승인된 조회 RPC로만 가져오며 비공개 Broadcast는 갱신 신호만 전달합니다. 수동 새로고침도 제공합니다. |
| 운영 | 작성자는 키워드를 제안할 수 있습니다. 공백·대소문자 정규화로 중복을 거르고, 관리자는 유사 제안을 기존 키워드와 대조해 정리하거나 승인·반려합니다. 회원 신고는 관리자 접수함에서 확인합니다. |
| 보호 | 원본 테이블은 비공개 스키마에 두고 RLS를 켰습니다. 기본 API 역할은 스키마에 접근할 수 없습니다. 권한을 제한한 SECURITY DEFINER RPC는 고정 search_path를 사용하고 소유권과 권한을 직접 확인합니다. 닉네임·제목·본문은 일반 Svelte 텍스트로 이스케이프합니다. 요청 제한은 DB의 원자적 upsert와 Auth 발송·검증 제한을 함께 사용합니다. |

관리자는 SQL Editor에서 다음처럼 평가 항목을 추가할 수 있습니다. 평가 양식과 상세 통계에 자동 반영됩니다.

```sql
insert into archive.criteria(label,description,position)
values ('단서 구성', '조사 중 단서가 연결되는 경험', 5);
```

## 검증 결과

```sh
npm test
npm run check
npm run build
npm run preview
```

- 자동 테스트 33개 통과. PGlite의 실제 PostgreSQL 엔진에서 마이그레이션을 실행하고 anon과 authenticated 역할을 전환했습니다. pgcrypto는 PGlite contrib 확장을 사용합니다. Auth의 서명 검증 이후 JWT 클레임과 realtime.send는 테스트 대역을 사용합니다.
- DB 테스트 28개는 원본 접근 제한, 회원·비회원 리뷰 권한, 스포일러 응답, 점수·키워드 집계와 실패 롤백, 시나리오별 입장·메시지 권한, 신고 중복, 비회원 비밀번호·동일 실패 응답·요청 제한·guest_hash 비노출·뷰 보안 설정, 관리자 승인, 요청 제한, 개인 태그 소유권, 공개 리뷰의 태그 표시, RLS 직접 변경 제한, 시나리오 삭제 보호 등을 검사합니다. 필터 테스트 7개는 AND/OR, 역할, 정렬과 비율을 검사합니다. 마크다운 테스트는 HTML 주입 차단, 기존 일반 텍스트 리뷰 표시, 첫 줄 제목 분리, 글자 수 제한과 편집기 왕복을 검사합니다.
- TypeScript/Svelte 검사 오류 0개·경고 0개. Vite 프로덕션 빌드 및 정적 출력 생성 통과.
- 브라우저에서 공개 견본 목록 → 제목 검색(6개에서 1개) → 상세 리뷰 → 비로그인 커뮤니티 입장 안내 이동을 확인했습니다.
- 운영 Supabase 이메일 송수신, 두 실제 사용자 간 세션 및 Realtime 전달, 개인 Vercel 배포는 계정 연결 후 검증해야 합니다.

### 운영 인수 테스트

1. 회원 A와 B를 가입시키고 양쪽 브라우저에서 로그인합니다. A의 리뷰를 수정하고 점수와 키워드 수가 바뀌는지 봅니다. B에게 수정·삭제가 표시되지 않는지 확인합니다.
2. 스포일러 리뷰 작성 후 새 시크릿 창에서 제목·본문이 기본 응답에 없는지 보고 열기 버튼으로 확인합니다. 리뷰 삭제 후 통계가 돌아오는지 확인합니다.
3. 비회원 C가 닉네임과 비밀번호로 리뷰를 등록합니다. 틀린 비밀번호로는 수정·삭제가 거절되는지, 맞는 비밀번호로는 수정·삭제할 수 있는지, 회원 닉네임으로는 등록이 거절되는지 확인합니다.
4. A만 한 시나리오에 동의한 상태에서 B와 로그인하지 않은 사용자의 접근이 막히는지 확인합니다. B도 동의한 후 두 브라우저에서 작성·실시간 갱신·본인 메시지 삭제를 확인합니다. 다른 시나리오는 다시 동의해야 합니다.
5. 일반 회원이 제안한 키워드를 관리자가 승인하고, 리뷰 폼에 나타나는지 봅니다. 신고가 접수함에 도착하는지 확인합니다.

## 구현 범위와 발표

P1의 탐색·회원 리뷰·다항목 별점·태그 통계·스포일러 보호를 구현했습니다. P2의 비회원(닉네임·비밀번호) 리뷰, 완주 동의, 비공개 토론, 관리자 시나리오·태그 검토와 신고 접수도 소스에 포함합니다. P3 중 실시간 알림 코드를 포함했습니다. 추천, 예정 목록, 사용자 차단, 제재 처리 UI는 후속 범위입니다. 현재 목록·리뷰 필터는 받아온 데이터를 브라우저에서 처리하므로 리뷰 수가 크게 증가하면 서버 페이지네이션을 추가할 수 있습니다.

**발표용 1분 시연**

1. 시나리오를 검색하고 상세 화면에서 역할과 복수 키워드로 원하는 경험을 좁힙니다.
2. 같은 화면에서 별점의 평가 인원과 키워드의 선택 비율을 비교합니다. 미평가 항목은 0점으로 계산하지 않습니다.
3. 스포일러 리뷰의 제목과 본문을 직접 열어 공개 범위를 설명합니다.
4. 커뮤니티 탭에서 회원 로그인과 시나리오별 완주 동의를 보여 줍니다. 공개 후기와 비밀 HO 토론이 서로 다른 권한을 갖는다는 점을 설명합니다.
5. DB 테스트 결과로 수정·삭제 때 집계가 함께 바뀌는 과정과 비회원 비밀번호 확인과 요청 제한을 보여 줍니다.

공식 참고 문서 — [Supabase 이메일 OTP](https://supabase.com/docs/guides/auth/auth-email-passwordless), [Auth 요청 제한](https://supabase.com/docs/guides/auth/rate-limits), [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security), [Realtime Broadcast](https://supabase.com/docs/guides/realtime/broadcast), [SvelteKit 정적 어댑터](https://svelte.dev/docs/kit/adapter-static).

### trpg-review 연결 확인

전달받은 프로젝트의 공개 Data API에 실제로 접근했습니다. SDK에는 /rest/v1/를 제외한 프로젝트 origin을 사용합니다. 운영 DB에 초기 마이그레이션과 반점 별점 변경을 적용했습니다. 프로젝트에 마이그레이션을 적용하기 전에는 운영 DB 준비 안내와 읽기 전용 견본을 표시합니다. 다음 페이지 새로고침에서 함수를 다시 확인합니다. 파일 다운로드판은 .env.local에 개인 프로젝트 값을 설정한 뒤 실행하세요. 일반 네트워크 오류는 별도 오류 상태로 표시합니다.

### 리뷰 서식

리뷰 작성 폼은 편집기 하나로 제목과 본문을 함께 씁니다. 첫 줄이 제목(title)이고 나머지가 본문(body)입니다. 소제목, 굵게, 기울임, 취소선, 인용, 목록, 번호 목록, 구분선을 쓸 수 있고 본문은 마크다운 문자열로 저장합니다. 부분 스포일러 내용은 굵게, 기울임, 취소선, 인용, 목록만 씁니다. 원시 HTML, 링크, 이미지, 코드, 표는 서식으로 해석하지 않고 글자 그대로 보여 줍니다. 보기 화면은 허용 목록 노드만 고정된 태그로 그리며 `{@html}`을 쓰지 않습니다(`src/lib/markdown.ts`, `MarkdownNodes.svelte`). 편집기(Tiptap)는 작성 폼을 열 때만 불러옵니다. 서식 기호도 글자 수(제목 100자, 본문 5,000자)에 포함됩니다. 댓글과 커뮤니티 메시지는 일반 텍스트입니다.

### 부분 스포일러와 참여 HO

편집기 툴바의 ‘스포일러’로 본문 중간에 스포일러 블록(최대 10개)을 넣으면 그 자리에 접힌 버튼이 표시됩니다. 블록 내용은 review_sections에 따로 저장되고 body에는 내용 없는 `[[spoiler]]` 줄만 남습니다. n번째 마커 자리에 n번째 단락을 표시하며, 마커가 없는 기존 리뷰는 단락을 본문 아래에 표시합니다. 마커보다 단락이 많으면 남는 단락을 끝에 붙이고, 단락보다 많은 마커는 표시하지 않습니다. 편집기에서 사용자가 입력한 `[[spoiler]]` 글자는 이스케이프되어 마커가 되지 않습니다. 목록에는 각 단락의 ID만 포함하고 독자가 선택한 단락만 별도 조회합니다. 리뷰 수정 시 단락과 HO는 한 트랜잭션으로 저장됩니다. 시나리오의 분류 태그에 ‘은닉 HO’가 있으면 등록한 플레이어 수까지 HO를 선택할 수 있습니다. PL은 HO1, GMPC로 참여한 진행자는 GM·HO1 형식으로 표시합니다. 각 단락에 공개 제목을 설정할 수 있습니다. 비워두면 스포일러 번호를 사용합니다.

Google 로그인은 Supabase OAuth와 PKCE를 사용합니다. Google Cloud 웹 클라이언트에 Supabase의 /auth/v1/callback 주소를 등록하고 Supabase Auth의 Google 공급자에 클라이언트 정보를 입력합니다. Supabase URL Configuration의 Redirect URLs에 실제 프런트엔드 origin과 끝의 /를 등록하세요. 새 회원은 탐사자 닉네임으로 시작하며 마이페이지에서 변경할 수 있습니다. SMTP 연결 전에는 일반 회원 가입에 Google을 사용합니다.


### 관리자 및 후기 태그

관리 화면에서 신규 시나리오를 저장하거나 기존 항목을 선택해 수정·삭제할 수 있습니다. 콘텐츠 관리에서 소프트 삭제와 복구가 가능합니다. 시나리오 영구 삭제는 연결된 리뷰와 커뮤니티 기록까지 삭제하므로 표시된 영향을 확인하세요.

관리 화면의 ‘기본 후기 태그’에서 공통 이름과 아이콘을 관리합니다. 회원은 ‘마이페이지 → 내 후기 태그’에서 개인 태그를 관리합니다. 리뷰 작성 중 새 창에서 태그를 추가한 경우 ‘태그 새로고침’을 누르면 작성 내용을 유지한 채 선택할 수 있습니다. 개인 태그를 사용한 리뷰에서는 누구나 이름과 아이콘을 볼 수 있습니다. 삭제된 태그는 새 리뷰에서 선택할 수 없고 기존 리뷰에는 표시됩니다.

GitHub의 main 브랜치를 Vercel Production에 연결합니다. Vercel에도 같은 두 PUBLIC 환경 변수를 빌드 환경에 지정하세요. 도메인을 추가할 때는 새 origin을 Supabase Auth Redirect URLs에 추가하세요.
