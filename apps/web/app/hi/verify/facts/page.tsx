import type { Metadata } from "next";
import View from "../../../verify/facts/View";

const title = "डिग्री जाँचें";
const description = "कौन-सी जानकारी दिखानी है, यह डिग्रीधारक ने चुना है। लिंक खोलकर उसे देखें, और यह भी कि संस्थान उसकी पुष्टि करता है या नहीं।";

export const metadata: Metadata = {
  title,
  description,
  openGraph: { type: "website", locale: "hi_IN", siteName: "Provenance", title, description },
  robots: { index: false, follow: false },
};

export default function HindiFactsPage() {
  return <View />;
}
