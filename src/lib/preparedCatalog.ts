import { validKit } from "./priceTable";
import type { ClosedKit } from "./types";
import { confirmedColor } from "./colorSwatches";
export { confirmedColor } from "./colorSwatches";
import type { ImportDraft } from "./productImport";
import type { ProductColorEntry, PreparedProductData, VolumeDiscount } from "./types";

const MAX_BYTES = 128 * 1024 * 1024;
function fail(message: string): never { throw new Error(message); }
const text = (value: unknown, label: string, limit = 2000): string =>
  typeof value === "string" && value.length <= limit ? value : fail(`${label} inválido no pacote.`);
const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : fail("Ficha inválida no pacote.");

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Reads the preparer's uncompressed ZIP, never extracts paths to the filesystem. */
export function readPreparedZip(buffer: ArrayBuffer): Map<string, Uint8Array> {
  if (buffer.byteLength > MAX_BYTES || buffer.byteLength < 22) fail("Pacote inválido ou maior que 128 MB.");
  const view = new DataView(buffer), bytes = new Uint8Array(buffer);
  let end = bytes.length - 22;
  if (view.getUint32(end, true) !== 0x06054b50) fail("Use o ZIP original exportado pelo preparador, sem compactá-lo novamente.");
  if (view.getUint16(end + 4, true) || view.getUint16(end + 6, true) || view.getUint16(end + 20, true)) fail("Formato ZIP não suportado.");
  const count = view.getUint16(end + 10, true), centralSize = view.getUint32(end + 12, true), start = view.getUint32(end + 16, true);
  if (!count || count > 1000 || count !== view.getUint16(end + 8, true) || start + centralSize !== end) fail("Índice do ZIP inválido.");
  const files = new Map<string, Uint8Array>();
  let offset = start, localEnd = 0;
  for (let i = 0; i < count; i++) {
    if (offset + 46 > end || view.getUint32(offset, true) !== 0x02014b50) fail("Índice do ZIP incompleto.");
    const flags = view.getUint16(offset + 8, true), method = view.getUint16(offset + 10, true);
    const crc = view.getUint32(offset + 16, true), size = view.getUint32(offset + 20, true);
    const nameSize = view.getUint16(offset + 28, true), extra = view.getUint16(offset + 30, true), comment = view.getUint16(offset + 32, true);
    const local = view.getUint32(offset + 42, true);
    if ((flags & ~0x800) || method || size !== view.getUint32(offset + 24, true) || view.getUint16(offset + 34, true)) fail("Use o ZIP sem modificações exportado pelo preparador.");
    if (offset + 46 + nameSize + extra + comment > end || local !== localEnd || local + 30 > start) fail("Estrutura do ZIP inválida.");
    const name = new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(offset + 46, offset + 46 + nameSize));
    if (!/^(catalogo\.json|images\/[a-zA-Z0-9-]+\.(png|jpg|jpeg|webp))$/.test(name) || files.has(name)) fail("Arquivo inesperado ou repetido no ZIP.");
    if (view.getUint32(local, true) !== 0x04034b50 || view.getUint16(local + 6, true) !== flags || view.getUint16(local + 8, true) !== method || view.getUint32(local + 14, true) !== crc || view.getUint32(local + 18, true) !== size || view.getUint32(local + 22, true) !== size) fail("Cabeçalho ZIP inconsistente.");
    const localNameSize = view.getUint16(local + 26, true), localExtra = view.getUint16(local + 28, true);
    const dataStart = local + 30 + localNameSize + localExtra;
    if (localNameSize !== nameSize || new TextDecoder().decode(bytes.subarray(local + 30, local + 30 + localNameSize)) !== name || dataStart + size > start) fail("Arquivo ZIP incompleto.");
    const data = bytes.slice(dataStart, dataStart + size);
    if (crc32(data) !== crc) fail("Pacote corrompido. Exporte novamente pelo preparador.");
    files.set(name, data);
    localEnd = dataStart + size;
    offset += 46 + nameSize + extra + comment;
  }
  if (offset !== end || localEnd !== start || !files.has("catalogo.json")) fail("Pacote incompleto.");
  return files;
}

export type PreparedPhoto = { file: File; colorName: string | null; isCover: boolean };
export type PreparedRow = { draft: ImportDraft; photos: PreparedPhoto[]; colorEntries: ProductColorEntry[]; warnings: string[] };
export type PreparedPackage = { client: string; batchId: string; rows: PreparedRow[]; excludedCount: number };

