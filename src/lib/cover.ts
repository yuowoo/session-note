import { rpc } from "./api";
import type { Card } from "./model";

const cache = new Map<string, Promise<string>>();

export function coverSource(card: Card): Promise<string> {
  const fallback = "/art/" + card.art + ".webp";
  const revision = card.cover_revision;
  if (!revision) return Promise.resolve(fallback);
  const hit = cache.get(revision);
  if (hit) return hit;
  const result = rpc<string | null>("scenario_cover", { s: card.id, revision_in: revision })
    .then(bytes => bytes ? "data:image/webp;base64," + bytes : fallback)
    .catch(() => { cache.delete(revision); return fallback; });
  if (cache.size >= 24) cache.delete(cache.keys().next().value!);
  cache.set(revision, result);
  return result;
}

export async function prepareCover(file: File): Promise<string> {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 10 * 1024 * 1024)
    throw Error("10MB 이하의 JPG, PNG 또는 WebP 이미지를 선택해 주세요.");
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    let edge = 1400;
    while (edge >= 350) {
      const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) break;
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const url = canvas.toDataURL("image/webp", 0.84);
      if (url.startsWith("data:image/webp;base64,") && url.length - 23 <= 699048)
        return url;
      edge = Math.floor(edge * 0.75);
    }
    throw Error("이미지를 변환할 수 없어요. 다른 이미지를 선택해 주세요.");
  } finally { bitmap.close(); }
}
