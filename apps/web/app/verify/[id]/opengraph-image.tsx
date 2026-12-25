import { CARD, card, drawable } from "../../../lib/card";
import { REUSED, lookUp } from "../../../lib/lookup";

export const alt = "A link to check a degree on Provenance";
export const size = CARD;
export const contentType = "image/png";
export const dynamic = "force-dynamic";

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const found = id === "example" ? null : (await lookUp(`/verify/${encodeURIComponent(id)}`, REUSED)).data;
  const { title, institution } = found?.credential ?? {};
  // Only a confirmed degree is named. Anyone can upload a claim, and a card would make it look official.
  if (found?.verification.issuerVerified && found.integrity?.chainValid && drawable(`${title}${institution}`)) {
    return card(title, institution, found.integrity.fingerprint ?? undefined);
  }
  return card("Check this degree.", "See what the institution’s own record says about it.");
}
