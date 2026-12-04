# 상태 없는 시간표 검증 엔진
## 요청과 응답
대시보드는 이미 권한 확인된 스냅샷에서 검사에 필요한 슬롯·회차·점유·카탈로그·휴보강과 범위만 투영한다. 이름·학생·연락처·메모·인증 세션은 엔진에 전달하지 않는다. 검증 함수는 DB 연결, 운영 이벤트 큐, 캐시, 쓰기 또는 상태 복구를 하지 않는다.
성공 응답은 `{conflicts, checkedAt}`이며, 체크하지 못한 상태는 성공/빈 배열과 분리한다. 시간은 엔진 UTC ISO 시각이고 표시는 대시보드가 담당한다.
수신·송신의 임계 입력/출력은 각각 1 MiB/256 KiB. 송신은 HTTPS 고정 설정, 1회 요청, 다운로드 제한, 짧은 제한 시간, 리다이렉트·캐시 금지를 사용한다. 토큰은 서버에서만 보관한다.

## 초기 전환 단위
- 프리셋 편집은 수정된 항목의 이전·새 슬롯과 같은 프리셋의 겹칠 수 있는 점유만 사용한다. 날짜 기반 운영·휴보강 판정을 프리셋 편집으로 끌어오지 않는다.
- 운영 검증의 원본은 이미 승인된 스냅샷이어야 한다. 미해결 점유 및 다중 교사·교실 별칭, 한국 날짜, 회차 및 휴보강 대체/취소, 미배정 강의실을 이름 유사도나 추측으로 합치지 않는다.
- 수신 서비스는 대시보드 데이터베이스 자격 증명을 필요로 하지 않는다. 별도 실행 환경에 배포할 때도 쓰기/조회 권한은 만들지 않는다.
- 종강·승인에 제거된 사전 검사, 전역 충돌 메뉴 또는 배너를 되살리지 않는다. 드래그 미리보기 때문에 원격 호출하지 않는다.

## 실제 전환 게이트
1. 실제 현재 DB 함수 정의 및 각 호출점의 스코프 확인. 변경하지 않은 슬롯, source-slot provenance, 다중 슬롯 동일 반, 교사·교실 이중 충돌, 권한과 날짜 경계를 합성 DB에 재생한다.
2. 격리 프리뷰에서 같은 해석 입력에 대해 current RPC 대 엔진의 충돌 여부와 유형을 비교한다. 입력이 완전하지 않거나 범위 판정이 다른 경우는 판정 차이로 기록하고 대체하지 않는다.
3. 트래픽과 비용을 측정한다. 엔진을 켠다고 모든 화면/저장에서 DB와 엔진을 두 번 검사하지 않는다. 기본 꺼짐, 범위가 명시된 한 경로에서 시작하며 오류 시 기존 동작을 유지한다.
4. 경쟁하는 두 쓰기가 검증과 커밋 사이에 충돌할 수 있다. 원자적 DB 권한·잠금·검증은 여기서 삭제하지 않는다. 제거 또는 이전은 커밋 시점 동시성 보장을 별도로 설계하고 합성 경쟁 테스트를 거쳐야 한다.
5. 운영 시크릿, endpoint 구성과 운영 전환은 실제 리뷰·배포 권한 및 운영 QA를 확인한 뒤 수행한다. 순수 함수 성공이나 프리뷰 배포만으로 운영 완료를 선언하지 않는다.

## 격리 실행
- 독립 엔진: Node 22에서 `node --experimental-strip-types scripts/run-timetable-validator.mjs`. 기본 `127.0.0.1:8787`, `POST /api/v1/timetable/validate`. 격리 토큰으로 시작하며 외부 환경에서는 승인된 HTTPS 종단을 앞에 둔다.
- 대시보드 검증 프리뷰: 서버 `TIMETABLE_VALIDATION_PREVIEW=true`, 클라이언트 빌드 `NEXT_PUBLIC_TIMETABLE_VALIDATION_PREVIEW=true`, 서버 전용 발신 URL·토큰을 설정한다. 기존 프리셋 편집창의 ‘변경 배치 미리 검사’는 사용자가 눌렀을 때 한 번만 요청하며 저장·편성 미리보기와 분리된다. 기존 읽기 권한이 적용되는 프리셋 ID 한 건만 확인하며, 추가 DB 스냅샷 조회는 없다.
- 운영 날짜 검사 모드는 동일한 푸시 계약으로 합성 검사하되, 아직 운영 화면이나 승인/종강 경로에는 연결하지 않는다. 전체 실운영 RPC와의 동등성을 주장하지 않는다.

## 독립 배포 산출물
- Node 22에서 `node scripts/package-timetable-validator.mjs <새 디렉터리>`를 실행하면 런타임 파일 7개만 묶습니다. 대시보드, DB 클라이언트, 환경 변수 파일, 패키지 설치는 필요 없습니다. 산출물 디렉터리에서 위와 같은 실행 명령을 사용합니다.
- 대시보드는 엔진 수신 경로를 호스팅하지 않습니다. 인증된 프리뷰 전달 경로와 입력 투영만 유지합니다. 승인된 별도 HTTPS 종단에 산출물을 배포한 뒤에만 프리뷰를 켭니다.
- 실제 저장의 DB 권한·동시성 검증은 그대로 둡니다. 별도 엔진 연결 실패를 ‘충돌 없음’으로 표시하거나 기존 저장의 성공 조건으로 사용하지 않습니다.

## Cutover acceptance and measurement
- Treat the operator's explicit preset preview separately from save, approval, and close. A new preview adds one bounded authorization lookup and one HTTPS call, and does not by itself remove any existing RPC or improve dashboard page/save latency. The auth query and the engine share a single 1.5-second upstream budget after the request is parsed.
- Measure p50/p95 and errors for the **same user action** and identical synthetic data, at one and multiple concurrent users. Report engine compute, full dashboard wall time, and Postgres calls/shared buffer blocks separately. An in-process check is not a production network or disk I/O measurement.
- To replace an operating read-only validator, first prove full canonical snapshot coverage and result parity, including shared rooms, multiple dates, exceptions, skipped sessions, missing IDs, and stale revisions. The saving transaction retains its atomic verification unless a commit-time concurrency test proves equivalent guarantees.
- Keep feature toggles off in production until the release gates pass. Verify service outage/timeout, permission denial, stale snapshot and concurrent conflicting saves in isolation before enabling it. Never run a write smoke on production data.
