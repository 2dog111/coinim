// Corporate-fraud cases exposed by short sellers, investigative reporters and regulators.
// Text is written from Market Scan's checked pages (mscan exposes). Each case links one source only:
// the investigator's own report. When that report is no longer available, `source` is omitted.

import imported from "./cases-data.json";
import editedData from "./cases-edited.json";

export type CaseSource = { label: string; url: string };

export type FraudCase = {
  slug: string;
  date: string; // ISO date of the report
  company: string;
  ticker?: string;
  investigator: string;
  status: string;
  title: string;
  points: string[];
  body: string[];
  source?: CaseSource;
};

// Hand-edited cases live in cases-edited.json, newest first. `replaces` names the imported slug
// whose text the edited case supersedes. Agents add a case there; see AGENTS.md.
type EditedCase = FraudCase & { replaces?: string };
const edited = editedData as EditedCase[];
function withoutReplaces(item: EditedCase): FraudCase {
  const copy: EditedCase = { ...item };
  delete copy.replaces;
  return copy;
}
const replaces = new Set(edited.map((item) => item.replaces).filter(Boolean));

export const cases: FraudCase[] = [...edited.map(withoutReplaces), ...(imported as FraudCase[]).filter((item) => !replaces.has(item.slug))].sort(
  (a, b) => (b.date || "0000").localeCompare(a.date || "0000"),
);

export function findCase(slug: string): FraudCase | undefined {
  return cases.find((item) => item.slug === slug);
}

export function formatDate(iso: string): string {
  if (/^\d{4}$/.test(iso)) return iso;
  if (/^\d{4}-\d{2}$/.test(iso)) {
    return new Date(`${iso}-01T00:00:00Z`).toLocaleDateString("en-US", { year: "numeric", month: "long", timeZone: "UTC" });
  }
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}
