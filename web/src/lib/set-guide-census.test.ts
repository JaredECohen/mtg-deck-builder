import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { indexableStaticPaths } from "./blog";
import { colorIdentity, setGuideRows } from "./set-guide-census";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
const blog = path.join(root, "content/blog");

const COLORS: Record<string, string[]> = {
  "mtgjson-VirtueAndValor_WOC": ["G", "W"],
  "mtgjson-VelociRampTor_LCC": ["G", "R", "W"],
  "mtgjson-BloodRites_LCC": ["B", "W"],
  "mtgjson-RevenantRecon_MKC": ["B", "U"],
  "mtgjson-RebellionRising_ONC": ["R", "W"],
  "mtgjson-LandSWrath_ZNC": ["G", "R", "W"],
  "mtgjson-SneakAttack_ZNC": ["B", "U"],
  "mtgjson-AuraOfCourage_AFC": ["G", "U", "W"],
  "mtgjson-MindFlayarrrs_CLB": ["B", "U"],
  "mtgjson-PrismariPerformance_C21": ["R", "U"],
  "mtgjson-ArcaneMaelstrom_C20": ["G", "R", "U"],
};

const OPENED_CODES = [
  "iko", "znr", "cmr", "khm", "stx", "afr", "mid", "vow", "neo", "snc", "clb", "dmu", "bro", "one", "mom",
  "ltr", "cmm", "woe", "lci", "mkm", "otj", "mh3", "blb", "dsk", "dft", "tdm", "fin", "eoe", "ecl", "fdn",
];

test("the sets hub table matches the pinned census and each precon's colors", () => {
  const rows = setGuideRows();
  assert.equal(rows.length, 30);
  assert.deepEqual(rows.map((row) => row.code), OPENED_CODES);
  const woe = rows.find((row) => row.code === "woe");
  assert.equal(woe?.cards, 261);
  assert.equal(woe?.keyword, "Role token");
  assert.equal(woe?.keywordCount, 34);
  assert.equal(woe?.precons[0]?.name, "Virtue and Valor");
  const mkm = rows.find((row) => row.code === "mkm");
  assert.equal(mkm?.common, 81);
  assert.equal(mkm?.uncommon, 100);
  assert.equal(mkm?.keyword, "Investigate");
  assert.equal(mkm?.keywordCount, 38);
  const dsk = rows.find((row) => row.code === "dsk");
  assert.equal(dsk?.cards, 271);
  assert.equal(dsk?.keyword, "Manifest");
  assert.equal(dsk?.keywordCount, 25);
  assert.equal(dsk?.precons[0]?.name, "Jump Scare!");
  const fdn = rows.find((row) => row.code === "fdn");
  assert.equal(fdn?.cards, 271);
  assert.equal(fdn?.precons[0]?.name, "Reign of Dragons");
  assert.equal(indexableStaticPaths().filter((path) => path.endsWith("-mtg-set-guide")).length, 30);
  assert.equal(indexableStaticPaths().length, 56);
  for (const row of rows) {
    assert.ok(row.cards > 0);
    assert.equal(row.common + row.uncommon > 0, true);
    for (const precon of row.precons) {
      const colors = colorIdentity(precon.id);
      assert.ok(colors.length > 0, precon.id);
      if (COLORS[precon.id]) assert.deepEqual([...colors].sort(), [...COLORS[precon.id]].sort());
    }
  }
});

test("guide prose uses the snapshot colors and the real precon counts", () => {
  const read = (slug: string) => fs.readFileSync(path.join(blog, `${slug}.mdx`), "utf8");
  const ikoria = read("ikoria-lair-of-behemoths-mtg-set-guide");
  assert.match(ikoria, /Temur/);
  assert.equal(ikoria.includes("Izzet"), false);
  const caverns = read("lost-caverns-of-ixalan-mtg-set-guide");
  assert.equal(/pair of commander/i.test(caverns), false);
  assert.match(caverns, /Explorers of the Deep/);
  assert.match(caverns, /Ahoy Mateys/);
  const eldraine = read("wilds-of-eldraine-mtg-set-guide");
  assert.equal(eldraine.includes("not a may"), false);
  assert.equal(eldraine.includes("keyword the card grants"), false);
  assert.match(eldraine, /Fae Dominion/);
  assert.equal(eldraine.includes("$89.78 is the Scryfall sum."), false);
  assert.match(eldraine, /\$89\.78 is a complete Scryfall sum/);
  const cavernsTitle = caverns.match(/^title: "(.*)"/m)?.[1] ?? "";
  assert.ok(cavernsTitle.length <= 60, cavernsTitle);
  assert.equal(cavernsTitle, "Lost Caverns of Ixalan: 35 Double-Faced Cards");
  const phyrexia = read("phyrexia-all-will-be-one-mtg-set-guide");
  assert.equal(phyrexia.includes("namong"), false);
  assert.match(phyrexia, /Corrupting Influence/);
});
