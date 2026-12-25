import Problem from "../../verify/[id]/Problem";

export default function NoInstitution() {
  return <Problem title="No approved institution here." text="It may never have been approved, or it may have been removed. Its confirmations don’t count while it isn’t listed." href="/institutions" link="See who is listed" />;
}
