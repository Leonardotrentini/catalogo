export function inferAudience(name: string, category: string) {
  const text = [name, category].join(" ").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  if (/\b(infantil|infantis|kids|bebes?|menin[ao]s?)\b/.test(text)) return "Infantil";
  if (/\b(unissex|unisex)\b/.test(text)) return "Unissex";
  const female = /\b(feminin[ao]s?|fem|mulher|mulheres)\b/.test(text);
  const male = /\b(masculin[ao]s?|masc|homem|homens)\b/.test(text);
  return female === male ? "" : female ? "Feminino" : "Masculino";
}
