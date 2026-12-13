import type { Metadata, Viewport } from "next";
import { IBM_Plex_Mono, Inter } from "next/font/google";
import { GoogleAnalytics } from "./google-analytics";
import "./globals.css";
import "./chat-design.css";

const inter = Inter({
  subsets: ["latin", "cyrillic"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-hanken",
  display: "swap",
});

const plexMono = IBM_Plex_Mono({
  subsets: ["latin", "cyrillic"],
  weight: ["400", "500", "600"],
  variable: "--font-plex-mono",
  display: "swap",
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  interactiveWidget: "resizes-content",
};

export const metadata: Metadata = {
  metadataBase: new URL("https://coin.im"),
  title: "Coin.im · OptiFlow — Агрегатор криптоопционов Топ-10 с AI-подбором",
  description:
    "Сравнивайте реальную All-In цену Put и Call опционов на Топ-10 криптобиржах (Deribit, OKX, Bybit, Binance, Derive V3, Delta, Paradex, Coincall, Aevo, Kraken Pro) с AI-подбором по прогнозу.",
  alternates: { canonical: "/" },
  icons: { icon: "/coin-logo.svg", apple: "/coin-logo.svg" },
  openGraph: {
    type: "website",
    url: "/",
    siteName: "Coin.im · OptiFlow",
    title: "Coin.im · OptiFlow — Агрегатор криптоопционов Топ-10 с AI-подбором",
    description:
      "AI-поиск выгодного криптоопциона по прогнозу, честная цена All-In с учетом L2-стакана и кэпов комиссий, песочница безопасного AI-агента.",
    images: [{ url: "/coin-social-new.png", width: 1200, height: 630 }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Coin.im · OptiFlow — Агрегатор криптоопционов Топ-10",
    description:
      "Где выгоднее купить Put или Call опцион с учетом глубины стакана L2 и кэпов комиссий.",
    images: ["/coin-social-new.png"],
  },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru" data-theme="dark" suppressHydrationWarning>
      <body className={`${inter.variable} ${plexMono.variable}`}>
        {children}
        <GoogleAnalytics />
      </body>
    </html>
  );
}
