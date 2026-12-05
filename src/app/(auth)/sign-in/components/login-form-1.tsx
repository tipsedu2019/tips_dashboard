"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { useRouter, useSearchParams } from "next/navigation";
import { z } from "zod";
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
  password: z.string().min(6, "비밀번호는 6자 이상 입력해 주세요."),
});

type LoginFormValues = z.infer<typeof loginFormSchema>;

export function LoginForm1({
  className,
  ...props
}: React.ComponentProps<"div">) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { login, authError, user, loading } = useAuth();
  const redirectTarget = getAuthReturnPath(searchParams.get("next"));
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
        <p role="status" className={styles.notice}>가입이 완료되었습니다. 이메일 확인 후 로그인하세요.</p>
      )}
      {(submitError || authError || googleError) && (
        <p role="alert" className={styles.error}>{submitError || authError || googleError}</p>
      )}
      {googleLoginEnabled && (
        <>
          <button type="button" className={styles.button}
            disabled={loading || isSubmitting || isGoogleSubmitting}
            onClick={startGoogleLogin}>
            <GoogleMark />
            {isGoogleSubmitting ? "Google로 이동 중…" : "Google 계정으로 로그인"}
          </button>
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
                  <input
                    className={styles.input}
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
                <FormMessage className={styles.fieldError} />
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
                    <input
                      className={styles.input}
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
                  <button type="button" className={styles.toggle}
                    aria-label={showPassword ? "비밀번호 숨기기" : "비밀번호 표시"}
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword((visible) => !visible)}>
                    {showPassword ? "숨기기" : "보기"}
                  </button>
                </div>
                <FormMessage className={styles.fieldError} />
              </FormItem>
            )}
          />
          <button type="submit" className={styles.button + " " + styles.primary}
            disabled={isSubmitting || isGoogleSubmitting}>
            {isSubmitting ? "로그인 중…" : "비밀번호로 로그인"}
          </button>
        </form>
      </Form>
      <div className={styles.actions}>
        <Link href="/forgot-password" className={styles.link}>비밀번호 찾기</Link>
        <Link href="/sign-up" className={styles.link}>회원가입</Link>
      </div>
    </div>
  );
}
