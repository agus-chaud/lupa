const PREFIJOS = [".lupa/", ".tours/"];

export function esArtefactoLupa(file: string): boolean {
  const path = file.replace(/\\/g, "/").replace(/^\.\//, "");
  if (path === ".lupa" || path === ".tours") return true;
  return PREFIJOS.some((prefix) => path.startsWith(prefix) || path.includes(`/${prefix}`));
}

export function sinArtefactosLupa(diff: string): string {
  if (!diff.trim()) return "";
  const parts = diff.split(/(?=^diff --git )/m);
  const kept = parts.filter((part) => {
    const header = part.match(/^diff --git a\/(.+?) b\/(.+)$/m);
    if (!header) return part.trim().length > 0 && !part.includes(".lupa/") && !part.includes(".tours/");
    return !esArtefactoLupa(header[1]) && !esArtefactoLupa(header[2]);
  });
  return kept.join("").trim() ? kept.join("") : "";
}
