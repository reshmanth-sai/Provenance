import type { Metadata, Viewport } from "next";
import { Instrument_Sans, JetBrains_Mono, Libre_Caslon_Display, Noto_Sans_Devanagari, Tiro_Devanagari_Hindi } from "next/font/google";
import "./globals.css";
import { AuthProvider } from "../context/AuthContext";
import { ThemeProvider } from "../context/ThemeContext";
import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import LayoutContent from "../components/LayoutContent";

const sans = Instrument_Sans({ subsets: ["latin"], variable: "--font-sans", display: "swap" });
const caslon = Libre_Caslon_Display({ subsets: ["latin"], weight: "400", variable: "--font-caslon", display: "swap" });

// For Hindi. A browser downloads these only when a page has Devanagari letters on it.
const hindiSans = Noto_Sans_Devanagari({ subsets: ["devanagari"], variable: "--font-hindi-sans", display: "swap", preload: false });
const hindiSerif = Tiro_Devanagari_Hindi({ subsets: ["devanagari"], weight: "400", variable: "--font-hindi-serif", display: "swap", preload: false });

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
  preload: false,
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover", // lets the tab bar reach the edge and keep clear of the home bar
  themeColor: "#FCFDFC",
};

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000"),
  title: {
    default: "Provenance: degrees confirmed by the university",
    template: "%s | Provenance",
  },
  description:
    "Check a degree against the university’s own record. Try to forge one and watch its seal change.",
  openGraph: {
    type: "website",
    locale: "en_US",
    siteName: "Provenance",
    title: "Provenance: degrees confirmed by the university",
    description:
      "Check a degree against the university’s own record. Try to forge one and watch its seal change.",
  },
  twitter: {
    card: "summary_large_image",
    title: "Provenance: degrees confirmed by the university",
    description:
      "Check a degree against the university’s own record. Try to forge one and watch its seal change.",
  },
  appleWebApp: { title: "Provenance" },
  robots: {
    index: true,
    follow: true,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning className={`${sans.variable} ${caslon.variable} ${jetbrainsMono.variable} ${hindiSans.variable} ${hindiSerif.variable}`}>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                // The layout does not know the address, so the server always writes "en".
                if (/^\\/hi(\\/|$)/.test(location.pathname)) document.documentElement.lang = 'hi';
                try {
                  var saved = localStorage.getItem('provenance-theme');
                  if (saved === 'dark') document.documentElement.classList.add('dark');
                } catch (e) {}
              })();
            `,
          }}
        />
      </head>
      <body className="bg-paper text-ink antialiased min-h-screen flex flex-col font-sans">
        <ThemeProvider>
          <AuthProvider>
            <Navbar />
            <LayoutContent>{children}</LayoutContent>
            <Footer />
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
