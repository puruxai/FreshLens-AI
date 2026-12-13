export const CATEGORIES = [
  'Fruits',
  'Vegetables',
  'Dairy Products',
  'Meat & Poultry',
  'Seafood',
  'Bakery Products',
  'Packaged Foods',
  'Beverages',
];

export const FOOD_CATEGORY_CONSTANTS: Record<
  string,
  {
    ideal_temp: number;
    ideal_humidity: number;
    base_shelf_life: number;
    temp_sensitivity: number;
    humidity_sensitivity: number;
  }
> = {
  Fruits: { ideal_temp: 4.0, ideal_humidity: 90.0, base_shelf_life: 14.0, temp_sensitivity: 1.08, humidity_sensitivity: 1.02 },
  Vegetables: { ideal_temp: 4.0, ideal_humidity: 95.0, base_shelf_life: 10.0, temp_sensitivity: 1.09, humidity_sensitivity: 1.02 },
  'Dairy Products': { ideal_temp: 3.0, ideal_humidity: 50.0, base_shelf_life: 7.0, temp_sensitivity: 1.15, humidity_sensitivity: 1.01 },
  'Meat & Poultry': { ideal_temp: 0.0, ideal_humidity: 85.0, base_shelf_life: 5.0, temp_sensitivity: 1.18, humidity_sensitivity: 1.02 },
  Seafood: { ideal_temp: -1.0, ideal_humidity: 90.0, base_shelf_life: 3.0, temp_sensitivity: 1.22, humidity_sensitivity: 1.02 },
  'Bakery Products': { ideal_temp: 20.0, ideal_humidity: 40.0, base_shelf_life: 5.0, temp_sensitivity: 1.05, humidity_sensitivity: 1.08 },
  'Packaged Foods': { ideal_temp: 20.0, ideal_humidity: 45.0, base_shelf_life: 180.0, temp_sensitivity: 1.02, humidity_sensitivity: 1.01 },
  Beverages: { ideal_temp: 8.0, ideal_humidity: 50.0, base_shelf_life: 90.0, temp_sensitivity: 1.03, humidity_sensitivity: 1.0 },
};

export const PACKAGING_MODIFIERS: Record<string, number> = {
  'Vacuum Sealed': 2.5,
  'Modified Atmosphere Packaging (MAP)': 2.0,
  'Plastic Wrap': 1.2,
  'Plastic Jug': 1.1,
  'Cartboard Box': 1.0,
  None: 1.0,
};

export interface BatchType {
  id: string;
  batch_number: string;
  supplier_name: string;
  received_date: string;
}

export interface InventoryItemType {
  id: string;
  name: string;
  category: string;
  batch_id: string;
  batch?: BatchType;
  quantity: number;
  unit: string;
  packaging_type?: string;
  entry_date: string;
  expiry_date: string;
  status: string;
  storage_location?: string;
}

export interface ImageAnalysisType {
  id: string;
  item_id: string;
  filename: string;
  file_url?: string | null;
  freshness_score: number;
  color_degradation: number;
  texture_roughness: number;
  mold_detected: boolean;
  mold_confidence?: number | null;
  bruising_detected: boolean;
  bruising_confidence?: number | null;
  damage_detected: boolean;
  damage_confidence?: number | null;
  is_rule_based_estimate?: boolean;
  mold_detection_supported?: boolean;
  is_food_safety_check?: boolean;
  analysis_disclaimer?: string | null;
  analyzed_at: string;
}

export interface TrendPointType {
  timestamp: string;
  freshness_score: number;
  quality_classification: string;
}

export interface SimPredictionType {
  remainingDays: number;
  risk: string;
  recommendedTemp: number;
  recommendedHumidity: number;
  temp_impact: string;
  hum_impact: string;
  total_life_ideal: number;
  total_life_current: number;
}

export interface StorageReportType {
  item_id: string;
  warehouse_zone: string;
  compliance_status: string;
  temperature: number;
  humidity: number;
  air_circulation: string;
  light_exposure: string;
  temperature_deviation: number;
  humidity_deviation: number;
  recorded_at: string;
  recommendations: string[];
}

