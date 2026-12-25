import Link from "next/link";
import { Page } from "../components/register";
// Class names come from the stylesheet itself: a server component cannot read `s` out of a client module.
import s from "../components/register/register.module.css";

export default function NotFound() {
  return (
    <Page title="There’s nothing at this address." lede="The link may be missing a few characters. If you were checking a degree, paste the whole link or ID on the next page.">
      <div className={s.actions}>
        <Link href="/verify" className={s.button}>Check a degree</Link>
        <Link href="/" className={s.plain}>Go to the homepage</Link>
      </div>
    </Page>
  );
}
