import { STRINGS } from "../strings.fr.js";

export function validateSqlFile(file) {
  if (!file) return "";
  if (!file.name.toLowerCase().endsWith(".sql")) return STRINGS.errors.extension;
  if (file.size === 0) return STRINGS.errors.empty;
  if (file.size > 524_288_000) return STRINGS.errors.tooLarge;
  return "";
}

export function useFileValidator() {
  return { validate: validateSqlFile };
}
