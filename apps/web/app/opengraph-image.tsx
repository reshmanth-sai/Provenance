import { CARD, card } from "../lib/card";

export const alt = "Provenance. Try to forge this degree.";
export const size = CARD;
export const contentType = "image/png";

export default function Image() {
  return card("Try to forge this degree.", "Change one letter and its seal no longer matches the university’s record.", undefined, "Open the link and have a go.");
}
