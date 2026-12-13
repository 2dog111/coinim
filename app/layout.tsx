import type { Metadata, Viewport } from "next";
import { IBM_Plex_Mono, Inter } from "next/font/google";
import { GoogleAnalytics } from "./google-analytics";
import "./globals.css";
import "./chat-design.css";

const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-hanken",
  display: "swap",
});

const plexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-plex-mono",
  display: "swap",
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f8f9fb" },
    { media: "(prefers-color-scheme: dark)", color: "#151821" },
  ],
  interactiveWidget: "resizes-content",
};

export const metadata: Metadata = {
  metadataBase: new URL("https://coin.im"),
  title: "Coin.im · OptiFlow — Crypto Options & Prediction Market All-In Comparison",
  description:
    "Compare real all-in Put, Call, spread, and prediction-market pricing across 10 crypto options exchanges and 10 prediction markets with L2 orderbook sweep, venue fee caps, and cross-market arbitrage checks.",
  alternates: { canonical: "/" },
  icons: { icon: "/coin-logo.svg", apple: "/coin-logo.svg" },
  openGraph: {
    type: "website",
    url: "/",
    siteName: "Coin.im · OptiFlow",
    title: "Coin.im · OptiFlow — Crypto Options & Prediction Market All-In Comparison",
    description:
      "Sweep live L2 orderbooks across 20 options and prediction-market venues, compare net payouts after fee caps, and check cross-market locks.",
    images: [{ url: "/coin-social-new.png", width: 1200, height: 630 }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Coin.im · OptiFlow — Crypto Options & Prediction Markets",
    description:
      "Compare real all-in option and prediction-market payouts across 20 venues after L2 slippage and fee caps.",
    images: ["/coin-social-new.png"],
  },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="light" suppressHydrationWarning>
      <body className={`${inter.variable} ${plexMono.variable}`}>
        {children}
        <GoogleAnalytics />
      </body>
    </html>
  );
}
