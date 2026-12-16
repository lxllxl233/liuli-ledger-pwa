/**
 * Liuli Ledger — framework-free domain logic.
 *
 * Every monetary value is stored as an integer number of cents so that
 * arithmetic is exact and every rendered amount can consistently show two
 * decimal places.
 */

export const APP_ID = "liuli-ledger";
export const STORAGE_VERSION = 1;
export const MAX_INTEGER_DIGITS = 9;
export const MAX_AMOUNT_CENTS = 99_999_999_999; // ¥999,999,999.99
export const MAX_NOTE_LENGTH = 40;

export const TRANSACTION_TYPES = Object.freeze({
  income: "income",
  expense: "expense",
});

export const CATEGORIES = Object.freeze({
  income: Object.freeze([
    { id: "stock", label: "股票收益", shortLabel: "股票", icon: "trendingUp", tone: ["#34d399", "#0f766e"] },
    { id: "fund", label: "基金收益", shortLabel: "基金", icon: "chartColumn", tone: ["#38bdf8", "#1d4ed8"] },
    { id: "dividend", label: "分红", shortLabel: "分红", icon: "gift", tone: ["#c084fc", "#7c3aed"] },
    { id: "interest", label: "利息", shortLabel: "利息", icon: "landmark", tone: ["#fbbf24", "#b45309"] },
    { id: "other-income", label: "其他收益", shortLabel: "其他", icon: "sparkles", tone: ["#f472b6", "#be185d"] },
  ]),
  expense: Object.freeze([
    { id: "food", label: "餐饮", shortLabel: "餐饮", icon: "utensils", tone: ["#fb923c", "#c2410c"] },
    { id: "transport", label: "交通", shortLabel: "交通", icon: "train", tone: ["#60a5fa", "#1d4ed8"] },
    { id: "housing", label: "居住", shortLabel: "居住", icon: "house", tone: ["#2dd4bf", "#0f766e"] },
    { id: "shopping", label: "购物", shortLabel: "购物", icon: "shoppingBag", tone: ["#f472b6", "#be185d"] },
    { id: "entertainment", label: "娱乐", shortLabel: "娱乐", icon: "gamepad", tone: ["#a78bfa", "#6d28d9"] },
    { id: "health", label: "医疗", shortLabel: "医疗", icon: "heartPulse", tone: ["#fb7185", "#be123c"] },
    { id: "education", label: "学习", shortLabel: "学习", icon: "bookOpen", tone: ["#facc15", "#a16207"] },
    { id: "other-expense", label: "其他花费", shortLabel: "其他", icon: "ellipsis", tone: ["#94a3b8", "#475569"] },
  ]),
});

export const ACCENTS = Object.freeze([
  { id: "mint", label: "薄荷", color: "#2dd4bf", bright: "#5eead4" },
  { id: "sky", label: "晴空", color: "#38bdf8", bright: "#7dd3fc" },
  { id: "violet", label: "暮紫", color: "#a78bfa", bright: "#c4b5fd" },
  { id: "coral", label: "珊瑚", color: "#fb7185", bright: "#fda4af" },
  { id: "amber", label: "琥珀", color: "#fbbf24", bright: "#fde68a" },
  { id: "indigo", label: "靛蓝", color: "#818cf8", bright: "#a5b4fc" },
]);

export const BACKGROUNDS = Object.freeze([
  { id: "aurora", label: "极光" },
  { id: "dawn", label: "晨曦" },
  { id: "ocean", label: "深海" },
  { id: "ember", label: "暮焰" },
  { id: "mocha", label: "摩卡" },
  { id: "mono", label: "石墨" },
]);

export const MODES = Object.freeze([
  { id: "dark", label: "深色" },
  { id: "light", label: "浅色" },
  { id: "auto", label: "跟随系统" },
]);

const ACCENT_IDS = new Set(ACCENTS.map((item) => item.id));
const BACKGROUND_IDS = new Set(BACKGROUNDS.map((item) => item.id));
const MODE_IDS = new Set(MODES.map((item) => item.id));
const ALLOWED_TONES = new Set(["income", "expense"]);

const numberFormatter = new Intl.NumberFormat("zh-CN", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const percentFormatter = new Intl.NumberFormat("zh-CN", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 1,
});

const FULLWIDTH_DIGITS = "０１２３４５６７８９";

