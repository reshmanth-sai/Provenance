"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useT } from "./Language";
import Scan from "./Scan";
import styles from "./home/home.module.css";

const LINK = /\/verify\/([\w-]+)/;
const ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

const findId = (text: string) => text.match(ID)?.[0].toLowerCase() ?? text.match(LINK)?.[1];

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
        const id = findId(value);
        if (id) router.push(t.to(`/verify/${id}`));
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
    {/* Only the ID is taken from a code, so a code for another site can never send you there. */}
    <Scan read={(text) => { const id = findId(text); if (id) router.push(t.to(`/verify/${id}`)); return !!id; }} />
    </>
  );
}
