import {
  ACCENTS,
  BACKGROUNDS,
  MODES,
  MAX_NOTE_LENGTH,
  STORAGE_VERSION,
  amountInputToCents,
  availableYears,
  backupFileName,
  buildExportPayload,
  centsToInput,
  computeReturnSummary,
  computeYearSummary,
  coverageCopy,
  coverageInfo,
  createTransaction,
  currentYear,
  defaultState,
  filterTransactions,
  formatDateLabel,
  formatMoney,
  formatNumberFromCents,
  formatTransactionAmount,
  getCategories,
  getCategory,
  greetingForHour,
  groupByMonth,
  isISODate,
  monthOf,
  normalizeState,
  parseImportPayload,
  sanitizeAmountInput,
  todayISO,
  updateTransactionFields,
  yearOf,
} from "./core.js";
import { icon } from "./icons.js";

/* ------------------------------------------------------------------ */
/* Constants & environment                                            */
/* ------------------------------------------------------------------ */

const STORAGE_KEY = "liuli-ledger-state-v1";
const TAB_ORDER = ["overview", "ledger", "settings"];
const RING_CIRCUMFERENCE = 2 * Math.PI * 42;
const MAX_IMAGE_DATA_URL_LENGTH = 3_000_000;
const IS_IOS =
  /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const IS_STANDALONE =
  window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
const COLOR_SCHEME_QUERY = window.matchMedia("(prefers-color-scheme: light)");
const REDUCED_MOTION = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const HAS_FINE_POINTER = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
const APP_VERSION = "1.7.0";

/* ------------------------------------------------------------------ */
/* State                                                             */
/* ------------------------------------------------------------------ */

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    return normalizeState(JSON.parse(raw), new Date());
  } catch (error) {
    console.warn("读取本地账本失败，将使用空账本。", error);
    return defaultState();
  }
}

let state = loadState();

const ui = {
  currentTab: "overview",
  filterType: "all",
  query: "",
  breakdown: "expense",
  selectedMonth: null,
  returnPeriod: "month",
  returnDay: null,
  editor: {
    id: null,
    original: null,
    type: "income",
    direction: 1,
    amount: "",
    category: "stock",
    date: todayISO(),
    note: "",
  },
  pendingConfirm: null,
  toastTimer: null,
};

/* ------------------------------------------------------------------ */
/* DOM references                                                    */
/* ------------------------------------------------------------------ */

const els = {
  overview: document.getElementById("panel-overview"),
  ledger: document.getElementById("panel-ledger"),
  settings: document.getElementById("panel-settings"),
  settingsContent: document.getElementById("settingsContent"),
  ledgerControls: document.getElementById("ledgerControls"),
  ledgerList: document.getElementById("ledgerList"),
  ledgerSummary: document.getElementById("ledgerSummary"),
  ledgerYearLabel: document.getElementById("ledgerYearLabel"),
  ledgerYearButton: document.querySelector('#panel-ledger [data-action="open-year"]'),
  searchInput: document.getElementById("searchInput"),
  countAll: document.getElementById("countAll"),
  countIncome: document.getElementById("countIncome"),
  countExpense: document.getElementById("countExpense"),
  dockIndicator: document.getElementById("dockIndicator"),
  scenePhoto: document.getElementById("scenePhoto"),
  toast: document.getElementById("toast"),
  toastIcon: document.getElementById("toastIcon"),
  toastText: document.getElementById("toastText"),
  yearDialog: document.getElementById("yearDialog"),
  yearList: document.getElementById("yearList"),
  confirmDialog: document.getElementById("confirmDialog"),
  confirmIcon: document.getElementById("confirmIcon"),
  confirmTitle: document.getElementById("confirmTitle"),
  confirmMessage: document.getElementById("confirmMessage"),
  confirmOk: document.getElementById("confirmOk"),
  confirmCancel: document.getElementById("confirmCancel"),
  editorDialog: document.getElementById("editorDialog"),
  editorForm: document.getElementById("editorForm"),
  editorTitle: document.getElementById("editorTitle"),
  editorClose: document.getElementById("editorClose"),
  editorDelete: document.getElementById("editorDelete"),
  amountBox: document.getElementById("amountBox"),
  amountInput: document.getElementById("amountInput"),
  amountError: document.getElementById("amountError"),
  signToggle: document.getElementById("signToggle"),
  categoryGrid: document.getElementById("categoryGrid"),
  dateInput: document.getElementById("dateInput"),
  dateError: document.getElementById("dateError"),
  noteInput: document.getElementById("noteInput"),
  saveButton: document.getElementById("saveButton"),
  photoInput: document.getElementById("photoInput"),
  importInput: document.getElementById("importInput"),
};

const panels = {
  overview: els.overview,
  ledger: els.ledger,
  settings: els.settings,
};

/* ------------------------------------------------------------------ */
/* Small helpers                                                     */
/* ------------------------------------------------------------------ */

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => {
    switch (character) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });
}

function catIconHtml(category, extraClass = "") {
  const tone = Array.isArray(category.tone) ? category.tone : ["#94a3b8", "#475569"];
  const classes = extraClass ? `cat-icon ${extraClass}` : "cat-icon";
  return `<span class="${classes}" style="--cat-a:${tone[0]};--cat-b:${tone[1]}" aria-hidden="true">${icon(category.icon)}</span>`;
}

function fallbackCategory(type) {
  const categories = getCategories(type);
  return categories[categories.length - 1];
}

function categoryFor(transaction) {
  return getCategory(transaction.type, transaction.category) ?? fallbackCategory(transaction.type);
}

function hydrateStaticIcons() {
  document.querySelectorAll("[data-icon]").forEach((slot) => {
    if (!slot.querySelector("svg")) {
      slot.innerHTML = icon(slot.dataset.icon);
    }
  });
}

function resolvedMode() {
  if (state.settings.mode === "auto") {
    return COLOR_SCHEME_QUERY.matches ? "light" : "dark";
  }
  return state.settings.mode;
}

function sharePercentText(share) {
  const value = Math.round((Number(share) || 0) * 1000) / 10;
  return `${Number.isInteger(value) ? value.toFixed(0) : value.toFixed(1)}%`;
}

/* ------------------------------------------------------------------ */
/* Persistence & appearance                                          */
/* ------------------------------------------------------------------ */

function persistState({ silent = false } = {}) {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: STORAGE_VERSION,
        transactions: state.transactions,
        settings: state.settings,
      }),
    );
    return true;
  } catch (error) {
    console.warn("保存账本失败", error);
    if (!silent) {
      showToast("保存失败：本地存储空间不足，请先导出备份", "error", { duration: 3600 });
    }
    return false;
  }
}

function applyAppearance() {
  const root = document.documentElement;
  const usingPhoto = Boolean(state.settings.useCustomPhoto && state.settings.customImage);
  root.dataset.mode = resolvedMode();
  root.dataset.bg = state.settings.background;
  root.dataset.accent = state.settings.accent;
  root.dataset.activeTab = ui.currentTab;
  root.classList.toggle("use-custom-photo", usingPhoto);

  if (state.settings.customImage) {
    els.scenePhoto.style.backgroundImage = `url("${state.settings.customImage}")`;
  } else {
    els.scenePhoto.style.backgroundImage = "none";
  }

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    const background = getComputedStyle(root).getPropertyValue("--bg-1").trim();
    if (background) meta.setAttribute("content", background);
  }
}

function resetLedgerFilters() {
  ui.filterType = "all";
  ui.query = "";
  ui.selectedMonth = null;
  if (els.searchInput) els.searchInput.value = "";
}

/* ------------------------------------------------------------------ */
/* Toast & dialogs                                                   */
/* ------------------------------------------------------------------ */

function showToast(message, tone = "success", { duration = 2400 } = {}) {
  window.clearTimeout(ui.toastTimer);
  els.toastText.textContent = message;
  els.toastIcon.innerHTML = icon(tone === "error" ? "info" : tone === "info" ? "spark" : "check");
  els.toast.classList.toggle("is-error", tone === "error");
  els.toast.classList.add("is-visible");
  ui.toastTimer = window.setTimeout(() => {
    els.toast.classList.remove("is-visible");
  }, duration);
}

function syncBodyLock() {
  const hasOpenDialog = Boolean(document.querySelector("dialog[open]"));
  document.body.classList.toggle("is-locked", hasOpenDialog);
}

function openDialog(dialog) {
  if (!dialog.open) dialog.showModal();
  syncBodyLock();
}

function closeDialog(dialog) {
  if (dialog?.open) dialog.close();
  syncBodyLock();
}

function openConfirm({
  title,
  message,
  confirmText = "确定",
  cancelText = "取消",
  tone = "primary",
  iconName = "info",
  onConfirm,
}) {
  const danger = tone === "danger";
  ui.pendingConfirm = typeof onConfirm === "function" ? onConfirm : null;
  els.confirmTitle.textContent = title;
  els.confirmMessage.textContent = message;
  els.confirmOk.textContent = confirmText;
  els.confirmCancel.textContent = cancelText;
  els.confirmOk.className = `btn ${danger ? "btn--danger-solid" : "btn--primary"}`;
  els.confirmIcon.className = `confirm-icon${danger ? " is-danger" : ""}`;
  els.confirmIcon.innerHTML = icon(iconName);
  if (!els.confirmDialog.open) els.confirmDialog.showModal();
  syncBodyLock();
  window.setTimeout(() => {
    if (!els.confirmDialog.open) return;
    (danger ? els.confirmCancel : els.confirmOk).focus({ preventScroll: true });
  }, 50);
}