/* ------------------------------------------------------------------ */
/* Money                                                              */
/* ------------------------------------------------------------------ */

/** Format an integer number of cents with grouping and exactly 2 decimals. */
export function formatNumberFromCents(cents) {
  const value = Number.isFinite(cents) ? cents : 0;
  return numberFormatter.format(value / 100);
}

/** "¥1,234.56" or "-¥12.00". */
export function formatMoney(cents) {
  const value = Number.isFinite(cents) ? cents : 0;
  const sign = value < 0 ? "-" : "";
  return `${sign}¥${formatNumberFromCents(Math.abs(value))}`;
}

/** "+¥120.00" or "-¥12.00" for a transaction. */
export function formatTransactionAmount(transaction) {
  const cents = Number(transaction?.amountCents) || 0;
  const sign = cents < 0 ? "-" : transaction?.type === "income" ? "+" : "-";
  return `${sign}¥${formatNumberFromCents(Math.abs(cents))}`;
}

/** Show a stored cent value as an editable, ungrouped amount ("120.00"). */
export function centsToInput(cents) {
  return (Math.abs(Math.round(Number(cents) || 0)) / 100).toFixed(2);
}

/**
 * Keep an amount input editable: only digits and one decimal point, at most
 * 9 integer digits and 2 decimal places. Full-width Chinese digits and dots
 * are accepted, and pasted thousands separators are removed.
 */
export function sanitizeAmountInput(raw) {
  let value = "";
  for (const ch of String(raw ?? "")) {
    const digitIndex = FULLWIDTH_DIGITS.indexOf(ch);
    if (digitIndex >= 0) {
      value += String(digitIndex);
    } else if (ch === "．" || ch === "。") {
      value += ".";
    } else if (ch === "," || ch === "，" || /\s/.test(ch)) {
      continue;
    } else if (/[0-9.]/.test(ch)) {
      value += ch;
    }
  }

  if (!value) return "";

  const dotIndex = value.indexOf(".");
  if (dotIndex === -1) {
    return value.replace(/^0+(?=\d)/, "").slice(0, MAX_INTEGER_DIGITS);
  }

  let integerPart = value
    .slice(0, dotIndex)
    .replace(/[^0-9]/g, "")
    .replace(/^0+(?=\d)/, "")
    .slice(0, MAX_INTEGER_DIGITS);
  const fractionPart = value.slice(dotIndex + 1).replace(/[^0-9]/g, "").slice(0, 2);
  if (!integerPart) integerPart = "0";
  return `${integerPart}.${fractionPart}`;
}

/** Convert an editable amount string into positive cents, or null if invalid. */
export function amountInputToCents(raw) {
  const value = String(raw ?? "").trim();
  if (!/^\d{1,9}(?:\.\d{0,2})?$/.test(value)) return null;
  const [integerPart, fractionPart = ""] = value.split(".");
  const cents = Number(integerPart) * 100 + Number(`${fractionPart}00`.slice(0, 2));
  if (!Number.isSafeInteger(cents) || cents <= 0 || cents > MAX_AMOUNT_CENTS) return null;
  return cents;
}

/**
 * Format a coverage ratio as a percentage with at most one decimal. Only
 * truly extreme ratios are abbreviated so the UI copy cannot grow unbounded.
 */
export function formatRatioPercent(ratio) {
  if (!Number.isFinite(ratio)) return "9,999%+";
  const percent = ratio * 100;
  if (percent > 9999.9) return "9,999%+";
  if (percent < -9999.9) return "-9,999%+";
  return `${percentFormatter.format(percent)}%`;
}

/* ------------------------------------------------------------------ */
/* Dates                                                              */
/* ------------------------------------------------------------------ */

function pad2(value) {
  return String(value).padStart(2, "0");
}

