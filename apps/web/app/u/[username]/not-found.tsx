import Link from "next/link";
import { Page } from "../../../components/register";
import s from "../../../components/register/register.module.css";

export default function NoPage() {
  return (
    <Page title="There’s no page here." lede="Nobody uses this address, or they haven’t confirmed their email yet.">
      <Link href="/verify" className={s.button}>Check a degree instead</Link>
    </Page>
  );
}
