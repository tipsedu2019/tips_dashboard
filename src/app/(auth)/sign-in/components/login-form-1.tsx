"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { useRouter, useSearchParams } from "next/navigation";
import { z } from "zod";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Alert, AlertDescription } from "@/components/ui/alert";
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
    <div className={cn("flex flex-col gap-6", className)} {...props}>
      <Card>
        <CardHeader className="text-center">
          <CardTitle className="text-xl">TIPS 로그인</CardTitle>
        </CardHeader>
        <CardContent>
          <Form {...form}>
            <form onSubmit={onSubmit}>
              <div className="grid gap-6">
                <div className="grid gap-4">
                  {didRegister && !submitError && !authError ? (
                    <Alert>
                      <AlertDescription>
                        가입이 완료되었습니다. 이메일 확인 후 로그인하세요.
                      </AlertDescription>
                    </Alert>
                  ) : null}
                  {(submitError || authError || googleError) && (
                    <Alert variant="destructive">
                      <AlertDescription>
                        {submitError || authError || googleError}
                      </AlertDescription>
                    </Alert>
                  )}
                  <FormField
                    control={form.control}
                    name="loginId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Google 이메일 또는 아이디</FormLabel>
                        <FormControl>
                          <Input
                            data-testid="sign-in-login-id"
                            type="text"
                            inputMode="email"
                            autoCapitalize="none"
                            autoComplete="username"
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
                      <FormItem>
                        <div className="flex items-center">
                          <FormLabel>비밀번호</FormLabel>
                          <Link
                            href="/forgot-password"
                            className="ml-auto text-sm underline-offset-4 hover:underline"
                          >
                            비밀번호 찾기
                          </Link>
                        </div>
                        <FormControl>
                          <Input
                            data-testid="sign-in-password"
                            type="password"
                            autoComplete="current-password"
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
                  <Button
                    type="submit"
                    className="w-full cursor-pointer"
                    disabled={isSubmitting || isGoogleSubmitting}
                  >
                    {isSubmitting ? "로그인 중..." : "로그인"}
                  </Button>
                  {googleLoginEnabled && (
                    <Button type="button" variant="outline" className="w-full"
                      disabled={loading || isSubmitting || isGoogleSubmitting}
                      onClick={startGoogleLogin}>
                      {isGoogleSubmitting ? "Google 연결 중..." : "Google 계정으로 로그인"}
                    </Button>
                  )}
                  <Button
                    asChild
                    variant="outline"
                    className="w-full cursor-pointer"
                  >
                    <Link href="/sign-up">회원가입</Link>
                  </Button>
                </div>
              </div>
            </form>
          </Form>
        </CardContent>
      </Card>
    </div>
  );
}
