import { useEffect, useMemo, useState } from "react";
import {
  furnitureQuantityOptionsMaximum,
  ELEMENTS,
  furnishingCatalog,
  MAX_FURNITURE_STORAGE,
  MOGHANCEMENTS,
  type Furniture,
  type PlannedFurniture,
} from "./utils/moghancements";
import { loadJson, saveJson } from "./utils/storage";
import { MIN_BASE_STORAGE, resolveFurnitureEffect } from "./utils/furnitureCombinations";
import { FurnitureMatches } from "./FurnitureMatches";
import "./MoghancementTab.css";

const ELEMENT_FILTER_ALL = "all";
const MOGHANCEMENT_UI_KEY = "kupo.moghancement.ui.v1";

type MoghancementUiState = {
  effectId: number;
  storageTarget: number;
  includeWotg: boolean;
  baseId: number;
  fillerId: number;
  furnitureSearch: string;
  furnitureElementFilter: string;
  craftableOnly: boolean;
  customPieces: PlannedFurniture[] | null;
  gardenEnabled: boolean;
  gardenPotId: number;
  gardenPotQuantity: number;
  gardenTableId: number;
};

const DEFAULT_UI_STATE: MoghancementUiState = {
  effectId: 512,
  storageTarget: MAX_FURNITURE_STORAGE,
  includeWotg: false,
  baseId: 0,
  fillerId: 0,
  furnitureSearch: "",
  furnitureElementFilter: ELEMENT_FILTER_ALL,
  craftableOnly: false,
  customPieces: null,
  gardenEnabled: false,
  gardenPotId: 218,
  gardenPotQuantity: 10,
  gardenTableId: 23,
};

function restoreUiState(raw: unknown): MoghancementUiState {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return DEFAULT_UI_STATE;
  const saved = raw as Record<string, unknown>;
  const includeWotg = saved.includeWotg === true;
  const catalog = furnishingCatalog(includeWotg);
  const furnitureById = new Map(furnishingCatalog(true).furniture.map(item => [item.id, item]));
  const purposeLabels: PlannedFurniture["purpose"][] = ["Moghancement source", "Guild signboard", "Guild stall", "Aura support", "Storage support", "Garden pot", "Garden table"];
  const customPieces = saved.customPieces === null
    ? null
    : Array.isArray(saved.customPieces)
    ? (() => {
      const pieces = new Map<number, PlannedFurniture>();
      for (const rawPiece of saved.customPieces as unknown[]) {
        if (!rawPiece || typeof rawPiece !== "object") continue;
        const piece = rawPiece as Record<string, unknown>;
        const furnitureId = piece.furnitureId;
        const furniture = typeof furnitureId === "number" ? furnitureById.get(furnitureId) : undefined;
        const quantity = piece.quantity;
        if (!furniture || !Number.isInteger(quantity) || (quantity as number) < 1) continue;
        const existing = pieces.get(furniture.id);
        const purpose = purposeLabels.find(label => label === piece.purpose);
        pieces.set(furniture.id, {
          furniture,
          quantity: furniture.rare ? 1 : (existing?.quantity ?? 0) + (quantity as number),
          ...(existing?.purpose || !purpose ? {} : { purpose }),
        });
      }
      return [...pieces.values()];
    })()
    : DEFAULT_UI_STATE.customPieces;
  const filter = saved.furnitureElementFilter;
  const validFilter = filter === ELEMENT_FILTER_ALL
    || (typeof filter === "string" && ELEMENTS.some(item => String(item.id) === filter));
  const fullCatalog = furnishingCatalog(true).furniture;

  return {
    includeWotg,
    effectId: catalog.effects.find(item => item.id === saved.effectId)?.id ?? DEFAULT_UI_STATE.effectId,
    baseId: catalog.furniture.find(item => item.id === saved.baseId && item.storage >= MIN_BASE_STORAGE)?.id ?? 0,
    fillerId: catalog.furniture.find(item => item.id === saved.fillerId && item.moghancementId === saved.effectId)?.id ?? 0,
    storageTarget: typeof saved.storageTarget === "number" && Number.isFinite(saved.storageTarget)
    ? Math.max(1, Math.min(MAX_FURNITURE_STORAGE, Math.trunc(saved.storageTarget)))
    : DEFAULT_UI_STATE.storageTarget,
    furnitureSearch: typeof saved.furnitureSearch === "string" ? saved.furnitureSearch : DEFAULT_UI_STATE.furnitureSearch,
    furnitureElementFilter: validFilter ? filter as string : DEFAULT_UI_STATE.furnitureElementFilter,
    craftableOnly: typeof saved.craftableOnly === "boolean" ? saved.craftableOnly : DEFAULT_UI_STATE.craftableOnly,
    customPieces,
    gardenEnabled: typeof saved.gardenEnabled === "boolean" ? saved.gardenEnabled : DEFAULT_UI_STATE.gardenEnabled,
    gardenPotId: fullCatalog.some(item => item.id === saved.gardenPotId && /flowerpot/i.test(item.name))
      ? saved.gardenPotId as number : DEFAULT_UI_STATE.gardenPotId,
    gardenPotQuantity: typeof saved.gardenPotQuantity === "number" && Number.isFinite(saved.gardenPotQuantity)
      ? Math.max(0, Math.min(10, Math.trunc(saved.gardenPotQuantity))) : DEFAULT_UI_STATE.gardenPotQuantity,
    gardenTableId: saved.gardenTableId === 0 || fullCatalog.some(item => item.id === saved.gardenTableId && /table/i.test(item.name))
      ? saved.gardenTableId as number : DEFAULT_UI_STATE.gardenTableId,
  };
}

