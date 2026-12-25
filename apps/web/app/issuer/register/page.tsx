import { redirect } from "next/navigation";

// Institution sign-up has one flow (with the staff-email domain check): /register/institution.
export default function IssuerRegisterRedirect() {
  redirect("/register/institution");
}