/** Local-date ISO string (YYYY-MM-DD), avoiding UTC off-by-one errors. */
export function todayISO(now = new Date()) {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

export function isISODate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  if (year < 2000 || year > 2100) return false;
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

export function yearOf(date) {
  return Number(String(date).slice(0, 4));
}

export function monthOf(date) {
  return Number(String(date).slice(5, 7));
}

export function formatDateLabel(date, { withYear = false } = {}) {
  if (!isISODate(date)) return "";
  const [year, month, day] = date.split("-").map(Number);
  return withYear ? `${year}年${month}月${day}日` : `${month}月${day}日`;
}

/* ------------------------------------------------------------------ */
/* Categories                                                         */
/* ------------------------------------------------------------------ */

export function getCategories(type) {
  return CATEGORIES[type] ?? [];
}

export function getCategory(type, categoryId) {
  return getCategories(type).find((category) => category.id === categoryId) ?? null;
}

export function isValidTone(type) {
  return ALLOWED_TONES.has(type);
}

/* ------------------------------------------------------------------ */
/* Transactions                                                       */
/* ------------------------------------------------------------------ */

export function newId() {
  const cryptoObject = globalThis.crypto;
  if (cryptoObject?.randomUUID) return `tx-${cryptoObject.randomUUID()}`;
  return `tx-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 11)}`;
}

/** Validate and normalize user input. Throws a user-presentable Error. */
export function validateTransactionInput(input) {
  const type = input?.type;
  if (!isValidTone(type)) throw new Error("请选择收益或花费");

  const category = getCategory(type, input.category);
  if (!category) throw new Error("请选择一个分类");

  let amountCents;
  if (typeof input.amountCents === "number") {
    if (!Number.isInteger(input.amountCents)) throw new Error("金额格式不正确");
    amountCents = input.amountCents;
  } else {
    amountCents = amountInputToCents(input.amount);
  }
  if (amountCents === null || amountCents === undefined) throw new Error("请输入正确的金额，最多两位小数");
  if (amountCents === 0) throw new Error("金额需要大于 0");
  if (type === "expense" && amountCents < 0) throw new Error("花费金额需要大于 0");
  if (Math.abs(amountCents) > MAX_AMOUNT_CENTS) throw new Error("金额过大，请控制在 9 位整数以内");

  const date = input.date;
  if (!isISODate(date)) throw new Error("请选择正确的日期");

  const note = String(input.note ?? "").trim().slice(0, MAX_NOTE_LENGTH);
  return { type, category: category.id, amountCents, date, note };
}

export function createTransaction(input, now = new Date()) {
  const fields = validateTransactionInput(input);
  const timestamp = now.toISOString();
  return {
    id: newId(),
    ...fields,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

export function updateTransactionFields(transaction, input, now = new Date()) {
  const fields = validateTransactionInput(input);
  return {
    ...transaction,
    ...fields,
    updatedAt: now.toISOString(),
  };
}

export function sortTransactions(transactions) {
  return [...transactions].sort((a, b) => {
    const byDate = b.date.localeCompare(a.date);
    if (byDate !== 0) return byDate;
    const byCreated = String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? ""));
    if (byCreated !== 0) return byCreated;
    return String(b.id).localeCompare(String(a.id));
  });
}

export function transactionsForYear(transactions, year) {
  return transactions.filter((transaction) => yearOf(transaction.date) === year);
}

export function transactionsForMonth(transactions, year, month) {
  return transactions.filter(
    (transaction) => yearOf(transaction.date) === year && monthOf(transaction.date) === month,
  );
}

export function transactionsForDay(transactions, date) {
  return transactions.filter((transaction) => transaction.date === date);
}

export function filterTransactions(transactions, { year = null, type = "all", query = "" } = {}) {
  const needle = String(query ?? "").trim().toLowerCase();
  return sortTransactions(transactions).filter((transaction) => {
    if (year !== null && yearOf(transaction.date) !== year) return false;
    if (type !== "all" && transaction.type !== type) return false;
    if (!needle) return true;
    const category = getCategory(transaction.type, transaction.category);
    const haystack = `${category?.label ?? ""} ${transaction.note ?? ""}`.toLowerCase();
    return haystack.includes(needle);
  });
}

export function groupByMonth(transactions) {
  const groups = new Map();
  for (const transaction of sortTransactions(transactions)) {
    const month = monthOf(transaction.date);
    if (!groups.has(month)) {
      groups.set(month, {
        month,
        label: `${month}月`,
        items: [],
        incomeCents: 0,
        expenseCents: 0,
      });
    }
    const group = groups.get(month);
    group.items.push(transaction);
    if (transaction.type === "income") group.incomeCents += transaction.amountCents;
    else group.expenseCents += transaction.amountCents;
  }
  return [...groups.values()]
    .map((group) => ({ ...group, netCents: group.incomeCents - group.expenseCents }))
    .sort((a, b) => b.month - a.month);
}

/** Every year worth offering in the picker: recent years plus data years. */
export function availableYears(transactions, nowYear, back = 2) {
  const years = new Set();
  for (let offset = 0; offset <= back; offset += 1) years.add(nowYear - offset);
  for (const transaction of transactions) years.add(yearOf(transaction.date));
  return [...years].filter((year) => Number.isInteger(year) && year >= 2000 && year <= 2100).sort((a, b) => b - a);
}

/**
 * Build four ready-to-explore entries that follow the user's examples.
 * Dates are spread from the start of the current year up to today and never
 * fall outside the current year.
 */
export function buildSampleTransactions(now = new Date()) {
  const year = now.getFullYear();
  const start = new Date(year, 0, 1).getTime();
  const end = now.getTime();
  const span = Math.max(0, end - start);
  const positions = [0.22, 0.46, 0.73, 0.99];
  const definitions = [
    { type: "income", category: "stock", amountCents: 12_000 },
    { type: "expense", category: "transport", amountCents: 1_200 },
    { type: "income", category: "fund", amountCents: 10_000 },
    { type: "expense", category: "food", amountCents: 2_000 },
  ];

  return definitions.map((definition, index) => {
    const date = new Date(start + span * positions[index]);
    const timestamp = new Date(date.getTime() + index * 1000).toISOString();
    return {
      id: newId(),
      ...definition,
      date: todayISO(date),
      note: "",
      createdAt: timestamp,
      updatedAt: timestamp,
    };
  });
}

/* ------------------------------------------------------------------ */
/* Summaries                                                          */
/* ------------------------------------------------------------------ */

function buildCategoryBreakdowns(transactions) {
  const totals = {
    income: new Map(),
    expense: new Map(),
  };
  for (const transaction of transactions) {
    const map = totals[transaction.type];
    map.set(transaction.category, (map.get(transaction.category) ?? 0) + transaction.amountCents);
  }

  const result = {};
  for (const type of ["income", "expense"]) {
    const absoluteTotal = [...totals[type].values()].reduce(
      (sum, value) => sum + Math.abs(value),
      0,
    );
    result[type] = [...totals[type].entries()]
      .map(([categoryId, cents]) => {
        const category = getCategory(type, categoryId);
        return {
          categoryId,
          label: category?.label ?? "其他",
          icon: category?.icon ?? "ellipsis",
          tone: category?.tone ?? ["#94a3b8", "#475569"],
          cents,
          share: absoluteTotal > 0 ? Math.abs(cents) / absoluteTotal : 0,
        };
      })
      .sort((a, b) => {
        const aPositive = a.cents >= 0;
        const bPositive = b.cents >= 0;
        if (aPositive !== bPositive) return aPositive ? -1 : 1;
        return (
          Math.abs(b.cents) - Math.abs(a.cents) || a.label.localeCompare(b.label, "zh-CN")
        );
      });
  }
  return result;
}

export function computeYearSummary(transactions, year) {
  const items = transactionsForYear(transactions, year);
  let incomeCents = 0;
  let expenseCents = 0;
  const monthly = Array.from({ length: 12 }, (_, index) => ({
    month: index + 1,
    incomeCents: 0,
    expenseCents: 0,
  }));

  for (const transaction of items) {
    const index = monthOf(transaction.date) - 1;
    if (index < 0 || index > 11) continue;
    if (transaction.type === "income") {
      incomeCents += transaction.amountCents;
      monthly[index].incomeCents += transaction.amountCents;
    } else {
      expenseCents += transaction.amountCents;
      monthly[index].expenseCents += transaction.amountCents;
    }
  }

  const breakdowns = buildCategoryBreakdowns(items);
  return {
    year,
    items,
    count: items.length,
    incomeCents,
    expenseCents,
    netCents: incomeCents - expenseCents,
    monthly,
    categoryIncome: breakdowns.income,
    categoryExpense: breakdowns.expense,
  };
}

/**
 * Signed investment returns for one day, month, or year. Spending is
 * deliberately excluded; losses remain negative so the card can report them.
 */
export function computeReturnSummary(transactions, { year, month = null, day = null } = {}) {
  let items;
  if (typeof day === "string" && day) {
    items = transactionsForDay(transactions, day);
  } else if (month !== null && month !== undefined) {
    items = transactionsForMonth(transactions, year, month);
  } else {
    items = transactionsForYear(transactions, year);
  }

  const returns = items.filter((transaction) => transaction.type === "income");
  return {
    year,
    month,
    day,
    items: sortTransactions(returns),
    count: returns.length,
    incomeCents: returns.reduce((sum, transaction) => sum + transaction.amountCents, 0),
  };
}

/**
 * Coverage describes how much of the year's spending is covered by income.
 * A year with no spending has no meaningful ratio, so it is reported as
 * `noExpense` with the ring fully lit when there is income.
 */
export function coverageInfo(summary) {
  const { incomeCents, expenseCents } = summary;
  const hasIncome = incomeCents > 0;
  const hasLoss = incomeCents < 0;
  if (expenseCents <= 0) {
    return {
      covered: hasIncome,
      noExpense: true,
      hasIncome,
      hasLoss,
      ratio: hasIncome ? Infinity : 0,
      percentText: hasIncome ? "已覆盖" : "0%",
      ringPercent: hasIncome ? 100 : 0,
      remainingCents: 0,
    };
  }

  const ratio = incomeCents / expenseCents;
  return {
    covered: incomeCents >= expenseCents,
    noExpense: false,
    hasIncome,
    hasLoss,
    ratio,
    percentText: formatRatioPercent(ratio),
    ringPercent: Math.max(0, Math.min(100, ratio * 100)),
    remainingCents: Math.max(expenseCents - incomeCents, 0),
  };
}

/** Copy for the coverage card, kept in one place so both apps read alike. */
export function coverageCopy(summary, coverage = coverageInfo(summary)) {
  if (summary.count === 0) {
    return { tone: "neutral", title: "还没有记录", detail: "记一笔收益或花费，开始看看今年的财务情况。" };
  }
  if (coverage.noExpense) {
    if (coverage.hasIncome) {
      return {
        tone: "good",
        title: "今年还没有花费",
        detail: "投资收益全部留存，记一笔花费看看能否覆盖。",
      };
    }
    if (coverage.hasLoss) {
      return {
        tone: "warn",
        title: "今年还没有花费",
        detail: `当前投资收益为 ${formatMoney(summary.incomeCents)}（亏损），今年还没有花费。`,
      };
    }
    return { tone: "neutral", title: "还没有投资收益", detail: "先记一笔收益，为今年开个好头。" };
  }
  if (coverage.covered) {
    return {
      tone: "good",
      title: "收益已覆盖全部花费",
      detail: `覆盖今年花费的 ${coverage.percentText} · 结余 ${formatMoney(summary.netCents)}`,
    };
  }
  if (coverage.hasLoss) {
    return {
      tone: "warn",
      title: "投资收益为负，尚未覆盖花费",
      detail: `今年投资收益 ${formatMoney(summary.incomeCents)}，已花费 ${formatMoney(summary.expenseCents)}；还差 ${formatMoney(coverage.remainingCents)} 才能覆盖。`,
    };
  }
  if (!coverage.hasIncome) {
    return {
      tone: "warn",
      title: "还没有投资收益",
      detail: `今年已花费 ${formatMoney(summary.expenseCents)}，记一笔收益看看能否覆盖。`,
    };
  }
  return {
    tone: "warn",
    title: `还差 ${formatMoney(coverage.remainingCents)} 覆盖花费`,
    detail: `已覆盖今年花费的 ${coverage.percentText}，继续加油。`,
  };
}

/* ------------------------------------------------------------------ */
/* State, persistence helpers, import / export                        */
/* ------------------------------------------------------------------ */

export function currentYear(now = new Date()) {
  return now.getFullYear();
}

export function defaultSettings(now = new Date()) {
  return {
    mode: "dark",
    accent: "mint",
    background: "aurora",
    useCustomPhoto: false,
    customImage: null,
    selectedYear: currentYear(now),
  };
}

export function defaultState(now = new Date()) {
  return {
    version: STORAGE_VERSION,
    transactions: [],
    settings: defaultSettings(now),
  };
}

function normalizeSelectedYear(value, fallbackYear) {
  const year = Number(value);
  return Number.isInteger(year) && year >= 2000 && year <= 2100 ? year : fallbackYear;
}

function normalizeSettings(raw, fallback) {
  const source = raw && typeof raw === "object" ? raw : {};
  const customImage =
    typeof source.customImage === "string" &&
    /^data:image\/(?:png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/i.test(source.customImage) &&
    source.customImage.length <= 4_000_000
      ? source.customImage
      : null;

  return {
    mode: MODE_IDS.has(source.mode) ? source.mode : fallback.mode,
    accent: ACCENT_IDS.has(source.accent) ? source.accent : fallback.accent,
    background: BACKGROUND_IDS.has(source.background) ? source.background : fallback.background,
    useCustomPhoto: Boolean(customImage && source.useCustomPhoto),
    customImage,
    selectedYear: normalizeSelectedYear(source.selectedYear, fallback.selectedYear),
  };
}

function normalizeTimestamp(value, fallback) {
  if (typeof value === "string" && Number.isFinite(Date.parse(value))) {
    return new Date(value).toISOString();
  }
  return fallback;
}

function normalizeTransaction(raw, now, fallbackTimestamp) {
  if (!raw || typeof raw !== "object") return null;
  if (!isValidTone(raw.type)) return null;

  let category = typeof raw.category === "string" ? raw.category : "";
  if (!getCategory(raw.type, category)) {
    const categories = getCategories(raw.type);
    category = categories[categories.length - 1].id;
  }

  const amountCents = raw.amountCents;
  if (
    !Number.isInteger(amountCents) ||
    amountCents === 0 ||
    Math.abs(amountCents) > MAX_AMOUNT_CENTS ||
    (raw.type === "expense" && amountCents < 0)
  ) {
    return null;
  }

  if (!isISODate(raw.date)) return null;

  const id =
    typeof raw.id === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(raw.id) ? raw.id : newId();
  const createdAt = normalizeTimestamp(raw.createdAt, fallbackTimestamp);
  const updatedAt = normalizeTimestamp(raw.updatedAt, createdAt);

  return {
    id,
    type: raw.type,
    category,
    amountCents,
    date: raw.date,
    note: String(raw.note ?? "").trim().slice(0, MAX_NOTE_LENGTH),
    createdAt,
    updatedAt,
  };
}

/** Make any persisted or imported value safe to render. Never throws. */
export function normalizeState(raw, now = new Date()) {
  const fallback = defaultState(now);
  if (!raw || typeof raw !== "object") return fallback;

  const nowIso = now.toISOString();
  const seenIds = new Set();
  const transactions = [];
  if (Array.isArray(raw.transactions)) {
    for (const item of raw.transactions) {
      const transaction = normalizeTransaction(item, now, nowIso);
      if (!transaction) continue;
      if (seenIds.has(transaction.id)) {
        transaction.id = newId();
      }
      seenIds.add(transaction.id);
      transactions.push(transaction);
    }
  }

  return {
    version: STORAGE_VERSION,
    transactions,
    settings: normalizeSettings(raw.settings, fallback.settings),
  };
}

/** Parse an imported backup. Throws a user-presentable error on bad input. */
export function parseImportPayload(text, now = new Date()) {
  let parsed;
  try {
    parsed = JSON.parse(String(text));
  } catch {
    throw new Error("这不是有效的账本备份文件");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("备份文件格式不正确");
  }
  if (parsed.app !== undefined && parsed.app !== APP_ID) {
    throw new Error("这不是财富自由账本的备份文件");
  }
  if (!Array.isArray(parsed.transactions)) {
    throw new Error("备份文件缺少账目数据");
  }
  return normalizeState(parsed, now);
}

export function buildExportPayload(state, now = new Date()) {
  const normalized = normalizeState(state, now);
  return {
    app: APP_ID,
    version: STORAGE_VERSION,
    exportedAt: now.toISOString(),
    transactions: normalized.transactions,
    settings: normalized.settings,
  };
}

export function backupFileName(now = new Date()) {
  return `财富自由账本备份-${todayISO(now)}.json`;
}

/** Initials-like tiny copy helper used by the overview hero. */
export function greetingForHour(hour) {
  if (hour >= 5 && hour < 12) return "早上好";
  if (hour >= 12 && hour < 18) return "下午好";
  if (hour >= 18 && hour < 23) return "晚上好";
  return "夜深了";
}