function handleConfirmOk() {
  const callback = ui.pendingConfirm;
  ui.pendingConfirm = null;
  closeDialog(els.confirmDialog);
  if (!callback) return;
  try {
    callback();
  } catch (error) {
    console.error("确认操作失败", error);
    showToast(error?.message || "操作失败，请重试", "error");
  }
}

function handleConfirmCancel() {
  ui.pendingConfirm = null;
  closeDialog(els.confirmDialog);
}

/* ------------------------------------------------------------------ */
/* Year picker                                                       */
/* ------------------------------------------------------------------ */

function openYearDialog() {
  const current = state.settings.selectedYear;
  const years = availableYears(state.transactions, currentYear());
  if (!years.includes(current)) {
    years.push(current);
    years.sort((a, b) => b - a);
  }

  els.yearList.innerHTML = years
    .map((year) => {
      const summary = computeYearSummary(state.transactions, year);
      const meta =
        summary.count > 0
          ? `${summary.count} 笔 · 结余 ${formatMoney(summary.netCents)}`
          : "暂无记录";
      const selected = year === current;
      return `<button class="year-option${selected ? " is-selected" : ""}" type="button" data-action="select-year" data-year="${year}" aria-pressed="${selected}">
        <span class="year-option__year">${year}</span>
        <span class="year-option__meta">${esc(meta)}</span>
        <span class="year-option__check" aria-hidden="true">${icon("check")}</span>
      </button>`;
    })
    .join("");

  openDialog(els.yearDialog);
  window.setTimeout(() => {
    if (!els.yearDialog.open) return;
    const selected = els.yearList.querySelector(".is-selected");
    (selected ?? els.yearList.querySelector(".year-option"))?.focus({ preventScroll: true });
  }, 60);
}

function selectYear(year) {
  closeDialog(els.yearDialog);
  if (!Number.isInteger(year) || year === state.settings.selectedYear) return;
  state.settings.selectedYear = year;
  ui.returnDay = null;
  resetLedgerFilters();
  persistState();
  renderAll();
  playPanelEntrance(panels[ui.currentTab]);
}

/* ------------------------------------------------------------------ */
/* Day / month / year return view                                    */
/* ------------------------------------------------------------------ */

const RETURN_PERIODS = new Set(["day", "month", "year"]);

/** Prefer today in the current year, otherwise the latest income record. */
function defaultReturnDay(year) {
  if (year === currentYear()) return todayISO();
  const items = state.transactions.filter((transaction) => yearOf(transaction.date) === year);
  const latestIncome = items
    .filter((transaction) => transaction.type === "income")
    .map((transaction) => transaction.date)
    .sort()
    .at(-1);
  const latestAny = items
    .map((transaction) => transaction.date)
    .sort()
    .at(-1);
  return latestIncome ?? latestAny ?? `${year}-12-31`;
}

function ensureReturnDay() {
  const year = state.settings.selectedYear;
  if (!isISODate(ui.returnDay) || yearOf(ui.returnDay) !== year) {
    ui.returnDay = defaultReturnDay(year);
  }
}

/* ------------------------------------------------------------------ */
/* Overview                                                          */
/* ------------------------------------------------------------------ */

function overviewTopbar(year) {
  return `<header class="topbar">
    <div class="brand">
      <span class="brand-orb" aria-hidden="true">${icon("sparkles")}</span>
      <div class="brand-copy">
        <div class="brand-name">财富自由账本</div>
        <div class="brand-sub">只属于你的年度账本</div>
      </div>
    </div>
    <button class="pill" type="button" data-action="open-year" aria-label="切换年份，当前 ${year} 年" aria-haspopup="dialog">
      ${icon("calendar")}
      <span>${year} 年</span>
      ${icon("chevronDown")}
    </button>
  </header>`;
}

function transactionRowsHtml(transactions) {
  return transactions
    .map((transaction) => {
      const category = categoryFor(transaction);
      const dateLabel = formatDateLabel(transaction.date);
      const subParts = [dateLabel];
      if (transaction.note) subParts.push(transaction.note);
      const isLoss = transaction.type === "income" && transaction.amountCents < 0;
      const natureLabel = transaction.type === "expense" ? "花费" : isLoss ? "亏损" : "收益";
      const accessibleLabel = `${category.label}，${natureLabel} ${formatMoney(Math.abs(transaction.amountCents))}，${formatDateLabel(transaction.date, { withYear: true })}${transaction.note ? `，备注：${transaction.note}` : ""}，点击编辑`;
      return `<button class="tx-row" type="button" data-action="edit-tx" data-id="${esc(transaction.id)}" aria-label="${esc(accessibleLabel)}">
        ${catIconHtml(category)}
        <span class="tx-main">
          <span class="tx-title">${esc(category.label)}</span>
          <span class="tx-sub">${esc(subParts.join(" · "))}</span>
        </span>
        <span class="tx-amount ${isLoss ? "tx-amount--loss" : `tx-amount--${transaction.type}`}">${formatTransactionAmount(transaction)}</span>
        ${icon("chevronRight", "tx-chevron")}
      </button>`;
    })
    .join("");
}

function overviewEmptyHtml(year) {
  const thisYear = currentYear();
  const title = year === thisYear ? "今年还没有记录" : `${year} 年还没有记录`;
  return `${overviewTopbar(year)}
    <div class="empty-card glass">
      <div class="empty-art">
        <span class="empty-orb" aria-hidden="true">${icon("trendUpSmall")}</span>
        <span class="empty-art__spark empty-art__spark--one" aria-hidden="true">${icon("plus")}</span>
        <span class="empty-art__spark empty-art__spark--two" aria-hidden="true">${icon("spark")}</span>
      </div>
      <h1 class="empty-title">${title}</h1>
      <p class="empty-text">记下第一笔收益或花费，看看投资收益能否覆盖今年的花费。所有数据只保存在这台设备。</p>
      <div class="empty-actions">
        <button class="btn btn--primary btn--block" type="button" data-action="add" data-type="income">
          ${icon("plus")}记一笔
        </button>
      </div>
    </div>`;
}

function heroFootnote(summary, coverage) {
  if (coverage.noExpense) {
    if (coverage.hasIncome) return { tone: "good", text: "今年还没有花费，收益全部留存" };
    if (coverage.hasLoss) {
      return {
        tone: "warn",
        text: `今年还没有花费，投资收益为 ${formatMoney(summary.incomeCents)}`,
      };
    }
    return { tone: "warn", text: "还没有投资收益，记一笔收益试试看" };
  }
  if (coverage.covered) {
    return { tone: "good", text: `收益已覆盖花费，结余 ${formatMoney(summary.netCents)}` };
  }
  if (coverage.hasLoss) {
    return {
      tone: "warn",
      text: `投资收益为负，还差 ${formatMoney(coverage.remainingCents)} 覆盖花费`,
    };
  }
  if (coverage.hasIncome) {
    return { tone: "warn", text: `还差 ${formatMoney(coverage.remainingCents)} 覆盖花费` };
  }
  return { tone: "warn", text: "还没有投资收益，记一笔收益试试看" };
}

function returnPeriodCard(year) {
  ensureReturnDay();
  const period = RETURN_PERIODS.has(ui.returnPeriod) ? ui.returnPeriod : "month";
  const anchor = ui.returnDay;
  const month = monthOf(anchor);
  let summary;
  let controlHtml;
  let caption;

  if (period === "day") {
    summary = computeReturnSummary(state.transactions, { year, day: anchor });
    caption = "当日收益";
    controlHtml = `<label class="input-row period-control">
      ${icon("calendar")}
      <input id="returnDayInput" type="date" value="${esc(anchor)}" min="${year}-01-01" max="${year}-12-31" aria-label="选择收益日期" />
    </label>`;
  } else if (period === "month") {
    summary = computeReturnSummary(state.transactions, { year, month });
    caption = "当月收益";
    const options = Array.from({ length: 12 }, (_, index) => index + 1)
      .map(
        (value) =>
          `<option value="${value}"${value === month ? " selected" : ""}>${value} 月</option>`,
      )
      .join("");
    controlHtml = `<label class="input-row period-control">
      ${icon("calendar")}
      <select id="returnMonthInput" aria-label="选择月份">${options}</select>
      ${icon("chevronDown")}
    </label>`;
  } else {
    summary = computeReturnSummary(state.transactions, { year });
    caption = "全年收益";
    controlHtml = `<button class="pill period-year-pill" type="button" data-action="open-year" aria-label="切换年份，当前 ${year} 年" aria-haspopup="dialog">
      ${icon("calendar")}
      <span>${year} 年</span>
      ${icon("chevronDown")}
    </button>`;
  }

  const amountClass =
    summary.incomeCents > 0 ? " is-positive" : summary.incomeCents < 0 ? " is-loss" : "";
  const amountText = formatMoney(summary.incomeCents);
  const amountCompact = amountText.length > 11 ? " is-compact" : "";
  const meta = summary.count > 0 ? `${summary.count} 笔收益` : "暂无收益记录";
  const buttons = [
    ["day", "日"],
    ["month", "月"],
    ["year", "年"],
  ]
    .map(
      ([id, label]) =>
        `<button type="button" data-action="set-return-period" data-period="${id}" class="${period === id ? "is-active" : ""}" aria-pressed="${period === id}">${label}</button>`,
    )
    .join("");

  return `<section class="card glass period-card" aria-labelledby="periodTitle">
    <div class="period-head">
      <h2 class="card-title" id="periodTitle">收益周期</h2>
      <p class="card-sub">按日、按月、按年查看投资收益；亏损按负数计入</p>
    </div>
    <div class="seg seg--fill period-seg" role="group" aria-label="选择收益周期">${buttons}</div>
    <div class="period-controls">${controlHtml}</div>
    <div class="period-result" aria-live="polite">
      <span class="period-caption">${caption}</span>
      <strong class="period-amount${amountClass}${amountCompact}">${amountText}</strong>
      <span class="period-meta">${meta}</span>
    </div>
  </section>`;
}

