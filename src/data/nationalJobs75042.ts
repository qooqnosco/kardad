import rawDataset from "./national-jobs-75042.json";
import { toEnglishDigits } from "../utils/validation";

export type EducationLevel =
  | "پایان ابتدایی"
  | "پایان راهنمایی"
  | "دیپلم"
  | "فوق دیپلم"
  | "مقاطع بالاتر";

export interface NationalJobQualification {
  education: EducationLevel;
  experience_years: number;
}

export interface NationalJobSector {
  id: string;
  name: string;
  count: number;
}

export interface NationalJobRecord {
  id: number;
  sector_id: string;
  sector: string;
  row: number;
  title: string;
  group: number;
  qualifications: NationalJobQualification[];
}

export interface NationalJobsMetadata {
  source: string;
  total_jobs: number;
  sectors_count: number;
  legal_notes: string[];
  qualification_logic: string;
}

export interface NationalJobsDataset {
  metadata: NationalJobsMetadata;
  sectors: NationalJobSector[];
  jobs: NationalJobRecord[];
}

export const nationalJobs75042: NationalJobsDataset = rawDataset as NationalJobsDataset;

export const EDUCATION_LEVELS: readonly EducationLevel[] = [
  "پایان ابتدایی",
  "پایان راهنمایی",
  "دیپلم",
  "فوق دیپلم",
  "مقاطع بالاتر",
] as const;

export const EDUCATION_RANK: Record<EducationLevel, number> = {
  "پایان ابتدایی": 1,
  "پایان راهنمایی": 2,
  "دیپلم": 3,
  "فوق دیپلم": 4,
  "مقاطع بالاتر": 5,
};

export const JOB_GROUPS: readonly number[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13] as const;

export const ALL_JOB_GROUPS: readonly number[] = [
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20,
] as const;

const faNumberFormatter = new Intl.NumberFormat("fa-IR");

export function formatFaNumber(value: number): string {
  return faNumberFormatter.format(value);
}

export function normalizePersianSearch(input: string): string {
  return toEnglishDigits(input)
    .replace(/ي/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/ة/g, "ه")
    .replace(/ؤ/g, "و")
    .replace(/[إأآ]/g, "ا")
    .replace(/[\u200c\u200d\u064b-\u065f]/g, " ")
    .replace(/[-–—/()،,]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function extractJobFamilyBase(title: string): string {
  const withoutParens = title.replace(/\s*\([^)]*\)\s*/g, " ").trim();
  const base = withoutParens.replace(/\s*[-–—]\s*[۰-۹0-9]+\s*$/, "").trim();
  return normalizePersianSearch(base);
}

export function formatSingleQualification(qualification: NationalJobQualification): string {
  if (qualification.experience_years <= 0) {
    return `${qualification.education} (بدون سابقه)`;
  }
  return `${qualification.education} + ${formatFaNumber(qualification.experience_years)} سال سابقه`;
}

export function formatQualificationsSummary(qualifications: readonly NationalJobQualification[]): string {
  return qualifications.map(formatSingleQualification).join("  یا  ");
}

export interface QualificationMatchResult {
  qualified: boolean;
  matchedIndices: number[];
  hint: string;
}

export function evaluateJobQualification(
  qualifications: readonly NationalJobQualification[],
  workerEducation: EducationLevel,
  workerExperienceYears: number,
): QualificationMatchResult {
  const workerRank = EDUCATION_RANK[workerEducation];
  const matchedIndices: number[] = [];

  qualifications.forEach((condition, index) => {
    const reqRank = EDUCATION_RANK[condition.education];
    if (workerRank >= reqRank && workerExperienceYears >= condition.experience_years) {
      matchedIndices.push(index);
    }
  });

  if (matchedIndices.length > 0) {
    return {
      qualified: true,
      matchedIndices,
      hint: "واجد شرایط احراز",
    };
  }

  // Find closest experience shortfall among conditions achievable with current education
  let minYearsShort: number | null = null;
  for (const condition of qualifications) {
    const reqRank = EDUCATION_RANK[condition.education];
    if (workerRank >= reqRank) {
      const diff = condition.experience_years - workerExperienceYears;
      if (diff > 0 && (minYearsShort === null || diff < minYearsShort)) {
        minYearsShort = diff;
      }
    }
  }

  if (minYearsShort !== null) {
    return {
      qualified: false,
      matchedIndices,
      hint: `${formatFaNumber(minYearsShort)} سال کسری سابقه`,
    };
  }

  // Otherwise minimum education required is higher than worker's current education
  let minRequiredEdu: EducationLevel = qualifications[0].education;
  for (const condition of qualifications) {
    if (EDUCATION_RANK[condition.education] < EDUCATION_RANK[minRequiredEdu]) {
      minRequiredEdu = condition.education;
    }
  }

  return {
    qualified: false,
    matchedIndices,
    hint: `حداقل مدرک: ${minRequiredEdu}`,
  };
}

export function buildJobCitationText(
  job: Pick<NationalJobRecord, "title" | "sector" | "row" | "group" | "qualifications">,
  isCustom = false,
): string {
  const reference = isCustom
    ? "ثبت دستی در بانک مشاغل سامانه کارداد"
    : "دستورالعمل شماره ۷۵۰۴۲ مورخ ۱۳۸۵/۰۶/۲۱ وزارت کار و امور اجتماعی";
  return `شغل «${job.title}» | بخش: ${job.sector} (ردیف ${formatFaNumber(job.row)}) | گروه شغلی: ${formatFaNumber(job.group)} | شرایط احراز: ${formatQualificationsSummary(job.qualifications)} | مرجع: ${reference}`;
}
