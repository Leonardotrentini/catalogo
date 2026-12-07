import { createSupabaseServerClient } from "@/lib/supabase/server";
import { upsertProduct } from "@/lib/supabase/catalog";
import type { Product } from "@/lib/types";

async function authorize() {
  const supabase = await createSupabaseServerClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return { response: Response.json({ error: "Não autenticado" }, { status: 401 }) };
  const { data: profile, error: profileError } = await supabase.from("profiles")
    .select("role, is_active").eq("id", user.id).maybeSingle();
  if (profileError || profile?.role !== "super_admin" || profile?.is_active !== true) {
    return { response: Response.json({ error: "Importação em lote permitida apenas para superadministradores ativos." }, { status: 403 }) };
  }
  const { data: ready, error: readinessError } = await supabase.rpc('product_import_ready');
  if (readinessError || ready !== true) {
    return { response: Response.json({ error: 'A importação aguarda a preparação do banco. Aplique as migrações de importação antes de usar esta função.' }, { status: 503 }) };
  }
  return { supabase };
}

// Check before uploading the batch images; POST checks again before each write.
export async function GET() {
  const access = await authorize();
  return access.response ?? Response.json({ allowed: true }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const access = await authorize();
  if (access.response) return access.response;
  let body;
  try { body = await request.json(); }
  catch { return Response.json({ error: "JSON inválido" }, { status: 400 }); }
  const { catalogId, product, sortOrder } = body ?? {};
  if (typeof catalogId !== "string" || !catalogId.trim() || !product || product.id != null
    || typeof product.name !== "string" || !product.name.trim()
    || typeof product.category !== "string" || !product.category.trim()
    || typeof product.price !== "string" || !product.price.trim()
    || !Array.isArray(product.sizes) || !Array.isArray(product.colors)
    || !Array.isArray(product.images) || !Array.isArray(product.videos)
    || typeof product.description !== "string"
    || (sortOrder !== undefined && (!Number.isInteger(sortOrder) || sortOrder < 0))) {
    return Response.json({ error: "Dados de importação inválidos" }, { status: 400 });
  }
  try {
    // Keep the signed-in user's RLS permissions; never use the service role here.
    const saved = await upsertProduct(catalogId, product as Omit<Product, "id">, sortOrder, access.supabase);
    return Response.json({ product: saved });
  } catch {
    return Response.json({ error: "Não foi possível importar. Confira o catálogo, os dados e possíveis duplicidades." }, { status: 400 });
  }
}
