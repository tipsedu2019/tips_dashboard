# 운영 모드 입력 근거와 차단 조건 (f261578e)

**결론:** 프리셋 저장과 달리 운영 저장·휴보강에 호출을 연결하지 않는다. 현재 일반 읽기 RPC 중에는 필요한 6종 자료를 같은 사용자 범위와 같은 시점에 증명하는 응답이 없다. `private-effective-fragment.ts`는 **날짜 점유 한 조각만** 해석하는 합성용 후보이고 전체 PUSH, 성공 표지, 인증 권한, 엔진 판정을 반환하지 않는다. 새 RPC·인덱스·트리거·네트워크 호출은 만들지 않았다.

| 현재 자료 | 확인 가능 | 확인할 수 없는 것 / 처리 |
|---|---|---|
| 프리셋 `get_timetable_plan_v1` (20261022041000) | 해당 프리셋 자체 슬롯·적용된 스냅샷·카탈로그 | `asOfDate=1970-01-01`, 운영 슬롯/수업/회차/점유 빈 목록은 의도된 호환값이며 `complete=true`도 운영 범위 보장이 아니다. 운영 페이로드로 거절한다. |
| 단일 반 `get_class_schedule_v1(class,from,to)` (20261023091500) | normalized 모드는 해당 반의 영속 회차, 날짜·원 주간 슬롯 FK·카탈로그 ID·revision. legacy 모드는 수업 하나의 상속 context | 다른 반의 교사/방 점유·공유실 범위·해당 함수만으로 수업 과목과 운영 가능 전체 범위를 보증 못한다. 과목은 서버에서 허가된 반 ID와 `classes.id → subject`를 같은 스냅샷에 결합해야 한다. 이름으로 연결하지 않는다. |
| 내부 canonical 날짜별 reader/workset (20260929132914, 20261013193200, 20261031120000, 20261103170744, 20261106015549) | 정상화 회차의 `sourceSlotId`, 레거시 `inheritedWeeklySlotId`·실제 판정된 `overriddenWeeklySlotId`. 주간과 날짜·자원·해제 이후 `timetable_effective_date_v1` row 또는 `timetable_effective_workset_date_v1`의 `(v,occupancy_key)`. | `overriddenWeeklySlotId`는 private canonical 레거시 처리에서만 조건부로 생긴다. 화면 타입에는 보장되지 않고 프리셋 목록은 빈 값이다. 없던 override를 null로 추측하지 않는다. nullable 강의실은 명시적 미배정인지 미확정인지 별도 근거가 필요하다. 운영 검사가 계산한 oldday/newday는 함수 내 지역 변수이며 쓰기 baseline은 txid 기반이다. 커밋 후 외부에서 다시 읽을 영속 캐시가 아니다. |
| 휴보강 `get_makeup_effective_occupancy_v1` | 사용자 UI에 필요한 classId·className·날짜·분·강의실 **이름**·uncertain/allRooms·점유 id | teacherId·classroom UUID·legacy provenance·학교 내 공유실 전체성 미확정. “영어반 이름 + 방 이름 + 시간”으로 추정하지 않으며, 게다가 날짜 14일 제한이 전체 weekly read를 제거해 주지는 않는다. |
| `get_makeup_reservation_context_v1`와 `20261106062342` legacyBindings | 활성 목록(승인대기/관리대기/보강대기/완료), 선택된 캘린더 requestId의 활성 여부, 요청한 경우 검증된 특정 legacy pair | 일반 예약 응답의 className·강의실 표시 문자열은 UUID나 원회차와의 동일성 증거가 아니다. 일치 binding에는 현재 요청 ID/classId/updatedAt/종류·상태/원수업과 보강 회차/날짜·분/방까지 맞아야 한다. `activeEventRequestIds`는 링크한 신청이 살아 있는지만 나타내고 신청 슬롯과 별도 달력/실제 회차가 **같은** 예약인지는 증명하지 않는다. 해당 관계가 불명확하면 건너뛰거나 서로 상쇄하지 말고 RPC에 둔다. |
| `get_current_dated_conflict_dates_v1` 및 `get_current_dated_conflict_rows_v1` (20261130123000), 추가 경고 집계(20261130131900) | 첫 RPC는 actor에게 보이는 날짜 후보·제한/미완료 표지, 두 번째는 서비스 전용 날짜별 경고와 겹친 자원/분·classIds | 두 번째 응답에는 양쪽 slotId가 없고 key는 단방향 해시. 운영 validator 입력·권한 증거로 역산할 수 없다. 서비스 결과를 사용자 세션으로 그대로 내려보내지 않는다. 후속 통계 경고 함수도 raw 점유를 보강하지 않는다. |