function overviewHtml(summary) {
  const year = state.settings.selectedYear;
  const coverage = coverageInfo(summary);
  const copy = coverageCopy(summary, coverage);
  const yearItems = filterTransactions(state.transactions, { year });
  const recent = yearItems.slice(0, 4);
  const footnote = heroFootnote(summary, coverage);
  const netText = formatNumberFromCents(Math.abs(summary.netCents));
  const netCondensed = netText.length > 10 ? " is-condensed" : "";
  const netNegative = summary.netCents < 0;
  const heroSign = netNegative ? `<span class="hero-amount__sign">−</span>` : "";
  const heroFootIcon = footnote.tone === "warn" ? "arrowDownRight" : "trendUpSmall";
  const greeting = greetingForHour(new Date().getHours());
  const selectedYearLabel = `${year} 年`;

  const ringValue = coverage.noExpense ? "—" : `${Math.round(coverage.ringPercent)}%`;
  const ringCaption = coverage.noExpense
    ? "暂无花费"
    : coverage.hasLoss
      ? "收益为负"
      : "已覆盖";
  const ringOffset = RING_CIRCUMFERENCE * (1 - coverage.ringPercent / 100);

  const hasMonthlyLoss = summary.monthly.some((month) => month.incomeCents < 0);
  const maxMonthValue = Math.max(
    1,
    ...summary.monthly.flatMap((month) => [Math.abs(month.incomeCents), month.expenseCents]),
  );
  const chartBars = summary.monthly
    .map((month) => {
      const incomeHeight = (Math.abs(month.incomeCents) / maxMonthValue) * 50;
      const expenseHeight = (month.expenseCents / maxMonthValue) * 50;
      const incomeBar =
        month.incomeCents > 0
          ? `<i class="chart-bar chart-bar--income" style="height:${Math.max(incomeHeight, 1.4).toFixed(2)}%;min-height:2.5px"></i>`
          : month.incomeCents < 0
            ? `<i class="chart-bar chart-bar--loss" style="height:${Math.max(incomeHeight, 1.4).toFixed(2)}%;min-height:2.5px"></i>`
            : `<i class="chart-bar chart-bar--ghost" aria-hidden="true"></i>`;
      const expenseBar =
        month.expenseCents > 0
          ? `<i class="chart-bar chart-bar--expense" style="height:${Math.max(expenseHeight, 1.4).toFixed(2)}%;min-height:2.5px"></i>`
          : `<i class="chart-bar chart-bar--ghost" aria-hidden="true"></i>`;
      const selected = ui.selectedMonth === month.month;
      const label = `${month.month} 月，收益 ${formatMoney(month.incomeCents)}，花费 ${formatMoney(month.expenseCents)}`;
      return `<button class="chart-col${selected ? " is-selected" : ""}${month.incomeCents < 0 ? " has-loss" : ""}" type="button" data-action="select-month" data-month="${month.month}" aria-pressed="${selected}" aria-label="${esc(label)}" title="${esc(label)}">
        <span class="chart-bars" aria-hidden="true">${incomeBar}${expenseBar}</span>
        <span class="chart-month">${month.month}月</span>
      </button>`;
    })
    .join("");

  let chartDetail = "收益向上，花费与亏损向下；点按月份查看详情";
  if (ui.selectedMonth !== null) {
    const month = summary.monthly[ui.selectedMonth - 1];
    if (month) {
      chartDetail = `${month.month} 月 · 收益 ${formatMoney(month.incomeCents)} · 花费 ${formatMoney(month.expenseCents)}`;
    }
  }

  const breakdownKind = ui.breakdown === "income" ? "income" : "expense";
  const breakdownItems =
    breakdownKind === "income" ? summary.categoryIncome : summary.categoryExpense;
  const breakdownEmptyText =
    breakdownKind === "income" ? "今年还没有收益记录" : "今年还没有花费记录";
  const breakdownRows = breakdownItems.length
    ? breakdownItems
        .map((item) => {
          const category = getCategory(breakdownKind, item.categoryId) ?? {
            icon: item.icon,
            tone: item.tone,
          };
          const width = Math.max(item.share * 100, 2);
          return `<div class="break-row${item.cents < 0 ? " is-loss" : ""}">
            ${catIconHtml(category, "cat-icon--sm")}
            <div class="break-info">
              <div class="break-line">
                <span class="break-label">${esc(item.label)}</span>
            <span class="break-amount">${formatMoney(item.cents)}</span>
              </div>
              <div class="break-track" aria-hidden="true"><span class="break-fill" style="width:${width.toFixed(1)}%"></span></div>
            </div>
            <span class="break-pct" aria-label="占比 ${sharePercentText(item.share)}">${sharePercentText(item.share)}</span>
          </div>`;
        })
        .join("")
    : `<div class="breakdown-empty">${icon(breakdownKind === "income" ? "chartColumn" : "wallet")}<span>${breakdownEmptyText}</span></div>`;

  const incomeCompact = formatMoney(summary.incomeCents).length > 10 ? " is-compact" : "";
  const expenseCompact = formatMoney(summary.expenseCents).length > 10 ? " is-compact" : "";
  const disclaimer = `<h1 class="sr-only">${selectedYearLabel}财务概览</h1>`;

  return `${overviewTopbar(year)}
    ${disclaimer}
    <div class="overview-stack">
      <section class="hero-card glass" aria-label="${selectedYearLabel}年度结余">
        <div class="hero-top">
          <div class="hero-kicker"><span class="hero-kicker__dot" aria-hidden="true"></span>${greeting} · ${selectedYearLabel}年度结余</div>
          <span class="hero-tag">收益 − 花费</span>
        </div>
        <div class="hero-amount${netCondensed}${netNegative ? " is-negative" : ""}">
          ${heroSign}
          <span class="hero-amount__cur" aria-hidden="true">¥</span>
          <span class="hero-amount__num">${netText}</span>
        </div>
        <div class="hero-foot${footnote.tone === "warn" ? " is-warn" : ""}">
          <span class="hero-foot__icon" aria-hidden="true">${icon(heroFootIcon)}</span>
          <span>${esc(footnote.text)}</span>
        </div>
      </section>

      <div class="stat-grid">
        <section class="stat-card glass${summary.incomeCents < 0 ? " stat-card--loss" : ""}" aria-label="年度投资收益">
          <div class="stat-head"><span class="stat-icon" aria-hidden="true">${icon("trendingUp")}</span><span>投资收益</span></div>
          <strong class="stat-amount stat-amount--income${summary.incomeCents < 0 ? " stat-amount--loss" : ""}${incomeCompact}">${formatMoney(summary.incomeCents)}</strong>
        </section>
        <section class="stat-card stat-card--expense glass" aria-label="年度花费">
          <div class="stat-head"><span class="stat-icon" aria-hidden="true">${icon("arrowDownRight")}</span><span>今年花费</span></div>
          <strong class="stat-amount stat-amount--expense${expenseCompact}">${formatMoney(summary.expenseCents)}</strong>
        </section>
      </div>

      ${returnPeriodCard(year)}

      <section class="coverage-card glass" aria-label="投资收益覆盖花费情况">
        <div class="coverage-ring">
          <svg viewBox="0 0 100 100" aria-hidden="true" focusable="false">
            <defs>
              <linearGradient id="coverageGradient" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" style="stop-color: var(--accent-bright)"></stop>
                <stop offset="1" style="stop-color: var(--accent)"></stop>
              </linearGradient>
            </defs>
            <circle class="ring-track" cx="50" cy="50" r="42"></circle>
            <circle class="ring-progress" cx="50" cy="50" r="42" stroke="url(#coverageGradient)" stroke-dasharray="${RING_CIRCUMFERENCE.toFixed(2)}" stroke-dashoffset="${ringOffset.toFixed(2)}"></circle>
          </svg>
          <div class="coverage-ring__label">
            <span class="coverage-ring__value">${ringValue}</span>
            <span class="coverage-ring__caption">${ringCaption}</span>
          </div>
        </div>
        <div class="coverage-text">
          <h2 class="coverage-title">${esc(copy.title)}</h2>
          <p class="coverage-detail">${esc(copy.detail)}</p>
        </div>
      </section>

      <section class="card glass" aria-labelledby="trendTitle">
        <div class="card-head">
          <div>
            <h2 class="card-title" id="trendTitle">月度走势</h2>
            <p class="card-sub">${selectedYearLabel} · 投资收益与花费对比</p>
          </div>
          <div class="legend" aria-hidden="true">
            <span class="legend__item"><i class="legend__dot legend__dot--income"></i>收益</span>
            ${hasMonthlyLoss ? `<span class="legend__item"><i class="legend__dot legend__dot--loss"></i>亏损</span>` : ""}
            <span class="legend__item"><i class="legend__dot legend__dot--expense"></i>花费</span>
          </div>
        </div>
        <div class="chart-plot">
          <div class="chart-grid" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
          <div class="chart-groups" role="group" aria-label="${selectedYearLabel}各月收益与花费">${chartBars}</div>
        </div>
        <p class="chart-detail" aria-live="polite"><span class="chart-detail__dot" aria-hidden="true"></span><span>${esc(chartDetail)}</span></p>
      </section>

      <section class="card glass${breakdownKind === "expense" ? " card--expense" : ""}" aria-labelledby="breakdownTitle">
        <div class="card-head">
          <div>
            <h2 class="card-title" id="breakdownTitle">构成分析</h2>
            <p class="card-sub">${breakdownKind === "income" ? "收益与亏损构成 · 占比按绝对值" : "今年花费主要去了哪里"}</p>
          </div>
          <div class="seg" role="group" aria-label="选择构成类型">
            <button type="button" data-action="set-breakdown" data-kind="expense" class="${breakdownKind === "expense" ? "is-active" : ""}" aria-pressed="${breakdownKind === "expense"}">支出</button>
            <button type="button" data-action="set-breakdown" data-kind="income" class="${breakdownKind === "income" ? "is-active" : ""}" aria-pressed="${breakdownKind === "income"}">收益</button>
          </div>
        </div>
        <div class="breakdown-list">${breakdownRows}</div>
      </section>

      <section class="card glass" aria-labelledby="recentTitle">
        <div class="card-head">
          <div>
            <h2 class="card-title" id="recentTitle">最近记录</h2>
            <p class="card-sub">${selectedYearLabel}共 ${summary.count} 笔</p>
          </div>
          ${
            summary.count > 4
              ? `<button class="btn btn--text" type="button" data-tab="ledger">全部 ${icon("chevronRight")}</button>`
              : ""
          }
        </div>
        <div class="tx-list">${transactionRowsHtml(recent)}</div>
      </section>
    </div>`;
}

