"use client";

import { useEffect, useRef, useState, type InputHTMLAttributes } from "react";
import { colorFromFilename, importKey, parseProductText, type ImportDraft, type ImportVariation } from "@/lib/productImport";
import { uploadImageFile } from "@/lib/mediaUpload";
import { parsePrice } from "@/lib/utils";
import { quantityPriceRanges } from "@/lib/quantityPriceRanges";
import { assertProductImportAccess } from "@/lib/importAccess";
import { priceTableError } from '@/lib/priceTable';
import type { Product, ProductColorEntry, ProductImage } from "@/lib/types";

type ImportPhoto = { file: File; preview: string; color?: ProductColorEntry; uploaded?: string };
type ImportRow = {
  key: string; product: ImportDraft; photos: ImportPhoto[]; source: string;
  variation: ImportVariation; warnings: string[]; selected: boolean; saved: boolean; error?: string;
};

export function ProductImportPanel({ catalogId, products, onSave, onRegisterCustomColor, onClose }: {
  catalogId: string;
  products: Product[];
  onSave: (draft: ImportDraft) => Promise<void>;
  onRegisterCustomColor?: (color: ProductColorEntry) => void;
  onClose: () => void;
}) {
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const previews = useRef<string[]>([]);
  useEffect(() => () => previews.current.forEach(url => URL.revokeObjectURL(url)), []);

  function update(key: string, change: Partial<ImportRow>) {
    setRows(previous => previous.map(row => row.key === key ? { ...row, ...change } : row));
  }
  function edit(key: string, change: Partial<ImportDraft>) {
    setRows(previous => previous.map(row => {
      if (row.key !== key) return row;
      const product = { ...row.product, ...change };
      if (change.price !== undefined) product.volumeDiscounts = product.volumeDiscounts?.length
        ? product.volumeDiscounts.map(tier => tier.minQty === 1 ? { ...tier, unitPrice: change.price! } : tier)
        : [{ minQty: 1, unitPrice: change.price }];
      return { ...row, product };
    }));
  }
  const duplicate = (row: ImportRow) => products.some(product => importKey(product.name) === importKey(row.product.name))
    || rows.some(other => other.key !== row.key && importKey(other.product.name) === importKey(row.product.name));
  const invalid = (row: ImportRow) => !row.product.name.trim() || !row.product.category.trim()
    || parsePrice(row.product.price) <= 0 || !row.photos.length
    || (row.product.volumeDiscounts ?? []).some((tier, index, tiers) => !Number.isInteger(tier.minQty)
      || tier.minQty < 1 || parsePrice(tier.unitPrice) <= 0 || (index > 0 && tier.minQty <= tiers[index - 1].minQty))
    || Boolean(priceTableError(row.product, true));
  const selected = rows.filter(row => row.selected && !row.saved && !duplicate(row));

  async function readFolder(files: File[]) {
    setBusy(true);
    setMessage("");
    try {
      if (files.length > 300 || files.reduce((total, file) => total + file.size, 0) > 200 * 1024 * 1024) {
        throw new Error("Selecione até 300 arquivos, somando no máximo 200 MB por lote.");
      }
      const groups = new Map<string, File[]>();
      for (const file of files) {
        if (!/\.(txt|png|jpe?g|webp)$/i.test(file.name)) continue;
        const parts = (file.webkitRelativePath || file.name).split("/");
        const folder = parts.slice(0, -1).join("/") || "Produtos";
        groups.set(folder, [...(groups.get(folder) ?? []), file]);
      }
      const next: ImportRow[] = [];
      const ignored: string[] = [];
      const newPreviews: string[] = [];
      try {
        for (const [key, entries] of groups) {
          const texts = entries.filter(file => /\.txt$/i.test(file.name));
          const images = entries.filter(file => /\.(png|jpe?g|webp)$/i.test(file.name)).sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
          if (!texts.length && !images.length) continue;
          if (texts.length !== 1 || !images.length) { ignored.push(key); continue; }
          if (texts[0].size > 1024 * 1024) throw new Error(`Texto muito grande em ${key}. Limite de 1 MB.`);
          if (images.some(file => file.size > 8 * 1024 * 1024)) throw new Error(`Uma foto de ${key} excede 8 MB.`);
          const source = await texts[0].text();
          const parsed = parseProductText(source, key.split("/").at(-1) || key);
          const photos = images.map(file => {
            const preview = URL.createObjectURL(file);
            newPreviews.push(preview);
            return { file, preview, color: colorFromFilename(file.name) };
          });
          const warnings = [...parsed.warnings];
          if (parsed.variation === "colors" && photos.some(photo => !photo.color)) warnings.push("Algumas cores não foram identificadas pelos nomes das fotos. As fotos serão mantidas na galeria.");
          next.push({ key, ...parsed, photos, source, warnings, selected: true, saved: false });
        }
        if (!next.length) throw new Error("Nenhum produto encontrado. Cada pasta precisa de um TXT e pelo menos uma foto PNG, JPG ou WebP.");
        previews.current.forEach(url => URL.revokeObjectURL(url));
        previews.current = newPreviews;
        setRows(next);
        setMessage(ignored.length ? `Pastas ignoradas por falta de TXT único ou fotos: ${ignored.join(", ")}.` : "");
      } catch (error) {
        newPreviews.forEach(url => URL.revokeObjectURL(url));
        throw error;
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Não foi possível ler a pasta.");
    } finally { setBusy(false); }
  }

  async function saveSelected() {
    if (busy || !selected.length || selected.some(invalid)) return;
    setBusy(true);
    let saved = 0;
    try {
      await assertProductImportAccess();
      for (const row of selected) {
        setMessage(`Importando ${row.product.name}…`);
        update(row.key, { error: undefined });
        try {
          const images: ProductImage[] = [];
          for (const [index, photo] of row.photos.entries()) {
            photo.uploaded ??= await uploadImageFile(catalogId, photo.file);
            images.push({ src: photo.uploaded, order: index, color: row.variation === "colors" ? photo.color?.hex : undefined });
          }
          const colorEntries = row.variation === "colors" ? row.photos.flatMap(photo => photo.color ? [photo.color] : []) : [];
          await onSave({ ...row.product, volumeDiscounts: row.product.volumeDiscounts?.map(tier => tier.minQty === 1 ? { ...tier, unitPrice: row.product.price } : tier), images, colors: [...new Set(colorEntries.map(color => color.hex))] });
          colorEntries.forEach(color => onRegisterCustomColor?.(color));
          update(row.key, { saved: true, selected: false });
          saved += 1;
        } catch (error) {
          update(row.key, { error: error instanceof Error ? error.message : "Falha ao importar. Tente novamente." });
          // Stop at the failing product; successful rows stay marked and are never retried.
          setMessage(`${saved} produto(s) importado(s). Corrija o erro para continuar com os restantes.`);
          return;
        }
      }
      setMessage(`${saved} produto(s) importado(s). Abra a aba Preview para conferir o catálogo.`);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Falha ao importar."); }
    finally { setBusy(false); }
  }

  const fieldClass = "field-input w-full";
  return (
    <section aria-label="Importar produtos por pastas" className="mt-5 rounded-[14px] border border-[#C9A84C66] bg-[#0F281F] p-4">
      <div className="flex items-start justify-between gap-3">
        <div><h2 className="text-[17px] font-bold text-[#C9A84C]">Importar produtos</h2>
          <p className="mt-2 text-[13px] text-[#A8B5AE]">Selecione a pasta principal. Cada subpasta deve conter as fotos de um produto e um arquivo TXT com suas informações.</p></div>
        <button type="button" disabled={busy} onClick={onClose} className="text-[13px] text-[#A8B5AE]">Fechar</button>
      </div>
      <label className={`mt-4 inline-flex min-h-11 cursor-pointer items-center rounded-[10px] bg-[#C9A84C] px-4 text-[13px] font-semibold text-black ${busy ? "opacity-50" : ""}`}>
        Escolher pasta
        <input type="file" aria-label="Escolher pasta de produtos" className="sr-only" multiple disabled={busy}
          {...({ webkitdirectory: "", directory: "" } as InputHTMLAttributes<HTMLInputElement>)}
          onChange={event => { const files = Array.from(event.target.files ?? []); event.target.value = ""; if (files.length) void readFolder(files); }} />
      </label>
      {!!rows.length && <>
        <p className="mt-4 text-[13px] text-[#A8B5AE]">{rows.length} produtos · {rows.reduce((sum, row) => sum + row.photos.length, 0)} fotos. Revise os campos antes de importar.</p>
        <p className="mt-2 text-[12px] text-[#A8B5AE]">O estoque começa em zero porque não foi informado. Os descontos seguem a soma das peças do pedido, como no catálogo atual.</p>
        <div className="mt-4 space-y-4">
          {rows.map(row => <article key={row.key} className="rounded-xl border border-[#1E3A2E] bg-[#0A1F18] p-3">
            <div className="mb-3 flex items-center gap-2">
              <input type="checkbox" aria-label={`Selecionar ${row.product.name}`} checked={row.selected && !row.saved && !duplicate(row)} disabled={busy || row.saved || duplicate(row)} onChange={e => update(row.key, { selected: e.target.checked })} />
              <h3 className="font-semibold">{row.product.name}</h3>
              {row.saved && <span className="ml-auto text-[12px] text-[#25D366]">Importado ✓</span>}
            </div>
            {!row.saved && duplicate(row) && <p className="mb-3 text-[12px] text-[#C9A84C]">Já existe um produto com esse nome. Renomeie para importar como novo ou edite o cadastro existente.</p>}
            <fieldset disabled={busy || row.saved} className="space-y-3 disabled:opacity-60">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-[12px] text-[#A8B5AE]">Nome<input className={fieldClass} value={row.product.name} onChange={e => edit(row.key, { name: e.target.value })} /></label>
                <label className="text-[12px] text-[#A8B5AE]">Categoria<input className={fieldClass} value={row.product.category} onChange={e => edit(row.key, { category: e.target.value })} /></label>
                <label className="text-[12px] text-[#A8B5AE]">Preço por unidade (R$)<input inputMode="decimal" className={fieldClass} value={row.product.price} onChange={e => edit(row.key, { price: e.target.value })} /></label>
                <label className="text-[12px] text-[#A8B5AE]">Estoque total<input type="number" min={0} step={1} className={fieldClass} value={row.product.qty} onChange={e => edit(row.key, { qty: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} /></label>
              </div>
              <div className="flex flex-wrap gap-2">{row.photos.map((photo, index) => <button type="button" key={photo.preview} aria-label={`Usar ${photo.file.name} como capa`} title={`${photo.file.name} · clique para usar como capa`} onClick={() => update(row.key, { photos: [photo, ...row.photos.filter(item => item !== photo)] })} className={`relative overflow-hidden rounded-lg border-2 ${index === 0 ? "border-[#C9A84C]" : "border-transparent"}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photo.preview} alt={row.variation === "colors" ? photo.color?.name ?? photo.file.name : photo.file.name} className="h-20 w-20 object-cover" />
                {index === 0 && <span className="absolute inset-x-0 bottom-0 bg-black/70 text-[10px] text-white">Capa</span>}
              </button>)}</div>
              <label className="block text-[12px] text-[#A8B5AE]">Como o produto é vendido
                <select className={fieldClass} value={row.variation} onChange={e => update(row.key, { variation: e.target.value as ImportVariation })}>
                  <option value="colors">Com escolha de cor</option>
                  <option value="assorted-colors">Cores sortidas, sem escolha</option>
                  <option value="assorted-prints">Estampas sortidas, sem escolha</option>
                  <option value="gallery">Somente galeria, sem variações</option>
                </select>
              </label>
              <p className="text-[12px] text-[#A8B5AE]">{row.variation === "assorted-prints" ? "Estampas sortidas conforme disponibilidade. As fotos são ilustrativas; não há escolha de cor ou estampa."
                : row.variation === "assorted-colors" ? "Cores sortidas conforme disponibilidade, sem escolha de cor."
                : row.variation === "gallery" ? "Todas as fotos ficam na galeria, sem opções de cor."
                : `Cores pelas fotos: ${row.photos.map(photo => photo.color?.name ?? "não identificada").join(", ")}.`}</p>
              {!!row.product.volumeDiscounts?.length && <div className="space-y-2"><p className="text-[12px] text-[#C9A84C]">Preços por quantidade · venda desde 1 unidade</p>
                <table className="w-full text-left text-[13px] text-[#A8B5AE]"><thead><tr><th className="py-2 font-medium">Quantidade</th><th className="py-2 font-medium">Preço por unidade</th></tr></thead>
                  <tbody>{quantityPriceRanges(row.product.price, row.product.volumeDiscounts).map(tier => <tr key={tier.minQty} className="border-t border-[#1E3A2E]"><td className="py-2">{tier.label}</td><td className="py-2 font-semibold text-white">R$ {tier.unitPrice}</td></tr>)}</tbody>
                </table>
                <details><summary className="cursor-pointer text-[12px] text-[#C9A84C]">Editar faixas de desconto</summary>{row.product.volumeDiscounts.map((tier, index) => <div className="mt-2 flex items-center gap-2" key={index}>
                <label className="min-w-0 flex-1 text-[12px] text-[#A8B5AE]">A partir de<input type="number" min={1} step={1} className={fieldClass} value={tier.minQty} onChange={e => edit(row.key, { volumeDiscounts: row.product.volumeDiscounts?.map((item, i) => i === index ? { ...item, minQty: Number(e.target.value) } : item) })} /></label>
                <label className="min-w-0 flex-1 text-[12px] text-[#A8B5AE]">Até (vazio = sem limite)<input type="number" min={tier.minQty} step={1} className={fieldClass} value={tier.maxQty ?? ''} onChange={e => edit(row.key, { volumeDiscounts: row.product.volumeDiscounts?.map((item, i) => i === index ? { ...item, maxQty: e.target.value === '' ? undefined : Number(e.target.value) } : item) })} /></label>
                <label className="min-w-0 flex-1 text-[12px] text-[#A8B5AE]">Preço por unidade (R$)<input inputMode="decimal" className={fieldClass} value={tier.minQty === 1 ? row.product.price : tier.unitPrice} onChange={e => edit(row.key, { ...(tier.minQty === 1 ? { price: e.target.value } : {}), volumeDiscounts: row.product.volumeDiscounts?.map((item, i) => i === index ? { ...item, unitPrice: e.target.value } : item) })} /></label>
              </div>)}</details></div>}
              <label className="block text-[12px] text-[#A8B5AE]">Descrição comercial (opcional)<textarea rows={3} placeholder="Deixe para escrever a descrição depois." className={fieldClass} value={row.product.description} onChange={e => edit(row.key, { description: e.target.value })} /></label>
              <p className="text-[12px] text-[#A8B5AE]">O texto do arquivo serve como referência e não é copiado para a descrição. Você pode preparar uma descrição mais curta e formatada depois.</p>
            </fieldset>
            {row.warnings.map(warning => <p className="mt-2 text-[12px] text-[#C9A84C]" key={warning}>{warning}</p>)}
            {invalid(row) && <p className="mt-2 text-[12px] text-[#fca5a5]">{priceTableError(row.product, true) || 'Preencha nome, categoria, imagens e preços válidos.'}</p>}
            {row.error && <p role="alert" className="mt-2 text-[12px] text-[#fca5a5]">{row.error}</p>}
            <details className="mt-3 text-[12px] text-[#A8B5AE]"><summary className="cursor-pointer">Consultar texto original</summary><pre className="mt-2 whitespace-pre-wrap font-sans">{row.source}</pre></details>
          </article>)}
        </div>
        <button type="button" disabled={busy || !selected.length || selected.some(invalid)} onClick={() => void saveSelected()} className="mt-4 min-h-11 rounded-[10px] bg-[#C9A84C] px-4 text-[13px] font-semibold text-black disabled:opacity-40">{busy ? "Processando…" : `Importar ${selected.length} produto(s) selecionado(s)`}</button>
      </>}
      {message && <p role="status" aria-live="polite" className="mt-3 text-[13px] text-[#C9A84C]">{message}</p>}
    </section>
  );
}