function recipeSummary(furniture: Furniture): string {
  if (furniture.recipes.length === 0) return "No recipe in the reference list";
  return furniture.recipes
    .slice(0, 2)
    .map(recipe => `${recipe.craft} ${recipe.level} (${recipe.quality})`)
    .join(" · ");
}

function recipeIngredients(furniture: Furniture): string {
  const recipe = furniture.recipes[0];
  if (!recipe) return "";
  return recipe.ingredients.map(item => `${item.name} ×${item.quantity}`).join(", ");
}

export default function MoghancementTab() {
  const [ui, setUi] = useState(() => restoreUiState(loadJson<unknown>(MOGHANCEMENT_UI_KEY, null)));
  const { effectId, storageTarget, furnitureSearch, furnitureElementFilter, craftableOnly, customPieces } = ui;
  const updateUi = <K extends keyof MoghancementUiState>(key: K, value: MoghancementUiState[K]) => {
    setUi(current => ({ ...current, [key]: value }));
  };

  useEffect(() => {
    saveJson(MOGHANCEMENT_UI_KEY, {
      ...ui,
      customPieces: ui.customPieces?.map(({ furniture, quantity, purpose }) => ({
        furnitureId: furniture.id,
        quantity,
        purpose,
      })) ?? null,
    });
  }, [ui]);

  const catalog = furnishingCatalog(ui.includeWotg);
  const effect = catalog.effects.find(item => item.id === effectId);
  const potOptions = catalog.furniture.filter(item => /flowerpot/i.test(item.name));
  const tableOptions = catalog.furniture.filter(item => /table/i.test(item.name));
  const gardenPot = potOptions.find(item => item.id === ui.gardenPotId);
  const gardenTable = tableOptions.find(item => item.id === ui.gardenTableId);
  const gardenPieces: PlannedFurniture[] = ui.gardenEnabled ? [
    ...(gardenPot && ui.gardenPotQuantity > 0
      ? [{ furniture: gardenPot, quantity: ui.gardenPotQuantity, purpose: "Garden pot" as const }]
      : []),
    ...(gardenTable ? [{ furniture: gardenTable, quantity: 1, purpose: "Garden table" as const }] : []),
  ] : [];
  const selectedPieces = (customPieces ?? []).filter(piece => catalog.ids.has(piece.furniture.id));
  const piecesById = new Map<number, PlannedFurniture>();
  for (const piece of [...gardenPieces, ...selectedPieces]) {
    const existing = piecesById.get(piece.furniture.id);
    piecesById.set(piece.furniture.id, {
      furniture: piece.furniture,
      quantity: (existing?.quantity ?? 0) + piece.quantity,
      ...(existing?.purpose || !piece.purpose ? {} : { purpose: piece.purpose }),
    });
  }
  const pieces = [...piecesById.values()];
  const result = resolveFurnitureEffect(pieces);
  const storage = pieces.reduce((n, p) => n + p.quantity * p.furniture.storage, 0);
  const quantities = new Map(pieces.map(piece => [piece.furniture.id, piece.quantity]));
  const setQuantity = (furniture: Furniture, quantity: number) => {
    const gardenQuantity = gardenPieces.find(piece => piece.furniture.id === furniture.id)?.quantity ?? 0;
    const customQuantity = Math.max(0, quantity - gardenQuantity);
    setUi(current => {
      const pieces = current.customPieces ?? [];
      if (customQuantity === 0) {
        return { ...current, customPieces: pieces.filter(piece => piece.furniture.id !== furniture.id) };
      }
      if (pieces.some(piece => piece.furniture.id === furniture.id)) {
        return { ...current, customPieces: pieces.map(piece => piece.furniture.id === furniture.id ? { ...piece, quantity: customQuantity } : piece) };
      }
      return { ...current, customPieces: [...pieces, { furniture, quantity: customQuantity }] };
    });
  };

  const furnitureRows = useMemo(() => {
    const query = furnitureSearch.trim().toLowerCase();
    const targetEffectIds = effect?.pairedBaseId !== undefined
      ? [effect.pairedBaseId, effect.pairedMegaId]
      : [effect?.id];
    return catalog.furniture
      .filter(item => furnitureElementFilter === ELEMENT_FILTER_ALL
        || item.elementId === Number(furnitureElementFilter))
      .filter(item => !craftableOnly || item.recipes.length > 0)
      .filter(item => !query || [
        item.name,
        item.element,
        item.effectLabel,
        ...item.recipes.flatMap(recipe => [recipe.craft, ...recipe.ingredients.map(ingredient => ingredient.name)]),
      ].some(value => value.toLowerCase().includes(query)))
      .sort((a, b) => {
        const aTarget = targetEffectIds.includes(a.moghancementId) ? 1 : 0;
        const bTarget = targetEffectIds.includes(b.moghancementId) ? 1 : 0;
        return bTarget - aTarget || b.aura - a.aura || b.storage - a.storage || a.name.localeCompare(b.name);
      });
  }, [catalog, craftableOnly, effect, furnitureElementFilter, furnitureSearch]);

  if (!effect) return <div className="mogha-card">No furnishing effects are available in the current reference data.</div>;

  return (
    <div className="mogha-tab">
      <div className="mogha-card">
        <div className="mogha-heading">
          <div>
            <h1 className="mogha-title">Moghancement &amp; Furniture</h1>
            <p className="mogha-intro">
              Choose your final Moghancement and storage target, then pick the furnishings to use.
            </p>
          </div>
        </div>

        <div className="mogha-controls">
          <label className="mogha-field">
            <span>Moghancement</span>
            <select value={effectId} onChange={event => {
              const next = Number(event.target.value);
              setUi(current => ({ ...current, effectId: next, fillerId: 0 }));
            }}>
              {catalog.effects.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
          </label>
          <label className="mogha-field mogha-count-field">
            <span>Storage target (max 80)</span>
            <input
              type="number"
              min={1}
              max={MAX_FURNITURE_STORAGE}
              value={storageTarget}
              onChange={event => updateUi("storageTarget", Math.max(1, Math.min(MAX_FURNITURE_STORAGE, Math.trunc(Number(event.target.value)) || 1)))}
            />
          </label>
        </div>

        <label className="mogha-check">
          <input type="checkbox" checked={ui.includeWotg} onChange={event => {
            const includeWotg = event.target.checked;
            const next = furnishingCatalog(includeWotg);
            setUi(current => ({ ...current, includeWotg,
              effectId: next.effects.some(item => item.id === current.effectId) ? current.effectId : DEFAULT_UI_STATE.effectId,
              baseId: next.ids.has(current.baseId) ? current.baseId : 0,
              fillerId: next.ids.has(current.fillerId) ? current.fillerId : 0,
              gardenPotId: next.furniture.some(item => item.id === current.gardenPotId && /flowerpot/i.test(item.name))
                ? current.gardenPotId : DEFAULT_UI_STATE.gardenPotId,
              gardenTableId: next.furniture.some(item => item.id === current.gardenTableId && /table/i.test(item.name))
                ? current.gardenTableId : DEFAULT_UI_STATE.gardenTableId,
            }));
          }} /> Include Wings of the Goddess furnishings
        </label>
        <section className="mogha-garden">
          <label className="mogha-check">
            <input type="checkbox" checked={ui.gardenEnabled} onChange={event => updateUi("gardenEnabled", event.target.checked)} />
            I have a garden
          </label>
          <div className="mogha-controls">
            <label className="mogha-field">
              <span>Garden pot</span>
              <select value={gardenPot?.id ?? 0} disabled={!ui.gardenEnabled} onChange={event => updateUi("gardenPotId", Number(event.target.value))}>
                {potOptions.map(option => <option key={option.id} value={option.id}>{option.name} · {option.storage} storage · {option.aura} {option.element}</option>)}
              </select>
            </label>
            <label className="mogha-field mogha-count-field">
              <span>Pot quantity (max 10)</span>
              <input type="number" min={0} max={10} value={ui.gardenPotQuantity} disabled={!ui.gardenEnabled}
                onChange={event => updateUi("gardenPotQuantity", Math.max(0, Math.min(10, Math.trunc(Number(event.target.value)) || 0)))} />
            </label>
            <label className="mogha-field">
              <span>Support table (optional)</span>
              <select value={gardenTable?.id ?? 0} disabled={!ui.gardenEnabled} onChange={event => updateUi("gardenTableId", Number(event.target.value))}>
                <option value={0}>No table</option>
                {tableOptions.map(option => <option key={option.id} value={option.id}>{option.name} · {option.storage} storage · {option.aura} {option.element}</option>)}
              </select>
            </label>
          </div>
          <p>Garden pots and the selected table count toward storage and aura totals.</p>
        </section>
        <div className="mogha-effect-description">
          <strong>{effect.label}</strong>
          {effect.description && <span>{effect.description}</span>}
          {effect.pairedBaseId !== undefined && (
            <span>No furnishing directly grants this key item in the listed data. A signboard and stall are not counted as a match for a different key item.</span>
          )}
        </div>
      </div>

      <FurnitureMatches furniture={catalog.furniture} effectId={effectId} target={storageTarget} baseId={ui.baseId} fillerId={ui.fillerId} fixedPieces={gardenPieces}
        onBase={id => updateUi("baseId", id)} onFiller={id => updateUi("fillerId", id)} onUse={selection => updateUi("customPieces",
          selection.map(({ furniture, quantity }) => ({
            furniture,
            quantity: quantity - (gardenPieces.find(piece => piece.furniture.id === furniture.id)?.quantity ?? 0),
          })).filter(piece => piece.quantity > 0))} />

      <section className="mogha-card">
        <div className="mogha-section-heading">
          <div>
            <h2>Your setup</h2>
            {customPieces && pieces.length < customPieces.length && <p>Wings of the Goddess furnishings in your saved setup are hidden and do not count toward totals.</p>}
            <p>Use a matching combination or choose quantities from the catalog. Garden furnishings are managed above.</p>
            <div className="mogha-setup-actions">
              <button type="button" onClick={() => setUi(current => ({ ...current, customPieces: [], gardenEnabled: false }))}>Clear setup</button>
            </div>
          </div>
          <div className="mogha-summary">
            <span><strong>{Math.min(MAX_FURNITURE_STORAGE, storage)}</strong> effective storage · {storage} raw</span>
            <span>{result.ranked.map(([id, aura]) => `${ELEMENTS.find(e => e.id === id)?.name} ${aura}`).join(" · ")}</span>
          </div>
        </div>
        {pieces.length > 0 ? <>
          <div role="status" className={`mogha-status ${result.effectId === effectId && storage >= storageTarget ? "mogha-status-good" : "mogha-status-warn"}`}>
            Result: {MOGHANCEMENTS.find(e => e.id === result.effectId)?.label ?? "No Moghancement"}.
            {" "}{result.effectId === effectId ? "Selected effect reached." : "Selected effect not reached."}
            {" "}{storage >= storageTarget ? "Storage target reached." : `${storageTarget - storage} more storage needed.`}
          </div>
          <FurnitureTable rows={pieces.map(piece => piece.furniture)} quantities={quantities} onQuantityChange={setQuantity} showTotals />
        </> : (
          <div className="mogha-empty">No furniture selected.</div>
        )}
      </section>

      <section className="mogha-card">
        <div className="mogha-section-heading">
          <div>
            <h2>Furniture catalog</h2>
            <p>{furnitureRows.length} of {catalog.furniture.length} furnishings · filter by aura element, effect, recipe, or ingredient.</p>
          </div>
          <div className="mogha-catalog-controls">
            <label className="mogha-field">
              <span>Element</span>
              <select value={furnitureElementFilter} onChange={event => updateUi("furnitureElementFilter", event.target.value)}>
                <option value={ELEMENT_FILTER_ALL}>All elements</option>
                {ELEMENTS.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
            <label className="mogha-field mogha-search-field">
              <span>Search</span>
              <input value={furnitureSearch} onChange={event => updateUi("furnitureSearch", event.target.value)} placeholder="Furniture, craft, ingredient..." />
            </label>
            <label className="mogha-check">
              <input type="checkbox" checked={craftableOnly} onChange={event => updateUi("craftableOnly", event.target.checked)} />
              Listed recipe only
            </label>
          </div>
        </div>
        <FurnitureTable rows={furnitureRows} quantities={quantities} onQuantityChange={setQuantity} />
      </section>

      <p className="mogha-footnote">
        Only installed first-floor furniture counts. The highest total aura wins; tied elements give no effect.
        Within the winning element, the strongest individual furnishing sets the effect (ties favor the higher effect ID).
        Rare items count once, and storage caps at 80. The planner checks aura and storage, not room layout.
      </p>
    </div>
  );
}

function FurnitureTable({ rows, purposes, quantities, onQuantityChange, showTotals = false }: {
  rows: Furniture[];
  purposes?: (string | undefined)[];
  quantities: Map<number, number>;
  onQuantityChange: (furniture: Furniture, quantity: number) => void;
  showTotals?: boolean;
}) {
  if (rows.length === 0) return <div className="mogha-empty">No matching furniture in the reference catalog.</div>;

  return (
    <div className="mogha-table-wrap">
      <table className="mogha-table">
        <thead>
          <tr>
            <th>Furniture</th>
            <th>Quantity</th>
            <th>Element / aura {showTotals ? "total" : "each"}</th>
            <th>Moghancement</th>
            <th>Storage {showTotals ? "total" : "each"}</th>
            <th>Listed recipe</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((item, index) => (
            <tr key={`${item.id}-${index}`}>
              <td>
                <strong>{item.name}</strong>
                {item.rare && <span className="mogha-purpose">Rare: max 1</span>}
                {purposes?.[index] && <span className="mogha-purpose">{purposes[index]}</span>}
                {item.recipes[0] && <span className="mogha-ingredients">{recipeIngredients(item)}</span>}
              </td>
              <td>
                <label className="mogha-field mogha-quantity-field">
                  <select aria-label={`Quantity of ${item.name}`} value={quantities.get(item.id) ?? 0} onChange={event => onQuantityChange(item, Number(event.target.value))}>
                    {Array.from({ length: furnitureQuantityOptionsMaximum(item, quantities.get(item.id) ?? 0) + 1 }, (_, quantity) => <option key={quantity} value={quantity}>{quantity}</option>)}
                  </select>
                </label>
              </td>
              <td>{item.element} +{item.aura * (showTotals ? quantities.get(item.id) ?? 0 : 1)}
                {showTotals && <span className="mogha-purpose">+{item.aura} each</span>}
              </td>
              <td>{item.effectLabel}</td>
              <td>+{item.storage * (showTotals ? quantities.get(item.id) ?? 0 : 1)}
                {showTotals && <span className="mogha-purpose">+{item.storage} each</span>}
              </td>
              <td>{recipeSummary(item)}{item.recipes.length > 2 ? ` · +${item.recipes.length - 2} more` : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
