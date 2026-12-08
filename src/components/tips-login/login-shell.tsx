import type { ReactNode } from "react";
import Image from "next/image";
import { Card } from "@/components/ui/card";
import styles from "./login-design.module.css";

// TIPS login design v1. Shared layout with the Dashboard theme and controls.
export function TipsLoginShell({
  appName,
  logoSrc,
  children,
  footer,
  brandHref,
  heading = "로그인",
  description = "학원에 등록된 직원 계정으로 로그인해 주세요.",
}: {
  appName: string;
  logoSrc: string;
  children: ReactNode;
  footer?: ReactNode;
  brandHref?: string;
  heading?: string;
  description?: string;
}) {
  const mark = <Image className="dark:invert" src={logoSrc} alt="" width={42} height={42} unoptimized />;
  return (
    <main className={styles.shell}>
      <Card role="region" aria-labelledby="login-heading" className={styles.card}>
        <header className={styles.header}>
          <div className={styles.brand}>
            {brandHref ? (
              <a
                className="inline-flex size-11 items-center justify-center rounded-sm focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
                aria-label="TIPS 홈페이지"
                href={brandHref}
              >
                {mark}
              </a>
            ) : (
              mark
            )}
            <p>TIPS <span>{appName}</span></p>
          </div>
          <h1 id="login-heading">{heading}</h1>
          <p className={styles.description}>{description}</p>
        </header>
        {children}
        <footer className={styles.footer}>
          <p>계정이나 권한은 학원 관리자에게 문의해 주세요.</p>
          {footer}
        </footer>
      </Card>
    </main>
  );
}