function renderOverview() {
  ensureReturnDay();
  const summary = computeYearSummary(state.transactions, state.settings.selectedYear);
  els.overview.innerHTML =
    summary.count === 0 ? overviewEmptyHtml(state.settings.selectedYear) : overviewHtml(summary);
}

/* ------------------------------------------------------------------ */
/* Ledger                                                            */
/* ------------------------------------------------------------------ */

function ledgerEmptyYearHtml(year) {
  const title = year === currentYear() ? "今年还没有记录" : `${year} 年还没有记录`;
  return `<div class="empty-card empty-card--compact glass">
    <div class="empty-art">
      <span class="empty-orb" aria-hidden="true">${icon("receipt")}</span>
    </div>
    <h2 class="empty-title">${title}</h2>
    <p class="empty-text">记一笔之后，这里会按月份整理你的每一笔收益和花费。</p>
    <div class="empty-actions">
      <button class="btn btn--primary btn--small" type="button" data-action="add" data-type="income">${icon("plus")}记一笔</button>
    </div>
  </div>`;
}

function renderLedger() {
  const year = state.settings.selectedYear;
  const summary = computeYearSummary(state.transactions, year);
  const yearItems = summary.items;
  const incomeCount = yearItems.filter((item) => item.type === "income").length;
  const expenseCount = yearItems.filter((item) => item.type === "expense").length;

  els.ledgerYearLabel.textContent = `${year} 年`;
  els.ledgerYearButton.setAttribute("aria-label", `切换年份，当前 ${year} 年`);
  els.countAll.textContent = String(summary.count);
  els.countIncome.textContent = String(incomeCount);
  els.countExpense.textContent = String(expenseCount);
  els.ledger.querySelectorAll(".filter-chip").forEach((chip) => {
    const active = chip.dataset.type === ui.filterType;
    chip.classList.toggle("is-active", active);
    chip.setAttribute("aria-pressed", String(active));
  });
  els.ledgerControls.hidden = summary.count === 0;

  if (summary.count === 0) {
    els.ledgerSummary.innerHTML = "";
    els.ledgerList.innerHTML = ledgerEmptyYearHtml(year);
    return;
  }

  const filtered = filterTransactions(state.transactions, {
    year,
    type: ui.filterType,
    query: ui.query,
  });

  if (filtered.length === 0) {
    els.ledgerSummary.innerHTML = `共 <b>0</b> 笔`;
    els.ledgerList.innerHTML = `<div class="empty-card empty-card--compact glass">
      <div class="empty-art">
        <span class="empty-orb" aria-hidden="true">${icon("search")}</span>
      </div>
      <h2 class="empty-title">没有找到匹配的记录</h2>
      <p class="empty-text">换个关键词，或清除筛选条件再试试。</p>
      <div class="empty-actions">
        <button class="btn btn--glass btn--small" type="button" data-action="clear-filters">${icon("refresh")}清除筛选</button>
      </div>
    </div>`;
    return;
  }

  const filteredIncome = filtered
    .filter((item) => item.type === "income")
    .reduce((sum, item) => sum + item.amountCents, 0);
  const filteredExpense = filtered
    .filter((item) => item.type === "expense")
    .reduce((sum, item) => sum + item.amountCents, 0);
  els.ledgerSummary.innerHTML = `共 <b>${filtered.length}</b> 笔<span class="ledger-summary__sep" aria-hidden="true"></span>收益 <b>${formatMoney(filteredIncome)}</b><span class="ledger-summary__sep" aria-hidden="true"></span>花费 <b>${formatMoney(filteredExpense)}</b>`;

  const groups = groupByMonth(filtered);
  els.ledgerList.innerHTML = groups
    .map((group) => {
      const incomeTotal =
        group.incomeCents > 0
          ? `<span class="month-totals__in">收 ${formatMoney(group.incomeCents)}</span>`
          : group.incomeCents < 0
            ? `<span class="month-totals__in is-loss">亏 ${formatMoney(Math.abs(group.incomeCents))}</span>`
            : "";
      const totals = [
        incomeTotal,
        group.expenseCents > 0
          ? `<span class="month-totals__out">支 ${formatMoney(group.expenseCents)}</span>`
          : "",
      ].join("");
      return `<section class="glass month-group" aria-label="${year} 年 ${group.month} 月账单">
        <div class="month-head">
          <span class="month-title">${group.label}</span>
          <span class="month-totals">${totals}</span>
        </div>
        <div class="tx-list">${transactionRowsHtml(group.items)}</div>
      </section>`;
    })
    .join("");
}

/* ------------------------------------------------------------------ */
/* Settings                                                          */
/* ------------------------------------------------------------------ */

function installHelpText() {
  if (IS_IOS) {
    return "在 Safari 中点击底部「分享」按钮，选择「添加到主屏幕」，即可像 App 一样全屏、离线使用。";
  }
  return "在浏览器菜单中选择「安装应用」或「添加到主屏幕」，即可像 App 一样全屏、离线使用。";
}

