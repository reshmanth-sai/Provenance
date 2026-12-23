import { notFound } from "next/navigation";
import { lookUp } from "../../../lib/lookup";
import Result from "./Result";

/** Never cached: a degree withdrawn a second ago must say so. */
export default async function CheckResultPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (id === "example") return <Result id={id} found={null} />;
  const { missing, data } = await lookUp(`/verify/${encodeURIComponent(id)}`);
  if (missing) notFound();
  return <Result id={id} found={data} />;
}
