/**
 * The agency's own vocabulary - shapes both the API and the panel speak.
 *
 * Money crosses the wire as a `number` of rupees. It is `Decimal(14,2)` in Postgres and
 * converted at the edge of the API, because a JSON number holds rupee amounts far beyond
 * anything this agency will bill, and a Decimal instance does not survive JSON.
 */

export const DOCTOR_SCHEME_STATUSES = ['ACTIVE', 'ACHIEVED', 'CLOSED', 'CANCELLED'] as const;
export type DoctorSchemeStatus = (typeof DOCTOR_SCHEME_STATUSES)[number];

export interface Salesperson {
  id: string;
  name: string;
  mobile: string;
  zone: string;
  userId: string | null;
  isActive: boolean;
  /** Filled in by list endpoints that count them; absent elsewhere. */
  doctorCount?: number;
}

export interface Doctor {
  id: string;
  code: string | null;
  name: string;
  clinic: string;
  area: string;
  mobile: string;
  salespersonId: string;
  salespersonName?: string;
  isActive: boolean;
  /** The doctor's current scheme, when they have joined one. */
  currentScheme?: DoctorSchemeSummary | null;
}

export interface Scheme {
  id: string;
  name: string;
  targetAmount: number;
  details: string;
  startDate: string;
  endDate: string;
  isActive: boolean;
  joinedDoctorCount?: number;
}

export interface DoctorSchemeSummary {
  id: string;
  schemeId: string;
  schemeName: string;
  targetAmount: number;
  details: string;
  startDate: string;
  endDate: string;
  joinedAt: string;
  /** Business done before this system, counted toward the target. */
  openingAmount: number;
  status: DoctorSchemeStatus;
}

export interface Medicine {
  id: string;
  name: string;
  pcs: string;
  mrp: number;
  netRate: number;
  hsnCode: string | null;
  isActive: boolean;
}

export interface SaleItem {
  id: string;
  medicineId: string;
  medicineName?: string;
  pcs?: string;
  qty: number;
  mrp: number;
  netRate: number;
  lineTotal: number;
}

export interface Sale {
  id: string;
  invoiceNo: string;
  invoiceDate: string;
  doctorId: string;
  doctorName?: string;
  salespersonId: string;
  salespersonName?: string;
  remark: string | null;
  netTotal: number;
  items: SaleItem[];
}

export interface SaveSaleInput {
  invoiceDate: string;
  doctorId: string;
  remark?: string;
  items: Array<{
    medicineId: string;
    qty: number;
    /** Defaults to the medicine master's net rate when left out. */
    netRate?: number;
  }>;
}

/**
 * One doctor's line on the dashboard. `achieved` is computed, never stored - see
 * `schemeProgress` in @bpa/shared and the note in CLAUDE.md.
 */
export interface DoctorProgress {
  doctorId: string;
  doctorName: string;
  clinic: string;
  area: string;
  schemeId: string | null;
  schemeName: string | null;
  targetAmount: number;
  achieved: number;
  percent: number;
  remaining: number;
  isAchieved: boolean;
}

export interface SalespersonProgress {
  salespersonId: string;
  salespersonName: string;
  zone: string;
  doctors: DoctorProgress[];
  totalTarget: number;
  totalAchieved: number;
  percent: number;
}

export interface DashboardSummary {
  /** Cumulative achieved across every enrolled doctor the filters leave in. */
  totalSchemeSales: number;
  enrolledDoctors: number;
  activeSchemes: number;
  achievedCount: number;
  trackedCount: number;
  groups: SalespersonProgress[];
  /**
   * Active doctors with no scheme. Not one of the mockup's four tiles, but the one number
   * that shows there is work to do - an unenrolled doctor is otherwise invisible on a
   * dashboard that only lists enrolled ones.
   */
  unenrolledDoctors: number;
  /** How many salesperson groups the figures above are spread across. */
  salespersonCount: number;
}
