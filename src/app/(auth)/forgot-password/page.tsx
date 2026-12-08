import type { Metadata } from "next"
import { Suspense } from "react"
import { ForgotPasswordForm1 } from "./components/forgot-password-form-1"
import { TipsLoginShell } from "@/components/tips-login/login-shell"

export const metadata: Metadata = {
  title: "비밀번호 재설정 | TIPS Dashboard",
}

export default function ForgotPasswordPage() {
  return (
    <TipsLoginShell
      appName="대시보드"
      logoSrc="/logo_tips.png"
      brandHref="/"
      heading="비밀번호 재설정"
      description="가입에 사용한 Google 이메일로 재설정 링크를 보내드립니다."
    >
      <Suspense fallback={null}>
        <ForgotPasswordForm1 />
      </Suspense>
    </TipsLoginShell>
  )
}
