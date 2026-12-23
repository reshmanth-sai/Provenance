"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import styles from "./home/home.module.css";

const LINK = /\/verify\/([\w-]+)/;
const ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/** Takes a credential ID, or any link that contains one. */
export default function CheckForm() {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [wrong, setWrong] = useState(false);

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const id = value.match(ID)?.[0].toLowerCase() ?? value.match(LINK)?.[1];
        if (id) router.push(`/verify/${id}`);
        else setWrong(true);
      }}
    >
      <div className={styles.check}>
        <input
          id="credential-id"
          aria-label="Credential link or ID"
          aria-invalid={wrong}
          aria-describedby="credential-help"
          placeholder="Paste the link or ID"
          autoComplete="off"
          spellCheck={false}
          value={value}
          onChange={(e) => { setValue(e.target.value); setWrong(false); }}
        />
        <button className={styles.button}>Check it</button>
      </div>
      <p id="credential-help" role="status" className={styles.help}>
        {wrong
          ? "There’s no Provenance ID in that. Look for the long code at the end of the link."
          : "You don’t need an account."}
      </p>
    </form>
  );
}
