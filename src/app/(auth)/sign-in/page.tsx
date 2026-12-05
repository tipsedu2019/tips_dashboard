import { LoginForm1 } from "./components/login-form-1";
import { TipsLoginShell } from "@/components/tips-login/login-shell";

export default function Page() {
  return (
    <TipsLoginShell appName="대시보드" logoSrc="/tips-login-mark.png" brandHref="/">
      <LoginForm1 />
    </TipsLoginShell>
  );
}