function settingsHtml() {
  const settings = state.settings;
  const accent = ACCENTS.find((item) => item.id === settings.accent) ?? ACCENTS[0];
  const total = state.transactions.length;
  const customActive = Boolean(settings.useCustomPhoto && settings.customImage);

  const modeButtons = MODES.map(
    (mode) => `<button type="button" data-action="set-mode" data-mode="${mode.id}" class="${settings.mode === mode.id ? "is-active" : ""}" aria-pressed="${settings.mode === mode.id}">${mode.label}</button>`,
  ).join("");

  const accentSwatches = ACCENTS.map(
    (item) => `<button class="accent-swatch${settings.accent === item.id ? " is-selected" : ""}" type="button" data-action="set-accent" data-accent="${item.id}" style="--sw:${item.color};--sw-bright:${item.bright}" aria-label="${item.label}" aria-pressed="${settings.accent === item.id}">${icon("check")}</button>`,
  ).join("");

  const bgTiles = BACKGROUNDS.map((background) => {
    const selected = !customActive && settings.background === background.id;
    return `<button class="bg-tile${selected ? " is-selected" : ""}" type="button" data-action="set-bg" data-bg="${background.id}" aria-label="${background.label}背景" aria-pressed="${selected}">
      <span class="bg-tile__label">${background.label}</span>
      <span class="bg-tile__check" aria-hidden="true">${icon("check")}</span>
    </button>`;
  }).join("");

  const photoTile = `<button class="bg-tile bg-tile--photo${settings.customImage ? " has-photo" : ""}${customActive ? " is-selected" : ""}" type="button" data-action="${settings.customImage ? "use-photo" : "pick-photo"}" ${settings.customImage ? `style="background-image:url('${settings.customImage}')"` : ""} aria-label="${settings.customImage ? "使用我的照片背景" : "从相册选择背景照片"}" aria-pressed="${customActive}" ${settings.customImage ? "" : 'aria-haspopup="file"'}">
    ${settings.customImage ? "" : `<span class="bg-tile__icon" aria-hidden="true">${icon("image")}</span>`}
    <span class="bg-tile__label">${settings.customImage ? "我的照片" : "相册照片"}</span>
    ${settings.customImage ? `<span class="bg-tile__check" aria-hidden="true">${icon("check")}</span>` : ""}
  </button>`;

  const customActions = settings.customImage
    ? `<div class="bg-custom-actions">
        <button class="btn btn--text" type="button" data-action="pick-photo">${icon("image")}更换照片</button>
        <button class="btn btn--text is-danger" type="button" data-action="remove-photo">${icon("trash")}移除照片</button>
      </div>`
    : "";

  return `<div class="settings-section">
      <div class="section-head">
        <h2>外观</h2>
        <p>深色、浅色，或跟随系统；再挑一个喜欢的主题色。</p>
      </div>
      <div class="glass settings-card">
        <div class="setting-block">
          <span class="setting-label">显示模式</span>
          <div class="seg seg--fill" role="group" aria-label="显示模式">${modeButtons}</div>
        </div>
        <div class="setting-block">
          <div class="setting-label-row">
            <span class="setting-label">主题色</span>
            <span class="setting-value">${accent.label}</span>
          </div>
          <div class="accent-row" role="group" aria-label="主题色">${accentSwatches}</div>
        </div>
      </div>
    </div>

    <div class="settings-section">
      <div class="section-head">
        <h2>背景</h2>
        <p>六款内置渐变，或从相册选一张属于你的照片。</p>
      </div>
      <div class="glass settings-card">
        <div class="bg-grid" role="group" aria-label="背景选择">${bgTiles}${photoTile}</div>
        ${customActions}
      </div>
    </div>

    <div class="settings-section">
      <div class="section-head">
        <h2>数据与备份</h2>
        <p>账目只保存在这台设备，也可以随时导出为文件。</p>
      </div>
      <div class="glass list-card">
        <button class="setting-row" type="button" data-action="export">
          <span class="setting-row__icon" aria-hidden="true">${icon("download")}</span>
          <span class="setting-row__main">
            <span class="setting-row__title">导出备份</span>
            <span class="setting-row__sub">账目、主题与背景设置打包为 JSON</span>
          </span>
          ${icon("chevronRight", "setting-row__chevron")}
        </button>
        <button class="setting-row" type="button" data-action="import">
          <span class="setting-row__icon setting-row__icon--sky" aria-hidden="true">${icon("upload")}</span>
          <span class="setting-row__main">
            <span class="setting-row__title">导入备份</span>
            <span class="setting-row__sub">用备份文件替换当前账本</span>
          </span>
          ${icon("chevronRight", "setting-row__chevron")}
        </button>
        <button class="setting-row is-danger" type="button" data-action="clear-data" ${total === 0 ? "disabled" : ""}>
          <span class="setting-row__icon" aria-hidden="true">${icon("trash")}</span>
          <span class="setting-row__main">
            <span class="setting-row__title">清空账本</span>
            <span class="setting-row__sub">${total === 0 ? "目前没有可清空的记录" : `删除全部 ${total} 笔记录`}</span>
          </span>
          ${icon("chevronRight", "setting-row__chevron")}
        </button>
      </div>
    </div>

    ${
      IS_STANDALONE
        ? ""
        : `<div class="soft-card soft-card--install">
            ${icon("share")}
            <div>
              <b>把财富自由账本放到主屏幕</b>
              <p>${installHelpText()}</p>
            </div>
          </div>`
    }

    <div class="soft-card">
      ${icon("shield")}
      <div>
        <b>你的账本，只属于这台设备</b>
        <p>没有账号，没有联网上传。账单保存在本机浏览器中；清理浏览器数据或卸载前，记得先导出备份。</p>
      </div>
    </div>

    <div class="about-line">${icon("spark")}财富自由账本 v${APP_VERSION} · 用心记好每一笔</div>`;
}

function renderSettings() {
  els.settingsContent.innerHTML = settingsHtml();
}

function refocusSettings(selector) {
  const target = els.settingsContent.querySelector(selector);
  if (target) target.focus({ preventScroll: true });
}

/* ------------------------------------------------------------------ */
/* Rendering & navigation                                            */
/* ------------------------------------------------------------------ */

function playPanelEntrance(panel) {
  if (REDUCED_MOTION || !panel) return;
  panel.classList.remove("is-entering");
  // Reading offsetWidth restarts the CSS animation when the same tab is re-entered.
  void panel.offsetWidth;
  panel.classList.add("is-entering");
  window.clearTimeout(panel._entranceTimer);
  panel._entranceTimer = window.setTimeout(() => {
    panel.classList.remove("is-entering");
  }, 520);
}

function switchTab(tab, { scroll = true } = {}) {
  if (!TAB_ORDER.includes(tab)) return;
  const changed = tab !== ui.currentTab;
  ui.currentTab = tab;
  document.documentElement.dataset.activeTab = tab;

  TAB_ORDER.forEach((name) => {
    panels[name].hidden = name !== tab;
    const tabButton = document.querySelector(`.dock-btn[data-tab="${name}"]`);
    if (!tabButton) return;
    const active = name === tab;
    tabButton.classList.toggle("is-active", active);
    tabButton.setAttribute("aria-selected", String(active));
    tabButton.tabIndex = active ? 0 : -1;
  });
  els.dockIndicator.style.transform = `translateX(${TAB_ORDER.indexOf(tab) * 100}%)`;

  if (changed) {
    if (tab === "overview") renderOverview();
    if (tab === "ledger") renderLedger();
    if (tab === "settings") renderSettings();
    playPanelEntrance(panels[tab]);
  }
  if (scroll) window.scrollTo({ top: 0, behavior: "auto" });
}

function renderAll() {
  applyAppearance();
  renderOverview();
  renderLedger();
  renderSettings();
}

/* ------------------------------------------------------------------ */
/* Editor                                                            */
/* ------------------------------------------------------------------ */

function clearAmountError() {
  els.amountError.textContent = "";
  els.amountBox.classList.remove("is-error");
  els.amountInput.removeAttribute("aria-invalid");
}

function showAmountError(message) {
  els.amountError.textContent = message;
  els.amountBox.classList.remove("is-error");
  void els.amountBox.offsetWidth;
  els.amountBox.classList.add("is-error");
  els.amountInput.setAttribute("aria-invalid", "true");
  els.amountInput.focus({ preventScroll: true });
}

function clearDateError() {
  els.dateError.textContent = "";
}

function showDateError(message) {
  els.dateError.textContent = message;
  els.dateInput.focus({ preventScroll: true });
}

function renderCategoryGrid() {
  const categories = getCategories(ui.editor.type);
  if (!categories.some((category) => category.id === ui.editor.category)) {
    ui.editor.category = categories[0].id;
  }
  els.categoryGrid.innerHTML = categories
    .map((category) => {
      const selected = category.id === ui.editor.category;
      return `<button class="cat-tile${selected ? " is-selected" : ""}" type="button" data-action="select-category" data-category="${category.id}" aria-pressed="${selected}">
        ${catIconHtml(category)}
        <span>${esc(category.label)}</span>
        <span class="cat-tile__check" aria-hidden="true">${icon("check")}</span>
      </button>`;
    })
    .join("");
}

function syncCategorySelection() {
  els.categoryGrid.querySelectorAll(".cat-tile").forEach((tile) => {
    const selected = tile.dataset.category === ui.editor.category;
    tile.classList.toggle("is-selected", selected);
    tile.setAttribute("aria-pressed", String(selected));
  });
}