function imageMime(bytes: Uint8Array): string {
  if (bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71 && bytes[4] === 13 && bytes[5] === 10 && bytes[6] === 26 && bytes[7] === 10) return "image/png";
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg";
  if (new TextDecoder().decode(bytes.subarray(0, 4)) === "RIFF" && new TextDecoder().decode(bytes.subarray(8, 12)) === "WEBP") return "image/webp";
  return fail("Uma imagem do pacote não é PNG, JPG ou WebP válido.");
}

export function parsePreparedCatalog(buffer: ArrayBuffer): PreparedPackage {
  const files = readPreparedZip(buffer), manifestBytes = files.get("catalogo.json")!;
  if (manifestBytes.length > 2 * 1024 * 1024) fail("Ficha do lote maior que 2 MB.");
  let manifest: Record<string, unknown>;
  try { manifest = object(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(manifestBytes))); }
  catch { return fail("Não foi possível ler catalogo.json."); }
  if (manifest.schema !== "vesto.prepared-catalog.v1" || manifest.automaticPublish !== false) fail("Versão de pacote não suportada.");
  const client = text(manifest.client, "Cliente", 200), batchId = text(manifest.batchId, "Lote", 80);
  if (!/^[a-z0-9-]{1,80}$/.test(batchId)) fail("Identificação de lote inválida.");
  if (!Array.isArray(manifest.products) || !manifest.products.length || manifest.products.length > 200) fail("Pacote sem produtos ou com mais de 200 produtos.");
  const sources = new Set<string>(), usedFiles = new Set<string>(["catalogo.json"]);
  const rows = manifest.products.map(raw => {
    const p = object(raw), sourceId = text(p.sourceId, "Origem", 170);
    if (!sourceId.startsWith(`${batchId}/`) || !/^[a-z0-9-]+\/[a-z0-9-]+$/.test(sourceId) || sources.has(sourceId)) fail("Origem inválida ou repetida no lote.");
    sources.add(sourceId);
    const audience = p.audience;
    if (audience != null && audience !== "Feminino" && audience !== "Masculino" && audience !== "Unissex" && audience !== "Infantil" && audience !== "Não definido") fail("Público inválido.");
    const variantMode = text(p.variantMode, "Modo de venda", 30) as PreparedProductData["variantMode"];
    if (!["colors", "assorted-colors", "assorted-prints", "gallery", "assorted-model-choice"].includes(variantMode)) fail("Modo de venda não confirmado.");
    if (!Array.isArray(p.colors) || p.colors.length > 100) fail("Lista de cores inválida.");
    function labels(value: unknown, label: string): string[] {
      if (value === undefined) return [];
      if (!Array.isArray(value) || value.length > 50) return fail(label + " inválidos.");
      return value.map(entry => text(entry, label, 80).trim() || fail(label + " vazios."));
    }
    const sizes = labels(p.sizes, "Tamanhos"), models = labels(p.models, "Modelos");
    if (variantMode === "assorted-model-choice" && (!sizes.length || !models.length)) fail("Informe modelos e tamanhos.");
    const minimum = p.minimumOrderQuantity === undefined ? 1 : p.minimumOrderQuantity;
    if (typeof minimum !== "number" || !Number.isSafeInteger(minimum) || minimum < 1 ||
      (p.minimumOrderScope !== undefined && p.minimumOrderScope !== "product")) fail("Mínimo por produto inválido.");
    const colors = p.colors.map(c => text(c, "Cor", 80));
    if (variantMode === "colors" && !colors.length) fail("Informe as cores no preparador antes de exportar.");
    const kit=p.kit as ClosedKit | undefined;
    if (kit !== undefined && (!validKit(kit) || kit.options[0].qty !== minimum)) fail("Tabela de kits inválida.");
    if (!Array.isArray(p.priceTiers) || (kit ? p.priceTiers.length !== 0 : !p.priceTiers.length) || p.priceTiers.length > 30) fail("Tabela de preços inválida.");
    const tiers: VolumeDiscount[] = p.priceTiers.map((rawTier, index) => {
      const tier = object(rawTier), minQty = tier.minQty, maxQty = tier.maxQty;
      const unitPrice = text(tier.unitPrice, "Preço", 30);
      if (!Number.isSafeInteger(minQty) || Number(minQty) < 1 || (index === 0 && minQty !== minimum) || (maxQty !== null && (!Number.isSafeInteger(maxQty) || Number(maxQty) < Number(minQty))) || !/^\d{1,8}([,.]\d{1,2})?$/.test(unitPrice) || Number(unitPrice.replace(",", ".")) <= 0) fail("Preço ou limite de quantidade inválido.");
      return { minQty: Number(minQty), ...(maxQty === null ? {} : { maxQty: Number(maxQty) }), unitPrice };
    });
    tiers.forEach((tier, index) => { if (index && (tiers[index - 1].maxQty === undefined || tier.minQty !== tiers[index - 1].maxQty! + 1)) fail("As faixas de preço devem ser contínuas e sem sobreposição."); });
    if (p.stock !== null && (!Number.isSafeInteger(p.stock) || Number(p.stock) < 0)) fail("Estoque inválido.");
    if (!Array.isArray(p.images) || !p.images.length || p.images.length > 100) fail("Imagens ausentes ou acima do limite.");
    const photos: PreparedPhoto[] = p.images.map(rawImage => {
      const image = object(rawImage), filename = text(image.file, "Imagem", 240), bytes = files.get(filename);
      if (!bytes || usedFiles.has(filename) || !filename.startsWith("images/") || bytes.length > 16 * 1024 * 1024) fail("Imagem ausente, repetida ou maior que 16 MB.");
      usedFiles.add(filename);
      const colorName = image.color === null ? null : text(image.color, "Cor da imagem", 80);
      if (colorName && !colors.includes(colorName)) fail("A cor de uma imagem não está entre as cores confirmadas.");
      if (typeof image.isCover !== "boolean") fail("Capa inválida.");
      return { file: new File([bytes.slice().buffer as ArrayBuffer], filename.split("/").pop()!, { type: imageMime(bytes) }), colorName, isCover: image.isCover };
    });
    if (photos.filter(photo => photo.isCover).length !== 1) fail("Escolha exatamente uma capa no preparador.");
    photos.sort((a, b) => Number(b.isCover) - Number(a.isCover));
    const colorEntries = variantMode === "colors" ? colors.map(confirmedColor) : [];
    const colorSwatches: Record<string, string> = {};
    const overrides = p.colorSwatches === undefined ? {} : object(p.colorSwatches);
    for (const { name, hex } of colorEntries) {
      if (!Object.hasOwn(overrides, name)) continue;
      const tone = overrides[name];
      if (typeof tone !== "string" || !/^#[0-9a-f]{6}$/i.test(tone)) fail("Tom de cor inválido: " + name);
      colorSwatches[hex] = tone;
    }
    const draft: ImportDraft = {
      colorSwatches,
      name: text(p.name, "Nome", 200).trim(), category: text(p.category, "Categoria", 200).trim(),
      description: text(p.description, "Descrição", 10000), price: kit ? (Number(kit.options[0].total.replace(",", "."))/minimum).toFixed(2).replace(".",",") : tiers[0].unitPrice, qty: Number(p.stock ?? 0),
      sizes, minimumOrderQuantity: minimum, colors: colorEntries.map(c => c.hex), images: [], videos: [], coverType: "image", volumeDiscounts: tiers,
      preparedData: { ...(kit ? {kit} : {}), sourceId, batchId, client, audience: audience ?? undefined, variantMode, models, dimensions: text(p.dimensions, "Medidas"), composition: text(p.composition, "Composição"), weight: text(p.weight, "Peso"), colors, stockWasProvided: p.stock !== null },
    };
    if (!draft.name || !draft.category) fail("Nome e categoria são obrigatórios.");
    const warnings = kit ? ["Venda somente nas quantidades de kits indicadas. O total independe dos outros produtos."] : ["Os descontos seguem a soma das peças do pedido, como no catálogo atual."];
    if (p.stock === null) warnings.push("Estoque não informado: será cadastrado como zero. Ajuste antes de vender.");
    if (tiers.at(-1)?.maxQty !== undefined) warnings.push(`Preços confirmados até ${tiers.at(-1)!.maxQty} peças no pedido. Quantidades maiores exigem nova confirmação e ficam bloqueadas na finalização.`);
    return { draft, photos, colorEntries, warnings };
  });
  if (usedFiles.size !== files.size) fail("O ZIP contém imagens que não pertencem às fichas de produto.");
  return { client, batchId, rows, excludedCount: Array.isArray(manifest.excludedProducts) ? manifest.excludedProducts.length : 0 };
}
