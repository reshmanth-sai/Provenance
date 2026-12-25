"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useT } from "./Language";
import { copyIn } from "../lib/facts";
import Scan from "./Scan";
import styles from "./home/home.module.css";

const LINK = /\/verify\/(?!facts\b)([\w-]+)/;
const ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

const findId = (text: string) => text.match(ID)?.[0].toLowerCase() ?? text.match(LINK)?.[1];
/** The check page for what was pasted or scanned. Only the part after our own path is used, so it never leads to another site. */
const findPage = (text: string) => {
  const facts = /\/verify\/facts#/.test(text) && copyIn(text);
  const id = facts ? `facts#${facts}` : findId(text);
  return id && `/verify/${id}`;
};

/** Takes a credential ID, or any link that contains one. */
export default function CheckForm() {
  const router = useRouter();
  const t = useT();
  const [value, setValue] = useState("");
  const [wrong, setWrong] = useState(false);

  return (
    <>
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const page = findPage(value);
        if (page) router.push(t.to(page));
        else setWrong(true);
      }}
    >
      <div className={styles.check}>
        <input
          id="credential-id"
          aria-label={t("Credential link or ID")}
          aria-invalid={wrong}
          aria-describedby="credential-help"
          placeholder={t("Paste the link or ID")}
          autoComplete="off"
          spellCheck={false}
          value={value}
          onChange={(e) => { setValue(e.target.value); setWrong(false); }}
        />
        <button className={styles.button}>{t("Check it")}</button>
      </div>
      <p id="credential-help" role="status" className={styles.help}>
        {wrong
          ? t("There’s no Provenance ID in that. Look for the long code at the end of the link.")
          : t("You don’t need an account.")}
      </p>
    </form>
    <Scan read={(text) => { const page = findPage(text); if (page) router.push(t.to(page)); return !!page; }} />
    </>
  );
}
