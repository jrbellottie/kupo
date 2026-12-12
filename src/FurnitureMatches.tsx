import { ELEMENTS, type Furniture, type PlannedFurniture } from "./utils/moghancements";
import { furniturePairMatches, MIN_BASE_STORAGE } from "./utils/furnitureCombinations";

function option(item: Furniture) {
  return <option key={item.id} value={item.id}>{item.name} · {item.storage} storage · {item.aura} {item.element}{item.rare ? " · Rare" : ""}</option>;
}

export function FurnitureMatches({ furniture, effectId, target, baseId, fillerId, fixedPieces = [], onBase, onFiller, onUse }: {
  furniture: Furniture[];
  effectId: number; target: number; baseId: number; fillerId: number;
  fixedPieces?: PlannedFurniture[];
  onBase: (id: number) => void; onFiller: (id: number) => void; onUse: (pieces: PlannedFurniture[]) => void;
}) {
  const bases = furniture.filter(item => item.storage >= MIN_BASE_STORAGE)
    .sort((a, b) => b.storage - a.storage || a.name.localeCompare(b.name));
  const fillers = furniture.filter(item => item.moghancementId === effectId).sort((a, b) => a.name.localeCompare(b.name));
  const base = bases.find(item => item.id === baseId);
  const filler = fillers.find(item => item.id === fillerId);
  const rows = base && filler ? furniturePairMatches(base, filler, effectId, target, fixedPieces) : [];
  return <section className="mogha-card">
    <div className="mogha-section-heading"><div>
      <h2>Plan around a storage furnishing</h2>
      <p>Pick the two furnishings you want to use. The planner accounts for the garden setup when finding a match.</p>
    </div></div>
    <div className="mogha-controls">
      <label className="mogha-field"><span>Base furnishing (10+ storage)</span>
        <select value={base?.id ?? 0} onChange={event => onBase(Number(event.target.value))}>
          <option value={0}>Choose a storage furnishing</option>{bases.map(option)}
        </select>
      </label>
      <label className="mogha-field"><span>Furnishing for the selected Moghancement</span>
        <select value={filler?.id ?? 0} disabled={!fillers.length} onChange={event => onFiller(Number(event.target.value))}>
          <option value={0}>{fillers.length ? "Choose an effect furnishing" : "No furnishing grants this effect"}</option>{fillers.map(option)}
        </select>
      </label>
    </div>
    {base && filler && (rows.length ? <>
      <p className="mogha-intro">Best match first: exact storage or the smallest rollover, then the fewest effect furnishings and the most base furnishings.</p>
      <div className="mogha-table-wrap"><table className="mogha-table">
        <thead><tr><th>Furniture combination</th><th>Winning aura</th><th>Storage</th><th>Setup</th></tr></thead>
        <tbody>{rows.map((row, i) => {
          const piecesById = new Map<number, PlannedFurniture>();
          const piecesToMerge: PlannedFurniture[] = [
            ...fixedPieces,
            ...row.choices.map(({ id, quantity }) => ({ furniture: id === base.id ? base : filler, quantity })),
          ];
          for (const piece of piecesToMerge) {
            const existing = piecesById.get(piece.furniture.id);
            piecesById.set(piece.furniture.id, {
              furniture: piece.furniture,
              quantity: (existing?.quantity ?? 0) + piece.quantity,
              ...(existing?.purpose || !piece.purpose ? {} : { purpose: piece.purpose }),
            });
          }
          const pieces = [...piecesById.values()]
            .sort((a, b) => Number(b.furniture.id === base.id) - Number(a.furniture.id === base.id));
          return <tr key={pieces.map(p => p.quantity).join(":")}>
            <td>{pieces.map(p => `${p.quantity} × ${p.furniture.name}`).join(" + ")}{i === 0 && <strong className="mogha-purpose">Best match</strong>}</td>
            <td>{row.aura} {ELEMENTS.find(e => e.id === row.elementId)?.name}</td>
            <td>{row.storage}{row.storage === target ? " (exact)" : ` raw (+${row.storage - target} over target)`}</td>
            <td><button type="button" onClick={() => onUse(pieces)}>Use setup</button></td>
          </tr>;
        })}</tbody>
      </table></div>
    </> : <p role="status" className="mogha-empty">No quantities of these furnishings reach {target} storage and give the selected effect before or on the item that crosses the target. Try a different base or effect furnishing.</p>)}
  </section>;
}
