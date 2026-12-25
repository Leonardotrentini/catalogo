export interface VideoItem {
  type: "link" | "file";
  src: string;
  name?: string;
  color?: string;
  /** Position in the product gallery (photos + videos together). */
  order?: number;
}

export interface ProductImage {
  src: string;
  color?: string;
  /** Position in the product gallery (photos + videos together). */
  order?: number;
}

export interface VolumeDiscount {
  minQty: number;
  maxQty?: number;
  unitPrice: string;
}

export interface ClosedKit {
  units: number;
  contents: string;
  grade?: string;
  colors?: string;
  options: { qty: number; total: string }[];
}
export interface PreparedProductData {
  kit?: ClosedKit;
  audience?: "Feminino" | "Masculino" | "Unissex" | "Infantil" | "Não definido";
  sourceId: string;
  batchId: string;
  client: string;
  variantMode: "colors" | "assorted-colors" | "assorted-prints" | "gallery" | "assorted-model-choice";
  models?: string[];
  dimensions: string;
  composition: string;
  weight: string;
  colors: string[];
  stockWasProvided: boolean;
}

export interface StockLine {
  color: string;
  size: string;
  qty: number;
}

export interface Product {
  colorSwatches?: Record<string, string>;
  minimumOrderQuantity?: number;
  id: number;
  name: string;
  category: string;
  qty: number;
  sizes: string[];
  price: string;
  colors: string[];
  /** Ausente = estoque antigo (só o total). Preenchido = unidades por cor e tamanho. */
  stock?: StockLine[];
  images: ProductImage[];
  videos: VideoItem[];
  description: string;
  coverType?: "video" | "image";
  volumeDiscounts?: VolumeDiscount[];
  preparedData?: PreparedProductData;
}

export interface BrandColors {
  primary: string;
  accent: string;
  text: string;
  card: string;
}

export type ColorSurface = "home" | "product" | "cart";

/** Paleta da home + overrides opcionais de produto/carrinho (jsonb catalogs.colors). */
export interface CatalogColors extends BrandColors {
  product?: BrandColors;
  cart?: BrandColors;
}

export interface BrandSeller {
  id: string;
  name: string;
  phone: string;
}

export type BrandVideoPosition = "top" | "after-highlights" | "after-categories" | "before-footer";

export interface Brand {
  name: string;
  logo: string;
  banner: string;
  videoUrl: string;
  /** Título opcional acima do vídeo de apresentação. Vazio oculta. Ausente usa o texto padrão. */
  videoTitle?: string;
  whatsapp: string;
  sellers?: BrandSeller[];
  instagram: string;
  cnpj: string;
  highlights?: BrandHighlight[];
  highlightStyle?: HighlightStyle;
  checkoutButtonText?: string;
  checkoutButtonColor?: string;
  /** Where the presentation video sits on the catalog home. */
  videoPosition?: BrandVideoPosition;
  /** Liga o estoque por cor e tamanho. Ausente ou falso mantém o estoque único. */
  stockControl?: boolean;
  /**
   * Se true, a home lista os produtos direto (estilo e-commerce),
   * sem pastas de categoria.
   */
  hideCategories?: boolean;
  /** Pastas do catálogo (podem existir vazias). Produtos usam product.category. */
  categories?: string[];
  categoryCovers?: Record<string, string>;
  customProductColors?: ProductColorEntry[];
  /** Meta Pixel ID (público no catálogo). */
  metaPixelId?: string;
  /**
   * Token da Conversions API da Meta.
   * Nunca enviar no catálogo público — só no admin / servidor.
   */
  metaApiToken?: string;
}

export interface ProductColorEntry {
  name: string;
  hex: string;
}

export type HighlightStyle = "pill" | "minimal" | "outline" | "glass";

export type HighlightIcon =
  | "globe"
  | "message"
  | "shield"
  | "card"
  | "truck"
  | "star"
  | "package"
  | "clock"
  | "award"
  | "heart";

export interface BrandHighlight {
  id: string;
  label: string;
  icon: HighlightIcon;
  enabled: boolean;
  /** Cor do ícone/ênfase do destaque. Ausente usa a cor padrão do ícone. */
  color?: string;
}

export interface CartItem {
  model?: string;
  key: string;
  productId: number;
  name: string;
  color: string;
  colorName: string;
  size: string;
  qty: number;
  price: string;
  image: string;
}

export interface Influencer {
  id: string;
  catalogId: string;
  name: string;
  phone: string;
  couponCode: string;
  discountPercent: number;
  active: boolean;
  notes: string;
  createdAt?: string;
  updatedAt?: string;
  salesCount?: number;
  salesTotal?: number;
}

export interface CouponSale {
  id: string;
  catalogId: string;
  influencerId: string | null;
  couponCode: string;
  customerName: string;
  customerPhone: string;
  pieces: number;
  total: number;
  registeredTotal: number;
  couponDiscount: number;
  source: string;
  createdAt: string;
}

export type AdminTab = "marca" | "produtos" | "preview" | "integracoes" | "cupons" | "pixel";

export type MetaCustomEventName = "PAGEVIEW_CATALOGO" | "ADDCART_CATALOGO";

export type UserRole = "super_admin" | "tenant";

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  catalog_slug: string | null;
  is_active: boolean;
  created_at?: string;
}

export interface GalleryItem {
  kind: "image" | "video";
  src: string;
  color?: string;
  videoType?: "link" | "file";
  name?: string;
}
