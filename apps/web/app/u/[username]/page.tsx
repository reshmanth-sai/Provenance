import { notFound } from "next/navigation";
import { lookUp } from "../../../lib/lookup";
import Profile from "./Profile";

export default async function PublicProfilePage({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  const { missing, data } = await lookUp(`/u/${encodeURIComponent(username)}`);
  if (missing) notFound();
  return <Profile username={username} found={data} />;
}
