import type { FieldType } from "./schema";
import { normalizeForMatch } from "./evidence";

/**
 * A check on the checker.
 *
 * The second reader could agree with everything without looking. So each list it gets has
 * a couple of fields that are not on the page. A careful reader rejects them. If it
 * approves one, the app stops trusting its other approvals on that page and says so.
 */
export type Decoy = { id: string; label: string; type: FieldType };

/**
 * Real-sounding fields that clinics, schools, banks and benefit offices do not ask for. If
 * a decoy could plausibly be on the page, a correct "yes, I see it" would look like a miss.
 */
const POOLS: Record<string, readonly string[]> = {
  en: [
    "Vessel registration number",
    "Aircraft tail number",
    "Livestock brand number",
    "Radio call sign",
    "Mooring permit number",
    "Beehive registration number",
    "Elevator inspection number",
    "Orchard plot number",
  ],
  es: [
    "Número de matrícula de la embarcación",
    "Número de cola de la aeronave",
    "Número de marca del ganado",
    "Indicativo de radio",
    "Número de permiso de amarre",
    "Número de registro de colmenas",
  ],
  fr: [
    "Numéro d'immatriculation du navire",
    "Numéro de queue de l'aéronef",
    "Numéro de marque du bétail",
    "Indicatif radio",
    "Numéro d'enregistrement des ruches",
  ],
  ar: ["رقم تسجيل السفينة", "رقم ذيل الطائرة", "رقم وسم الماشية", "نداء محطة الراديو", "رقم تسجيل خلايا النحل"],
};

const DECOY_IDS = ["registration_no", "permit_no", "reference_no", "certificate_no"];

/** Small, seedable and good enough for shuffling a list. Not for anything secret. */
export function seededRandom(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}

export function pickDecoys(
  seed: string,
  language: string,
  onPage: readonly { id: string; label: string }[],
  idPrefix = "",
): Decoy[] {
  if (onPage.length === 0) return [];
  const random = seededRandom(seed);
  const pool = POOLS[language.toLowerCase().split("-")[0] ?? "en"] ?? POOLS.en!;
  const printed = onPage.map((f) => normalizeForMatch(f.label)).filter(Boolean);
  const usable = pool.filter((label) => {
    const candidate = normalizeForMatch(label);
    return !printed.some((p) => p.includes(candidate) || candidate.includes(p));
  });

  const taken = new Set(onPage.map((f) => f.id));
  const decoys: Decoy[] = [];
  const count = onPage.length >= 4 ? 2 : 1;
  while (decoys.length < count && usable.length > 0) {
    const [label] = usable.splice(Math.floor(random() * usable.length), 1);
    // The id looks like any other id, so it does not give the decoy away.
    const base = idPrefix + DECOY_IDS[Math.floor(random() * DECOY_IDS.length)]!;
    let id = base;
    for (let n = 2; taken.has(id); n++) id = `${base}_${n}`;
    taken.add(id);
    decoys.push({ id, label: label!, type: "text" });
  }
  return decoys;
}

/** Hides the decoys among the real fields, at positions fixed by the seed. */
export function mixIn<T>(seed: string, fields: readonly T[], decoys: readonly T[]): T[] {
  const random = seededRandom(`${seed}:order`);
  const mixed = [...fields];
  for (const decoy of decoys) mixed.splice(Math.floor(random() * (mixed.length + 1)), 0, decoy);
  return mixed;
}
