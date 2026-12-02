import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { PRINT_CRAFTS, printGil as gil, printUnits as units, printPct as pct, type PrintSettings, type PrintSettingsUpdate } from "./utils/printing";
import { printAttemptsForOutput, printAttemptsFromMaterials, printingQuantityPlan, printingQuantityBreakdown, printQuantityDurationSeconds, printQuantityFromStacks, printQuantityStacks, printQuantityStacksToBuy, PRINT_QUANTITY_SECONDS_PER_SYNTH, type PrintQuantityMaterial } from "./utils/printingQuantities";
import { createPrintingChain, type SourceChoice, type SourceChoices } from "./utils/printingChain";
import { PRINT_RECIPES, printItem, printItemKey } from "./utils/printingData";
import { normalizeItemName } from "./utils/itemLinks";
import { loadJson, saveJson } from "./utils/storage";
import { CraftingLevels, NumberField } from "./ProfitControls";

type State = {
  query: string;
  craft: string;
  selected: number | null;
  mode: "target" | "materials";
  desired: number;
  targetOutput: string;
  materials: Record<string, number>;
  wotg: boolean;
  keyItems: boolean;
  sources: SourceChoices;
  hqOnly: boolean;
};

const initial: State = { query: "", craft: "", selected: null, mode: "target", desired: 100, targetOutput: "", materials: {}, wotg: false, keyItems: false, sources: {}, hqOnly: false };

function formatDuration(seconds: number | null): string {
  if (seconds === null) return "Unavailable";
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainder = seconds % 60;
  return [hours ? `${hours}h` : "", hours || minutes ? `${minutes}m` : "", `${remainder}s`].filter(Boolean).join(" ");
}

function materialStacks(name: string, quantity: number | null): string {
  if (quantity === null) return "Unavailable";
  const stackSize = printItem(name)?.stack;
  const stacks = stackSize === undefined ? null : printQuantityStacksToBuy(quantity, stackSize);
  return stacks === null ? "Unknown stack size" : `${gil(stacks)} (${stackSize} each)`;
}

function QuantityMaterial({ material, chain, sources, onSource, branchColor }: {
  material: PrintQuantityMaterial;
  chain: ReturnType<typeof createPrintingChain>;
  sources: SourceChoices;
  onSource: (key: string, choice: SourceChoice) => void;
  branchColor: number;
}) {
  const { node, quantity, attempts, children } = material;
  const recipes = chain.options(node.name);
  const choice = sources[node.key] ?? "auto";
  const description = <><span className="print-tree-name"><strong>{node.name}</strong><span className="print-muted">{units(material.perAttempt)} expected / parent synth</span></span>
    <span className="print-tree-price">{quantity === null ? "Unavailable" : `${units(quantity)} items`}<small>Stacks to buy: {materialStacks(node.name, quantity)}</small></span></>;
  if (!recipes.length && !node.issue) return <div className={`print-ingredient print-ingredient-color-${branchColor}`} data-item={node.name}>
    <div className="print-quantity-leaf">{description}</div><small className="print-quantity-terminal">Obtain directly: no crafting recipe in the current filters.</small>
  </div>;
  return <details className={`print-ingredient print-ingredient-color-${branchColor}`} data-item={node.name}>
    <summary className="print-ingredient-summary">{description}</summary>
    <div className="print-ingredient-body">
      <label>Recipe / source for {node.name}<select aria-label={`Quantity source for ${node.name}`} value={choice} onChange={(event) => onSource(node.key, event.target.value === "auto" || event.target.value === "buy" ? event.target.value : Number(event.target.value))}>
        <option value="auto">Auto: craft from ingredients</option><option value="buy">Buy / gathered (stop breakdown)</option>
        {typeof choice === "number" && !recipes.some((recipe) => recipe.id === choice) && <option value={choice}>Saved recipe unavailable in current filters</option>}
        {recipes.map((recipe) => <option key={recipe.id} value={recipe.id}>{recipe.craft} {recipe.lvl} / {recipe.ing.map((item) => `${item.n} x${item.q}`).join(", ")}</option>)}
      </select></label>
      {node.issue && <p className="print-warning">{node.issue}</p>}
      {node.recipe && <p className="print-muted">{node.recipe.craft} {node.recipe.lvl}{node.recipe.subs?.map((sub) => ` / ${sub.c} ${sub.l}`).join("")}: {attempts === null ? "Unavailable" : gil(attempts)} synth attempts for {units(node.yield)} expected {node.name} per synth.</p>}
      {choice === "buy" && <p className="print-muted">Obtain this material directly; its ingredients are excluded below.</p>}
      {!!children.length && <div className="print-ingredient-children" role="group" aria-label={`Materials to make ${node.name}`}>
        {children.map((child, index) => <QuantityMaterial key={`${child.node.key}:${index}`} material={child} chain={chain} sources={sources} onSource={onSource} branchColor={branchColor} />)}
      </div>}
    </div>
  </details>;
}