**날짜별 경고와 저장 검사의 차이.** `current_warning_effective_day_v1`는 (1) 유효한 non-inherited 또는 exception/makeup 날짜 회차가 한쪽 이상이고 (2) 두 구간의 겹침 끝이 서울 기준 검사 시각 **뒤**인 쌍만 낸다. 정규 주간끼리만 겹치거나 당일 겹침이 막 끝났으면 경고 0개일 수 있다. 같은 날짜·요일의 미확정 점유는 해당 classId를 따로 모아 status=incomplete로 낸다. 실제 운영 쓰기는 변경 전후의 점유 키와 **중복도**를 비교해 새 충돌을 찾고, 단순 종강과 승인에는 별도 규칙이 있다. 둘 다 target-slot 현재 snapshot과 동일 계약이 아니다. 외부 함수가 승인하거나 DB 쓰기를 대신하지 않는다.

**가장 작은 안전한 재사용 지점.** 이미 운영 DB가 같은 요청에서 계산한 `newday[].v` / private date-reader 결과를 재사용하는 편이 가장 싸다. 추가 DB 호출이나 global 참조 복사를 없이 해당 수업/날짜/정확한 자원 키로 먼저 줄이고, 신규 외부 POST는 기존 DB 트랜잭션과 분리해야 한다. 예제 부분 어댑터는 확정된 classId→과목 결합이 없거나 날짜/슬롯 ID/자원/미배정 증명이 맞지 않거나 빈 목록이면 거절한다. 낮은 권한의 사용자가 볼 수 없는 수업은 원본 식별자로 노출하지 않는다. 외부 호출은 이 단편만으로 완전성을 주장할 수 없으므로 꺼 둔다.

**정말 별도 read-only RPC가 필요할 경우의 승인 전 설계** (미구현):
1. 날짜 최대 7개, 변경된 승인 범위 내 class/room/teacher 키 ≤32개, response ≤256 rows 및 64 KiB 제안. 중복·잘못된 날짜/키·타 기관·권한 밖 자원은 거절. 이름·raw JSON·학사 메모 입력 금지. 빈/초과/부분은 정상적인 빈 판정이 아니다.
2. 먼저 기존 actor/반 권한을 적용한다. 공유실은 같은 강의실 UUID/시간의 영어·과학만; 같은 과목이라도 다른 반의 식별자를 무턱대고 공개하지 않는다. 엔진 내부의 불투명 ID와 사용자별 표시 권한은 별개다. service_role에만 의존하는 actor 우회는 허용하지 않는다.
3. **전량 스캔 대체 금지.** 주간 (class_id,weekday,start_time), 회차 (class_id,session_date,start_time,id) 기존 인덱스로 반 단위 첫 후보를 좁힌다. 반을 특정하지 못하는 교사/교실 교차조회는 자원+요일/날짜+분 역색인 및 legacy 해석/미확정 sentinel이 검증되기 전 활성화하지 않는다. 기존 private `read_makeup_operating_reference_v1`·전역 weekly reader의 결과에 LIMIT만 뒤에 붙이는 방식은 불가. 합성 DB EXPLAIN/버퍼·동시 실행·시간제한으로 실제 인덱스 선필터를 확인해야 한다.
4. 같은 read snapshot 시점의 occupancy·class subject·공유실 catalog·request/event/actual-session 정확한 연결/원수업 취소를 합한다. 누락·ID 불일치·미확정 출처·롤오버면 보류하고 기존 권위 RPC로 돌아간다. 인증·필드·감사·I/O 회귀/독립 리뷰 후 preview에서 계약을 먼저 검증한다.

**격리 증거:** `tests/timetable-engine-operating-source-boundary.test.mjs`에서 프리셋 빈 호환값, 휴보강 이름만, 슬롯 ID 없는 경고, 확정된 private 조각, null 방/과목 누락·중복·빈 날짜를 검증한다. 기존 PostgreSQL oracle 명령에서 마이그레이션 원문의 날짜 전체 함수 13조건도 추가 실행한다. 전체 경고 13조건은 범위가 다른 외부 엔진과 같다고 주장하기 위한 tests가 아니라 차이와 근거 스키마를 증명하는 golden이다.
