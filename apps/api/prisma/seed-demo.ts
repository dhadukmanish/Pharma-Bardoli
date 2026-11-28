/**
 * Sample data, taken from the client's signed-off mockup, for developing against and for
 * showing them the panel working.
 *
 *   npm run db:seed:demo --workspace=apps/api
 *
 * Separate from `seed.ts` on purpose: production is seeded with the foundation only, and
 * this refuses to run when NODE_ENV is production so it cannot be run there by reflex.
 * Idempotent - it keys everything off names and skips what already exists.
 *
 * WHERE IT DEPARTS FROM THE MOCKUP, DELIBERATELY: the mockup stored each doctor's
 * `achieved` as a number and its own sample data contradicted it (Dr. 2 showed 75,000
 * achieved against a ledger holding 31,000). Here there is nothing to contradict - the
 * sales below are real invoices, and every achieved figure on the dashboard is their sum.
 * The quantities were chosen to land near the mockup's intended totals, which is why they
 * are not round numbers.
 */

import { PrismaClient } from '@prisma/client';
import { fiscalYearOf } from '@bpa/shared';
import { nextDocumentNumber } from '../src/lib/sequence';

const prisma = new PrismaClient();

const ORG_CODE = 'BPA';

const step = (msg: string) => console.log(`\n== ${msg}`);
const done = (msg: string) => console.log(`   ${msg}`);

// The scheme year the client is running. April to March, like every Indian FY.
const FY_START = new Date('2026-04-01T00:00:00Z');
const FY_END = new Date('2027-03-31T00:00:00Z');

const SALESPERSONS = [
  { name: 'Chirag Desai', mobile: '9825144120', zone: 'Bardoli Town & Station Road' },
  { name: 'Mehul Parmar', mobile: '9879533219', zone: 'Kadod / Madhi Route' },
  { name: 'Nilesh Gamit', mobile: '9909078112', zone: 'Vyara / Valod Route' },
];

const SCHEMES = [
  {
    name: 'Scheme 1 - Goa Trip Offer',
    targetAmount: 100000,
    details:
      'Achieve Rs 1,00,000 net medicine purchase and get a 3 Nights / 4 Days Goa Deluxe trip with flight and stay.',
  },
  {
    name: 'Scheme 2 - Kashmir Family Tour',
    targetAmount: 150000,
    details:
      'Achieve Rs 1,50,000 net medicine purchase and get a 5 Nights / 6 Days Kashmir couple package.',
  },
  {
    name: 'Scheme 3 - 5g Gold Coin Bonanza',
    targetAmount: 50000,
    details: 'Achieve Rs 50,000 net medicine purchase and receive a 24K 5-gram certified gold coin.',
  },
];

const MEDICINES = [
  { name: 'Augmentin 625 Duo', pcs: '10x10 Tabs', mrp: 223.0, netRate: 170.0 },
  { name: 'Pan-D Capsule', pcs: '10x15 Caps', mrp: 210.0, netRate: 155.0 },
  { name: 'Azithral 500 Tablet', pcs: '20x5 Tabs', mrp: 132.0, netRate: 98.0 },
  { name: 'Telma 40 Tablet', pcs: '10x15 Tabs', mrp: 245.0, netRate: 185.0 },
  { name: 'Dolo 650 Tablet', pcs: '15x15 Tabs', mrp: 33.5, netRate: 24.0 },
  { name: 'Montair LC Tablet', pcs: '10x15 Tabs', mrp: 218.0, netRate: 162.0 },
  { name: 'Cefixime 200 DT', pcs: '10x10 Tabs', mrp: 115.0, netRate: 82.0 },
];

const DOCTORS = [
  {
    code: 'D001',
    name: 'Dr. Rajesh Patel',
    clinic: 'Shreeji Multispeciality Hospital',
    area: 'Station Road, Bardoli',
    mobile: '9825011223',
    salesperson: 'Chirag Desai',
    scheme: 'Scheme 1 - Goa Trip Offer',
  },
  {
    code: 'D002',
    name: 'Dr. Sneha Joshi',
    clinic: 'Matruchhaya Maternity & Surgical',
    area: 'Sardar Baug, Bardoli',
    mobile: '9825488990',
    salesperson: 'Chirag Desai',
    scheme: 'Scheme 1 - Goa Trip Offer',
  },
  {
    code: 'D003',
    name: 'Dr. Amit Shah',
    clinic: 'LifeCare Heart & Diabetes Clinic',
    area: 'Madhi Road, Kadod',
    mobile: '9879055441',
    salesperson: 'Mehul Parmar',
    scheme: 'Scheme 2 - Kashmir Family Tour',
  },
  {
    code: 'D004',
    name: 'Dr. Kiran Chaudhari',
    clinic: 'Suryapur Children Hospital',
    area: 'Valod Main Road',
    mobile: '9925166778',
    salesperson: 'Nilesh Gamit',
    scheme: 'Scheme 1 - Goa Trip Offer',
  },
  {
    code: 'D005',
    name: 'Dr. Pooja Desai',
    clinic: 'Arogya Skin & General Clinic',
    area: 'Vyara Highway',
    mobile: '9898234129',
    salesperson: 'Nilesh Gamit',
    scheme: 'Scheme 3 - 5g Gold Coin Bonanza',
  },
];

