import { readFileSync, writeFileSync } from "node:fs";

const read = name => JSON.parse(readFileSync(`src/data/${name}.json`, "utf8"));
const { furniture } = read("moghancements");
const wiki = read("itemWiki").items;
const recipes = read("recipes");
const normalize = name => name.toLowerCase().replace(/♂/g, "m").replace(/♀/g, "f").replace(/[^a-z0-9]/g, "");
// Contemporaneous lists cover furnishings without a recipe (events, shops, quests).
const snapshots = { ToAU: [375450, 377379], WotG: [1132512, 1111566] };
const names = { ToAU: new Set(), WotG: new Set() };
for (const [era, revisions] of Object.entries(snapshots)) {
  for (const id of revisions) {
    const url = `https://ffxiclopedia.fandom.com/api.php?action=query&prop=revisions&revids=${id}&rvprop=ids%7Ccontent&format=json`;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: ${response.status}`);
    const page = Object.values((await response.json()).query.pages)[0];
    const rev = page.revisions[0];
    if (rev.revid !== id || !rev["*"]) throw new Error(`Missing revision ${id}`);
    for (const [, title] of rev["*"].matchAll(/\[\[([^|\]#\n]+)(?:[|#][^\]]*)?\]\]/g)) names[era].add(normalize(title));
  }
}
for (const recipe of recipes) {
  if (recipe.d || !["", "RotZ", "CoP", "ToAU", "WotG"].includes(recipe.era)) continue;
  for (const output of [recipe.res, ...recipe.hq]) names[recipe.era === "WotG" ? "WotG" : "ToAU"].add(normalize(output.n));
}
const result = { source: { snapshots, site: "https://ffxiclopedia.fandom.com", attribution: "FFXIclopedia contributors", recipes: "recipes.source.json" }, ToAU: [], WotG: [] };
const aliases = { 54: "Commode", 86: "San d'Orian Tree", 116: "Windurstian Tree", 137: "Cordon Bleu Set",
  189: "Autumn's End", 195: "The Big One" };
for (const item of furniture) {
  const shortName = item.name.replace(/^(copy of|sprig of|stack of|set of|pile of|pot of) /i, "");
  const titles = [item.name, shortName, aliases[item.id], wiki[item.id]?.title].filter(Boolean).map(normalize);
  for (const era of ["ToAU", "WotG"]) {
    if (!titles.some(title => names[era].has(title))) continue;
    result[era].push(item.id);
    break;
  }
}
for (const ids of [result.ToAU, result.WotG]) ids.sort((a, b) => a - b);
writeFileSync("src/data/furnishingEras.json", `${JSON.stringify(result)}\n`);
console.log(`ToAU or earlier: ${result.ToAU.length}; additional WotG: ${result.WotG.length}`);