function renderEditorState() {
  els.editorDialog.querySelectorAll(".type-btn").forEach((button) => {
    const active = button.dataset.type === ui.editor.type;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  const incomeMode = ui.editor.type === "income";
  els.signToggle.hidden = !incomeMode;
  els.signToggle.querySelectorAll("button").forEach((button) => {
    const active = incomeMode && button.dataset.sign === (ui.editor.direction < 0 ? "negative" : "positive");
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  els.amountBox.classList.toggle("is-loss", incomeMode && ui.editor.direction < 0);
  renderCategoryGrid();
}

function openEditor(transaction = null, defaultType = "income") {
  const type = transaction?.type === "expense" || (!transaction && defaultType === "expense") ? "expense" : "income";
  const initialAmount = transaction ? centsToInput(transaction.amountCents) : "";
  ui.editor = {
    id: transaction?.id ?? null,
    original: transaction ?? null,
    type,
    direction: transaction?.type === "income" && transaction.amountCents < 0 ? -1 : 1,
    amount: initialAmount,
    category: transaction?.category ?? getCategories(type)[0].id,
    date: transaction?.date ?? todayISO(),
    note: transaction?.note ?? "",
  };

  els.editorTitle.textContent = transaction ? "编辑记录" : "记一笔";
  els.editorDelete.classList.toggle("is-hidden", !transaction);
  els.saveButton.textContent = transaction ? "保存修改" : "保存记录";
  els.amountInput.value = initialAmount;
  els.dateInput.value = ui.editor.date;
  els.noteInput.value = ui.editor.note;
  clearAmountError();
  clearDateError();
  renderEditorState();
  openDialog(els.editorDialog);

  if (HAS_FINE_POINTER) {
    window.setTimeout(() => {
      if (!els.editorDialog.open) return;
      const input = els.amountInput;
      input.focus({ preventScroll: true });
      const end = input.value.length;
      try {
        input.setSelectionRange(end, end);
      } catch {
        // Some browsers do not expose selection for decimal-style inputs.
      }
    }, 380);
  }
}

function closeEditor() {
  closeDialog(els.editorDialog);
}

function setEditorType(type) {
  if (type !== "income" && type !== "expense") return;
  if (ui.editor.type === type) return;
  ui.editor.type = type;
  if (type === "expense") ui.editor.direction = 1;
  ui.editor.category = getCategories(type)[0].id;
  renderEditorState();
}

function setEditorSign(sign) {
  if (ui.editor.type !== "income") return;
  const direction = sign === "negative" ? -1 : 1;
  if (ui.editor.direction === direction) return;
  ui.editor.direction = direction;
  renderEditorState();
  clearAmountError();
}

function selectEditorCategory(categoryId) {
  if (!getCategory(ui.editor.type, categoryId)) return;
  ui.editor.category = categoryId;
  syncCategorySelection();
}

function handleAmountInput() {
  const raw = els.amountInput.value;
  const sanitized = sanitizeAmountInput(raw);
  if (sanitized !== raw) {
    const position = Math.min(els.amountInput.selectionStart ?? sanitized.length, sanitized.length);
    els.amountInput.value = sanitized;
    try {
      els.amountInput.setSelectionRange(position, position);
    } catch {
      // Ignore selection errors on browsers with restricted input APIs.
    }
  }
  ui.editor.amount = els.amountInput.value;
  if (ui.editor.amount && amountInputToCents(ui.editor.amount) !== null) {
    clearAmountError();
  }
}

function handleAmountBlur() {
  const cents = amountInputToCents(els.amountInput.value);
  if (cents !== null) {
    const formatted = centsToInput(cents);
    els.amountInput.value = formatted;
    ui.editor.amount = formatted;
    clearAmountError();
  } else {
    ui.editor.amount = els.amountInput.value;
  }
}

function handleEditorSubmit(event) {
  event.preventDefault();

  const magnitudeCents = amountInputToCents(els.amountInput.value);
  ui.editor.amount = els.amountInput.value;
  ui.editor.date = els.dateInput.value;
  ui.editor.note = els.noteInput.value.slice(0, MAX_NOTE_LENGTH);

  if (magnitudeCents === null) {
    showAmountError(ui.editor.amount ? "请输入大于 0 的金额，最多两位小数" : "请输入金额");
    return;
  }
  if (!isISODate(ui.editor.date)) {
    showDateError("请选择正确的日期");
    return;
  }
  clearDateError();
  const amountCents =
    ui.editor.type === "income" && ui.editor.direction < 0 ? -magnitudeCents : magnitudeCents;

  let saved;
  try {
    const input = {
      type: ui.editor.type,
      category: ui.editor.category,
      amountCents,
      date: ui.editor.date,
      note: ui.editor.note,
    };
    saved = ui.editor.original
      ? updateTransactionFields(ui.editor.original, input)
      : createTransaction(input);
  } catch (error) {
    showAmountError(error?.message || "保存失败，请检查输入");
    return;
  }

  const previousTransactions = state.transactions;
  const previousYear = state.settings.selectedYear;
  let nextTransactions;
  if (ui.editor.id) {
    nextTransactions = previousTransactions.some((item) => item.id === ui.editor.id)
      ? previousTransactions.map((item) => (item.id === ui.editor.id ? saved : item))
      : [...previousTransactions, saved];
  } else {
    nextTransactions = [...previousTransactions, saved];
  }

  state.transactions = nextTransactions;
  state.settings.selectedYear = yearOf(saved.date);
  if (!persistState({ silent: true })) {
    state.transactions = previousTransactions;
    state.settings.selectedYear = previousYear;
    showAmountError("保存失败：本地存储空间不足");
    return;
  }

  const wasEditing = Boolean(ui.editor.original);
  const savedType = saved.type;
  const savedIsLoss = saved.type === "income" && saved.amountCents < 0;
  ui.editor.original = null;
  ui.editor.id = null;
  resetLedgerFilters();
  closeDialog(els.editorDialog);
  renderAll();

  if (wasEditing) {
    showToast("已更新这笔记录");
  } else {
    showToast(savedIsLoss ? "已记下这笔亏损" : savedType === "income" ? "已记下这笔收益" : "已记下这笔花费");
  }
}

function handleDeleteFromEditor() {
  if (!ui.editor.id) return;
  const transaction = state.transactions.find((item) => item.id === ui.editor.id);
  if (!transaction) {
    closeEditor();
    return;
  }
  const category = categoryFor(transaction);
  const id = transaction.id;
  openConfirm({
    title: "删除这笔记录？",
    message: `${category.label} ${formatTransactionAmount(transaction)} · ${formatDateLabel(transaction.date, { withYear: true })}\n删除后无法恢复。`,
    confirmText: "删除",
    tone: "danger",
    iconName: "trash",
    onConfirm: () => {
      const previous = state.transactions;
      state.transactions = previous.filter((item) => item.id !== id);
      if (!persistState({ silent: true })) {
        state.transactions = previous;
        closeDialog(els.editorDialog);
        showToast("删除失败，请重试", "error");
        return;
      }
      closeDialog(els.editorDialog);
      resetLedgerFilters();
      renderAll();
      showToast("记录已删除");
    },
  });
}

/* ------------------------------------------------------------------ */
/* Data actions                                                      */
/* ------------------------------------------------------------------ */

function requestClearData() {
  if (state.transactions.length === 0) return;
  openConfirm({
    title: "清空整个账本？",
    message: `将删除全部 ${state.transactions.length} 笔记录，且无法撤销。建议先导出一份备份。`,
    confirmText: "清空账本",
    tone: "danger",
    iconName: "trash",
    onConfirm: () => {
      const previousTransactions = state.transactions;
      state.transactions = [];
      if (!persistState({ silent: true })) {
        state.transactions = previousTransactions;
        showToast("清空失败，请重试", "error");
        return;
      }
      resetLedgerFilters();
      renderAll();
      showToast("账本已清空");
    },
  });
}

async function exportBackup() {
  const payload = buildExportPayload(state);
  const text = JSON.stringify(payload, null, 2);
  const filename = backupFileName();
  const blob = new Blob([text], { type: "application/json" });
  const isTouch = navigator.maxTouchPoints > 0 || window.matchMedia("(pointer: coarse)").matches;

  if (isTouch && typeof File === "function" && navigator.canShare && navigator.share) {
    try {
      const file = new File([blob], filename, { type: "application/json" });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: "财富自由账本备份" });
        return;
      }
    } catch (error) {
      if (error?.name === "AbortError") return;
      console.warn("系统分享不可用，改为下载备份。", error);
    }
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 3000);
  showToast("备份文件已导出");
}

async function handleImportSelected(event) {
  const input = event.currentTarget;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  if (file.size > 6_000_000) {
    showToast("备份文件过大，无法读取", "error");
    return;
  }

  try {
    const text = await file.text();
    const imported = parseImportPayload(text, new Date());
    const importedCount = imported.transactions.length;
    openConfirm({
      title: "用备份替换当前账本？",
      message: `备份中有 ${importedCount} 笔记录。\n导入后会替换当前 ${state.transactions.length} 笔记录与外观设置，且无法撤销。`,
      confirmText: "导入备份",
      iconName: "upload",
      onConfirm: () => {
        const previous = state;
        state = normalizeState(imported, new Date());
        if (!persistState({ silent: true })) {
          state = previous;
          showToast("导入失败：本地存储空间不足", "error");
          return;
        }
        resetLedgerFilters();
        ui.breakdown = "expense";
        renderAll();
        switchTab("overview");
        showToast(`已导入 ${state.transactions.length} 笔记录`);
      },
    });
  } catch (error) {
    console.warn("读取备份失败", error);
    showToast(error?.message || "无法读取备份文件", "error", { duration: 3200 });
  }
}

/* ------------------------------------------------------------------ */
/* Background photo                                                  */
/* ------------------------------------------------------------------ */

function loadImageFromFile(file) {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("无法读取这张图片，请换一张 JPG 或 PNG 照片"));
    };
    image.src = objectUrl;
  });
}

