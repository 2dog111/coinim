// Everyone from the owner's two research summaries (December 2026) on crypto forecasts in 2024–2026: who said what, and when.
// Statements only: no verdict, no bullish/bearish label. Items found wrong on checking were corrected or left out
// (Cuban's post is December 3; Hayes's December 9 Zcash buying and Chamath's "short crypto" line were not confirmed).

export type Person = { who: string; role: string; said: string[] };
export type PeopleGroup = { id: string; heading: string; people: Person[] };

export const peopleGroups: PeopleGroup[] = [
  {
    id: "founders",
    heading: "Crypto founders and executives",
    people: [
      {
        who: "Changpeng Zhao",
        role: "Binance co-founder",
        said: [
          "May 2025: bitcoin at $500,000–$1 million.",
          "January 2026, Davos: bitcoin probably breaks its four-year cycle in 2026.",
          "Autumn 2026: $1 million well within 25 years; bitcoin overtakes gold in the next bull market.",
          "2026: a reserve basket of 50% bitcoin and 10–20% each in ether and BNB.",
          "December 7, 2026: had bought bitcoin almost daily for a month, spot only, no selling or leverage, until his stablecoins ran out.",
        ],
      },
      {
        who: "Vitalik Buterin",
        role: "Ethereum co-founder",
        said: [
          "February 2025: political memecoins can work as a vehicle for bribery.",
          "May 24, 2026: the Ethereum Foundation will shrink and sell less ether.",
          "July–October 2026: “Lean Ethereum”: up to 10,000 transactions per second by 2030, built-in privacy, quantum resistance.",
          "December 2026: a post-quantum plan (EIP-8141); 2027–2028 is the last window for major core upgrades.",
        ],
      },
      {
        who: "Michael Saylor",
        role: "Strategy chairman",
        said: [
          "July 2024: $13 million by 2045.",
          "June 2025: “Winter is not coming back”; $150,000 by the end of 2025, $1 million by 2033.",
          "February 2026: a crypto winter, but a mild one, with spring coming.",
          "April 2026: $21 million over decades; 1–5% of the world’s credit market moves into “digital credit”.",
          "December 2026: called the quantum panic a marketing campaign.",
        ],
      },
      {
        who: "Phong Le",
        role: "Strategy CEO",
        said: ["February 2026: at least $1 million by February 2033; $1.44 billion in cash means no forced sales in a drop.", "September 2, 2026, Bloomberg TV: Strategy runs a two-way bitcoin strategy; at times selling bitcoin makes sense."],
      },
      {
        who: "Brian Armstrong",
        role: "Coinbase CEO",
        said: [
          "January 2025: “many millions” per bitcoin over time.",
          "August 2025: $1 million by 2030.",
          "August 22, 2026: the CLARITY Act would protect consumers and settle what the SEC and the CFTC oversee.",
          "Autumn 2026: $400,000 by 2030; bitcoin has probably bottomed for this cycle.",
          "December 2026: a “code red” at Coinbase to speed up post-quantum defenses; bitcoin will be ready for quantum and AI threats before they arrive.",
        ],
      },
      {
        who: "Pavel Durov",
        role: "Telegram founder",
        said: [
          "Autumn 2025, Lex Fridman podcast: $1 million as fiat money keeps being printed.",
          "April–July 2026: “Make TON Great Again”: Telegram takes over the network, the token becomes Gram, free transfers for over a billion users.",
        ],
      },
      {
        who: "Arthur Hayes",
        role: "BitMEX co-founder, Maelstrom",
        said: [
          "December 2024: $750,000 by the end of 2026.",
          "January 2025: a top around mid-March, then a sharp drop.",
          "May 2025: $1 million by 2028; ether at $5,000 in 2025.",
          "November 2025: “I think $80,000 holds.”",
          "Late 2025: Zcash is his family office’s second-largest holding after bitcoin.",
          "June 2026: sold all his Zcash after a flaw in its shielded pool.",
          "2026: $125,000–$500,000.",
          "August 24, 2026: $126,000 by the end of 2026, on the growing global debt problem.",
          "Late 2026: an AI credit crunch could send bitcoin to $10,000, which he called unlikely: the authorities would step in.",
        ],
      },
      {
        who: "Charles Hoskinson",
        role: "Cardano founder",
        said: [
          "November 2025, CNBC: bitcoin at $250,000 by the end of 2026.",
          "2026: promoted Midnight, a privacy sidechain.",
          "November 25, 2026: bitcoin could have reached $250,000 had the CLARITY Act passed.",
          "December 4, 2026: Satoshi Nakamoto’s 1.1 million bitcoin are doomed to be stolen.",
          "December 2026: on-chain governance leaves Cardano better prepared for post-quantum upgrades than bitcoin.",
        ],
      },
      {
        who: "Anatoly Yakovenko",
        role: "Solana co-founder",
        said: [
          "December 2025: the stablecoin market passes $1 trillion in 2026.",
          "December 3, 2026: crypto is fighting the Fed; in a bear market, startups should guard their runway.",
          "December 2026: use the panic as a window for quantum upgrades; Solana targets protection on mainnet by March 31, 2027.",
        ],
      },
      {
        who: "Justin Sun",
        role: "TRON founder",
        said: [
          "January 2026: TRON does better in 2026 than in 2025, on stablecoins.",
          "November 2026: TRON’s market value will soon pass JD.com’s.",
          "December 2026: crypto has at least three years before AI threatens its cryptography; a full post-quantum solution for TRON by the first quarter of 2027.",
        ],
      },
      {
        who: "Brad Garlinghouse",
        role: "Ripple CEO",
        said: ["2024: XRP could reach $5–$10 after a win over the SEC.", "December 2025: bitcoin at $180,000 by the end of 2026.", "December 5, 2026: 2028 is no longer soon enough for quantum-safe XRP; it is the top priority for 2027."],
      },
      {
        who: "David Schwartz",
        role: "Ripple CTO emeritus",
        said: ["2026: had sold nearly all his bitcoin early, and 40,000 ether at about $1.", "November 16, 2026: sold about 2.5 million XRP in 2025 and paid about $1.7 million in capital-gains tax.", "2026: cooled talk of XRP at $1,000."],
      },
      {
        who: "Tyler and Cameron Winklevoss",
        role: "Gemini founders",
        said: [
          "September 2025, at Gemini’s IPO: $1 million within ten years, bitcoin as “gold 2.0”.",
          "2025–2026, Cameron: backed Cypherpunk Technologies, a listed company buying Zcash.",
          "December 2026, Tyler: a 40% fall makes sense only if no one believes in a quantum upgrade within a year; bitcoin is “alive and well”.",
        ],
      },
      {
        who: "Jack Mallers",
        role: "Strike and Twenty One Capital CEO",
        said: [
          "May 2024: $250,000–$1 million within 10–18 months.",
          "December 2025: bitcoin’s market value at $20–$200 trillion over time, up to $10 million a coin.",
          "January 2026: $150,000–$200,000 by the end of 2026.",
          "December 2026: confident of agreement on a quantum-resistant upgrade.",
        ],
      },
      {
        who: "Adam Back",
        role: "Blockstream CEO",
        said: [
          "November 2024: “get ready for seven-figure bitcoin this cycle”, if the US builds a reserve.",
          "May 2025: $500,000–$1 million this cycle.",
          "April 2026: current demand is almost enough to push bitcoin to $1 million.",
          "December 2026: bitcoin’s post-quantum response is under control.",
        ],
      },
      {
        who: "Samson Mow",
        role: "Jan3 CEO",
        said: [
          "June and December 2024: $1 million by June, then by December 2025.",
          "January 10, 2026: $1.33 million in 2026.",
          "June 28, 2026: the bottom is in; the four-year cycle has sped up.",
          "December 2026: $1.33 million moved to the end of 2027; $1 million by February 2031.",
        ],
      },
      {
        who: "Paolo Ardoino",
        role: "Tether CEO",
        said: [
          "July 2025, after the GENIUS Act: a separate US stablecoin; USDT as “money for the people”.",
          "December 2025: the main risk for bitcoin in 2026 is an AI bubble in stocks; bitcoin is still too tied to markets.",
          "2026: bringing USDT back to the bitcoin network.",
        ],
      },
      {
        who: "Jeremy Allaire",
        role: "Circle CEO",
        said: [
          "2025–2026: the GENIUS Act speeds up USDC; 2026 is a turning point for the “internet financial system”; USDC for payments between AI agents.",
        ],
      },
      {
        who: "Balaji Srinivasan",
        role: "former Coinbase CTO",
        said: ["July 2025: bitcoin’s 200-week average only goes up, despite 80–90% drawdowns.", "December 2025 and August 2026: 2025–2030 is the era of privacy in crypto: zero-knowledge proofs, Zcash."],
      },
      {
        who: "Haipo Yang",
        role: "CoinEx and ViaBTC founder",
        said: ["November 30, 2026: the altcoin market may have peaked in 2021; bitcoin’s 2025 high was a double top below its peak.", "December 6, 2026: a bitcoin bottom at $20,000–$30,000, most likely in the third quarter of 2027; no new high is certain even after the 2028 halving."],
      },
      {
        who: "Sergey Nazarov",
        role: "Chainlink co-founder",
        said: ["January and October 2026: 2026 is the year traditional finance and DeFi merge, with tokenized stocks and real-world assets.", "October 31, 2026: tokenization will multiply the money moving on-chain tenfold."],
      },
      {
        who: "Erik Voorhees",
        role: "ShapeShift and Venice AI founder",
        said: ["2024–2026: argued against the push for regulation and ETFs.", "December 2, 2025: opposes a US strategic bitcoin reserve and crypto lobbying."],
      },
      {
        who: "Yoni Assia",
        role: "eToro CEO",
        said: ["November 12, 2026: $250,000 by 2030, as AI trading and tokenized markets grow."],
      },
      {
        who: "David Bailey",
        role: "Bitcoin Conference organizer, KindlyMD CEO",
        said: ["November 2, 2024: $200,000–$300,000 under Trump, $900,000–$1 million by the end of his term.", "January 2025: $1 million by January 21, 2029."],
      },
      {
        who: "Cory Klippsten",
        role: "Swan Bitcoin CEO",
        said: ["September 2024: at least $1 million by the end of 2030.", "August 15, 2026: a bottom around October at $53,000–$57,000, then $130,000 before the 2028 halving; altcoins are dead as rivals to bitcoin as money.", "September 1, 2026: bitcoin would trade higher if spot ETFs had never launched."],
      },
    ],
  },
  {
    id: "research",
    heading: "Banks, ETF issuers and research desks",
    people: [
      {
        who: "Larry Fink",
        role: "BlackRock CEO",
        said: [
          "2024–2026: every stock and bond will be tokenized on one ledger.",
          "March 2025, annual letter: if US deficits keep growing, the dollar could lose its reserve role to digital assets like bitcoin.",
          "January 2025, Davos: $700,000 if sovereign funds put 2% into bitcoin.",
        ],
      },
      {
        who: "Cathie Wood",
        role: "ARK Invest CEO",
        said: [
          "2024: $1.5 million by 2030 in the bull case, up to $3.8 million.",
          "2025: $120,000 for 2025; bitcoin at $250,000 and ether at $8,000 in 2026.",
          "November 2025: the 2030 bull case cut to $1.2 million; stablecoins took part of bitcoin’s role in payments.",
          "January 2026: 2030 scenarios at $300,000, $710,000 and $1.5 million; a crypto market of $28 trillion by 2030.",
          "December 2025: the four-year cycle is breaking.",
          "July 2026: bitcoin has bottomed. December 4, 2026: bitcoin has bottomed against gold.",
        ],
      },
      {
        who: "Tom Lee",
        role: "Fundstrat co-founder, BitMine chairman",
        said: [
          "July 2024: $150,000.",
          "2025: $200,000–$250,000 by the end of 2025.",
          "December 2025–October 2026: the end-2026 target went from $300,000 to $200,000–$250,000, $150,000–$200,000 and $100,000.",
          "July 2026: $2 million in the long run; a new record in 2027.",
          "August 29, 2026: ether at $6,000 by year-end if bitcoin reaches $150,000.",
          "September 12, 2026: a “really bullish” 12 months ahead; the worst of the liquidations is behind.",
          "October 2026: ether above $5,000 by the end of 2026, $25,000–$50,000 over the cycle.",
        ],
      },
      {
        who: "Matt Hougan",
        role: "Bitwise CIO",
        said: [
          "December 2024, for 2025: bitcoin above $200,000, ether $7,000, solana $750.",
          "December 2025: bitcoin breaks the four-year cycle and sets a new high in 2026.",
          "October 2026: $1.6 million by 2036, up from $1.3 million by 2035.",
          "November 10, 2026: the market bottomed in June; a multi-year bull market is in its early stages.",
        ],
      },
      {
        who: "Hunter Horsley",
        role: "Bitwise CEO",
        said: [
          "January 2025: companies move to a bitcoin standard; spot bitcoin ETFs take in $35 billion in 2025.",
          "January 2026: “the four-year cycle is dead”.",
        ],
      },
      {
        who: "Ryan Rasmussen",
        role: "Bitwise head of research",
        said: ["For 2026: record open interest on Polymarket; half of the Ivy League endowments invest in crypto.", "October 18, 2026: bitcoin could end the year above $100,000 on institutional buying, ETF demand and regulatory clarity."],
      },
      {
        who: "Geoffrey Kendrick",
        role: "Standard Chartered",
        said: [
          "2024–2025: $200,000 for 2025 and $300,000 for 2026.",
          "January 12, 2026: 2026 is the year of ether: $7,500 by the end of the year.",
          "August 21, 2026: bitcoin could near its $126,000 record by year-end; the $100,000 target may prove too low.",
          "December 2025: $150,000 for 2026; then $100,000.",
          "December 4, 2026: $60,000 for the end of 2026, $100,000 for 2027, $250,000 for 2030.",
        ],
      },
      {
        who: "Matthew Sigel",
        role: "VanEck head of digital assets research",
        said: [
          "For 2025: a first-quarter top with bitcoin at $180,000, ether above $6,000, solana above $500.",
          "2025: warned about the fragility of corporate bitcoin treasuries.",
          "January 2026: the four-year cycle makes 2026 a consolidation year rather than a big rally or a collapse; ether $5,500 for 2026; bitcoin $2.9 million by 2050.",
          "September 2026: bitcoin has entered an accumulation phase; big further declines remain possible.",
        ],
      },
      {
        who: "Nikolaos Panigirtzoglou",
        role: "JPMorgan",
        said: [
          "November 2025: $170,000 within 6–12 months.",
          "February 2026: a gold-parity model puts bitcoin at $170,000–$266,000.",
        ],
      },
      {
        who: "Gautam Chhugani",
        role: "Bernstein",
        said: [
          "2024–2025: $200,000 by the end of 2025, $1 million by 2033.",
          "February 9, 2026: kept $150,000 for 2026; called the downturn the weakest bitcoin bear case in history.",
          "June 2026: $150,000 for the end of 2026; August–October 2026: $125,000.",
        ],
      },
      {
        who: "Alex Thorn",
        role: "Galaxy Digital head of research",
        said: [
          "For 2025: $150,000–$185,000; bitcoin miners move into AI.",
          "For 2026: too chaotic to call, an options range of $50,000–$250,000; $250,000 by the end of 2027.",
          "October 22, 2026: the bear market ended in June; bitcoin is in an accumulation phase.",
          "November 25, 2026: withdrew the June-bottom call; a daily close below $58,525 points to a lower low.",
        ],
      },
      {
        who: "Jurrien Timmer",
        role: "Fidelity director of global macro",
        said: ["December 18, 2025: the four-year cycle may have ended again; 2026 could be a “year off”, with support at $65,000–$75,000."],
      },
      {
        who: "Alex Saunders",
        role: "Citigroup",
        said: [
          "Twelve-month bitcoin target: $143,000 (December 2025), $112,000 (March 2026), $82,000 (July), $113,000 (October), $99,532 (November 18, 2026).",
          "Ether twelve-month target: $2,838.",
        ],
      },
      {
        who: "Sean Farrell",
        role: "Fundstrat",
        said: ["December 2025: $65,000 or lower in the first half of 2026, then $115,000 by the end of the year.", "November 2, 2026: near the $73,000–$75,000 moving averages, the near-term odds turn favorable."],
      },
      {
        who: "Mike McGlone",
        role: "Bloomberg Intelligence",
        said: ["January 23, 2026: bitcoin’s investment case has changed; sell rallies in risk assets in 2026.", "February 2026: $50,000.", "2026: $10,000 in 2026 unless bitcoin holds $75,000."],
      },
      {
        who: "Eric Balchunas",
        role: "Bloomberg ETF analyst",
        said: [
          "2024–2025: bitcoin ETFs succeed and calm volatility.",
          "July 17, 2026: bitcoin ETFs may go through big gains, deep drawdowns and long stagnation, as gold ETFs did.",
          "September 2026: bitcoin ETFs could grow to three times the size of gold funds within five years.",
          "December 2026: would not guess a bottom; his horizon is 2040.",
        ],
      },
      {
        who: "Jim Bianco",
        role: "Bianco Research",
        said: [
          "July 5, 2024: only about $3 billion of bitcoin ETF inflows was new money.",
          "November 2025: ETF buyers’ average entry price is about $90,000.",
          "December 2026: ETF holders are down over $28 billion at an average cost near $84,000.",
        ],
      },
      {
        who: "James Butterfill",
        role: "CoinShares",
        said: ["January 2026: $120,000 by the end of 2026, tied to the Fed chair change and US crypto law.", "November 8, 2026: bitcoin could end 2026 above $64,000; the March–June lows may have been the bottom.", "November 25, 2026: the bear market is near its end, a range of $60,000–$90,000; no broad altcoin season ahead."],
      },
      {
        who: "Markus Thielen",
        role: "Matrixport",
        said: ["November 2, 2026: at least $90,000 by the end of 2026, possibly after a dip into the $70,000s; bitcoin beats ether."],
      },
      {
        who: "André Dragosch",
        role: "crypto analyst",
        said: ["November 11, 2026: $197,000 in the long run if bitcoin catches up with the global money supply.", "November 24, 2026: bitcoin trades at fire-sale valuations ahead of a likely Fed turn.", "December 1, 2026: a relief rally into year-end is plausible; if support fails, $53,500, then $47,000."],
      },
      {
        who: "James Check",
        role: "Glassnode",
        said: ["July–August 2025: easy money for new bitcoin treasury companies is over.", "September 18, 2026: the cycle bottom may be in, near $58,000.", "October 1, 2026: $100,000 by the end of 2026."],
      },
      {
        who: "Gary Black",
        role: "Future Fund",
        said: ["January 21, 2024: bitcoin could fall 70% as institutional demand fails to show up.", "December 2026: the main risk for bitcoin and Strategy is that they have no intrinsic value."],
      },
    ],
  },
  {
    id: "investors",
    heading: "Investors and fund managers",
    people: [
      {
        who: "Ray Dalio",
        role: "Bridgewater founder",
        said: [
          "December 11, 2024: prefers hard money such as gold and bitcoin to bonds.",
          "July 2025: 15% in gold or bitcoin, preferring gold; doubts central banks will hold bitcoin.",
          "May–August 2026: 1% of his portfolio in bitcoin; with US debt above $40 trillion, “non-government money like gold and bitcoin” will do relatively well.",
        ],
      },
      {
        who: "Michael Burry",
        role: "Scion",
        said: [
          "December 2025: $100,000 bitcoin is “ridiculous”, worse than tulips.",
          "Early 2026: a fall to $50,000 and miner bankruptcies.",
          "February 2, 2026: a purely speculative asset, not a hedge against debasement; a long slide could set off a death spiral.",
          "December 6–9, 2026: not worth “anywhere near $40,000. Or even $1,000”; bitcoin is “rat poison”; warned of quantum panic and tax-loss selling of BlackRock’s bitcoin ETF.",
        ],
      },
      {
        who: "Jim Chanos",
        role: "Kynikos Associates",
        said: ["May 2025: bitcoin could trade at $100,000, $1 million or $10,000, nobody knows; the premium of bitcoin treasury companies measures speculation.", "2025: short Strategy, long bitcoin, a bet on Strategy’s premium shrinking; closed in November 2025.", "August 2026: pointed again to an $80 billion arbitrage in Strategy."],
      },
      {
        who: "Jeremy Grantham",
        role: "GMO co-founder",
        said: ["June 2026: bitcoin is “useless nonsense”, fit for speculation and crime; crypto will fade away “not with a bang, but with a whimper” and one day go to zero."],
      },
      {
        who: "Paul Tudor Jones",
        role: "Tudor Investment",
        said: ["2024–2026: bitcoin and gold as macro hedges; raised his bitcoin exposure by 19% in the second quarter of 2026.", "April 29, 2026: bitcoin is “unequivocally” the best inflation hedge."],
      },
      {
        who: "Stanley Druckenmiller",
        role: "macro investor",
        said: ["2024: bitcoin is a store of value for young people; “I don’t own any bitcoin. I wish I did.”", "March 13, 2026: payments will run on stablecoins in 10–15 years; crypto is “a solution looking for a problem”, and he is sad it became a store of value."],
      },
      {
        who: "Mark Cuban",
        role: "investor",
        said: [
          "2024–2025: expected a boom in consumer crypto apps.",
          "May 2026: sold most of his bitcoin, which lagged gold.",
          "December 3, 2026, on smart contracts producing a crypto App Store: “I was wrong. It never happened.” Bitcoin and most of crypto have lost their way; he still holds a fraction of what he had.",
        ],
      },
      {
        who: "Chamath Palihapitiya",
        role: "Social Capital, All-In",
        said: [
          "2024: $500,000 by October 2025; $1 million by 2040–2042.",
          "November 27, 2026, essay “Will Bitcoin inevitably go to zero?”: crypto is capped, partly because AI could break bitcoin’s cryptography.",
          "December 5, 2026, All-In: believing today’s encryption cannot be broken is an illusion.",
        ],
      },
      {
        who: "Jason Calacanis",
        role: "angel investor, All-In",
        said: ["October 27, 2026: sell bitcoin for AI; it retests $57,000 within 12 months and never passes its record again."],
      },
      {
        who: "Kevin O’Leary",
        role: "investor, Shark Tank",
        said: [
          "2026: no more than 5% in any asset; owning power generation is worth more than bitcoin until regulation is done.",
          "September 24, 2026: bitcoin reaches $1 million once the industry deals with quantum security.",
          "December 2026: 2027 is the turning point when utility beats speculation, as the CLARITY Act passes.",
        ],
      },
      {
        who: "Mike Novogratz",
        role: "Galaxy Digital CEO",
        said: [
          "June 12, 2025: $1 million if adoption keeps spreading to young investors, companies and sovereign funds.",
          "August 2025: $1 million within a year would mean a US collapse; “I prefer a lower bitcoin price in a stable America.”",
          "Late 2025: $120,000–$125,000.",
          "September–October 2026: $100,000 is likelier than $50,000, with a risk of falling below $79,000–$80,000.",
          "November 17, 2026: a return to $90,000 by the end of 2026 is unlikely.",
        ],
      },
      {
        who: "Tim Draper",
        role: "Draper Associates",
        said: ["2024, 2025 and January 2026: $250,000; called 2026 a “bonanza year”.", "March 31, 2026: “Two years, $250,000.”"],
      },
      {
        who: "Anthony Scaramucci",
        role: "SkyBridge Capital",
        said: ["2024: bitcoin is the year’s top asset.", "February 2025: $200,000 in 2025; criticized the Trump memecoins.", "2026: retail apathy signals a bottom before a year-end rally.", "October 27, 2026: $300,000 would be fair, at 30% of gold’s market value.", "November 9, 2026: bitcoin should be worth $200,000; still believes in the four-year cycle."],
      },
      {
        who: "Raoul Pal",
        role: "Real Vision CEO",
        said: [
          "2024: ether at $12,000 by the end of 2025.",
          "May 2025: bitcoin up to $450,000 in the first half of 2026 if the ISM index reaches 57.",
          "Early 2026: a five-year cycle; the crypto market from $3 trillion to $100 trillion.",
          "October 6, 2026: a weaker dollar gives crypto the green light; high bond yields and a strong dollar choke liquidity.",
        ],
      },
      {
        who: "Kyle Samani",
        role: "Multicoin Capital co-founder",
        said: [
          "February 2026: leaving Multicoin, disappointed with Web3 apps.",
          "September 18, 2026: bitcoin’s bottom is in; no retest of the lows.",
          "September 2026: few use Ethereum beyond stablecoins; solana passes ether in market value this cycle.",
        ],
      },
      {
        who: "Chris Burniske",
        role: "Placeholder",
        said: [
          "February 9, 2025: the correction looks like the 2021 mid-cycle pullback, not a cycle top.",
          "October–November 2025: a 65–70% chance of a 12-month bear market, toward the 200-week average at $50,000–$58,000.",
          "January 2026: buy levels at $74,000, $70,000, $58,000 and under $50,000.",
        ],
      },
      {
        who: "Dan Morehead",
        role: "Pantera Capital",
        said: ["November 26, 2024: $740,000 by April 2028 if bitcoin keeps its historical growth rate.", "February 5, 2026: a path to $750,000; institutional adoption is still early.", "March 30, 2026: six to eight more months before a big rally; the bottom may be close."],
      },
      {
        who: "Dan Tapiero",
        role: "10T Holdings",
        said: ["April 2025 and January 2026: $180,000.", "October 23, 2026: $1 million eventually, $200,000–$300,000 nearer term; no more 100x returns."],
      },
      {
        who: "Mark Yusko",
        role: "Morgan Creek Capital",
        said: ["March 2024: $150,000 by the end of 2024, after the halving.", "September 16, 2026: undervalued at about $75,000 against a fair value of $105,000 by Metcalfe’s law.", "October 13, 2026: a $15 trillion asset within five to ten years."],
      },
      {
        who: "Grant Cardone",
        role: "Cardone Capital",
        said: [
          "December 2025: accumulate 3,000 bitcoin through real estate by the end of 2026; reached it by September 2026, new goal 25,000.",
          "May 2026: $189,425 by the end of 2026; bitcoin beats real estate by 500% over ten years.",
          "June 26, 2026: will keep buying bitcoin as it falls, with cash flow from his real estate.",
        ],
      },
      {
        who: "Anthony Pompliano",
        role: "ProCap",
        said: [
          "2024: $250,000 in 2025.",
          "December 2025: a calmer 2026, no 70–80% crash.",
          "September 8, 2026: bitcoin appears to have bottomed.",
          "December 4, 2026: bought more bitcoin in the sell-off.",
          "December 2026: bitcoin is defense, AI is offense.",
        ],
      },
      {
        who: "Marc Andreessen",
        role: "a16z co-founder",
        said: ["2025–2026: backed the CLARITY Act; crypto’s regulatory experience will help AI and the next wave of startups."],
      },
      {
        who: "Chris Dixon",
        role: "a16z crypto",
        said: ["2024: Web3 will reshape the internet more than mobile did.", "2025–2026: backed the CLARITY Act; user-owned networks as the answer to AI monopolies."],
      },
    ],
  },
  {
    id: "economists",
    heading: "Economists and critics",
    people: [
      {
        who: "Peter Schiff",
        role: "Euro Pacific",
        said: [
          "2025: below $30,000.",
          "February and June 2026: under $20,000 if $50,000 breaks.",
          "November 14, 2026: below $16,500 by the end of the year; ether below $1,000 if $1,600 breaks.",
          "December 2026: “the biggest crash in history”: $35,000, then $19,000 and $8,000.",
        ],
      },
      {
        who: "Nassim Nicholas Taleb",
        role: "author of The Black Swan",
        said: ["August 6, 2024: bitcoin again showed it is no hedge against inflation; it is speculative.", "July 2025: bitcoin is an “electronic tulip”, a “manic cult”, not a currency.", "March 2026: X Money is “much smarter” than bitcoin."],
      },
      {
        who: "Nouriel Roubini",
        role: "NYU Stern",
        said: [
          "September 2025: money will not be revolutionized.",
          "June 23, 2026: co-authored the whitepaper for USAFi, a tokenized reserve asset planned under Dubai’s VARA rules.",
          "February 2026, “The Coming Crypto Apocalypse”: the GENIUS Act and Trump’s policy risk banking chaos.",
        ],
      },
      {
        who: "Paul Krugman",
        role: "Nobel laureate",
        said: [
          "December 2024: “Crypto Is for Criming”; a crash under Trump’s second term.",
          "June 2025: crypto is predatory finance that adds to inequality; stablecoins shift risk onto taxpayers.",
          "August and November 2025: bitcoin is economically useless; its fall is the unwinding of the “Trump trade”.",
        ],
      },
      {
        who: "Kenneth Rogoff",
        role: "Harvard",
        said: [
          "August 2025: his 2018 call that $100 was likelier than $100,000 was wrong.",
          "2025–2026: compared the GENIUS Act to the free-banking era of 1837–1862; crypto gains as the dollar slowly erodes.",
        ],
      },
      {
        who: "Joseph Stiglitz",
        role: "Nobel laureate",
        said: ["December 2025: the crypto industry is a fraud; bitcoin’s anonymity helps money laundering."],
      },
      {
        who: "Mohamed El-Erian",
        role: "Allianz adviser",
        said: [
          "January 2024: spot bitcoin ETFs could be a game changer.",
          "November–December 2026: money leaving bitcoin for the Anthropic IPO; Fed rates press on AI and crypto together.",
        ],
      },
      {
        who: "Jeffrey Gundlach",
        role: "DoubleLine CEO",
        said: ["September 22, 2025: bitcoin has lost momentum and is not a very good investment; crypto treasury companies are a gimmick.", "May 2026: gold is the “true monetary asset”; 20–25% in real assets and gold instead of crypto."],
      },
      {
        who: "Aswath Damodaran",
        role: "NYU Stern",
        said: ["July 18, 2025: companies should not hold bitcoin as cash; it can be priced, not valued.", "December 2025–January 2026: bitcoin cannot be valued by discounted cash flow; in 2025 it traded like stocks, not like a hedge against the dollar."],
      },
      {
        who: "Jim Rickards",
        role: "economist, author",
        said: ["December 2025: bitcoin has peaked; crypto and AI are “false narratives”; gold to $10,000.", "October 5, 2026: stablecoins are the biggest threat to the bond market; gold at $10,000 by mid-2027."],
      },
      {
        who: "Harry Dent",
        role: "HS Dent",
        said: [
          "November 2024: the “everything bubble” bursts in 2025, bitcoin at $15,000–$16,000; then $800,000–$1 million by 2037–2040.",
          "December 2025: $30,000 or lower by the end of 2026.",
        ],
      },
      {
        who: "Henrik Zeberg",
        role: "macroeconomist",
        said: ["August 12, 2025: the crypto bubble grows another 400%, to $12 trillion, before it bursts.", "March 1, 2026: bitcoin at $110,000–$120,000 in March.", "December 9, 2026: after the December hike the Fed cuts in 2027, setting off a rally in bitcoin and altcoins."],
      },
      {
        who: "Warren Buffett",
        role: "Berkshire Hathaway",
        said: ["2018: bitcoin is “rat poison squared”, a gambling token with no intrinsic value; he would never short it."],
      },
      {
        who: "Jamie Dimon",
        role: "JPMorgan CEO",
        said: ["May 2025: JPMorgan lets clients buy bitcoin; he personally opposes it.", "2025: sees no value in bitcoin; softer on blockchain."],
      },
    ],
  },
  {
    id: "politics",
    heading: "Politicians and central bankers",
    people: [
      {
        who: "Donald Trump",
        role: "US president",
        said: [
          "July 2024: make the US the crypto capital of the planet, build a national bitcoin reserve, ban a US central bank digital currency; bitcoin will probably overtake gold.",
          "January 2025: launched the $TRUMP memecoin.",
          "March 6, 2025: signed the order for a Strategic Bitcoin Reserve; July 2025: the GENIUS Act on stablecoins.",
          "July 6, 2026: bitcoin and crypto “have a lot of life”; he backs crypto partly because of the race with China.",
          "August 2026: urged Congress to pass the CLARITY Act.",
          "August 19, 2026: crypto has taken pressure off the dollar; would consider advice to buy bitcoin.",
        ],
      },
      {
        who: "Eric Trump",
        role: "American Bitcoin, World Liberty Financial",
        said: [
          "December 2024, August 2025, February 2026: “no doubt” bitcoin reaches $1 million.",
          "May 2025: above $170,000 by the end of 2026.",
          "August–September 2025: $175,000 by the end of 2025, an “incredible” fourth quarter.",
        ],
      },
      {
        who: "Donald Trump Jr.",
        role: "American Bitcoin, World Liberty Financial",
        said: ["May 28, 2025, Bitcoin 2025 in Las Vegas: $150,000–$175,000 by the end of 2026."],
      },
      {
        who: "JD Vance",
        role: "US vice president",
        said: ["May 28, 2025, Bitcoin 2025: bitcoin is a strategic asset for the US against China; 100 million Americans will soon own it; disclosed $250,000–$500,000 of his own."],
      },
      {
        who: "David Sacks",
        role: "White House crypto czar",
        said: ["February 4, 2025: bitcoin is an excellent store of value; a strategic reserve is a priority.", "February and May 2025: the US can grow its bitcoin reserve in budget-neutral ways and set up a sovereign wealth fund; “bitcoin to the moon”.", "January 21, 2026: banks will fully enter crypto once the market-structure law passes."],
      },
      {
        who: "Scott Bessent",
        role: "US Treasury secretary",
        said: ["February 2026: the US stopped selling seized bitcoin and keeps over 200,000 coins in the reserve.", "October 27, 2026: digital assets will reinforce the dollar’s global dominance."],
      },
      {
        who: "Howard Lutnick",
        role: "US commerce secretary",
        said: ["May 8, 2025: bitcoin looks more like gold, a countercyclical asset, than a speculation.", "2025: led work on a US sovereign wealth fund that could include bitcoin."],
      },
      {
        who: "Cynthia Lummis",
        role: "US senator",
        said: ["2024–2026: pushed to write the bitcoin reserve into law and to pass the CLARITY Act.", "February 28, 2025: a state will set up a bitcoin reserve before the federal government; a surprise if bitcoin did not recover in the second quarter."],
      },
      {
        who: "Robert F. Kennedy Jr.",
        role: "former presidential candidate",
        said: ["July 2024, Nashville: the US should buy 550 bitcoin a day until it holds at least four million; bitcoin will be worth hundreds of trillions of dollars."],
      },
      {
        who: "Elizabeth Warren",
        role: "US senator",
        said: ["January 2024: opposed the SEC’s approval of spot bitcoin ETFs over money-laundering and investor risks.", "2025–2026: opposed crypto deregulation."],
      },
      {
        who: "Gary Gensler",
        role: "SEC chair until January 2025",
        said: ["January 10, 2024: approving spot bitcoin ETFs is not an endorsement of bitcoin.", "2024: warned about the risks of unregulated crypto exchanges.", "November 14, 2024: bitcoin is not a security."],
      },
      {
        who: "Jerome Powell",
        role: "Fed chair",
        said: ["December 2024: “We’re not allowed to own bitcoin”; the Fed is not seeking a change in the law.", "January 29, 2025: banks can serve crypto clients if they manage the risks; a law from Congress would help."],
      },
      {
        who: "Christine Lagarde",
        role: "ECB president",
        said: ["January 2025: EU central banks will not hold bitcoin in their reserves."],
      },
      {
        who: "Nayib Bukele",
        role: "president of El Salvador",
        said: ["March 4, 2025: El Salvador will not stop buying bitcoin despite its IMF deal.", "2024–2026: kept buying for the national reserve, 7,764 bitcoin by September 2026, after dropping bitcoin as legal tender for an IMF loan in 2025."],
      },
      {
        who: "Javier Milei",
        role: "president of Argentina",
        said: ["February 14, 2025: promoted the $LIBRA token on X as funding for Argentine small businesses, then deleted the post: he “was not familiar with the details”."],
      },
    ],
  },
  {
    id: "media",
    heading: "Tech figures, celebrities and media",
    people: [
      {
        who: "Elon Musk",
        role: "Tesla, SpaceX, X",
        said: [
          "2024–2025: the D.O.G.E. acronym, hints at payments on X, the DOGE-1 mission.",
          "December 3–5, 2026: bitcoin’s design is “excellent”, coins are safe “for now”; the currency of the future is measured in energy; backed a quick rebound after a quantum upgrade.",
          "December 7, 2026: bitcoin will be fine; there is plenty of time to deal with cryptographic threats.",
        ],
      },
      {
        who: "Jack Dorsey",
        role: "Block CEO",
        said: ["May 2024: at least $1 million by 2030; bitcoin could replace the dollar.", "October 19, 2025: “Bitcoin is money. Bitcoin is not crypto.”", "2025–2026: skeptical of stablecoins."],
      },
      {
        who: "Sam Altman",
        role: "OpenAI CEO, World co-founder",
        said: ["2024–2026: World ID and the WLD token as proof of personhood in the AI era and a base for universal basic income; World Chain launched in October 2024."],
      },
      {
        who: "Naval Ravikant",
        role: "AngelList founder",
        said: ["October 1, 2025: “Bitcoin is insurance against fiat. Zcash is insurance against Bitcoin.” Zcash traded at $53 that day."],
      },
      {
        who: "Matthew Prince",
        role: "Cloudflare CEO",
        said: ["December 3, 2026: move to post-quantum encryption now; treat everything on RSA and elliptic curves as affected. Holds no crypto."],
      },
      {
        who: "Edward Snowden",
        role: "activist",
        said: ["July 26, 2024, Nashville: politicians courting bitcoin holders have their own interests; vote, but don’t join a cult.", "October 2024: Solana is centralized and used mostly for memecoins."],
      },
      {
        who: "Martin Shkreli",
        role: "former fund manager",
        said: ["April 1, 2024: a 75% chance of $1 million bitcoin by the end of the year.", "December 4, 2026: wrote on X, citing anonymous sources, that OpenAI had proved P = BQP, which would break bitcoin’s cryptography."],
      },
      {
        who: "Robert Kiyosaki",
        role: "author of Rich Dad Poor Dad",
        said: [
          "2024: $100,000 (June), $350,000 (August). 2025: $500,000. 2026: $250,000. $1 million by 2030–2035, even $10 million.",
          "2026: more than a dozen calls to buy bitcoin.",
          "November 20, 2026: “most excited” about bitcoin’s crash, waiting to buy more.",
          "December 6, 2026: “100% out of Crypto”, fearing AI could hack it. Four hours later he said he would buy again.",
        ],
      },
      {
        who: "Jim Cramer",
        role: "Mad Money, CNBC",
        said: [
          "January 2024: bitcoin will fall soon.",
          "September 2025: “buy crypto” with bitcoin at $111,908.",
          "January 2026: a bearish warning.",
          "August 2026: “I’m selling my bitcoin” at $63,500, after an IBM quantum warning; on August 20 told a caller to buy bitcoin.",
          "October 20, 2026: prefers gold to bitcoin as portfolio insurance.",
          "December 5, 2026: bitcoin has a place in a portfolio.",
        ],
      },
      {
        who: "Dave Ramsey",
        role: "The Ramsey Show",
        said: ["2024: crypto is like Beanie Babies.", "May 26, 2025: bitcoin is here to stay, but it is still speculation.", "November 19, 2025: crypto is “stupid”; sell it and pay off debt.", "November 2026: called crypto investors stupid."],
      },
      {
        who: "Suze Orman",
        role: "personal finance host",
        said: [
          "November 2024: likes bitcoin, with money you can afford to lose.",
          "January 2026: hold on tight, at $90,900.",
          "February 1, 2026: not putting any more money into bitcoin.",
          "June 1, 2026: a fan of bitcoin; would buy it in regular amounts through the IBIT ETF.",
          "December 6, 2026: bitcoin is a big gamble now; it may be time to take the loss.",
        ],
      },
      {
        who: "Dave Portnoy",
        role: "Barstool Sports founder",
        said: [
          "May 2025: “What if XRP is the new bitcoin?” Sold his XRP at $2.40 in June 2025.",
          "2026: bought bitcoin near $100,000 and XRP near $1.79; will hold bitcoin “to zero”.",
          "June 2026: “There’s nothing I’ve been wrong about more than bitcoin.”",
          "December 8, 2026: bitcoin is too big to fail; buy and hold through the crash.",
        ],
      },
      {
        who: "Andrew Tate",
        role: "media personality",
        said: ["January 12, 2024: told followers to buy at $19,000.", "October 17, 2025: bitcoin to $26,000 before it steadies; the crowd is too optimistic.", "November 2025: holds over $1 million in crypto; does not care whether bitcoin goes up or down."],
      },
      {
        who: "Murad Mahmudov",
        role: "memecoin investor",
        said: [
          "September 2024, Token2049: a “memecoin supercycle”; his list: SPX6900, GIGA, MOG, APU, POPCAT; dogecoin at $1.",
          "October 20, 2026: the market has not entered a bull cycle yet.",
          "October 2026, Token2049: a memecoin will outgrow its own chain, then bitcoin, then the stock market.",
        ],
      },
      {
        who: "Graham Stephan",
        role: "YouTube",
        said: ["February 3, 2025: bullish on bitcoin long term; ETFs will bring in more buyers.", "December 3, 2026: bought bitcoin at $52,000, his first purchase in a year: “Could it drop to $30K? Absolutely.” The fear around AI looks overblown to him."],
      },
      {
        who: "Andrei Jikh",
        role: "YouTube",
        said: ["January 2024: preferred the power-law model to stock-to-flow targets.", "July 2025: bitcoin and other hard assets will go much higher in the long run.", "2025–2026: warned about Wall Street’s grip on bitcoin and an AI bubble."],
      },
      {
        who: "Coffeezilla",
        role: "YouTube investigator",
        said: [
          "February 2024: called Shiba Inu a “cult of exit liquidity”.",
          "February 2025: told creators not to launch their own coins.",
          "December 2024: investigated the Hawk Tuah token launch.",
          "November 2026: investigated the Trump family’s crypto ventures: $TRUMP, $MELANIA, World Liberty Financial.",
        ],
      },
      {
        who: "Molly White",
        role: "Citation Needed",
        said: ["October 2025: crypto’s ties to traditional finance will carry its crashes far beyond crypto.", "2025–2026: tracked political memecoins and crypto lobbying.", "January 2026: another crypto boom and bust is only a matter of time."],
      },
      {
        who: "Patrick Boyle",
        role: "YouTube, former fund manager",
        said: ["October 2024: how crypto bought the election.", "February 21, 2026: institutional adoption tied bitcoin to traditional financial risks, so it no longer moves on its own.", "November 2026: the Binance hack shows crypto’s dependence on centralized exchanges and stablecoins."],
      },
      {
        who: "ZachXBT",
        role: "on-chain investigator",
        said: ["2025–2026: warned of social-engineering thefts and bought X accounts used for fake giveaways and AI scams."],
      },
      {
        who: "Guy Turner",
        role: "Coin Bureau",
        said: [
          "2024: $100,000 is a matter of time.",
          "Mid-2026: a defensive portfolio of bitcoin, ether and solana only; the CLARITY Act is unlikely to pass; the year’s biggest North Korean hack is still ahead.",
        ],
      },
      {
        who: "Austin Arnold",
        role: "Altcoin Daily",
        said: ["January 2026: an altcoin season; six altcoins for the year, including ether, solana, cardano and TAO; “trillions” of inflows; worst case for ether $1,800–$2,000.", "September 6, 2026: back at record highs much sooner than people expect."],
      },
      {
        who: "Ansem",
        role: "Solana trader",
        said: ["January 28, 2026: at least $250,000 by the end of 2026.", "August 27, 2026: the bottom is in; nothing below $62,752 before November 25.", "October 26, 2026: bearish on bitcoin and ether in the near term.", "December 2026: acknowledged the downtrend."],
      },
      {
        who: "Lark Davis",
        role: "YouTube, newsletter",
        said: ["Summer 2026: $59,000 is a generational entry point; bears would need a catastrophe to reach $40,000.", "October 9, 2026: $100,000 by the end of October.", "October 31, 2026: from $80,000 to $300,000 by 2028."],
      },
      {
        who: "James Wynn",
        role: "crypto trader",
        said: ["January 2, 2026: a record rally in PEPE in 2026.", "November 5, 2026: no long positions until bitcoin is at $40,000–$50,000."],
      },
      {
        who: "Kaleo",
        role: "trader",
        said: ["October 27, 2025: no daily close below $106,626 until the end of January 2026.", "September 2026: $100,000 by the end of September, then by the end of October."],
      },
    ],
  },
  {
    id: "analysts",
    heading: "Traders and on-chain analysts",
    people: [
      {
        who: "Peter Brandt",
        role: "trader",
        said: [
          "2024–May 2025: a cycle top at $120,000–$200,000.",
          "December 2025: a bottom near $60,000 in the third quarter of 2026; a risk of a 75–80% fall to $25,000–$31,500.",
          "July 2026: no new high in 2026; a bottom near $40,000–$50,000 in early October; the next top in 2029 at $250,000 or more; $1 million by 2032.",
          "September 29, 2026: a good chance the low is in and a new bull cycle is starting; the next peak at $300,000–$600,000 in late 2029.",
          "November 28, 2026: the four-year cycle is “out the window”; a fall to the low $30,000s would be “the doom of Bitcoin”; no new high in 2027.",
        ],
      },
      {
        who: "Luke Gromen",
        role: "FFTT",
        said: [
          "2025: bullish on the dollar’s debasement.",
          "December 2025: cut his bitcoin; $40,000 possible in 2026 on no Fed money printing, lagging gold and quantum headlines.",
          "Late 2026: holds 3–4% in bitcoin, would add near $49,000.",
          "December 2, 2026: bitcoin goes much lower until the Fed openly expands its balance sheet.",
        ],
      },
      {
        who: "Lyn Alden",
        role: "author of Broken Money",
        said: ["August 2025: above $150,000 in a longer cycle.", "December 2025: most cryptocurrencies will not accrue value; stablecoins and bitcoin will, with $1 million around 2036.", "October 27, 2026: bitcoin may have found its bottom; she leans toward higher prices in 2027.", "October 30, 2026: about $1 million by 2036 in the base case, $2 million in the bull case."],
      },
      {
        who: "Nic Carter",
        role: "Castle Island Ventures",
        said: ["October 2025–2026: quantum computing threatens bitcoin signatures; migrate early.", "October 27, 2026: AI finding bugs in bitcoin is a nearer threat than quantum computing."],
      },
      {
        who: "Cobie",
        role: "Echo founder",
        said: ["April 2026: a K-shaped market with no simple trends; young retail money is moving from crypto to AI.", "May 2026: cycles remain but grow milder and more tied to macro."],
      },
      {
        who: "Willy Woo",
        role: "on-chain analyst",
        said: [
          "2024: $150,000 by the end of 2024; $1 million by 2035.",
          "2026: a bear market until the fourth quarter of 2026, with risk to $30,000.",
          "September 2026: a 6–8-year cycle; $220,000–$600,000 within 3–5 years.",
          "October 18, 2026: capital flows into bitcoin bottomed on August 9; bears waiting for a lower low are wrong.",
          "December 5, 2026: reports citing his newsletter said he had sold 80% of his bitcoin over AI-driven quantum risk.",
        ],
      },
      {
        who: "PlanB",
        role: "creator of the stock-to-flow model",
        said: [
          "May 2024: $100,000 in 2024 is “inevitable”.",
          "August 2025: $300,000 by the end of 2026.",
          "October 2025: $126,000 is not the top; the peak comes in 2026–2028.",
          "June 1, 2026: $60,000 or lower by August 30.",
          "November 1, 2026: monthly RSI above 50 for three months marks a new bull market.",
          "December 4, 2026: a buying zone before the 2028 halving.",
        ],
      },
      {
        who: "Benjamin Cowen",
        role: "Into The Cryptoverse",
        said: [
          "2026: spot ETFs killed the altcoin season.",
          "August 11, 2026: this cycle looks like 2018; October could mark the bottom.",
          "November 2026: a 20% drop to $62,500, then below the realized price of $54,000; $35,000–$40,000 as the tail risk.",
          "November 25, 2026: near the four-year cycle low; four to seven more weeks of weakness, then a rally in March–June 2027.",
          "December 2026: on-chain risk at 0.09, a bottom starting to form.",
        ],
      },
      {
        who: "Rekt Capital",
        role: "cycle analyst",
        said: [
          "May 2025: a top in the fourth quarter of 2025, a bear market in 2026, a bottom in late 2026–2027.",
          "September 28, 2026: a retest of $82,530 would confirm a breakout from the $60,000–$80,000 range.",
          "June and November–December 2026: a macro bottom at $46,900–$48,000.",
        ],
      },
      {
        who: "Ki Young Ju",
        role: "CryptoQuant CEO",
        said: ["May 2024: $265,000.", "May 30, 2026: the bear market could last into early 2027.", "September 22, 2026: dropped his bearish view; a 3–5x cycle to $290,000.", "October 13, 2026: the bear cycle is over; up or sideways for 12–24 months."],
      },
      {
        who: "Gareth Soloway",
        role: "VerifiedInvesting",
        said: [
          "December 2024: gold is the best asset of 2025.",
          "September–December 2025: bitcoin to $69,000–$75,000 in early 2026.",
          "2026: stress in private credit; $160,000–$170,000 in 2027–2028.",
          "December 3–5, 2026: a bottom possibly at $33,000–$35,000; buying up to $1 million of bitcoin below $50,000, adding at $45,000, $40,000 and $35,000.",
        ],
      },
      {
        who: "il Capo of Crypto",
        role: "trader",
        said: [
          "May 2025: a “great depression” in crypto in 2025–2026.",
          "December 2025–January 2026: a bounce to $100,000, then $50,000–$69,000, with altcoins down another 60–80%.",
          "December 3, 2026: capitulation or a final bear trap; reclaiming $60,000 would be the first bullish sign.",
        ],
      },
      {
        who: "Alex Becker",
        role: "investor, YouTube",
        said: [
          "November 2024: 20 gaming and AI altcoins for 10–30x.",
          "August and October 11, 2025: “sell before the real crash”.",
          "February 2026: a five-year cycle; $160,000 bitcoin and $8,000 ether if the parabolic phase starts.",
          "June 2026: a generational bottom below $60,000 bitcoin and $1,800 ether; $250,000 target.",
        ],
      },
      {
        who: "Michaël van de Poppe",
        role: "MN Fund",
        said: ["March 2026: 2026 repeats 2018.", "October 15, 2026: a new record within three to five months, after a sideways stretch.", "October 29, 2026: fully in altcoins with his own money.", "November 2026: $98,000, then $70,000 by the end of the year."],
      },
      {
        who: "Ali Martinez",
        role: "analyst",
        said: ["January 2024: a correction to $34,000, then a rebound.", "January 12, 2026: a bottom at $38,000–$50,000 around October 2026, after a 364-day correction."],
      },
      {
        who: "Saifedean Ammous",
        role: "author of The Bitcoin Standard",
        said: ["November 2026: AI is overvalued, bitcoin is near the bottom.", "November 11, 2026: there is no crypto market, only bitcoin and knock-offs on their way to zero."],
      },
      {
        who: "Jeff Booth",
        role: "author",
        said: ["September 24, 2026: a $1 million target is thinking too small.", "December 3, 2026: dismissed the quantum threat to bitcoin."],
      },
      {
        who: "Max Keiser",
        role: "bitcoin advocate",
        said: ["March 12, 2024: raised his upper target for this cycle to $750,000.", "May and October 2024: $220,000 “in play”, then “very soon”.", "December 24, 2024: $2.2 million if major countries start buying.", "November 2025: zcash falls 88%."],
      },
      {
        who: "Aleksandr Kuptsikevich",
        role: "analyst",
        said: ["February 4, 2026: bitcoin at $66,000 or lower."],
      },
      {
        who: "Anthony Di Pizio",
        role: "The Motley Fool",
        said: ["September 23, 2026: bitcoin lacks the fundamentals to go far past its record; he would not buy it even below $100,000.", "September 30, 2026: dogecoin falls to $0.05.", "November 17, 2026: will avoid bitcoin altogether; a full recovery may never come."],
      },
      {
        who: "Fred Krueger",
        role: "podcaster",
        said: ["December 24, 2024: bitcoin ends 2025 at $420,000.", "February 27, 2025: $200,000 this year."],
      },
      {
        who: "John Deaton",
        role: "lawyer",
        said: ["February 17, 2025: 80% of his net worth is in bitcoin.", "2025: XRP passes ether in market value by the end of 2025."],
      },
    ],
  },
];

export const peopleCount = peopleGroups.reduce((sum, group) => sum + group.people.length, 0);