export interface StorageHistoryPointType {
  id: string;
  temperature: number;
  humidity: number;
  air_circulation: string;
  light_exposure: string;
  recorded_at: string;
}

export interface ScoringReportType {
  item_id: string;
  item_name: string;
  combined_health_score: number;
  quality_classification: string;
  confidence_score: number;
  recorded_at?: string;
  breakdown: {
    visual_score: number;
    storage_score: number;
    shelflife_score: number;
    age_score: number;
  };
}

export interface RecommendationsReportType {
  item_id: string;
  item_name: string;
  priority_level: string;
  storage_advisories: string[];
  consumption_advisories: string[];
  rotation_advisories: string[];
  waste_reduction_advisories: string[];
  quality_improvement_advisories: string[];
}

export interface NotificationItemType {
  id: string;
  title: string;
  message: string;
  type: string;
  is_read: boolean;
  created_at: string;
}

export interface NotificationPrefType {
  email_enabled: boolean;
  push_enabled: boolean;
  min_freshness_threshold: number;
  storage_alerts_enabled: boolean;
}

export interface ItemFormState {
  name: string;
  category: string;
  batch_id: string;
  quantity: number;
  unit: string;
  packaging_type: string;
  expiry_date: string;
  storage_location: string;
}

export interface BatchFormState {
  batch_number: string;
  supplier_name: string;
}

export interface StorageFormState {
  temperature: number;
  humidity: number;
  air_circulation: string;
  light_exposure: string;
}

export function getEnvironmentalDefaultsByLocation(location: string | undefined): [number, number] {
  const loc = (location || '').toLowerCase();
  if (loc.includes('freezer')) return [-18.0, 90.0];
  if (loc.includes('fridge') || loc.includes('cold') || loc.includes('refrigerat')) return [4.0, 85.0];
  if (loc.includes('cooler')) return [10.0, 80.0];
  return [20.0, 50.0];
}

export function runShelfLifePredictionKinetics(
  category: string,
  packaging: string,
  temperature: number,
  humidity: number,
  storageDurationDays: number,
  visualFreshnessScore = 100.0
): SimPredictionType {
  const consts = FOOD_CATEGORY_CONSTANTS[category] || FOOD_CATEGORY_CONSTANTS.Fruits;
  const kBase = 70.0 / consts.base_shelf_life;
  const pkgMod = PACKAGING_MODIFIERS[packaging] || 1.0;

  const tempDiff = temperature - consts.ideal_temp;
  const tempFactor = Math.pow(consts.temp_sensitivity, tempDiff);

  const humDiff = Math.abs(humidity - consts.ideal_humidity);
  const humFactor = Math.pow(consts.humidity_sensitivity, humDiff);

  const kEffective = Math.max(0.1, (kBase * tempFactor * humFactor) / pkgMod);
  const totalLifeCurrent = 70.0 / kEffective;
  const startingQuality = Math.min(100.0, Math.max(30.0, visualFreshnessScore));
  const remainingDays = Math.max(
    0.0,
    Math.max(0.0, (startingQuality - 30.0) / kEffective) - storageDurationDays
  );

  let risk = 'LOW';
  if (remainingDays < 2.0) risk = 'HIGH';
  else if (remainingDays < 5.0) risk = 'MEDIUM';

  let tempImpact = 'Optimal temperature maintenance.';
  if (tempDiff > 1.0) {
    tempImpact = `Temp is ${tempDiff.toFixed(1)}°C above ideal (${consts.ideal_temp}°C). Accelerates decay by ${((tempFactor - 1.0) * 100).toFixed(0)}%.`;
  } else if (tempDiff < -1.0) {
    tempImpact = `Temp is ${Math.abs(tempDiff).toFixed(1)}°C below ideal. Slows decay.`;
  }

  let humImpact = 'Optimal humidity levels.';
  if (humDiff > 5.0) {
    humImpact = `Humidity is ${humDiff.toFixed(1)}% off ideal (${consts.ideal_humidity}%). Accelerates decay by ${((humFactor - 1.0) * 100).toFixed(0)}%.`;
  }

  return {
    remainingDays: parseFloat(remainingDays.toFixed(1)),
    risk,
    recommendedTemp: consts.ideal_temp,
    recommendedHumidity: consts.ideal_humidity,
    temp_impact: tempImpact,
    hum_impact: humImpact,
    total_life_ideal: consts.base_shelf_life * pkgMod,
    total_life_current: parseFloat(totalLifeCurrent.toFixed(1)),
  };
}