/**
 * One entry per invoice. Multi-line on purpose - a single-medicine invoice would not
 * exercise the Sale/SaleItem split the client asked for.
 *
 * The totals these come to: Dr. Rajesh 50,000 of 1,00,000 · Dr. Sneha 74,900 of 1,00,000 ·
 * Dr. Amit 44,970 of 1,50,000 · Dr. Kiran 1,00,144 of 1,00,000 (target reached) ·
 * Dr. Pooja 20,094 of 50,000. Between them they cover an empty bar, a half bar, a nearly
 * full one and a completed one, which is what the dashboard needs to be worth looking at.
 */
const INVOICES: Array<{
  doctor: string;
  date: string;
  remark: string;
  lines: Array<{ medicine: string; qty: number }>;
}> = [
  {
    doctor: 'D001',
    date: '2026-10-12',
    remark: 'Scheme 1 initial order',
    lines: [
      { medicine: 'Augmentin 625 Duo', qty: 150 },
      { medicine: 'Telma 40 Tablet', qty: 100 },
      { medicine: 'Dolo 650 Tablet', qty: 250 },
    ],
  },
  {
    doctor: 'D002',
    date: '2026-10-18',
    remark: 'Monthly stock order',
    lines: [
      { medicine: 'Pan-D Capsule', qty: 200 },
      { medicine: 'Montair LC Tablet', qty: 150 },
    ],
  },
  {
    doctor: 'D002',
    date: '2026-11-14',
    remark: 'Goa trip scheme fast-track',
    lines: [{ medicine: 'Azithral 500 Tablet', qty: 200 }],
  },
  {
    doctor: 'D003',
    date: '2026-11-02',
    remark: 'Cardiac and antibiotic order',
    lines: [
      { medicine: 'Telma 40 Tablet', qty: 150 },
      { medicine: 'Cefixime 200 DT', qty: 210 },
    ],
  },
  {
    doctor: 'D004',
    date: '2026-09-28',
    remark: 'Quarterly bulk order',
    lines: [
      { medicine: 'Augmentin 625 Duo', qty: 300 },
      { medicine: 'Pan-D Capsule', qty: 200 },
    ],
  },
  {
    doctor: 'D004',
    date: '2026-11-20',
    remark: 'Target completion order',
    lines: [{ medicine: 'Montair LC Tablet', qty: 112 }],
  },
  {
    doctor: 'D005',
    date: '2026-11-08',
    remark: 'Clinic monthly requirement',
    lines: [
      { medicine: 'Azithral 500 Tablet', qty: 100 },
      { medicine: 'Dolo 650 Tablet', qty: 200 },
      { medicine: 'Cefixime 200 DT', qty: 67 },
    ],
  },
];

