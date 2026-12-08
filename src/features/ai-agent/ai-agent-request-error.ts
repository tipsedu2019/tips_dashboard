export class AiRequestServiceError extends Error {
  constructor(public code: string, public definite: boolean) {
    super(code)
  }
}

export function aiRequestErrorMessage(error: unknown) {
  if (
    error instanceof AiRequestServiceError &&
    [
      "ai_agent_stale_version",
      "ai_agent_conflict",
      "ai_agent_question_conflict",
      "ai_agent_terminal",
      "ai_agent_effect_unresolved",
    ].includes(error.code)
  ) {
    return "다른 변경사항이 있습니다. 새로고침한 뒤 다시 저장해 주세요."
  }
  if (
    error instanceof AiRequestServiceError &&
    ["ai_agent_forbidden", "ai_agent_unauthorized"].includes(error.code)
  ) {
    return "이 요청에 접근할 권한이 없습니다."
  }
  return "결과를 확인하지 못했습니다. 입력을 유지했습니다. 다시 시도해 주세요."
}
