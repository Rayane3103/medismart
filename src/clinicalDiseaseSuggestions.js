/**
 * Canonical disease labels for antecedents autocomplete.
 * Wording is aligned with dashboard_cardio_stats() text matching (backend/main.py).
 */

export const DISEASE_SUGGESTIONS = [
  // —— Cardiovasculaire (charge clinique) ——
  { label: "Hypertension artérielle", category: "Cardio", aliases: ["HTA", "Hypertendu"] },
  { label: "HTA", category: "Cardio", aliases: ["Hypertension"] },
  { label: "Diabète type 1", category: "Métabolique", aliases: ["DT1", "Diabete type 1"] },
  { label: "Diabète type 2", category: "Métabolique", aliases: ["DT2", "Diabete type 2"] },
  { label: "Diabète", category: "Métabolique", aliases: ["Diabete"] },
  { label: "Infarctus du myocarde", category: "Cardio", aliases: ["IDM", "Infarctus"] },
  { label: "Angine de poitrine", category: "Cardio", aliases: ["Angor", "Angine stable"] },
  { label: "Maladie coronarienne", category: "Cardio", aliases: ["Coronaropathie", "CAD"] },
  { label: "Pontage coronarien", category: "Cardio", aliases: ["Bypass coronarien", "Pontage"] },
  { label: "Angioplastie coronarienne", category: "Cardio", aliases: ["Angioplastie", "Stent coronarien"] },
  { label: "Insuffisance cardiaque", category: "Cardio", aliases: ["ICC", "IC", "Insuffisance cardiaque chronique"] },
  { label: "Fibrillation auriculaire", category: "Cardio", aliases: ["ACFA", "FA", "Fibrillation atriale"] },
  { label: "Flutter auriculaire", category: "Cardio", aliases: ["Flutter"] },
  { label: "Accident vasculaire cérébral", category: "Cardio", aliases: ["AVC", "AIT", "Stroke"] },
  { label: "Athérome", category: "Cardio", aliases: ["Athérosclérose", "Arteriopathie"] },
  { label: "Maladie vasculaire périphérique", category: "Cardio", aliases: ["Arteriopathie obliterante", "AOMI"] },
  { label: "Valvulopathie mitrale", category: "Cardio", aliases: ["Insuffisance mitrale", "Rétrécissement mitral"] },
  { label: "Valvulopathie aortique", category: "Cardio", aliases: ["Insuffisance aortique", "Rétrécissement aortique"] },
  { label: "Cardiomyopathie", category: "Cardio", aliases: ["Myocardiopathie"] },
  { label: "Péricardite", category: "Cardio" },
  { label: "Endocardite", category: "Cardio" },
  { label: "Hypertension pulmonaire", category: "Cardio" },
  { label: "Embolie pulmonaire", category: "Cardio", aliases: ["EP"] },
  { label: "Dissection aortique", category: "Cardio" },
  { label: "Anévrisme aortique", category: "Cardio", aliases: ["Anevrisme"] },
  { label: "Tachycardie", category: "Cardio" },
  { label: "Bradycardie", category: "Cardio" },
  { label: "Bloc auriculo-ventriculaire", category: "Cardio", aliases: ["BAV"] },
  { label: "Syndrome coronarien aigu", category: "Cardio", aliases: ["SCA"] },

  // —— Métabolique / rein ——
  { label: "Dyslipidémie", category: "Métabolique", aliases: ["Hypercholestérolémie", "Hypertriglycéridémie"] },
  { label: "Obésité", category: "Métabolique" },
  { label: "Syndrome métabolique", category: "Métabolique" },
  { label: "Insuffisance rénale chronique", category: "Métabolique", aliases: ["IRC", "Néphropathie"] },
  { label: "Hyperuricémie", category: "Métabolique", aliases: ["Goutte"] },
  { label: "Hypothyroïdie", category: "Métabolique" },
  { label: "Hyperthyroïdie", category: "Métabolique" },

  // —— Respiratoire ——
  { label: "Asthme", category: "Respiratoire" },
  { label: "BPCO", category: "Respiratoire", aliases: ["Bronchopneumopathie chronique obstructive"] },
  { label: "Insuffisance respiratoire chronique", category: "Respiratoire" },
  { label: "Apnée du sommeil", category: "Respiratoire", aliases: ["SAOS"] },
  { label: "Tuberculose pulmonaire", category: "Respiratoire", aliases: ["Tuberculose"] },

  // —— Digestif / foie ——
  { label: "Reflux gastro-œsophagien", category: "Digestif", aliases: ["RGO"] },
  { label: "Ulcère gastrique", category: "Digestif" },
  { label: "Maladie de Crohn", category: "Digestif" },
  { label: "Rectocolite hémorragique", category: "Digestif", aliases: ["RCH"] },
  { label: "Cirrhose hépatique", category: "Digestif", aliases: ["Cirrhose"] },
  { label: "Hépatite B", category: "Digestif" },
  { label: "Hépatite C", category: "Digestif" },
  { label: "Lithiase biliaire", category: "Digestif", aliases: ["Calculs biliaires"] },

  // —— Neurologique / psychiatrique ——
  { label: "Épilepsie", category: "Neurologie" },
  { label: "Parkinson", category: "Neurologie", aliases: ["Maladie de Parkinson"] },
  { label: "Alzheimer", category: "Neurologie", aliases: ["Démence"] },
  { label: "Migraine", category: "Neurologie" },
  { label: "Dépression", category: "Psychiatrie" },
  { label: "Anxiété", category: "Psychiatrie", aliases: ["Trouble anxieux"] },

  // —— Hématologie / immunologie ——
  { label: "Anémie", category: "Hématologie" },
  { label: "Thrombose veineuse profonde", category: "Hématologie", aliases: ["TVP"] },
  { label: "Allergie médicamenteuse", category: "Allergie", aliases: ["Allergie"] },
  { label: "Allergie aux pénicillines", category: "Allergie" },
  { label: "Lupus érythémateux", category: "Immunologie", aliases: ["Lupus"] },
  { label: "Polyarthrite rhumatoïde", category: "Immunologie", aliases: ["PR"] },

  // —— Oncologie ——
  { label: "Cancer du sein", category: "Oncologie" },
  { label: "Cancer du poumon", category: "Oncologie" },
  { label: "Cancer colorectal", category: "Oncologie" },
  { label: "Cancer de la prostate", category: "Oncologie" },
  { label: "Leucémie", category: "Oncologie" },

  // —— Chirurgical (antécédents chirurgicaux) ——
  { label: "Appendicectomie", category: "Chirurgie" },
  { label: "Cholécystectomie", category: "Chirurgie" },
  { label: "Césarienne", category: "Chirurgie" },
  { label: "Hystérectomie", category: "Chirurgie" },
  { label: "Prothèse de hanche", category: "Chirurgie" },
  { label: "Prothèse du genou", category: "Chirurgie" },
  { label: "Thyroïdectomie", category: "Chirurgie" },
  { label: "Néphrectomie", category: "Chirurgie" },
  { label: "Splénectomie", category: "Chirurgie" },
  { label: "Pose de pacemaker", category: "Chirurgie", aliases: ["Pacemaker", "Stimulateur cardiaque"] },
  { label: "Remplacement valvulaire", category: "Chirurgie" },

  // —— Gynéco-obstétrique ——
  { label: "Grossesse extra-utérine", category: "Gynéco" },
  { label: "Fausses couches à répétition", category: "Gynéco" },
  { label: "Ménopause", category: "Gynéco" },
  { label: "Syndrome des ovaires polykystiques", category: "Gynéco", aliases: ["SOPK"] },
  { label: "Endométriose", category: "Gynéco" },
  { label: "Fibrome utérin", category: "Gynéco" },

  // —— Familial ——
  { label: "Antécédents familiaux cardiaques", category: "Familial", aliases: ["ATCD familiaux cardio"] },
  { label: "Antécédents familiaux de diabète", category: "Familial" },
  { label: "Antécédents familiaux de cancer", category: "Familial" },
  { label: "Antécédents familiaux d'AVC", category: "Familial" },

  // —— Autres fréquents ——
  { label: "Tabagisme actif", category: "Mode de vie", aliases: ["Fumeur"] },
  { label: "Tabagisme sevré", category: "Mode de vie" },
  { label: "Alcoolisme", category: "Mode de vie" },
  { label: "VIH", category: "Infectieux", aliases: ["SIDA"] },
  { label: "Hépatite virale", category: "Infectieux" },
  { label: "Glaucome", category: "Ophtalmologie" },
  { label: "Cataracte", category: "Ophtalmologie" },
  { label: "Psoriasis", category: "Dermatologie" },
  { label: "Eczéma", category: "Dermatologie" },
];

function normalizeSearch(text) {
  return String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function scoreMatch(query, disease) {
  const q = normalizeSearch(query);
  if (!q || q.length < 2) return -1;
  const label = normalizeSearch(disease.label);
  const aliases = (disease.aliases || []).map(normalizeSearch);
  let best = -1;
  if (label.startsWith(q)) best = Math.max(best, 100 + (q.length / label.length));
  else if (label.includes(q)) best = Math.max(best, 70);
  for (const alias of aliases) {
    if (alias.startsWith(q)) best = Math.max(best, 90);
    else if (alias.includes(q)) best = Math.max(best, 60);
  }
  return best;
}

/** @param {string} query @param {number} [limit] */
export function filterDiseaseSuggestions(query, limit = 12) {
  const q = String(query || "").trim();
  if (normalizeSearch(q).length < 2) return [];
  return DISEASE_SUGGESTIONS
    .map((d) => ({ disease: d, score: scoreMatch(q, d) }))
    .filter((x) => x.score >= 0)
    .sort((a, b) => b.score - a.score || a.disease.label.localeCompare(b.disease.label, "fr"))
    .slice(0, limit)
    .map((x) => x.disease);
}
