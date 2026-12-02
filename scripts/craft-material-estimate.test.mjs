import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildSync } from "esbuild";
import ts from "typescript";
import { fileURLToPath } from "node:url";

async function loadUtility(name) {
  const source = readFileSync(new URL(`../src/utils/${name}.ts`, import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return import(`data:text/javascript;base64,${Buffer.from(compiled).toString("base64")}`);
}

const bundledCalculator = buildSync({
  entryPoints: [fileURLToPath(new URL("../src/utils/craftMaterialEstimate.ts", import.meta.url))],
  bundle: true,
  write: false,
  platform: "node",
  format: "esm",
});
const { estimateCraftMaterials, isCraftDesynthPair } = await import(`data:text/javascript;base64,${Buffer.from(bundledCalculator.outputFiles[0].text).toString("base64")}`);
const { craftSkillupAmountDistribution } = await loadUtility("craftingSkillup");
const recipes = JSON.parse(readFileSync(new URL("../src/data/recipes.json", import.meta.url), "utf8"));

const simpleRecipe = {
  id: 1,
  craft: "Woodworking",
  lvl: 1,
  crystal: "Wind",
  ing: [{ n: "Lumber", q: 2 }],
  res: { n: "Test Item", q: 1 },
  hq: [],
};

test("one-step expected materials use break chance, break loss, and skill-up rolls", () => {
  const result = estimateCraftMaterials(simpleRecipe, 0, 1);
  const skillupProbability = 0.9 * 0.6 + 0.1 * 0.3;
  const attempts = 1 / skillupProbability;
  const ingredientUsePerAttempt = 0.9 + 0.1 * 0.55;

  assert.equal(result.reachable, true);
  assert.ok(Math.abs(result.craftAttempts - attempts) < 1e-10);
  assert.ok(Math.abs(result.materials.find((item) => item.name === "Wind Crystal").quantity - attempts) < 1e-10);
  assert.ok(Math.abs(result.materials.find((item) => item.name === "Lumber").quantity - attempts * 2 * ingredientUsePerAttempt) < 1e-10);
  assert.equal(result.breakRateAtStart, 10);
});

test("support lowers expected break losses while progression recalculates near cap", () => {
  const base = estimateCraftMaterials({ ...simpleRecipe, lvl: 10 }, 80, 100, 0);
  const supported = estimateCraftMaterials({ ...simpleRecipe, lvl: 10 }, 80, 100, 3);
  const baseIngredients = base.materials.find((item) => item.name === "Lumber").quantity;
  const supportedIngredients = supported.materials.find((item) => item.name === "Lumber").quantity;

  assert.ok(supported.breakRateAtStart < base.breakRateAtStart);
  assert.ok(supportedIngredients < baseIngredients);
  assert.ok(base.craftAttempts > 0);
  assert.ok(baseIngredients < base.craftAttempts * 2, "breaks consume less than a full ingredient set on average");
});

test("multi-level Fly Lure estimate remains within a plausible attempt range", () => {
  const flyLure = recipes.find((recipe) => recipe.craft === "Clothcraft" && recipe.res.n === "Fly Lure" && recipe.d !== 1);
  assert.ok(flyLure);

  const result = estimateCraftMaterials(flyLure, 220, 300, 3);

  assert.equal(result.reachable, true);
  assert.ok(result.craftAttempts > 80, "each attempt can gain at most 0.2 skill in this range");
  assert.ok(result.craftAttempts < 500, `expected a plausible count, got ${result.craftAttempts}`);
  assert.ok(result.materials.every((item) => Number.isFinite(item.quantity) && item.quantity < 500));
});

test("skill-up amount distribution is normalized and varies with the remaining level gap", () => {
  assert.equal(craftSkillupAmountDistribution(600, 14).join(","), "1,0,0,0,0");
  assert.equal(craftSkillupAmountDistribution(0, 1).reduce((sum, weight) => sum + weight, 0), 1);
});

test("craft-desynth loop credits recovered lumber while keeping crystals and attempts unchanged", () => {
  const crafted = recipes.find((recipe) => recipe.res.n === "Mythic Pole" && recipe.d !== 1);
  const desynth = recipes.find((recipe) => recipe.d === 1 && recipe.ing[0]?.n === "Mythic Pole");
  assert.ok(crafted);
  assert.ok(desynth);

  const result = estimateCraftMaterials(crafted, 880, 890, 0, desynth);
  const withoutRecovery = estimateCraftMaterials(crafted, 880, 890, 0, {
    ...desynth,
    res: { n: "Unusable Return", q: 1 },
    hq: [],
  });
  assert.equal(result.reachable, true);
  assert.ok(result.desynthAttempts > 0);
  assert.equal(result.materials.find((item) => item.name === "Wind Crystal")?.quantity > 0, true);
  assert.equal(result.materials.find((item) => item.name === "Lightning Crystal")?.quantity > 0, true);
  assert.equal(result.materials.some((item) => item.name === "Mythic Pole"), false, "the crafted item is an intermediate, not a purchased input");
  const lumber = result.materials.find((item) => item.name === "Piece of Ancient Lumber").quantity;
  const grossLumber = withoutRecovery.materials.find((item) => item.name === "Piece of Ancient Lumber").quantity;
  assert.ok(lumber < grossLumber);
  assert.ok(Math.abs(grossLumber - lumber - result.reusedMaterials.find((item) => item.name === "Piece of Ancient Lumber").quantity) < 1e-10);
  assert.equal(result.craftAttempts, withoutRecovery.craftAttempts);
  assert.equal(result.desynthAttempts, withoutRecovery.desynthAttempts);
  assert.equal(result.desynthInputs, withoutRecovery.desynthInputs);
  assert.deepEqual(result.materials.filter((item) => item.name.endsWith(" Crystal")),
    withoutRecovery.materials.filter((item) => item.name.endsWith(" Crystal")));
});

test("targets above the recipe cap and uncraftable starting skills are unreachable", () => {
  assert.equal(estimateCraftMaterials(simpleRecipe, 0, 20).reachable, false);
  assert.equal(estimateCraftMaterials(simpleRecipe, 0, 1).reachable, true);
  assert.equal(estimateCraftMaterials({ ...simpleRecipe, lvl: 20 }, 40, 50).reachable, false);
});

test("Eight-Sided Pole finds its existing desynthesis recipe and keeps the crafted pole out of materials", () => {
  const crafted = recipes.find((recipe) => recipe.id === 4523);
  assert.equal(crafted.res.n, "Eight-Sided Pole");
  const desynth = recipes.find((recipe) => isCraftDesynthPair(crafted, recipe));
  assert.equal(desynth?.id, 4526);
  assert.equal(desynth.ing[0].n, "Eight-sided Pole");
  assert.equal(desynth.crystal, "Lightning");
  assert.deepEqual([desynth.res, ...desynth.hq], [
    { n: "Piece of Walnut Lumber", q: 1 },
    { n: "Piece of Walnut Lumber", q: 1 },
    { n: "Piece of Walnut Lumber", q: 2 },
    { n: "Mythril Nugget", q: 6 },
  ]);
  const result = estimateCraftMaterials(crafted, 930, 940, 0, desynth);
  assert.equal(result.reachable, true);
  assert.ok(result.desynthAttempts > 0);
  assert.ok(result.desynthInputs > 0);
  assert.ok(result.materials.find((item) => item.name === "Lightning Crystal")?.quantity > 0);
  assert.deepEqual(result.materials.map((item) => item.name).sort(), [
    "Lightning Crystal", "Mythril Ingot", "Piece of Walnut Lumber", "Wind Crystal",
  ]);
  assert.deepEqual(result.reusedMaterials.map((item) => item.name), ["Piece of Walnut Lumber"]);
  const matchingSpelling = { ...desynth, ing: [{ ...desynth.ing[0], n: crafted.res.n }] };
  assert.deepEqual(result, estimateCraftMaterials(crafted, 930, 940, 0, matchingSpelling));
});

const simpleDesynth = {
  ...simpleRecipe,
  id: 2,
  d: 1,
  crystal: "Lightning",
  ing: [{ n: "Test Item", q: 1 }],
  res: { n: "Lumber", q: 1 },
  hq: [2, 3, 4].map((q) => ({ n: "Lumber", q })),
};

test("recovery weights all yield tiers and only credits successful desynths before the target", () => {
  const result = estimateCraftMaterials(simpleRecipe, 0, 1, 0, simpleDesynth);
  const craftProgress = 0.9 * 0.6 + 0.1 * 0.3;
  const desynthAttempt = 0.9 * (1 - 0.6);
  const desynthProgress = 0.4 * 0.3 + 0.6 * 0.2;
  const progress = craftProgress + desynthAttempt * desynthProgress;
  const weightedYield = 0.4 * 1 + 0.3 * 2 + 0.2 * 3 + 0.1 * 4;
  const reused = desynthAttempt * 0.4 * (1 - 0.3) * weightedYield / progress;
  const gross = 2 * (0.9 + 0.1 * 0.55) / progress;

  assert.ok(Math.abs(result.craftAttempts - 1 / progress) < 1e-10);
  assert.ok(Math.abs(result.desynthAttempts - desynthAttempt / progress) < 1e-10);
  assert.ok(Math.abs(result.reusedMaterials[0].quantity - reused) < 1e-10);
  assert.ok(Math.abs(result.materials.find((item) => item.name === "Lumber").quantity - (gross - reused)) < 1e-10);
  assert.equal(result.materials.find((item) => item.name === "Lightning Crystal").quantity, result.desynthAttempts);
});

test("missing HQ yields fall back to NQ and normalized returns match purchased ingredients", () => {
  const crafted = { ...simpleRecipe, ing: [{ n: "Piece of Walnut Lumber", q: 2 }] };
  const desynth = { ...simpleDesynth, res: { n: "walnut lumber", q: 1 }, hq: [] };
  const result = estimateCraftMaterials(crafted, 0, 1, 0, desynth);
  const explicitHq = estimateCraftMaterials(crafted, 0, 1, 0, {
    ...desynth, hq: [desynth.res, desynth.res, desynth.res],
  });
  assert.deepEqual(result, explicitHq);
  assert.equal(result.reusedMaterials[0].name, "Piece of Walnut Lumber");
  assert.ok(Math.abs(result.reusedMaterials[0].quantity - 0.36 * 0.4 * 0.7 / 0.6564) < 1e-10);

  const hqOnly = estimateCraftMaterials(crafted, 0, 1, 0, {
    ...desynth, res: { n: "Walnut Lumber +1", q: 1 },
  });
  assert.deepEqual(hqOnly.reusedMaterials, []);
});

test("surplus recovery cannot remove the first craft's ingredient set or produce negative purchases", () => {
  const result = estimateCraftMaterials(simpleRecipe, 0, 1, 0, {
    ...simpleDesynth, res: { n: "Lumber", q: 100 }, hq: [],
  });
  assert.equal(result.materials.find((item) => item.name === "Lumber").quantity, 2);
  assert.ok(result.materials.every((item) => item.quantity > 0));
  assert.ok(result.reusedMaterials[0].quantity > 0);
});

test("failed desynths, unrelated returns, and disabled loops give no recovery credit", () => {
  const cannotSucceed = estimateCraftMaterials(
    { ...simpleRecipe, lvl: 10 }, 0, 1, 0, { ...simpleDesynth, lvl: 10 },
  );
  assert.ok(cannotSucceed.desynthAttempts > 0);
  assert.deepEqual(cannotSucceed.reusedMaterials, []);
  const unrelated = estimateCraftMaterials(simpleRecipe, 0, 1, 0, {
    ...simpleDesynth, res: { n: "Unrelated Return", q: 100 }, hq: [],
  });
  assert.deepEqual(unrelated.reusedMaterials, []);
  assert.equal(unrelated.materials.some((item) => item.name === "Unrelated Return"), false);
  assert.deepEqual(estimateCraftMaterials(simpleRecipe, 0, 1).reusedMaterials, []);
  for (const target of [0, 20]) {
    const result = estimateCraftMaterials(simpleRecipe, 0, target, 0, simpleDesynth);
    assert.deepEqual(result.reusedMaterials, []);
    assert.deepEqual(result.materials, []);
  }
});

test("craft-desynth matching normalizes item spellings without merging HQ items or unrelated recipes", () => {
  const crafted = { ...simpleRecipe, res: { n: "Walnut Lumber", q: 1 } };
  const desynth = { ...simpleRecipe, id: 2, d: 1, ing: [{ n: "Piece of Walnut Lumber", q: 1 }] };
  assert.equal(isCraftDesynthPair(crafted, desynth), true);
  const pole = { ...simpleRecipe, res: { n: "Eight-Sided Pole", q: 1 } };
  for (const name of ["Eight-sided Pole", "eight sided pole", " EIGHT-SIDED POLE "]) {
    assert.equal(isCraftDesynthPair(pole, { ...desynth, ing: [{ n: name, q: 1 }] }), true);
  }
  for (const invalid of [
    { ...desynth, d: 0 },
    { ...desynth, craft: "Smithing" },
    { ...desynth, ing: [] },
    { ...desynth, ing: [{ n: "Other Item", q: 1 }] },
    { ...desynth, ing: [{ n: "Walnut Lumber +1", q: 1 }] },
  ]) {
    assert.equal(isCraftDesynthPair(crafted, invalid), false);
    assert.equal(estimateCraftMaterials(crafted, 0, 1, 0, invalid).reachable, false);
  }
});
