"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { useRouter, useSearchParams } from "next/navigation";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Alert, AlertDescription } from "@/components/ui/alert";
import styles from "@/components/tips-login/login-design.module.css";
import { GoogleMark, LoginSeparator } from "@/components/tips-login/login-parts";
import { cn } from "@/lib/utils";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { useAuth } from "@/providers/auth-provider";
import { getAuthErrorMessage } from "@/lib/auth-error-messages";
import { getAuthReturnPath } from "@/lib/auth-return-path";

import { googleLoginCallback, googleLoginEnabled, storeGoogleReturn } from "@/lib/google-staff-login";
import { createGoogleLoginClient } from "@/lib/supabase";

const googleErrors: Record<string, string> = {
  cancelled: "Google 로그인이 취소되었습니다.",
  staff: "등록된 직원의 Google 계정으로 로그인해 주세요.",
  oauth: "Google 로그인에 실패했습니다. 다시 시도해 주세요.",
};

const loginFormSchema = z.object({
  loginId: z.string().trim().min(1, "Google 이메일 또는 아이디를 입력해 주세요."),
  password: z
    .string()
    .min(1, "비밀번호를 입력해 주세요.")
    .min(6, "비밀번호는 6자 이상 입력해 주세요."),
});

type LoginFormValues = z.infer<typeof loginFormSchema>;

export function LoginForm1({
  className,
  ...props
}: React.ComponentProps<"div">) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { login, authError, user, loading } = useAuth();
  const rawNext = searchParams.get("next");
  const redirectTarget = getAuthReturnPath(rawNext);
  const nextQuery = rawNext ? `?next=${encodeURIComponent(rawNext)}` : "";
  const didRegister = searchParams.get("registered") === "1";
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleSubmitting, setIsGoogleSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const googleErrorKey = searchParams.get("google") ?? "";
  const googleError = googleLoginEnabled && Object.prototype.hasOwnProperty.call(googleErrors, googleErrorKey)
    ? googleErrors[googleErrorKey] : null;
  const form = useForm<LoginFormValues>({
    resolver: zodResolver(loginFormSchema),
    defaultValues: {
      loginId: "",
      password: "",
    },
  });

  useEffect(() => {
    if (!loading && user) {
      router.replace(redirectTarget);
    }
  }, [loading, redirectTarget, router, user]);

  const onSubmit = form.handleSubmit(async (values) => {
    if (isGoogleSubmitting) return;
    try {
      setSubmitError(null);
      setIsSubmitting(true);
      await login(values.loginId, values.password);
      router.replace(redirectTarget);
    } catch (error) {
      setSubmitError(getAuthErrorMessage(error, "로그인에 실패했습니다."));
    } finally {
      setIsSubmitting(false);
    }
  });

  const startGoogleLogin = async () => {
    if (loading || isSubmitting || isGoogleSubmitting || !googleLoginEnabled) return;
    try {
      setSubmitError(null);
      setIsGoogleSubmitting(true);
      const client = createGoogleLoginClient();
      if (!client) throw new Error();
      storeGoogleReturn(window.sessionStorage, redirectTarget);
      const { data, error } = await client.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: new URL(googleLoginCallback, window.location.origin).href,
          queryParams: { prompt: "select_account" },
          skipBrowserRedirect: true,
        },
      });
      if (error || !data.url) throw new Error();
      window.location.assign(data.url);
    } catch {
      setSubmitError(googleErrors.oauth);
      setIsGoogleSubmitting(false);
    }
  };

  return (
    <div className={cn(styles.controls, className)} {...props}>
      {didRegister && !submitError && !authError && !googleError && (
        <Alert role="status"><AlertDescription>가입이 완료되었습니다. 이메일 확인 후 로그인하세요.</AlertDescription></Alert>
      )}
      {(submitError || authError || googleError) && (
        <Alert variant="destructive"><AlertDescription>{submitError || authError || googleError}</AlertDescription></Alert>
      )}
      {googleLoginEnabled && (
        <>
          <Button type="button" size="form" variant="outline" className="min-h-12 w-full"
            disabled={loading || isSubmitting || isGoogleSubmitting}
            onClick={startGoogleLogin}>
            <GoogleMark />
            {isGoogleSubmitting ? "Google로 이동 중…" : "Google 계정으로 로그인"}
          </Button>
          <LoginSeparator />
        </>
      )}
      <Form {...form}>
        <form method="post" aria-labelledby="login-heading" onSubmit={onSubmit} className={styles.form}>
          <FormField
            control={form.control}
            name="loginId"
            render={({ field }) => (
              <FormItem className={styles.field}>
                <FormLabel>Google 이메일 또는 아이디</FormLabel>
                <FormControl>
                  <Input
                    className="min-h-12 md:text-base"
                    data-testid="sign-in-login-id"
                    type="text"
                    inputMode="email"
                    autoCapitalize="none"
                    autoComplete="username"
                    autoCorrect="off"
                    spellCheck={false}
                    enterKeyHint="next"
                    placeholder="name 또는 name@gmail.com"
                    {...field}
                    onChange={(event) => {
                      field.onChange(event);
                      setSubmitError(null);
                    }}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="password"
            render={({ field }) => (
              <FormItem className={styles.field}>
                <FormLabel>비밀번호</FormLabel>
                <div className={styles.password}>
                  <FormControl>
                    <Input
                      className="min-h-12 pe-16 md:text-base"
                      data-testid="sign-in-password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="current-password"
                      enterKeyHint="done"
                      {...field}
                      onChange={(event) => {
                        field.onChange(event);
                        setSubmitError(null);
                      }}
                    />
                  </FormControl>
                  <Button type="button" variant="ghost" className={styles.toggle}
                    aria-label={showPassword ? "비밀번호 숨기기" : "비밀번호 표시"}
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword((visible) => !visible)}>
                    {showPassword ? "숨기기" : "보기"}
                  </Button>
                </div>
                <FormMessage />
              </FormItem>
            )}
          />
          <Button type="submit" size="form" className="min-h-12 w-full"
            disabled={isSubmitting || isGoogleSubmitting}>
            {isSubmitting ? "로그인 중…" : "비밀번호로 로그인"}
          </Button>
        </form>
      </Form>
      <div className={styles.actions}>
        <Button asChild variant="link" className="min-h-11 sm:min-h-9"><Link href={`/forgot-password${nextQuery}`}>비밀번호 찾기</Link></Button>
        <Button asChild variant="link" className="min-h-11 sm:min-h-9"><Link href={`/sign-up${nextQuery}`}>회원가입</Link></Button>
      </div>
    </div>
  );
}
