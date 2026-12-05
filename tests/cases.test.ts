import assert from "node:assert/strict";
import test from "node:test";
import { cases } from "../lib/cases";
import edited from "../lib/cases-edited.json";

test("every case has the fields the pages render", () => {
  const slugs = new Set<string>();
  for (const item of cases) {
    assert.match(item.slug, /^[a-z0-9]+(-[a-z0-9]+)*$/, `slug ${item.slug}`);
    assert.ok(!slugs.has(item.slug), `duplicate slug ${item.slug}`);
    slugs.add(item.slug);
    assert.match(item.date, /^\d{4}(-\d{2}(-\d{2})?)?$/, `date of ${item.slug}`);
    for (const field of [item.company, item.investigator, item.status, item.title]) assert.ok(field.trim(), `empty field in ${item.slug}`);
    assert.ok(item.points.length >= 1 && item.points.length <= 3, `points of ${item.slug}`);
    assert.ok(item.body.length >= 1, `body of ${item.slug}`);
    if (item.source) assert.match(item.source.url, /^https?:\/\//, `source of ${item.slug}`);
  }
});

test("hand-edited cases are complete, dated to the day and sourced", () => {
  for (const item of edited) {
    assert.match(item.date, /^\d{4}-\d{2}-\d{2}$/, `date of ${item.slug}`);
    assert.equal(item.points.length, 3, `three points in ${item.slug}`);
    assert.ok(item.body.length >= 4, `body of ${item.slug}`);
    assert.ok(item.source?.url, `source of ${item.slug}`);
    assert.ok(new Set(item.body.map((p) => p.slice(0, 40))).size === item.body.length, `paragraph keys of ${item.slug}`);
  }
});

test("cases are listed newest first", () => {
  for (let i = 1; i < cases.length; i++) assert.ok(cases[i - 1].date >= cases[i].date || cases[i - 1].date.length < 10);
});