export function getDecayFactor(entryDateStr: string, expiryDateStr: string, targetDate: Date): number {
  const entry = new Date(entryDateStr).getTime();
  const expiry = new Date(expiryDateStr).getTime();
  const target = targetDate.getTime();
  const total = expiry - entry;
  if (total <= 0) return 0.0;
  const factor = ((expiry - target) / total) * 100.0;
  return Math.max(0.0, Math.min(100.0, factor));
}

export function getBlendedFreshnessInfo(
  item: InventoryItemType,
  latestAnalysis: ImageAnalysisType | undefined,
  referenceMs: number
) {
  const decay = getDecayFactor(item.entry_date, item.expiry_date, new Date(referenceMs));
  let score = decay;
  if (latestAnalysis) {
    const m = latestAnalysis.mold_detected ? 1.0 : 0.0;
    const vs = latestAnalysis.freshness_score;
    const b = latestAnalysis.color_degradation;
    const r = latestAnalysis.texture_roughness;
    const br = latestAnalysis.bruising_detected ? 1.0 : 0.0;
    const d = latestAnalysis.damage_detected ? 1.0 : 0.0;
    score = (1.0 - m) * (0.4 * vs + 0.6 * decay - b * 20.0 - r * 15.0 - br * 10.0 - d * 10.0);
    score = Math.max(0.0, Math.min(100.0, score));
  }

  let classification = 'Fresh';
  let colorClass = 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20';
  if (score >= 85.0) {
    classification = 'Fresh';
    colorClass = 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20';
  } else if (score >= 70.0) {
    classification = 'Good';
    colorClass = 'bg-green-500/10 text-green-400 border-green-500/20';
  } else if (score >= 50.0) {
    classification = 'Acceptable';
    colorClass = 'bg-amber-500/10 text-amber-500 border-amber-500/20';
  } else if (score >= 30.0) {
    classification = 'Near Spoilage';
    colorClass = 'bg-orange-500/10 text-orange-400 border-orange-500/20';
  } else {
    classification = 'Spoiled';
    colorClass = 'bg-rose-500/10 text-rose-400 border-rose-500/20 font-black';
  }

  return {
    score: parseFloat(score.toFixed(1)),
    classification,
    colorClass,
    spoilageProbability: parseFloat((100.0 - score).toFixed(1)),
  };
}

export function getDynamicRemainingShelfLife(
  item: InventoryItemType,
  latestAnalysis: ImageAnalysisType | undefined,
  referenceMs: number
): SimPredictionType {
  const [defTemp, defHum] = getEnvironmentalDefaultsByLocation(item.storage_location);
  const elapsed = (referenceMs - new Date(item.entry_date).getTime()) / (1000 * 60 * 60 * 24);
  const visualScore = latestAnalysis ? latestAnalysis.freshness_score : 100.0;
  return runShelfLifePredictionKinetics(
    item.category,
    item.packaging_type || 'None',
    defTemp,
    defHum,
    Math.max(0, elapsed),
    visualScore
  );
}

export function hasFefoOverride(
  item: InventoryItemType,
  latestAnalysis: ImageAnalysisType | undefined,
  referenceMs: number
): boolean {
  const calendarDays = (new Date(item.expiry_date).getTime() - referenceMs) / (1000 * 3600 * 24);
  const pred = getDynamicRemainingShelfLife(item, latestAnalysis, referenceMs);
  return pred.remainingDays < calendarDays - 1.5;
}
