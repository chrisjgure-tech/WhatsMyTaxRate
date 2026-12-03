/* ==========================================================================
   Tax data — the only file that needs a yearly refresh.
   See README.md for the update order and the state data contract.

   Federal figures: IRS Rev. Proc. 2025-32 (2026 inflation adjustments),
   IRS Notice 2025-67 (retirement limits), Rev. Proc. 2025-19 (HSA/HDHP),
   SSA cost-of-living announcement (Social Security wage base).
   ========================================================================== */

window.TAX_FEDERAL = {

  taxYear: 2026,
  // Federal brackets, the basic standard deduction, and the Social Security
  // wage base were checked against IRS Rev. Proc. 2025-32 and the SSA in
  // December 2026. State tables were not re-audited then; the footer says so.
  dataAsOf: 'December 2026',

  // Hard ceiling on the income input, so the page can never render a
  // nine-figure fantasy that makes the whole tool look broken.
  maxIncome: 10000000,

  standardDeduction: { single: 16100, mfj: 32200, hoh: 24150, mfs: 16100 },

  brackets: {
    single: [
      { rate: 0.10, min: 0,      max: 12400 },
      { rate: 0.12, min: 12400,  max: 50400 },
      { rate: 0.22, min: 50400,  max: 105700 },
      { rate: 0.24, min: 105700, max: 201775 },
      { rate: 0.32, min: 201775, max: 256225 },
      { rate: 0.35, min: 256225, max: 640600 },
      { rate: 0.37, min: 640600, max: null }
    ],
    mfj: [
      { rate: 0.10, min: 0,      max: 24800 },
      { rate: 0.12, min: 24800,  max: 100800 },
      { rate: 0.22, min: 100800, max: 211400 },
      { rate: 0.24, min: 211400, max: 403550 },
      { rate: 0.32, min: 403550, max: 512450 },
      { rate: 0.35, min: 512450, max: 768700 },
      { rate: 0.37, min: 768700, max: null }
    ],
    hoh: [
      { rate: 0.10, min: 0,      max: 17700 },
      { rate: 0.12, min: 17700,  max: 67450 },
      { rate: 0.22, min: 67450,  max: 105700 },
      { rate: 0.24, min: 105700, max: 201750 },
      { rate: 0.32, min: 201750, max: 256200 },
      { rate: 0.35, min: 256200, max: 640600 },
      { rate: 0.37, min: 640600, max: null }
    ],
    mfs: [
      { rate: 0.10, min: 0,      max: 12400 },
      { rate: 0.12, min: 12400,  max: 50400 },
      { rate: 0.22, min: 50400,  max: 105700 },
      { rate: 0.24, min: 105700, max: 201775 },
      { rate: 0.32, min: 201775, max: 256225 },
      { rate: 0.35, min: 256225, max: 384350 },
      { rate: 0.37, min: 384350, max: null }
    ]
  },

  fica: {
    ssWageBase: 184500,          // SSA, 2026 taxable maximum
    ssRate: 0.062,
    medicareRate: 0.0145,
    addlMedicareRate: 0.009,     // statutory, not indexed since 2013
    addlMedicareThreshold: { single: 200000, mfj: 250000, hoh: 200000, mfs: 125000 }
  },

  /* Supplemental wage withholding — IRS Publication 15, section 7.
     Under the threshold an employer may use the flat percentage method; above
     it, the top rate is mandatory on the excess. Neither is the tax actually
     owed, which is the entire point of the bonus section. */
  supplementalWithholdingRate: 0.22,
  supplementalWithholdingRateHigh: 0.37,
  supplementalThreshold: 1000000,

  // The aggregate method annualises a combined paycheck, so the assumed number
  // of pay periods materially changes how punishing it looks. 26 = biweekly,
  // the most common US payroll cadence.
  payPeriodsPerYear: 26,

  bonusOptions: [5000, 10000, 25000, 50000],
  exampleBonus: 10000,

  // IRS filing-season statistics, average federal refund. Used only in the
  // withholding section, and clearly labelled there as an average.
  averageRefund: 3100,

  /* -------------------------------------- Social Security taxation (2026)
     The federal "provisional income" test decides how much of a benefit is
     taxable. Thresholds are statutory and NEVER inflation-indexed — set in
     1984 (50% tier) and 1994 (85% tier) and unchanged since, which is why an
     ever-larger share of retirees crosses them. MFS-lived-with-spouse uses 0.
     Only 8 states still tax Social Security in 2026; each exempts it below an
     income threshold, so most retirees owe nothing even there. */
  socialSecurity: {
    base1: { single: 25000, mfj: 32000, hoh: 25000, mfs: 0 },
    base2: { single: 34000, mfj: 44000, hoh: 34000, mfs: 0 },
    // Where YOUR Social Security is taxed. `exemptBelow` = income at/below which
    // your benefit is exempt in that state; above it, the federally-taxable
    // portion is taxed. hoh maps to single, mfs to single.
    taxingStates: {
      CO: { kind: 'age65', note: 'Fully exempt at 65+. Under 65, exempt below $75,000 (single) / $95,000 (joint) of income.' },
      CT: { exemptBelow: { single: 75000, mfj: 100000 }, note: 'Below the threshold, fully exempt; above it, at most 25% of your federally-taxable benefit is taxed.' },
      MN: { exemptBelow: { single: 86410, mfj: 110780 }, note: 'Full subtraction below the threshold; it phases out above.' },
      MT: { kind: 'federalConform', note: 'Montana taxes the same portion the IRS does — so if none is taxable federally, none is taxed here.' },
      NM: { exemptBelow: { single: 100000, mfj: 150000 }, note: 'A hard cliff: fully exempt at or below the threshold, taxed above it.' },
      RI: { exemptBelow: { single: 104200, mfj: 130250 }, note: 'Exempt once you reach full retirement age and are below the threshold.' },
      UT: { exemptBelow: { single: 54000, mfj: 90000 }, note: 'A state credit cancels the tax below the threshold, phasing out above.' },
      VT: { exemptBelow: { single: 55000, mfj: 70000 }, note: 'Fully exempt below the threshold; phased out by $65,000 (single) / $80,000 (joint).' }
    }
  },

  /* ------------------------------------------ itemize-vs-standard (2026)
     OBBBA (H.R.1, 2025) reshaped this for 2026:
       - SALT cap jumped to $40,400 (from $10,000), phasing back down 30¢ per
         $1 of MAGI over $505,000, never below $10,000. MFS is half throughout.
       - Charitable gifts now have a 0.5%-of-AGI floor for itemizers: only the
         amount above 0.5% of AGI is deductible.
       - Non-itemizers get a NEW above-the-line charitable deduction: $1,000
         single / $2,000 joint, cash only.
       - Medical keeps its 7.5%-of-AGI floor. Mortgage interest limited to
         $750k of acquisition debt (permanent) — not enforced here, just noted.  */
  itemize: {
    saltCap:        { single: 40400, mfj: 40400, hoh: 40400, mfs: 20200 },
    saltThreshold:  { single: 505000, mfj: 505000, hoh: 505000, mfs: 252500 },
    saltReduction:  0.30,
    saltFloor:      { single: 10000, mfj: 10000, hoh: 10000, mfs: 5000 },
    charitableFloorRate: 0.005,   // 0.5% of AGI, itemizers
    medicalFloorRate:    0.075,   // 7.5% of AGI
    charitableNonItemizer: { single: 1000, mfj: 2000, hoh: 1000, mfs: 1000 },
    mortgageDebtCap: 750000
  },

  /* ------------------------------------------------------------ shelters
     The interactive "what if I contribute more" panel.

     `savesFica` is the distinction almost every calculator gets wrong.
     Elective deferrals to a 401(k)/403(b)/457 are exempt from income tax but
     are STILL subject to Social Security and Medicare — they come out of the
     paycheck after FICA. Section 125 cafeteria-plan money (health FSA,
     dependent care FSA, and HSA contributed through payroll) escapes FICA as
     well, which makes it quietly worth ~7.65% more per dollar. A Traditional
     IRA is an above-the-line deduction you take at filing, so it never
     touches FICA either.                                                    */

  /* Per-account limit fields the engine composes:
       max        base limit (under catch-up age, self-only / one filer)
       maxAlt     HSA family base
       catchUp    limit once at/above catchUpAge (retirement) OR the flat +$1,000
                  add-on (HSA); the engine reads catchUpAge to know which
       catchUpAge age at which the catch-up begins (50 for 401k/IRA, 55 for HSA)
       perSpouse  true if a joint household with two of these can double it
     `variants` drives the toggle on the slider row (HSA coverage, or the
     both-spouses doubling on 401(k)/IRA). Age is a single global control. */
  shelters: [
    {
      key: 'k401', name: '401(k) / 403(b) / 457', short: '401(k)',
      max: 24500, catchUp: 32500, catchUpAge: 50, perSpouse: true, savesFica: false,
      variants: {
        param: 'k401mode', mfjOnly: true,
        opts: [
          { key: 'one',  label: 'Just me' },
          { key: 'both', label: 'Both spouses', suffix: 'combined' }
        ]
      },
      blurb: 'Pre-tax salary deferral. Cuts income tax, not FICA.'
    },
    {
      key: 'hsa', name: 'Health Savings Account', short: 'HSA',
      max: 4400, maxAlt: 8750, catchUp: 1000, catchUpAge: 55, savesFica: true,
      variants: {
        param: 'hsacov',
        opts: [
          { key: 'self',   label: 'Self-only', suffix: 'self' },
          { key: 'family', label: 'Family',    suffix: 'family' }
        ]
      },
      blurb: 'Funded through payroll it dodges income tax AND FICA — the best dollar-for-dollar shelter a W-2 earner has. Fund it yourself from your bank account instead and you lose the FICA saving, because that money was already taxed as wages. Needs an HSA-eligible high-deductible plan.'
    },
    {
      key: 'fsa', name: 'Health FSA', short: 'Health FSA',
      max: 3400, savesFica: true,
      blurb: 'Pre-tax payroll money for copays, prescriptions and glasses. Also dodges FICA. Mostly expires at year end, so estimate low.'
    },
    {
      key: 'dcfsa', name: 'Dependent Care FSA', short: 'Dependent care',
      max: 7500, savesFica: true,
      blurb: 'Daycare and elder care, pre-tax and FICA-free. The $7,500 limit is new for 2026 and your employer has to opt in.'
    },
    {
      key: 'ira', name: 'Traditional IRA', short: 'Trad. IRA',
      max: 7500, catchUp: 8600, catchUpAge: 50, perSpouse: true, savesFica: false,
      variants: {
        param: 'iramode', mfjOnly: true,
        opts: [
          { key: 'one',  label: 'Just me' },
          { key: 'both', label: 'Both spouses', suffix: 'combined' }
        ]
      },
      blurb: 'Claimed at filing rather than through payroll, so no FICA saving. Both spouses can each contribute on a joint return. The deduction phases out at higher incomes if you also have a workplace plan.'
    }
  ],

  // Age bands for catch-up contributions. HSA catch-up starts at 55, not 50.
  ageBands: [
    { key: 'u50', label: 'Under 50', min: 0 },
    { key: 'a50', label: '50–54',    min: 50 },
    { key: 'a55', label: '55+',      min: 55 }
  ],

  /* ---------------------------------------------------------- deductions */

  deductions: [
    {
      name: 'Standard deduction',
      limit: function (s) {
        return '$' + window.TAX_FEDERAL.standardDeduction[s].toLocaleString('en-US') + ' for your filing status';
      },
      applied: true,
      body: 'Every filer subtracts a flat amount from gross income before any tax is calculated — no receipts, no paperwork. It is already reflected in every number on this page. Itemizing only beats it if your mortgage interest, state taxes and charitable gifts together exceed this figure, which for most W-2 earners they do not.'
    },
    /* The four cards below take their dollar figures from `shelters` via
       capFrom(), so a limit is written down exactly once. Editing a number in
       two places and missing one is how a page ends up contradicting itself. */
    {
      name: '401(k) / 403(b) / 457',
      capFrom: function (sh, m) { return 'Up to ' + m(sh.k401.max) + ' · ' + m(sh.k401.catchUp) + ' if 50+'; },
      body: 'Traditional pre-tax contributions cut your taxable wages dollar for dollar. The money grows tax-deferred and is taxed on withdrawal, ideally at a lower rate in retirement. Contribute at least enough to capture the full employer match first — that is an immediate 50–100% return before markets do anything at all.'
    },
    {
      name: 'Health Savings Account',
      capFrom: function (sh, m) { return 'Up to ' + m(sh.hsa.max) + ' self · ' + m(sh.hsa.maxAlt) + ' family'; },
      body: 'The only triple-tax-advantaged account in the code: contributions are pre-tax, growth is tax-free, and qualified medical withdrawals are tax-free. Requires an HSA-eligible high-deductible plan. Balances roll over forever, so many people invest the account and treat it as stealth retirement savings.'
    },
    {
      name: 'Flexible Spending Account',
      capFrom: function (sh, m) { return 'Up to ' + m(sh.fsa.max) + ' health · ' + m(sh.dcfsa.max) + ' dependent care'; },
      body: 'Funded with pre-tax payroll dollars. A health FSA covers copays, prescriptions and glasses. A dependent care FSA covers daycare or elder care and — unusually — escapes FICA as well as income tax. Unlike an HSA most FSA money expires at year end, so estimate conservatively. The higher dependent care limit is new for 2026 and your employer must opt in.'
    },
    {
      name: 'Traditional IRA',
      capFrom: function (sh, m) { return 'Up to ' + m(sh.ira.max) + ' · ' + m(sh.ira.catchUp) + ' if 50+'; },
      body: 'Deductible in full or in part depending on your income and whether you are covered by a workplace retirement plan. Above roughly $81,000 of income for a covered single filer the deduction phases out, though the account still grows tax-deferred. You have until Tax Day of the following year to contribute for the current year.'
    },
    {
      name: 'Student loan interest',
      limit: 'Up to $2,500, no itemizing needed',
      body: 'An above-the-line deduction, so you claim it whether or not you itemize. It phases out between $85,000 and $100,000 of income for single filers, and $175,000 to $205,000 for joint filers. Married filing separately cannot claim it at all. Your servicer reports the figure on Form 1098-E.'
    }
  ],

  /* ------------------------------------------------------------- credits */

  credits: [
    {
      name: 'Child Tax Credit',
      amount: '$2,200 per child under 17',
      body: 'Comes straight off your tax bill, not your income. Up to $1,700 per child is refundable, meaning it can pay out even if it takes your tax below zero. It begins to phase out above $200,000 of income ($400,000 filing jointly), losing $50 for every $1,000 over the line.'
    },
    {
      name: 'Credit for Other Dependents',
      amount: '$500 per qualifying dependent',
      body: 'Covers dependents who do not qualify for the Child Tax Credit — a child aged 17 or older, a college student, or a dependent parent you support. Non-refundable, so it can reduce your tax to zero but not below it. Shares the same income phase-out as the Child Tax Credit.'
    },
    {
      name: 'American Opportunity Credit',
      amount: 'Up to $2,500 per student, per year',
      body: 'For the first four years of undergraduate study. Worth 100% of the first $2,000 of qualified expenses plus 25% of the next $2,000, and 40% of it — up to $1,000 — is refundable. Compare that with a deduction of the same size, which would be worth only your marginal rate.'
    },
    {
      name: 'Lifetime Learning Credit',
      amount: 'Up to $2,000 per return',
      body: 'Worth 20% of the first $10,000 of qualified education expenses, with no limit on the number of years you can claim it. It covers graduate study and job-skill courses, which the American Opportunity Credit does not. Non-refundable, and you cannot claim both credits for the same student in the same year.'
    },
    {
      name: "Saver's Credit",
      amount: '10%, 20% or 50% of what you contribute',
      body: 'A credit on top of the deduction you already get for retirement contributions — the same dollar working twice. It is aimed at low and moderate incomes and the percentage falls in steps as income rises. Widely missed, because people assume the deduction was the whole benefit.'
    },
    {
      name: 'Earned Income Tax Credit',
      amount: 'Scales with income and children',
      body: 'Fully refundable and among the largest credits available to working households, but it is also the most commonly unclaimed — the IRS estimates roughly one in five eligible filers never claims it. Worth checking even if you owe no tax at all, because it pays out regardless.'
    }
  ]
};

/* ==========================================================================
   Historical top federal marginal rate on ordinary income.
   Source: IRS Statistics of Income, Historical Table 23.
   Excludes surtaxes; statutory top rate only.
   ========================================================================== */

window.TAX_HISTORY = [
  { year: 1955, rate: 91 },
  { year: 1960, rate: 91 },
  { year: 1965, rate: 70 },
  { year: 1970, rate: 70 },
  { year: 1975, rate: 70 },
  { year: 1980, rate: 70 },
  { year: 1982, rate: 50 },
  { year: 1986, rate: 50 },
  { year: 1988, rate: 28 },
  { year: 1991, rate: 31 },
  { year: 1993, rate: 39.6 },
  { year: 2000, rate: 39.6 },
  { year: 2003, rate: 35 },
  { year: 2012, rate: 35 },
  { year: 2013, rate: 39.6 },
  { year: 2017, rate: 39.6 },
  { year: 2018, rate: 37 },
  { year: 2026, rate: 37 }
];

/* State income tax data lives in states.js — see the contract in README.md. */
