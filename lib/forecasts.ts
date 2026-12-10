// "Bitcoin in 2026: forecasts from $10,000 to $1.33 million": who said what about crypto in 2024–2026, and when.
// Statements only, no verdict on who was right. The December 2026 items, the cycle calls and the quotes were checked
// against news coverage on December 10, 2026; keep a statement out until its date and wording are confirmed.

export type Forecast = { who: string; tag?: string; said: string };
export type ForecastSection = { heading: string; intro?: string; items: Forecast[] };

export const forecastsPost = {
  slug: "crypto-forecasts",
  date: "2026-12-10",
  kicker: "Crypto forecasts, 2024–2026",
  title: "Bitcoin in 2026: forecasts from $10,000 to $1.33 million",
  dek: "Founders, fund managers, bank analysts and investors put numbers on crypto in 2024–2026. Who said what, and when.",
  prices:
    "Bitcoin’s record, about $126,000, was set on October 6, 2025. On December 9, 2026 bitcoin traded near $49,000, ether near $1,470 and solana near $62.",
  sections: [
    {
      heading: "Year-end targets",
      items: [
        { who: "Tom Lee", tag: "Fundstrat, 2025", said: "bitcoin at $200,000–$250,000 by the end of 2025." },
        { who: "Samson Mow", tag: "Jan3, January 10, 2026", said: "bitcoin at $1.33 million during 2026." },
        {
          who: "Standard Chartered",
          said: "an end-2026 target of $300,000, cut to $150,000 in December 2025, to $100,000 in 2026 and to $60,000 on December 4, 2026.",
        },
        { who: "Mike McGlone", tag: "Bloomberg Intelligence", said: "bitcoin could fall to $10,000 in 2026 unless it stayed above $75,000." },
      ],
    },
    {
      heading: "The four-year cycle",
      intro:
        "The halving cuts the reward for mining new bitcoin in half every four years, most recently in April 2024. The peaks of 2013, 2017 and 2021 each came within 18 months of a halving.",
      items: [
        { who: "Michael Saylor", tag: "Strategy, June 10, 2025, on Bloomberg", said: "“Winter is not coming back.”" },
        {
          who: "Bitwise",
          tag: "December 2025, in its 2026 outlook",
          said: "ETFs and institutional buyers have broken the cycle; bitcoin sets a new high in 2026.",
        },
        {
          who: "Jurrien Timmer",
          tag: "Fidelity, December 18, 2025",
          said: "bitcoin may have finished another four-year cycle; 2026 could be a “year off”, with support at $65,000–$75,000.",
        },
        {
          who: "Changpeng Zhao",
          tag: "Binance founder, January 2026, at Davos",
          said: "with the US this pro-crypto, bitcoin would probably break the cycle in 2026.",
        },
        { who: "Peter Brandt", tag: "trader, July 2026", said: "a bottom near $40,000–$50,000 in early October, then above $250,000 by 2029." },
      ],
    },
    {
      heading: "A million dollars, later",
      items: [
        { who: "Jack Dorsey", tag: "Block, May 2024", said: "at least $1 million per bitcoin by 2030." },
        { who: "Michael Saylor", tag: "July 2024", said: "$13 million by 2045." },
        {
          who: "Tyler and Cameron Winklevoss",
          tag: "September 12, 2025, the day Gemini listed",
          said: "$1 million within ten years, bitcoin as “gold 2.0”.",
        },
        {
          who: "Cathie Wood",
          tag: "ARK Invest, November 2025",
          said: "the 2030 bull case cut from $1.5 million to $1.2 million, because stablecoins took over part of bitcoin’s role in payments.",
        },
        { who: "Brian Armstrong", tag: "Coinbase", said: "$1 million by 2030 in August 2025; $400,000 by 2030 in 2026." },
      ],
    },
    {
      heading: "Beyond bitcoin",
      items: [
        { who: "Murad Mahmudov", tag: "Token2049, September 2024", said: "a “memecoin supercycle”; his list included SPX6900." },
        { who: "Bitwise", tag: "December 2024, for 2025", said: "ether above $7,000, solana above $750." },
        {
          who: "Naval Ravikant",
          tag: "October 1, 2025",
          said: "“Bitcoin is insurance against fiat. Zcash is insurance against Bitcoin.” Zcash was near $53 that day.",
        },
        { who: "Tom Lee", tag: "BitMine, October 2026", said: "ether above $5,000 before the end of 2026." },
      ],
    },
    {
      heading: "November and December 2026",
      items: [
        {
          who: "Chamath Palihapitiya",
          tag: "November 27",
          said: "an essay asking whether AI-assisted mathematics will break bitcoin’s cryptography.",
        },
        {
          who: "Mark Cuban",
          tag: "December 3",
          said: "he had expected smart contracts to give crypto its own App Store. “I was wrong. It never happened.” He still holds crypto, a fraction of what he had.",
        },
        {
          who: "Robert Kiyosaki",
          tag: "December 6",
          said: "“100% out of Crypto” after a warning that AI could hack it. About four hours later he wrote that he would buy crypto again.",
        },
        {
          who: "Haipo Yang",
          tag: "CoinEx and ViaBTC founder, December 6",
          said: "a bitcoin bottom at $20,000–$30,000, most likely in the third quarter of 2027.",
        },
      ],
    },
  ] satisfies ForecastSection[],
};
