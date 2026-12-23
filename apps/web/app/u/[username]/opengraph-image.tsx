import { CARD, card, drawable, lookUp } from "../../../lib/card";

export const alt = "A public page on Provenance";
export const size = CARD;
export const contentType = "image/png";
export const dynamic = "force-dynamic";

export default async function Image({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  const name = (await lookUp(`/u/${encodeURIComponent(username)}`))?.candidate.name;
  const text = "Their degrees, and which ones the institution has confirmed.";
  return name && drawable(name) ? card(name, text) : card("A graduate’s page.", text);
}
