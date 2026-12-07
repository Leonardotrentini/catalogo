export async function assertProductImportAccess(): Promise<void> {
  const response = await fetch("/api/catalog/products/import", { cache: "no-store" });
  if (!response.ok) {
    const body = await response.json();
    throw new Error(body.error || "Sem permissão para importar produtos.");
  }
}
