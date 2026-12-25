import type { Metadata } from "next";
import { Hindi } from "../../components/Language";

const title = "Provenance: विश्वविद्यालय से पुष्टि की हुई डिग्रियाँ";
const description = "किसी डिग्री को विश्वविद्यालय के अपने रिकॉर्ड से मिलाकर देखें। एक डिग्री में हेरफेर करके देखें कि उसकी मुहर कैसे बदल जाती है।";

export const metadata: Metadata = {
  title: { absolute: title, template: "%s | Provenance" },
  description,
  openGraph: { type: "website", locale: "hi_IN", siteName: "Provenance", title, description },
  twitter: { card: "summary_large_image", title, description },
};

export default function HindiLayout({ children }: { children: React.ReactNode }) {
  return <Hindi>{children}</Hindi>;
}
