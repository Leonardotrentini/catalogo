"use client";

import { useEffect, useRef, useState } from "react";
import { parsePreparedCatalog, confirmedColor, type PreparedPackage, type PreparedRow } from "@/lib/preparedCatalog";
import { importKey, type ImportDraft } from "@/lib/productImport";
import { uploadCatalogBlob } from "@/lib/mediaUpload";
import { quantityPriceRanges } from "@/lib/quantityPriceRanges";
import { assertProductImportAccess } from "@/lib/importAccess";
import type { Product, ProductColorEntry, ProductImage } from "@/lib/types";

type Row = PreparedRow & { selected: boolean; saved: boolean; previews: string[]; uploaded: Map<number, string>; error?: string };

export function PreparedCatalogImportPanel({ catalogId, catalogLabel, products, onSave, onRegisterCustomColor, onClose }: {
  catalogId: string; catalogLabel: string; products: Product[]; onSave: (draft: ImportDraft) => Promise<void>;
  onRegisterCustomColor?: (entry: ProductColorEntry) => void; onClose: () => void;
}) {
  const [pack, setPack] = useState<PreparedPackage | null>(null), [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false), [message, setMessage] = useState("");
  const [confirmed, setConfirmed] = useState(false), urls = useRef<string[]>([]);
  useEffect(() => () => urls.current.forEach(url => URL.revokeObjectURL(url)), []);
  const duplicate = (row: Row) => products.some(p => p.preparedData?.sourceId === row.draft.preparedData?.sourceId || importKey(p.name) === importKey(row.draft.name))
    || rows.some(other => other !== row && importKey(other.draft.name) === importKey(row.draft.name));
  const selected = rows.filter(row => row.selected && !row.saved && !duplicate(row));
  const refresh = () => setRows(previous => [...previous]);

  async function load(file: File) {
    setBusy(true); setMessage(""); setConfirmed(false); setPack(null); setRows([]);
    try {
      if (file.size > 128 * 1024 * 1024) throw new Error("O ZIP deve ter no máximo 128 MB.");
      const parsed = parsePreparedCatalog(await file.arrayBuffer());
      const nextUrls: string[] = [];
      const next = parsed.rows.map(row => ({ ...row, selected: true, saved: false, uploaded: new Map<number, string>(), previews: row.photos.map(photo => {
        const url = URL.createObjectURL(photo.file); nextUrls.push(url); return url;
      }) }));
      urls.current.forEach(url => URL.revokeObjectURL(url)); urls.current = nextUrls;
      setPack(parsed); setRows(next);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Não foi possível ler o ZIP."); }
    finally { setBusy(false); }
  }

  async function save() {
    if (busy || !confirmed || !selected.length) return;
    setBusy(true); let saved = 0;
    try {
      await assertProductImportAccess();
      for (const row of selected) {
        setMessage(`Importando ${row.draft.name}…`); row.error = undefined;
        try {
          const images: ProductImage[] = [];
          for (const [index, photo] of row.photos.entries()) {
            if (!row.uploaded.has(index)) {
              const extension = photo.file.type === "image/png" ? "png" : photo.file.type === "image/webp" ? "webp" : "jpg";
              // Preserve approved bytes and colors; no recompression here.
              row.uploaded.set(index, await uploadCatalogBlob(catalogId, photo.file, "images", extension));
            }
            images.push({ src: row.uploaded.get(index)!, order: index,
              ...(row.draft.preparedData?.variantMode === "colors" && photo.colorName ? { color: confirmedColor(photo.colorName).hex } : {}) });
          }
          await onSave({ ...row.draft, images });
          row.saved = true; row.selected = false; saved++; refresh();
          row.colorEntries.forEach(color => onRegisterCustomColor?.(color));
        } catch (error) {
          row.error = error instanceof Error ? error.message : "Falha ao importar."; refresh();
          setMessage(`${saved} produto(s) importado(s). A linha com erro pode ser retomada; as linhas concluídas não serão repetidas.`); return;
        }
      }
      setMessage(`${saved} produto(s) importado(s) no catálogo ${catalogLabel}. Confira a aba Preview.`);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Falha ao importar."); }
    finally { setBusy(false); }
  }

  return <section aria-label="Importar pacote do preparador" className="mt-5 rounded-xl border border-[#C9A84C66] bg-[#0F281F] p-4">
    <div className="flex items-start justify-between gap-4"><div><h2 className="text-lg font-bold text-[#C9A84C]">Pacote do preparador</h2>
      <p className="mt-2 text-sm text-[#A8B5AE]">Abra o ZIP exportado, confira as imagens e confirme o catálogo de destino.</p></div>
      <button disabled={busy} onClick={onClose}>Fechar</button></div>
    <p className="mt-3 text-sm">Catálogo de destino: <strong>{catalogLabel}</strong></p>
    <label className="mt-4 inline-flex min-h-11 cursor-pointer items-center rounded-lg bg-[#C9A84C] px-4 text-sm font-semibold text-black">Escolher ZIP do preparador
      <input className="sr-only" type="file" aria-label="Escolher ZIP do preparador" accept=".zip,application/zip" disabled={busy} onChange={e => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void load(file); }} />
    </label>
    {pack && <><p className="mt-4 text-sm text-[#A8B5AE]">Cliente de origem: {pack.client} · {rows.length} produto(s) no pacote · {pack.excludedCount} pendente(s) ficaram fora da exportação.</p>
      <div className="mt-4 space-y-4">{rows.map(row => <article key={row.draft.preparedData!.sourceId} className="rounded-xl border border-[#1E3A2E] bg-[#0A1F18] p-4">
        <label className="flex items-center gap-3 font-semibold"><input type="checkbox" checked={row.selected && !duplicate(row) && !row.saved} disabled={busy || row.saved || duplicate(row)} onChange={e => { row.selected = e.target.checked; refresh(); }} />{row.draft.name}{row.saved && " · Importado ✓"}</label>
        {!row.saved && duplicate(row) && <p className="mt-2 text-sm text-[#C9A84C]">Já existe a mesma origem ou nome neste catálogo/lote. O produto não será duplicado. Para alterações, edite o cadastro existente.</p>}
        <p className="mt-2 text-sm text-[#A8B5AE]">{row.draft.category} · Estoque: {row.draft.qty} · Mínimo: {row.draft.minimumOrderQuantity ?? 1} · {row.draft.sizes.join(", ")} · {row.draft.preparedData!.variantMode === "colors" ? `Cores: ${row.draft.preparedData!.colors.join(", ")}` : row.draft.preparedData!.variantMode === "assorted-prints" ? "Estampas sortidas, sem escolha" : row.draft.preparedData!.variantMode === "assorted-colors" ? "Cores sortidas, sem escolha" : row.draft.preparedData!.variantMode === "assorted-model-choice" ? `Estampas sortidas · Modelos: ${row.draft.preparedData!.models?.join(", ")}` : "Sem escolha de cor"}</p>
        <div className="mt-3 flex flex-wrap gap-3">{row.photos.map((photo, i) => <figure key={photo.file.name}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="h-28 w-28 rounded-lg object-cover" src={row.previews[i]} alt={photo.colorName || row.draft.name} />
          <figcaption className="mt-1 text-xs text-[#A8B5AE]">{photo.isCover ? "Capa · " : ""}{photo.colorName || "Imagem aprovada"}</figcaption></figure>)}</div>
        {row.draft.preparedData?.kit ? <div className="mt-3 text-sm"><strong>{row.draft.preparedData.kit.contents}</strong>{row.draft.preparedData.kit.options.map(o=><p key={o.qty}>{o.qty} kit(s) · Total R$ {o.total}</p>)}</div> : <table className="mt-3 w-full text-left text-sm"><thead><tr><th>Quantidade</th><th>Preço por unidade</th></tr></thead><tbody>{quantityPriceRanges(row.draft.price, row.draft.volumeDiscounts || [], row.draft.minimumOrderQuantity).map(tier => <tr key={tier.minQty}><td className="py-1">{tier.label}</td><td>R$ {tier.unitPrice}</td></tr>)}</tbody></table>}
        <p className="mt-3 whitespace-pre-wrap text-sm">{row.draft.description || "Descrição comercial ainda não preenchida."}</p>
        <p className="mt-2 text-sm text-[#A8B5AE]">{[row.draft.preparedData!.dimensions, row.draft.preparedData!.composition, row.draft.preparedData!.weight].filter(Boolean).join(" · ")}</p>
        {row.warnings.map(warning => <p className="mt-2 text-xs text-[#C9A84C]" key={warning}>{warning}</p>)}
        {row.error && <p role="alert" className="mt-2 text-sm text-red-300">{row.error}</p>}
      </article>)}</div>
      <label className="mt-4 flex items-start gap-3 text-sm"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e => setConfirmed(e.target.checked)} />Confirmo que o destino é o catálogo {catalogLabel} e revisei os produtos selecionados.</label>
      <button disabled={busy || !confirmed || !selected.length} onClick={() => void save()} className="mt-4 min-h-11 rounded-lg bg-[#C9A84C] px-4 text-sm font-semibold text-black disabled:opacity-40">{busy ? "Processando…" : `Importar ${selected.length} produto(s) no catálogo`}</button>
    </>}
    {message && <p role="status" className="mt-3 text-sm text-[#C9A84C]">{message}</p>}
  </section>;
}
