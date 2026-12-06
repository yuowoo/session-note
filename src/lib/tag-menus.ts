const builtIn = new Map([["긍정", "좋았던 점"], ["부정", "아쉬운 점"], ["중립", "그 밖에"]]);

export function menuLabel(kind: string) {
  return builtIn.get(kind) ?? kind;
}

export function orderedMenus(kinds: string[]) {
  const used = new Set(kinds);
  return [...builtIn.keys()].filter(k => used.has(k)).concat(
    [...used].filter(k => !builtIn.has(k)).sort((a, b) => a.localeCompare(b, "ko"))
  );
}
