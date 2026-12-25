"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Empty, Page, Tabs, Waiting, day, s, useLoad } from "../../../components/register";

type Role = "candidate" | "issuer_staff" | "platform_admin";
interface Person {
  id: string;
  email: string;
  role: Role;
  createdAt: string;
  candidateProfile?: { name: string; publicUsername: string } | null;
  issuer?: { name: string; domain: string } | null;
}

const ROLE: Record<Role, string> = { candidate: "Graduate", issuer_staff: "Institution staff", platform_admin: "Administrator" };

export default function AdminUsersPage() {
  const { data, error, reload } = useLoad<{ users: Person[] }>("/admin/users", "platform_admin");
  const [show, setShow] = useState<Role | "all">("all");
  const [find, setFind] = useState("");
  const words = find.trim().toLowerCase();
  const list = data?.users.filter((u) => (show === "all" || u.role === show)
    && (!words || `${u.email} ${u.candidateProfile?.name} ${u.issuer?.name}`.toLowerCase().includes(words)));

  return (
    <Page title="People">
      {!data || !list || error ? <Waiting error={error} retry={reload} /> : (
        <>
          <Tabs label="Show" value={show} onChange={setShow}
            options={[["all", `Everyone (${data.users.length})`], ["candidate", "Graduates"], ["issuer_staff", "Institution staff"], ["platform_admin", "Administrators"]]} />
          <div className={s.field} style={{ marginBottom: 24, maxWidth: 440 }}>
            <label htmlFor="find">Find by email, name or institution</label>
            <input id="find" type="search" value={find} onChange={(e) => setFind(e.target.value)} />
          </div>
          {list.length === 0 ? <Empty title="No match." /> : (
            <ul className={s.rows}>
              {list.map((u) => (
                <li key={u.id}>
                  <div className={s.what}>
                    <strong>{u.email}</strong>
                    <p>
                      {ROLE[u.role]}{u.issuer && ` at ${u.issuer.name}`}, joined {day(u.createdAt)}
                      {u.candidateProfile && <>. <Link href={`/u/${u.candidateProfile.publicUsername}`}>{u.candidateProfile.name}</Link></>}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Page>
  );
}
