import type { Metadata } from "next";
import { Anek_Bangla, Hind_Siliguri, JetBrains_Mono, Nunito } from "next/font/google";
import localFont from "next/font/local";
import NextTopLoader from "nextjs-toploader";
import { Toaster } from "sonner";
import "./globals.css";

const hindSiliguri = Hind_Siliguri({
  subsets: ["bengali", "latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-bn",
  display: "swap",
});

// English letters. Latin only, so Bangla letters fall through to the Bangla fonts after it in the stacks.
const nunito = Nunito({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-en",
  display: "swap",
});

const anekBangla = Anek_Bangla({
  subsets: ["bengali", "latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-anek",
  display: "swap",
});

// Only the digits (English and Bangla) and ৳. First in the font stacks, so every number uses Anek Bangla.
const anekDigits = localFont({
  src: "./fonts/anek-bangla-digits.woff2",
  weight: "400 800",
  variable: "--font-digits",
  display: "swap",
  // The automatic Arial fallback would cover all letters too.
  adjustFontFallback: false,
  declarations: [{ prop: "unicode-range", value: "U+30-39, U+9E6-9EF, U+9F3" }],
});

const mono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "RFC Pay — Personal Send Money Gateway",
  description: "Personal bKash / Nagad / Rocket Send Money checkout & SMS verification",
  robots: { index: false, follow: false },
  icons: {
    icon: "/mini-logo.png",
    shortcut: "/mini-logo.png",
    apple: "/mini-logo.png",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="bn" className={`${nunito.variable} ${hindSiliguri.variable} ${anekBangla.variable} ${mono.variable} ${anekDigits.variable}`} suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{if(location.pathname.indexOf("/admin")===0){var t=localStorage.getItem("mfs_admin_theme")||"system";var d=t==="dark"||(t==="system"&&window.matchMedia("(prefers-color-scheme: dark)").matches);if(d)document.documentElement.classList.add("dark");}}catch(e){}})();`,
          }}
        />
      </head>
      <body>
        <NextTopLoader color="#0a7cff" height={3} showSpinner={false} />
        {children}
        <Toaster richColors position="top-right" closeButton />
      </body>
    </html>
  );
}
