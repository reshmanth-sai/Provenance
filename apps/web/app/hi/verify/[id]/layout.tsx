import type { Metadata } from "next";

const title = "यह डिग्री जाँचें";
const description = "लिंक खोलकर देखें कि संस्थान का अपना रिकॉर्ड आज क्या कहता है।";

// Kept out of search engines, like the English page.
export const metadata: Metadata = {
  title,
  description,
  openGraph: { type: "website", locale: "hi_IN", siteName: "Provenance", title, description },
  twitter: { card: "summary_large_image", title, description },
  robots: { index: false, follow: false },
};

export default function NoIndexLayout({ children }: { children: React.ReactNode }) {
  return children;
}