const main = async () => {
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'This is the demo seed and NODE_ENV is production. Run `npm run db:seed` for the foundation only.',
    );
  }

  console.log('Bardoli Pharma CRM - demo data from the signed-off mockup');

  const org = await prisma.organization.findUnique({ where: { code: ORG_CODE } });
  if (!org) throw new Error('No organization yet. Run `npm run db:seed` first.');
  const organizationId = org.id;

  step('salespersons');
  const spByName = new Map<string, string>();
  for (const sp of SALESPERSONS) {
    const found = await prisma.salesperson.findFirst({
      where: { organizationId, name: sp.name, deletedAt: null },
    });
    const row = found ?? (await prisma.salesperson.create({ data: { organizationId, ...sp } }));
    spByName.set(sp.name, row.id);
    done(`${sp.name} - ${sp.zone}`);
  }

  step('schemes');
  const schemeByName = new Map<string, string>();
  for (const s of SCHEMES) {
    const row = await prisma.scheme.upsert({
      where: { organizationId_name: { organizationId, name: s.name } },
      update: {},
      create: { organizationId, ...s, startDate: FY_START, endDate: FY_END },
    });
    schemeByName.set(s.name, row.id);
    done(`${s.name} - target ${s.targetAmount}`);
  }

  step('medicines');
  const medByName = new Map<string, { id: string; mrp: number; netRate: number }>();
  for (const m of MEDICINES) {
    const row = await prisma.medicine.upsert({
      where: { organizationId_name: { organizationId, name: m.name } },
      update: {},
      create: { organizationId, ...m },
    });
    medByName.set(m.name, { id: row.id, mrp: Number(row.mrp), netRate: Number(row.netRate) });
    done(`${m.name} - net ${m.netRate}`);
  }

  step('doctors and their chosen schemes');
  const docByCode = new Map<string, { id: string; salespersonId: string }>();
  for (const d of DOCTORS) {
    const salespersonId = spByName.get(d.salesperson);
    if (!salespersonId) throw new Error(`No salesperson ${d.salesperson}`);

    const doctor = await prisma.doctor.upsert({
      where: { organizationId_code: { organizationId, code: d.code } },
      update: {},
      create: {
        organizationId,
        code: d.code,
        name: d.name,
        clinic: d.clinic,
        area: d.area,
        mobile: d.mobile,
        salespersonId,
      },
    });
    docByCode.set(d.code, { id: doctor.id, salespersonId });

    const schemeId = schemeByName.get(d.scheme);
    if (!schemeId) throw new Error(`No scheme ${d.scheme}`);
    await prisma.doctorScheme.upsert({
      where: { doctorId_schemeId: { doctorId: doctor.id, schemeId } },
      update: {},
      create: { organizationId, doctorId: doctor.id, schemeId, status: 'ACTIVE' },
    });

    done(`${d.name} (${d.code}) -> ${d.scheme}`);
  }

  step('sales');
  const existingSales = await prisma.sale.count({ where: { organizationId } });
  if (existingSales > 0) {
    done(`${existingSales} invoices already here - skipped`);
  } else {
    for (const inv of INVOICES) {
      const doctor = docByCode.get(inv.doctor);
      if (!doctor) throw new Error(`No doctor ${inv.doctor}`);

      const invoiceDate = new Date(`${inv.date}T00:00:00Z`);

      const lines = inv.lines.map((l) => {
        const med = medByName.get(l.medicine);
        if (!med) throw new Error(`No medicine ${l.medicine}`);
        return {
          medicineId: med.id,
          qty: l.qty,
          mrp: med.mrp,
          netRate: med.netRate,
          lineTotal: Number((l.qty * med.netRate).toFixed(2)),
        };
      });

      const netTotal = Number(lines.reduce((sum, l) => sum + l.lineTotal, 0).toFixed(2));

      // Numbering and the invoice in one transaction, exactly as the real save will do it.
      await prisma.$transaction(async (tx) => {
        const invoiceNo = await nextDocumentNumber(tx, {
          organizationId,
          prefix: 'INV',
          fiscalYear: fiscalYearOf(invoiceDate),
        });

        await tx.sale.create({
          data: {
            organizationId,
            invoiceNo,
            invoiceDate,
            doctorId: doctor.id,
            // Copied from the doctor now, not joined later - reassigning a doctor to
            // another MR must not move this sale's credit with them.
            salespersonId: doctor.salespersonId,
            remark: inv.remark,
            netTotal,
            items: { create: lines },
          },
        });

        done(`${invoiceNo} - ${inv.doctor}, ${lines.length} line(s), ${netTotal}`);
      });
    }
  }

  step('what the dashboard will show');
  for (const d of DOCTORS) {
    const doctor = docByCode.get(d.code)!;
    const agg = await prisma.saleItem.aggregate({
      _sum: { lineTotal: true },
      where: {
        sale: {
          organizationId,
          doctorId: doctor.id,
          deletedAt: null,
          invoiceDate: { gte: FY_START, lte: FY_END },
        },
      },
    });
    const achieved = Number(agg._sum.lineTotal ?? 0);
    const target = SCHEMES.find((s) => s.name === d.scheme)!.targetAmount;
    const pct = Math.round((achieved / target) * 100);
    done(
      `${d.name.padEnd(22)} ${String(achieved).padStart(9)} / ${String(target).padStart(7)}  ${String(pct).padStart(3)}%${achieved >= target ? '  TARGET REACHED' : ''}`,
    );
  }

  console.log('');
};

main()
  .catch((err) => {
    console.error('\nDemo seed failed:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => void prisma.$disconnect());