export default function PrintQuantityView({ settings, onSettingsChange }: { settings: PrintSettings; onSettingsChange: (patch: PrintSettingsUpdate) => void }) {
  const [state, setState] = useState<State>(() => {
    const saved = loadJson<Partial<State>>("kupo.profits.quantities.v1", {});
    return { ...initial, ...saved, mode: saved.mode === "materials" ? "materials" : "target",
      desired: typeof saved.desired === "number" && Number.isFinite(saved.desired) ? Math.min(1_000_000_000, Math.max(0, Math.floor(saved.desired))) : 100,
      materials: saved.materials ?? {}, sources: saved.sources ?? {}, hqOnly: saved.hqOnly === true };
  });
  const [limit, setLimit] = useState(80);
  const query = normalizeItemName(useDeferredValue(state.query));
  useEffect(() => saveJson("kupo.profits.quantities.v1", state), [state]);
  const update = (patch: Partial<State>) => setState((previous) => ({ ...previous, ...patch }));
  const recipes = useMemo(() => PRINT_RECIPES.filter((recipe) =>
    (state.wotg || recipe.era !== "WotG") && (state.keyItems || !recipe.ki) &&
    (!state.craft || state.craft === recipe.craft) &&
    (!query || normalizeItemName([recipe.res.n, ...recipe.hq.map((item) => item.n), ...recipe.ing.map((item) => item.n)].join(" ")).includes(query))),
  [query, state.craft, state.wotg, state.keyItems]);
  const recipe = recipes.find((entry) => entry.id === state.selected) ?? recipes[0];
  const plan = useMemo(() => recipe ? printingQuantityPlan(recipe, settings, printItemKey, state.hqOnly) : null, [recipe, settings, state.hqOnly]);
  const target = plan?.outputs.find((output) => output.key === state.targetOutput) ??
    plan?.outputs.find((output) => output.key === printItemKey(recipe?.res.n ?? "")) ?? plan?.outputs[0];
  const targetStackSize = target ? printItem(target.name)?.stack : undefined;
  const desiredStacks = targetStackSize && targetStackSize > 1 ? printQuantityStacks(state.desired, targetStackSize) : null;
  const attempts = plan ? state.mode === "target"
    ? printAttemptsForOutput(state.desired, target?.perAttempt ?? 0)
    : printAttemptsFromMaterials(plan.inputs, state.materials) : null;
  const expectedOutputs = plan && attempts !== null
    ? plan.outputs.map((output) => ({ ...output, quantity: output.perAttempt * attempts }))
    : [];
  const desiredOutput = target && attempts !== null ? target.perAttempt * attempts : null;
  const estimatedSeconds = printQuantityDurationSeconds(attempts);
  const availableSkill = !!plan?.eligible && plan.success > 0;
  const chain = useMemo(() => createPrintingChain(
    PRINT_RECIPES.filter((entry) => (state.wotg || entry.era !== "WotG") && (state.keyItems || !entry.ki)),
    settings, () => null, () => 0, printItemKey, state.sources,
  ), [settings, state.wotg, state.keyItems, state.sources]);
  const sources = useMemo(() => {
    if (!recipe || !plan) return [];
    const ancestors = [recipe.res, ...recipe.hq].map((output) => printItemKey(output.n));
    return plan.inputs.map((input) => ({ node: chain.resolve(input.name, ancestors), quantity: input.perAttempt }));
  }, [chain, recipe, plan]);
  const breakdown = useMemo(() => printingQuantityBreakdown(sources, attempts), [sources, attempts]);
  const sourceChange = (key: string, choice: SourceChoice) => setState((previous) => ({ ...previous, sources: { ...previous.sources, [key]: choice } }));

  return <div className="print-calculator print-quantities">
    <div className="print-filters print-quantity-filters">
      <label><span><Search size={15} /> Search recipes</span><input type="search" placeholder="Output or ingredient" value={state.query} onChange={(event) => { update({ query: event.target.value, selected: null }); setLimit(80); }} /></label>
      <label>Craft<select value={state.craft} onChange={(event) => { update({ craft: event.target.value, selected: null }); setLimit(80); }}><option value="">All crafts</option>{PRINT_CRAFTS.map((craft) => <option key={craft}>{craft}</option>)}</select></label>
    </div>
    <div className="print-checks">
      <label><input type="checkbox" checked={state.wotg} onChange={(event) => update({ wotg: event.target.checked, selected: null })} /> Include WotG recipes</label>
      <label><input type="checkbox" checked={state.keyItems} onChange={(event) => update({ keyItems: event.target.checked, selected: null })} /> Include key-item recipes</label>
    </div>
    <div className="print-workspace">
      <aside className="print-browser" aria-label="Quantity recipes">
        <div className="print-list-title">{recipes.length} recipes</div>
        <div className="print-recipe-list">{recipes.slice(0, limit).map((entry) => <button type="button" key={entry.id} aria-pressed={entry.id === recipe?.id} onClick={() => update({ selected: entry.id })}>
          <strong>{entry.res.n}</strong><span className="print-muted">{entry.craft} {entry.lvl}{entry.subs?.map((sub) => ` / ${sub.c} ${sub.l}`).join("")}</span><span className="print-muted">NQ: {entry.res.q} x {entry.res.n}</span>
        </button>)}</div>
        {recipes.length > limit && <button className="print-command" onClick={() => setLimit((previous) => previous + 80)}>Show more recipes</button>}
        {!recipes.length && <p className="print-muted">No recipes match these filters.</p>}
      </aside>
      {recipe && plan ? <article className="print-detail">
        <header className="print-detail-title"><div><span className="print-eyebrow">Quantity planner</span><h2>{recipe.res.n}</h2><span className="print-muted">{recipe.craft} {recipe.lvl}{recipe.subs?.map((sub) => ` / ${sub.c} ${sub.l}`).join("")}</span></div></header>
        <div className="print-checks print-quantity-modes" role="group" aria-label="Quantity calculation mode">
          <label><input type="radio" name="print-quantity-mode" checked={state.mode === "target"} onChange={() => update({ mode: "target" })} /> Desired output</label>
          <label><input type="radio" name="print-quantity-mode" checked={state.mode === "materials"} onChange={() => update({ mode: "materials" })} /> Materials available</label>
        </div>
        <div className="print-checks"><label><input type="checkbox" checked={state.hqOnly} onChange={(event) => update({ hqOnly: event.target.checked, targetOutput: "" })} /> HQ output only</label></div>
        {state.hqOnly && <p className="print-muted">Count only items produced by successful HQ synths of the selected recipe, excluding NQ results even when the item name is the same. Attempts use the selected output's HQ chance and yield; they are not a guarantee. Ingredient stages still use all usable outputs.</p>}
        {state.mode === "target" ? <div className="print-options">
          {plan.outputs.length > 1 && <label>Output item<select aria-label="Quantity target output" value={target?.key ?? ""} onChange={(event) => update({ targetOutput: event.target.value })}>{plan.outputs.map((output) => <option key={output.key} value={output.key}>{output.name}{output.perAttempt <= 0 ? " (unavailable at current HQ chance)" : ""}</option>)}</select></label>}
          <NumberField label={`Desired ${state.hqOnly ? "HQ " : ""}${target?.name ?? recipe.res.n} items`} value={state.desired} max={1_000_000_000} onChange={(desired) => update({ desired: Math.floor(desired) })} />
          {targetStackSize && targetStackSize > 1 && desiredStacks !== null && <NumberField label={`Desired stacks (${targetStackSize} each)`} value={desiredStacks} max={1_000_000_000 / targetStackSize} step={1 / targetStackSize} onChange={(stacks) => update({ desired: printQuantityFromStacks(stacks, targetStackSize) })} />}
        </div> : <div className="print-skills print-quantity-materials">{plan.inputs.map((input) => <NumberField key={input.key} label={`${input.name} available`} value={state.materials[input.key] ?? 0} max={1_000_000_000} onChange={(quantity) => update({ materials: { ...state.materials, [input.key]: Math.floor(quantity) } })} />)}</div>}
        {!availableSkill && <p className="print-warning">Current skills cannot synthesize this recipe reliably. Quantity results are theoretical.</p>}
        {state.hqOnly && target?.perAttempt === 0 && <p className="print-warning">The selected HQ output cannot be produced at the current skills and HQ chance. Change the output or crafting assumptions to calculate a target.</p>}
        <p className="print-muted">{settings.skillMode === "at-cap" ? "Using hypothetical HQ planning." : "Using your actual skill levels."} Values use expected success, HQ results, and material loss. Estimated time assumes {PRINT_QUANTITY_SECONDS_PER_SYNTH} seconds per synth; actual outcomes vary.</p>
        <div className="print-quantity-summary">
          <div><span>{state.mode === "target" ? "Synth attempts needed" : "Synth attempts from materials"}</span><strong>{attempts === null ? "Unavailable" : gil(attempts)}</strong></div>
          <div><span>Estimated time ({PRINT_QUANTITY_SECONDS_PER_SYNTH}s per synth)</span><strong>{formatDuration(estimatedSeconds)}</strong></div>
          {state.mode === "target"
            ? <div><span>Expected {state.hqOnly ? "HQ " : ""}{target?.name ?? recipe.res.n} output</span><strong>{desiredOutput === null ? "Unavailable" : units(desiredOutput)}</strong></div>
            : expectedOutputs.map((output) => <div key={output.key}><span>Expected {state.hqOnly ? "HQ " : ""}{output.name}</span><strong>{units(output.quantity)}</strong></div>)}
          <div><span>Success per attempt</span><strong>{pct(plan.success)}</strong></div>
        </div>
        {state.mode === "target" && <section className="print-section">
          <h3>Expected materials needed</h3>
          <p className="print-muted">For {attempts === null ? "unavailable" : gil(attempts)} final synths. Expand materials to craft from scratch or choose another recipe. Each stage includes expected HQ yields and break losses, with synth attempts rounded up. Collapsing a stage does not remove its ingredients.</p>
          <div className="print-production" key={recipe.id}>{breakdown.materials.map((material, index) => <QuantityMaterial key={material.node.key} material={material} chain={chain} sources={state.sources} onSource={sourceChange} branchColor={(index % 9) + 1} />)}</div>
          <details className="print-section">
            <summary>Combined base materials / stopped branches</summary>
            <p className="print-muted">Includes all expanded and collapsed stages. Shared materials and crystals are combined; buy selections and circular branches stop at that item. Stage batches are rounded separately, without reusing surplus between branches. These are estimates, not guaranteed supplies. The time above covers final synths only.</p>
            {sources.some((source) => source.node.issue) && <p className="print-warning">Some ingredient stages are unavailable or incomplete. Check the warnings in the breakdown before gathering.</p>}
            <div className="print-table-wrap"><table><thead><tr><th>Material</th><th>Expected quantity</th><th>Whole items to obtain</th><th>Stacks to buy</th></tr></thead><tbody>{breakdown.baseMaterials.map((material) =>
              <tr key={material.key}><td>{material.name}</td><td>{material.quantity === null ? "Unavailable" : units(material.quantity)}</td><td>{material.quantity === null ? "Unavailable" : gil(Math.ceil(material.quantity))}</td><td>{materialStacks(material.name, material.quantity)}</td></tr>
            )}</tbody></table></div>
          </details>
        </section>}
        {state.mode === "materials" && <section className="print-section">
          <h3>Expected {state.hqOnly ? "HQ " : ""}output</h3>
          <div className="print-table-wrap"><table><thead><tr><th>Output</th><th>Expected quantity / synth</th><th>From {attempts === null ? "—" : gil(attempts)} synths</th></tr></thead><tbody>{expectedOutputs.map((output) => <tr key={output.key}><td>{output.name}</td><td>{units(output.perAttempt)}</td><td>{units(output.quantity)}</td></tr>)}</tbody></table></div>
        </section>}
      </article> : <div className="print-empty"><p>Search for and select a recipe to plan its quantities.</p></div>}
    </div>
    <CraftingLevels settings={settings} onChange={onSettingsChange} />
  </div>;
}
