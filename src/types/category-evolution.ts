/** One row of GET /v2/lancamentos type=sum split by category, month and type (the web's Evolução por Categoria). */
export interface CategoryEvolutionSumRow {
  /** 0, null or absent without a category. */
  categoria?: number | string | null;
  /** The parent of a subcategory; 0, null or absent on a top-level category. */
  categoriaPai?: number | string | null;
  tipo: 'd' | 'r';
  /** `YYYY-MM`. */
  data: string;
  /** Signed: an expense is negative. */
  projetado: number;
}
