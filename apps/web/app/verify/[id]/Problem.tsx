import Link from "next/link";
import styles from "../../../components/home/home.module.css";
import check from "../verify.module.css";

export default function Problem({ title, text, href = "/verify", link = "Check another" }: { title: string; text: string; href?: string; link?: string }) {
  return (
    <div className={styles.page}>
      <section className={check.result}>
        <div className={check.verdict} data-tone="plain">
          <h1>{title}</h1>
          <p>{text}</p>
          <Link href={href} className={styles.button}>{link}</Link>
        </div>
      </section>
    </div>
  );
}
