"use client";

import Link from "next/link";
import styles from "../../../components/home/home.module.css";
import { useT } from "../../../components/Language";
import check from "../verify.module.css";

export default function Problem({ title, text, href = "/verify", link }: { title: string; text: string; href?: string; link?: string }) {
  const t = useT();
  return (
    <div className={styles.page}>
      <section className={check.result}>
        <div className={check.verdict} data-tone="plain">
          <h1>{title}</h1>
          <p>{text}</p>
          <Link href={t.to(href)} className={styles.button}>{link ?? t("Check another")}</Link>
        </div>
      </section>
    </div>
  );
}
