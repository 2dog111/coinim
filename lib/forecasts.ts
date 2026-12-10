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
  dek: "Who said what about crypto in 2024–2026, and when.",
  prices: "Bitcoin peaked at $126,000 on October 6, 2025. On December 9, 2026: bitcoin $49,000, ether $1,470, solana $62.",
  sections: [
    {
      heading: "Year-end targets",
      items: [
        { who: "Tom Lee", tag: "Fundstrat, 2025", said: "bitcoin at $200,000–$250,000 by the end of 2025." },
        { who: "Samson Mow", tag: "Jan3, January 2026", said: "$1.33 million in 2026." },
        {
          who: "Standard Chartered",
          tag: "end-2026 target",
          said: "$300,000, then $150,000 in December 2025, $100,000 and, on December 4, 2026, $60,000.",
        },
        { who: "Mike McGlone", tag: "Bloomberg Intelligence", said: "$10,000 in 2026 unless bitcoin holds $75,000." },
      ],
    },
    {
      heading: "The four-year cycle",
      intro:
        "Every four years the halving cuts new bitcoin supply in half; the last was in April 2024. The 2013, 2017 and 2021 peaks each came within 18 months of a halving.",
      items: [
        { who: "Michael Saylor", tag: "Strategy, June 2025", said: "“Winter is not coming back.”" },
        { who: "Bitwise", tag: "December 2025", said: "ETFs have broken the cycle; bitcoin sets a new high in 2026." },
        { who: "Jurrien Timmer", tag: "Fidelity, December 2025", said: "2026 could be a “year off”, with support at $65,000–$75,000." },
        { who: "Changpeng Zhao", tag: "Binance founder, January 2026", said: "with the US this pro-crypto, bitcoin breaks the cycle in 2026." },
        { who: "Peter Brandt", tag: "trader, July 2026", said: "a bottom at $40,000–$50,000 in October, then above $250,000 by 2029." },
      ],
    },
    {
      heading: "A million dollars, later",
      items: [
        { who: "Jack Dorsey", tag: "Block, May 2024", said: "at least $1 million by 2030." },
        { who: "Michael Saylor", tag: "July 2024", said: "$13 million by 2045." },
        {
          who: "Tyler and Cameron Winklevoss",
          tag: "at Gemini’s IPO, September 2025",
          said: "$1 million within ten years, bitcoin as “gold 2.0”.",
        },
        {
          who: "Cathie Wood",
          tag: "ARK Invest, November 2025",
          said: "2030 bull case cut from $1.5 million to $1.2 million; stablecoins took part of bitcoin’s role in payments.",
        },
        { who: "Brian Armstrong", tag: "Coinbase", said: "$1 million by 2030 in August 2025, $400,000 by 2030 in 2026." },
      ],
    },
    {
      heading: "Beyond bitcoin",
      items: [
        { who: "Murad Mahmudov", tag: "Token2049, September 2024", said: "a “memecoin supercycle”, with SPX6900 on his list." },
        { who: "Bitwise", tag: "December 2024, for 2025", said: "ether above $7,000, solana above $750." },
        {
          who: "Naval Ravikant",
          tag: "October 1, 2025",
          said: "“Bitcoin is insurance against fiat. Zcash is insurance against Bitcoin.” Zcash traded at $53 that day.",
        },
        { who: "Tom Lee", tag: "BitMine, October 2026", said: "ether above $5,000 by the end of 2026." },
      ],
    },
    {
      heading: "Late 2026",
      items: [
        { who: "Chamath Palihapitiya", tag: "November 27", said: "an essay asking whether AI will break bitcoin’s cryptography." },
        {
          who: "Mark Cuban",
          tag: "December 3",
          said: "on smart contracts producing a crypto App Store: “I was wrong. It never happened.”",
        },
        {
          who: "Robert Kiyosaki",
          tag: "December 6",
          said: "“100% out of Crypto”, fearing AI could hack it. Four hours later he said he would buy again.",
        },
        { who: "Haipo Yang", tag: "CoinEx founder, December 6", said: "a bitcoin bottom at $20,000–$30,000 in the third quarter of 2027." },
      ],
    },
  ] satisfies ForecastSection[],
};