async function compressPhoto(file) {
  if (!file.type.startsWith("image/")) {
    throw new Error("请选择一张图片");
  }
  const image = await loadImageFromFile(file);
  const naturalWidth = image.naturalWidth || image.width;
  const naturalHeight = image.naturalHeight || image.height;
  if (!naturalWidth || !naturalHeight) throw new Error("无法读取这张图片的尺寸");

  const maxSide = 1600;
  const scale = Math.min(1, maxSide / Math.max(naturalWidth, naturalHeight));
  const width = Math.max(1, Math.round(naturalWidth * scale));
  const height = Math.max(1, Math.round(naturalHeight * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("当前浏览器无法处理图片");
  context.fillStyle = "#07151b";
  context.fillRect(0, 0, width, height);
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, width, height);

  let quality = 0.82;
  let dataUrl = canvas.toDataURL("image/jpeg", quality);
  while (dataUrl.length > MAX_IMAGE_DATA_URL_LENGTH && quality > 0.46) {
    quality -= 0.08;
    dataUrl = canvas.toDataURL("image/jpeg", quality);
  }
  canvas.width = 0;
  canvas.height = 0;
  if (dataUrl.length > MAX_IMAGE_DATA_URL_LENGTH + 200_000) {
    throw new Error("照片体积过大，请换一张更小的照片");
  }
  return dataUrl;
}

async function handlePhotoSelected(event) {
  const input = event.currentTarget;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  showToast("正在处理照片…", "info", { duration: 6000 });
  try {
    const dataUrl = await compressPhoto(file);
    const previousSettings = { ...state.settings };
    state.settings.customImage = dataUrl;
    state.settings.useCustomPhoto = true;
    const saved = persistState({ silent: true });
    if (!saved) {
      state.settings = previousSettings;
      showToast("照片太大，本地空间不足，请换一张试试", "error", { duration: 3200 });
      return;
    }
    applyAppearance();
    renderSettings();
    showToast("照片背景已换好");
  } catch (error) {
    console.warn("处理背景照片失败", error);
    showToast(error?.message || "无法读取这张图片", "error", { duration: 3200 });
  }
}

function removePhotoBackground() {
  if (!state.settings.customImage) return;
  const previousSettings = { ...state.settings };
  state.settings.customImage = null;
  state.settings.useCustomPhoto = false;
  if (!persistState({ silent: true })) {
    state.settings = previousSettings;
    showToast("保存失败，请重试", "error");
    return;
  }
  applyAppearance();
  renderSettings();
  showToast("已移除照片背景");
}

/* ------------------------------------------------------------------ */
/* Event handling                                                    */
/* ------------------------------------------------------------------ */

function findTransaction(id) {
  return state.transactions.find((item) => item.id === id) ?? null;
}

function handleAction(actionElement) {
  const action = actionElement.dataset.action;

  switch (action) {
    case "open-year":
      openYearDialog();
      break;

    case "select-year":
      selectYear(Number(actionElement.dataset.year));
      break;

    case "set-return-period": {
      const period = actionElement.dataset.period;
      if (!RETURN_PERIODS.has(period) || ui.returnPeriod === period) return;
      ui.returnPeriod = period;
      renderOverview();
      els.overview
        .querySelector(`[data-action="set-return-period"][data-period="${period}"]`)
        ?.focus({ preventScroll: true });
      break;
    }

    case "add":
      openEditor(null, actionElement.dataset.type === "expense" ? "expense" : "income");
      break;

    case "edit-tx": {
      const transaction = findTransaction(actionElement.dataset.id);
      if (!transaction) {
        showToast("这笔记录已不存在", "error");
        renderAll();
        return;
      }
      openEditor(transaction);
      break;
    }

    case "clear-data":
      requestClearData();
      break;

    case "select-month": {
      const month = Number(actionElement.dataset.month);
      if (!Number.isInteger(month) || month < 1 || month > 12) return;
      ui.selectedMonth = ui.selectedMonth === month ? null : month;
      renderOverview();
      const nextButton = els.overview.querySelector(
        `[data-action="select-month"][data-month="${month}"]`,
      );
      nextButton?.focus({ preventScroll: true });
      break;
    }

    case "set-breakdown": {
      const kind = actionElement.dataset.kind === "income" ? "income" : "expense";
      if (ui.breakdown === kind) return;
      ui.breakdown = kind;
      renderOverview();
      els.overview
        .querySelector(`[data-action="set-breakdown"][data-kind="${kind}"]`)
        ?.focus({ preventScroll: true });
      break;
    }

    case "filter-type": {
      const type = ["all", "income", "expense"].includes(actionElement.dataset.type)
        ? actionElement.dataset.type
        : "all";
      if (ui.filterType === type) return;
      ui.filterType = type;
      renderLedger();
      break;
    }

    case "clear-filters":
      resetLedgerFilters();
      renderLedger();
      els.searchInput.focus({ preventScroll: true });
      break;

    case "set-mode": {
      const mode = MODES.some((item) => item.id === actionElement.dataset.mode)
        ? actionElement.dataset.mode
        : "dark";
      if (state.settings.mode === mode) return;
      state.settings.mode = mode;
      persistState();
      applyAppearance();
      renderSettings();
      refocusSettings(`[data-action="set-mode"][data-mode="${mode}"]`);
      break;
    }

    case "set-accent": {
      const accent = ACCENTS.find((item) => item.id === actionElement.dataset.accent);
      if (!accent || state.settings.accent === accent.id) return;
      state.settings.accent = accent.id;
      persistState();
      applyAppearance();
      renderSettings();
      refocusSettings(`[data-action="set-accent"][data-accent="${accent.id}"]`);
      break;
    }

    case "set-bg": {
      const background = BACKGROUNDS.find((item) => item.id === actionElement.dataset.bg);
      if (!background) return;
      if (state.settings.background === background.id && !state.settings.useCustomPhoto) return;
      state.settings.background = background.id;
      state.settings.useCustomPhoto = false;
      persistState();
      applyAppearance();
      renderSettings();
      refocusSettings(`[data-action="set-bg"][data-bg="${background.id}"]`);
      break;
    }

    case "pick-photo":
      els.photoInput.value = "";
      els.photoInput.click();
      break;

    case "use-photo":
      if (!state.settings.customImage) {
        els.photoInput.value = "";
        els.photoInput.click();
        return;
      }
      if (state.settings.useCustomPhoto) return;
      state.settings.useCustomPhoto = true;
      persistState();
      applyAppearance();
      renderSettings();
      refocusSettings('[data-action="use-photo"]');
      break;

    case "remove-photo":
      removePhotoBackground();
      break;

    case "export":
      exportBackup();
      break;

    case "import":
      els.importInput.value = "";
      els.importInput.click();
      break;

    case "set-editor-type":
      setEditorType(actionElement.dataset.type);
      break;

    case "set-editor-sign":
      setEditorSign(actionElement.dataset.sign);
      break;

    case "select-category":
      selectEditorCategory(actionElement.dataset.category);
      break;

    case "delete-editor":
      handleDeleteFromEditor();
      break;

    case "close-dialog": {
      const dialog = document.getElementById(actionElement.dataset.dialog);
      closeDialog(dialog);
      break;
    }

    case "confirm-ok":
      handleConfirmOk();
      break;

    case "confirm-cancel":
      handleConfirmCancel();
      break;

    default:
      break;
  }
}

function handleDocumentClick(event) {
  const target = event.target;

  // Tab controls (dock buttons and "view all" links).
  const tabElement = target.closest("[data-tab]");
  if (tabElement && !target.closest("dialog")) {
    switchTab(tabElement.dataset.tab);
    return;
  }

  const actionElement = target.closest("[data-action]");
  if (actionElement) {
    handleAction(actionElement);
    return;
  }

  // Clicking the dimmed backdrop closes year / confirm dialogs. The editor is
  // intentionally not dismissed this way so a half-written entry is not lost.
  if (target instanceof HTMLDialogElement && target.open && target !== els.editorDialog) {
    const rect = target.getBoundingClientRect();
    const outside =
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom;
    if (outside) closeDialog(target);
  }
}

function handleReturnPeriodChange(event) {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;

  if (target.id === "returnDayInput") {
    const value = target.value;
    if (!isISODate(value) || yearOf(value) !== state.settings.selectedYear) {
      renderOverview();
      return;
    }
    ui.returnDay = value;
    renderOverview();
  } else if (target.id === "returnMonthInput") {
    const month = Number(target.value);
    if (!Number.isInteger(month) || month < 1 || month > 12) return;
    ui.returnDay = `${state.settings.selectedYear}-${String(month).padStart(2, "0")}-01`;
    renderOverview();
  }
}

function bindEvents() {
  document.addEventListener("click", handleDocumentClick);
  document.addEventListener("change", handleReturnPeriodChange);
  els.editorForm.addEventListener("submit", handleEditorSubmit);
  els.editorClose.addEventListener("click", closeEditor);
  els.editorDelete.addEventListener("click", handleDeleteFromEditor);
  els.amountInput.addEventListener("input", handleAmountInput);
  els.amountInput.addEventListener("blur", handleAmountBlur);
  els.dateInput.addEventListener("change", () => {
    ui.editor.date = els.dateInput.value;
    clearDateError();
  });
  els.noteInput.addEventListener("input", () => {
    ui.editor.note = els.noteInput.value.slice(0, MAX_NOTE_LENGTH);
  });
  els.searchInput.addEventListener("input", () => {
    ui.query = els.searchInput.value;
    renderLedger();
  });
  els.photoInput.addEventListener("change", handlePhotoSelected);
  els.importInput.addEventListener("change", handleImportSelected);

  [els.yearDialog, els.confirmDialog, els.editorDialog].forEach((dialog) => {
    dialog.addEventListener("close", () => {
      if (dialog === els.confirmDialog) ui.pendingConfirm = null;
      if (dialog === els.editorDialog) {
        ui.editor.original = null;
        ui.editor.id = null;
      }
      syncBodyLock();
    });
  });

  COLOR_SCHEME_QUERY.addEventListener?.("change", () => {
    if (state.settings.mode === "auto") applyAppearance();
  });

  // Keep the editor sheet exactly where it is while the on-screen keyboard is
  // open and let the keyboard overlay its lower edge — matching the native app.
  // iOS 26+ standalone shrinks window.innerHeight and visualViewport.height
  // together, which drags a bottom-anchored sheet up by the full keyboard
  // height; we latch the sheet to its resting top/height so nothing moves.
  // `preventScroll` focus stops the classic iOS Safari visual-viewport pan that
  // used to shove the sheet off-screen.
  let restingTop = 0;
  let restingHeight = 0;
  let restingFullHeight = 0;
  let sheetLocked = false;

  const captureRestingSheet = () => {
    if (!els.editorDialog.open || sheetLocked) return;
    // Never re-measure while the keyboard/pan is active, otherwise the latched
    // "resting" position would actually be the shifted position.
    const viewport = window.visualViewport;
    if (viewport && (viewport.offsetTop > 1 || viewport.height < restingFullHeight - 80)) return;
    const rect = els.editorDialog.getBoundingClientRect();
    restingTop = rect.top;
    restingHeight = rect.height;
  };

  const latchFullHeight = () => {
    const viewport = window.visualViewport;
    const height = Math.max(window.innerHeight, viewport ? viewport.height : 0);
    if (height > restingFullHeight) restingFullHeight = height;
  };

  // On iOS 26 a fixed element can be positioned relative to the inner (visual)
  // viewport instead of the layout viewport. Detect that with the fixed scene
  // layer: if it reports a negative top while the visual viewport is panned,
  // fixed coordinates already track the visual viewport and the pan must not
  // be added again.
  const fixedTracksVisualViewport = () => {
    const viewport = window.visualViewport;
    if (!viewport || viewport.offsetTop < 40) return false;
    const probe = document.querySelector(".scene");
    return Boolean(probe && probe.getBoundingClientRect().top < -20);
  };

  const unlockSheet = () => {
    if (!sheetLocked) return;
    sheetLocked = false;
    const dialog = els.editorDialog;
    dialog.style.removeProperty("top");
    dialog.style.removeProperty("height");
    dialog.style.removeProperty("bottom");
    document.documentElement.classList.remove("keyboard-open");
    document.documentElement.style.removeProperty("--keyboard-occlusion");
    captureRestingSheet();
  };

  const syncKeyboard = () => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    latchFullHeight();
    const occlusion = Math.max(0, restingFullHeight - viewport.height);
    const rawPan = Math.max(0, viewport.offsetTop || 0);
    const pan = fixedTracksVisualViewport() ? 0 : rawPan;
    const keyboardOpen = els.editorDialog.open && (occlusion > 100 || rawPan > 100);

    if (!keyboardOpen) {
      unlockSheet();
      return;
    }

    if (!sheetLocked) sheetLocked = true;
    const dialog = els.editorDialog;
    // `pan` compensates the classic Safari visual-viewport pan (offsetTop > 0);
    // in the iOS 26+ standalone shrink model it is 0, so the sheet is pinned to
    // its resting top and the keyboard simply overlays the bottom edge.
    dialog.style.setProperty("top", `${Math.round(restingTop + pan)}px`);
    dialog.style.setProperty("height", `${Math.round(restingHeight)}px`);
    dialog.style.setProperty("bottom", "auto");
    // Safety net: never leave the sheet's top edge above the visible area.
    const appliedTop = parseFloat(dialog.style.top) || 0;
    const screenTop = dialog.getBoundingClientRect().top - pan;
    if (screenTop < 0) {
      dialog.style.setProperty("top", `${Math.round(appliedTop - screenTop)}px`);
    }
    document.documentElement.classList.add("keyboard-open");
    document.documentElement.style.setProperty(
      "--keyboard-occlusion",
      `${Math.round(occlusion)}px`
    );
  };

  window.visualViewport?.addEventListener("resize", syncKeyboard);
  window.visualViewport?.addEventListener("scroll", syncKeyboard);
  window.addEventListener("resize", syncKeyboard);
  window.addEventListener("orientationchange", () => {
    restingFullHeight = 0;
    if (sheetLocked) unlockSheet();
    window.setTimeout(syncKeyboard, 120);
  });
  els.editorDialog.addEventListener("toggle", () => {
    if (els.editorDialog.open) latchFullHeight();
    else unlockSheet();
  });
  els.editorDialog.addEventListener("animationend", (event) => {
    if (event.animationName === "sheet-in") captureRestingSheet();
  });

  // Stop iOS from panning the visual viewport to reveal a focused input. The
  // amount field already sits near the top of the sheet, so focus it in place
  // with preventScroll and let the keyboard overlay the bottom — nothing moves.
  const focusInPlace = (input) => {
    if (!input) return;
    input.addEventListener(
      "touchstart",
      (event) => {
        if (document.activeElement === input) return;
        if (event.cancelable) event.preventDefault();
        input.focus({ preventScroll: true });
        const end = input.value.length;
        try {
          input.setSelectionRange(end, end);
        } catch {
          // Some browsers do not expose selection for decimal-style inputs.
        }
      },
      { passive: false }
    );
  };
  focusInPlace(els.amountInput);
  focusInPlace(els.noteInput);

  // Lower fields (date, note) can end up behind the keyboard in the overlay
  // model. Scroll only the sheet body — never the sheet or page — to bring the
  // focused field above the keyboard. Capture the resting metrics here too, so
  // they are fresh even if the sheet was just opened and the open animation has
  // not finished yet.
  els.editorDialog.addEventListener("focusin", (event) => {
    captureRestingSheet();
    syncKeyboard();
    const field = event.target;
    if (!(field instanceof HTMLElement) || !field.matches("input, textarea")) return;
    if (field.id === "amountInput") return;
    window.setTimeout(() => {
      if (!els.editorDialog.open) return;
      const body = els.editorDialog.querySelector(".sheet-body");
      if (!body) return;
      const bodyRect = body.getBoundingClientRect();
      const fieldRect = field.getBoundingClientRect();
      const occlusion =
        parseInt(document.documentElement.style.getPropertyValue("--keyboard-occlusion"), 10) || 0;
      const visibleTop = bodyRect.top;
      const visibleBottom = bodyRect.bottom - occlusion;
      const margin = 18;
      if (fieldRect.top < visibleTop + margin) {
        body.scrollBy({ top: fieldRect.top - visibleTop - margin, behavior: "smooth" });
      } else if (fieldRect.bottom > visibleBottom - margin) {
        body.scrollBy({ top: fieldRect.bottom - visibleBottom + margin, behavior: "smooth" });
      }
    }, 360);
  });

  syncKeyboard();
}

/* ------------------------------------------------------------------ */
/* Startup                                                           */
/* ------------------------------------------------------------------ */

function registerServiceWorker() {
  if (navigator.storage?.persist) {
    navigator.storage.persist().catch(() => {
      /* iOS may not expose persistent storage; the installed shell still stays cached. */
    });
  }
  if (!("serviceWorker" in navigator)) return;
  navigator.serviceWorker
    .register("./sw.js")
    .then((registration) => {
      registration.update?.().catch(() => {
        /* Offline: keep using the cached shell. */
      });
    })
    .catch((error) => {
      console.warn("离线缓存注册失败（可能是非安全上下文）。", error);
    });
}

function init() {
  hydrateStaticIcons();
  bindEvents();
  renderAll();
  switchTab("overview", { scroll: false });
  const versionPill = document.querySelector(".pill--static");
  if (versionPill) versionPill.textContent = `v${APP_VERSION}`;

  if (document.readyState === "complete") registerServiceWorker();
  else window.addEventListener("load", registerServiceWorker, { once: true });
}

init();
