import Link from "next/link";
import styles from "../../../components/home/home.module.css";
import check from "../verify.module.css";

export default function Problem({ title, text }: { title: string; text: string }) {
  return (
    <div className={styles.page}>
      <section className={check.result}>
        <div className={check.verdict} data-tone="plain">
          <h1>{title}</h1>
          <p>{text}</p>
          <Link href="/verify" className={styles.button}>Check another</Link>
        </div>
      </section>
    </div>
  );
}
