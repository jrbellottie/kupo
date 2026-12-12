import type { Furniture } from "./moghancements";

export type SearchFurniture = Pick<Furniture, "id" | "storage" | "elementId" | "aura" | "rare" | "moghancementId">;
export type FurnitureChoice = { id: number; quantity: number };
export type FurnitureMatch = { choices: FurnitureChoice[]; storage: number; aura: number; elementId: number };

export function resolveFurnitureEffect(pieces: { furniture: SearchFurniture; quantity: number }[]) {
  const totals = new Map<number, number>();
  const strongest = new Map<number, SearchFurniture>();
  for (const { furniture, quantity } of pieces) {
    const element = furniture.elementId;
    totals.set(element, (totals.get(element) ?? 0) + furniture.aura * quantity);
    const best = strongest.get(element);
    if (!best || furniture.aura > best.aura ||
      (furniture.aura === best.aura && furniture.moghancementId > best.moghancementId)) strongest.set(element, furniture);
  }
  const ranked = [...totals].sort((a, b) => b[1] - a[1]);
  const winner = ranked.length && ranked[0][1] > (ranked[1]?.[1] ?? 0) ? ranked[0] : null;
  return { ranked, elementId: winner?.[0], aura: winner?.[1] ?? 0, effectId: winner ? strongest.get(winner[0])?.moghancementId : undefined };
}

export function* furnitureCombinations(
  catalog: SearchFurniture[],
  effectId: number,
  target: number,
  requiredIds: number[] = [],
  fixedPieces: { furniture: SearchFurniture; quantity: number }[] = [],
): Generator<FurnitureMatch> {
  if (!Number.isInteger(target) || target < 1 || target > 80) throw new RangeError("Storage target must be an integer from 1 to 80.");
  if (catalog.some(item => !Number.isInteger(item.storage) || item.storage < 1)) throw new Error("Furniture must have positive storage.");
  const fixedStorage = fixedPieces.reduce((total, piece) => total + piece.furniture.storage * piece.quantity, 0);
  const fixedHasEffect = resolveFurnitureEffect(fixedPieces).effectId === effectId;
  // Every valid setup contains a source. Put sources first so each multiset has
  // exactly one enumeration order and source-free subtrees are never searched.
  const items = [...catalog].sort((a, b) => Number(b.moghancementId === effectId) - Number(a.moghancementId === effectId)
    || b.storage - a.storage || a.id - b.id);
  if (!fixedHasEffect && items[0]?.moghancementId !== effectId) return;
  const maxStorage = Math.max(...items.map(item => item.storage));
  const remainingTarget = Math.max(1, target - fixedStorage);
  const requiredStorage = [...new Set(requiredIds)].reduce((total, id) => {
    const item = items.find(candidate => candidate.id === id);
    return total + (item?.storage ?? 0);
  }, 0);
  const firstTotal = Math.max(remainingTarget, requiredStorage);
  const lastTotal = firstTotal + 80 + maxStorage - 1;
  // Skip impossible remainders without enumerating their partitions.
  const limit = lastTotal;
  const reachable: Uint8Array[] = Array.from({ length: items.length + 1 }, () => new Uint8Array(limit + 1));
  reachable[items.length][0] = 1;
  for (let i = items.length - 1; i >= 0; i--) {
    const { storage, rare } = items[i];
    reachable[i].set(reachable[i + 1]);
    for (let n = storage; n <= limit; n++) reachable[i][n] |= reachable[rare ? i + 1 : i][n - storage];
  }
  const cheapest = items.map(item => item.storage).sort((a, b) => a - b);
  const pieces: { furniture: SearchFurniture; quantity: number }[] = [];

  function* visit(start: number, types: number, remaining: number, total: number): Generator<FurnitureMatch> {
    if (!reachable[start][remaining]) return;
    for (let i = start; i <= items.length - types; i++) {
      const furniture = items[i];
      if (!fixedHasEffect && !pieces.length && furniture.moghancementId !== effectId) break;
      const max = Math.min(furniture.rare ? 1 : Infinity, Math.floor((remaining - types + 1) / furniture.storage));
      const min = types === 1 ? Math.ceil(remaining / furniture.storage) : 1;
      for (let quantity = min; quantity <= max; quantity++) {
        const rest = remaining - quantity * furniture.storage;
        pieces.push({ furniture, quantity });
        if (types > 1) {
          yield* visit(i + 1, types - 1, rest, total);
        } else if (requiredIds.every(id => pieces.some(p => p.furniture.id === id))) {
          const result = resolveFurnitureEffect([...fixedPieces, ...pieces]);
          if (result.effectId === effectId && result.elementId !== undefined) {
            yield { choices: pieces.map(p => ({ id: p.furniture.id, quantity: p.quantity })), storage: fixedStorage + total, aura: result.aura, elementId: result.elementId };
          }

        }
        pieces.pop();
      }
    }
  }

  for (let total = firstTotal; total <= lastTotal; total++) {
    let found = false;
    let cheapestSum = 0;
    for (let types = 1; types <= items.length; types++) {
      cheapestSum += cheapest[types - 1];
      if (cheapestSum > total) break;
      for (const match of visit(0, types, total, total)) {
        found = true;
        yield match;
      }
    }
    if (found) return; // All matches at the smallest attainable raw storage total.
  }
}

export const MIN_BASE_STORAGE = 10;

export function furniturePairMatches(
  base: SearchFurniture,
  filler: SearchFurniture,
  effectId: number,
  target: number,
  fixedPieces: { furniture: SearchFurniture; quantity: number }[] = [],
) {
  if (base.storage < MIN_BASE_STORAGE) throw new RangeError("Base furniture must provide at least 10 storage.");
  if (filler.moghancementId !== effectId) throw new Error("Filler must grant the selected effect.");
  const items = base.id === filler.id ? [base] : [base, filler];
  const rows = [...furnitureCombinations(items, effectId, target, items.map(item => item.id), fixedPieces)];
  const count = (row: FurnitureMatch, id: number) => row.choices.find(choice => choice.id === id)!.quantity;
  return rows.sort((a, b) => count(a, filler.id) - count(b, filler.id) || count(b, base.id) - count(a, base.id));
}
