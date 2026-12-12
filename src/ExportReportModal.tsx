import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  downloadPagesAsPdf,
  exportTableToExcel,
  paginateReportRows,
  type ExcelTableExportPayload,
  type ReportHeaderMetric,
} from "./exportDocuments";

export interface ExportColumn<Row> {
  key: string;
  label: string;
  width?: number;
  value: (row: Row) => string | number | null | undefined;
}

interface ExportReportButtonProps<Row> {
  title: string;
  columns: readonly ExportColumn<Row>[];
  rows: readonly Row[];
  filenameBase?: string;
  companyName?: string;
  headerSubtitle?: string;
  headerDate?: string | null;
  headerMetrics?: readonly ReportHeaderMetric[];
  multiplier?: string | null;
  maxRowsPerPage?: number;
  largeCenteredTable?: boolean;
  buttonLabel?: string;
  iconOnly?: boolean;
  iconType?: "download" | "printer";
  disabled?: boolean;
}

interface ExportReportModalProps<Row> extends ExportReportButtonProps<Row> {
  isOpen: boolean;
  onClose: () => void;
}

function getPrintPortal(): HTMLElement {
  let portal = document.getElementById("app-print-portal");
  if (!portal) {
    portal = document.createElement("div");
    portal.id = "app-print-portal";
    document.body.appendChild(portal);
  }
  return portal;
}

const faNumberFormatter = new Intl.NumberFormat("fa-IR");

function cellText(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  return typeof value === "number" ? faNumberFormatter.format(value) : String(value);
}

function ExportReportModal<Row>({
  isOpen,
  onClose,
  title,
  columns,
  rows,
  filenameBase,
  companyName = "سامانه کارداد",
  headerSubtitle,
  headerDate,
  headerMetrics,
  multiplier = null,
  maxRowsPerPage,
  largeCenteredTable = false,
}: ExportReportModalProps<Row>) {
  const [selectedKeys, setSelectedKeys] = useState<string[]>(() => columns.map((column) => column.key));
  const [isCreatingExcel, setIsCreatingExcel] = useState(false);
  const [isCreatingPdf, setIsCreatingPdf] = useState(false);
  const [error, setError] = useState("");
  const [portalContainer, setPortalContainer] = useState<HTMLElement | null>(() =>
    typeof document !== "undefined" ? getPrintPortal() : null,
  );
  const previewRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const generatedId = useId();

  useEffect(() => {
    setPortalContainer(getPrintPortal());
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.body.classList.add("print-portal-active");
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCloseRef.current();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.classList.remove("print-portal-active");
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  const visibleColumns = useMemo(
    () => columns.filter((column) => selectedKeys.includes(column.key)),
    [columns, selectedKeys],
  );
  const totalColumnWidth = useMemo(
    () => visibleColumns.reduce((sum, item) => sum + (item.width || 18), 0) || 1,
    [visibleColumns],
  );
  const pageRows = useMemo(
    () => paginateReportRows(rows, visibleColumns, "portrait", "A4", {
      maxRowsPerPage,
      fontSize: largeCenteredTable ? 14 : 10,
    }),
    [rows, visibleColumns, maxRowsPerPage, largeCenteredTable],
  );
  const pageWidth = 794;
  const pageHeight = 1123;

  function toggleColumn(key: string) {
    setSelectedKeys((current) =>
      current.includes(key) ? current.filter((item) => item !== key) : [...current, key],
    );
  }

  async function handleExcel() {
    if (visibleColumns.length === 0 || isCreatingExcel) return;
    setIsCreatingExcel(true);
    setError("");
    try {
      const payload: ExcelTableExportPayload = {
        title,
        companyName,
        headerSubtitle,
        headerDate,
        headerMetrics,
        multiplier,
        maxRowsPerPage,
        largeCenteredTable,
        paperSize: "A4",
        filenameBase: filenameBase || title,
        sheetName: title,
        orientation: "portrait",
        headers: visibleColumns.map((column) => column.label),
        columnWidths: visibleColumns.map((column) => column.width || 18),
        rows: rows.map((row) => visibleColumns.map((column) => column.value(row))),
      };
      await exportTableToExcel(payload);
    } catch {
      setError("ساخت فایل اکسل انجام نشد. دوباره تلاش کنید.");
    } finally {
      setIsCreatingExcel(false);
    }
  }

  async function handlePdf() {
    if (visibleColumns.length === 0 || isCreatingPdf) return;
    const pageElements = Array.from(
      previewRef.current?.querySelectorAll<HTMLElement>("[data-report-page]") || [],
    );
    setIsCreatingPdf(true);
    setError("");
    try {
      await downloadPagesAsPdf(pageElements, filenameBase || title, "portrait", "A4");
    } catch {
      setError("ساخت PDF انجام نشد. چاپ مستقیم همچنان در دسترس است.");
    } finally {
      setIsCreatingPdf(false);
    }
  }

  if (!isOpen) return null;

  const paperPages = pageRows.map((page, pageIndex) => (
    <article
      className={largeCenteredTable ? "report-print-page report-print-page-large-centered" : "report-print-page"}
      data-report-page="true"
      data-orientation="portrait"
      data-paper-size="A4"
      key={"page-" + pageIndex}
      style={{ width: pageWidth + "px", height: pageHeight + "px" }}
      dir="rtl"
    >
      <header className="report-page-header">
        <strong>{companyName}</strong>
        <h1>{title}</h1>
        {headerDate
          ? <p className="report-page-subtitle report-page-subtitle-centered">{headerDate}</p>
          : headerSubtitle && <p className="report-page-subtitle">{headerSubtitle}</p>}
        {headerMetrics && headerMetrics.length > 0 ? (
          <div className="report-page-metrics">
            {headerMetrics.map((metric) => (
              <div className="report-page-metric" key={metric.label}>
                <span>{metric.label}</span>
                <strong>{metric.value}</strong>
              </div>
            ))}
          </div>
        ) : (
          <div className="report-page-meta">
            <span>ضریب: {multiplier?.trim() || "—"}</span>
          </div>
        )}
      </header>

      {visibleColumns.length > 0 ? (
        <table className={largeCenteredTable ? "report-page-table report-page-table-large-centered" : "report-page-table"}>
          <colgroup>
            {visibleColumns.map((column) => (
              <col key={column.key} style={{ width: ((column.width || 18) / totalColumnWidth * 100) + "%" }} />
            ))}
          </colgroup>
          <thead>
            <tr>{visibleColumns.map((column) => <th key={column.key}>{column.label}</th>)}</tr>
          </thead>
          <tbody>
            {page.map((row, rowIndex) => (
              <tr key={"row-" + pageIndex + "-" + rowIndex}>
                {visibleColumns.map((column) => <td key={column.key}>{cellText(column.value(row))}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="report-no-columns">برای تهیه خروجی، دست‌کم یک ستون را انتخاب کنید.</p>
      )}

      <footer className="report-page-footer">
        <span>{title}</span>
        <span>صفحه {faNumberFormatter.format(pageIndex + 1)} از {faNumberFormatter.format(pageRows.length)}</span>
      </footer>
    </article>
  ));

  const modalMarkup = (
    <div className="export-modal-backdrop" role="presentation" onClick={onClose}>
      <style>{"@media print { @page { size: A4 portrait; margin: 0; } }"}</style>
      <section
        className="export-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={generatedId + "-title"}
        dir="rtl"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="export-modal-header">
          <div>
            <span className="export-modal-kicker">خروجی و چاپ</span>
            <h2 id={generatedId + "-title"}>{title}</h2>
          </div>
          <button type="button" className="export-close-button" onClick={onClose} aria-label="بستن">×</button>
        </header>

        <div className="export-modal-controls">
          <section className="export-control-section">
            <div className="export-control-heading">
              <strong>ستون‌های خروجی</strong>
              <span>{faNumberFormatter.format(visibleColumns.length)} از {faNumberFormatter.format(columns.length)} ستون</span>
            </div>
            <div className="export-column-actions">
              <button type="button" onClick={() => setSelectedKeys(columns.map((column) => column.key))}>انتخاب همه</button>
              <button type="button" onClick={() => setSelectedKeys([])}>پاک کردن انتخاب</button>
            </div>
            <div className="export-column-grid">
              {columns.map((column) => (
                <label className="export-column-option" key={column.key}>
                  <input
                    type="checkbox"
                    checked={selectedKeys.includes(column.key)}
                    onChange={() => toggleColumn(column.key)}
                  />
                  <span>{column.label}</span>
                </label>
              ))}
            </div>
          </section>
        </div>

        {error && <p className="export-modal-error" role="alert">{error}</p>}
        <div className="export-preview-heading">
          <strong>پیش‌نمایش برگه‌ها</strong>
          <span>{faNumberFormatter.format(pageRows.length)} صفحه · {faNumberFormatter.format(rows.length)} رکورد</span>
        </div>
        <div className="export-preview-scroll" ref={previewRef}>{paperPages}</div>

        <footer className="export-modal-footer">
          <button type="button" className="export-secondary-button" onClick={onClose}>انصراف</button>
          <div className="export-primary-actions">
            <button type="button" className="export-excel-button" onClick={() => void handleExcel()} disabled={visibleColumns.length === 0 || isCreatingExcel}>
              {isCreatingExcel ? "در حال ساخت اکسل..." : "⇩ خروجی اکسل"}
            </button>
            <button type="button" className="export-pdf-button" onClick={() => void handlePdf()} disabled={visibleColumns.length === 0 || isCreatingPdf}>
              {isCreatingPdf ? "در حال ساخت PDF..." : "⇩ دانلود PDF"}
            </button>
            <button type="button" className="export-print-button" onClick={() => window.print()} disabled={visibleColumns.length === 0}>چاپ سند</button>
          </div>
        </footer>
      </section>
    </div>
  );

  return (
    <>
      {typeof document !== "undefined" && createPortal(modalMarkup, document.body)}
      {portalContainer && createPortal(paperPages, portalContainer)}
    </>
  );
}

function ExportTriggerIcon({ type }: { type: "download" | "printer" }) {
  return type === "printer" ? (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M7 8V3h10v5M7 17H5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
      <path d="M7 14h10v7H7zM17 11h.01" />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4" />
    </svg>
  );
}

export function ExportReportButton<Row>(props: ExportReportButtonProps<Row>) {
  const [isOpen, setIsOpen] = useState(false);
  const accessibleLabel = props.buttonLabel || "خروجی گزارش";
  const isIconOnly = props.iconOnly ?? false;
  const iconType = props.iconType || "download";
  return (
    <>
      <button
        type="button"
        className={isIconOnly ? "export-report-trigger export-report-trigger-icon" : "export-report-trigger"}
        onClick={() => setIsOpen(true)}
        aria-label={isIconOnly ? accessibleLabel : undefined}
        title={accessibleLabel}
        disabled={props.disabled ?? props.rows.length === 0}
      >
        <ExportTriggerIcon type={iconType} />
        {!isIconOnly && accessibleLabel}
      </button>
      {isOpen && <ExportReportModal {...props} isOpen={isOpen} onClose={() => setIsOpen(false)} />}
    </>
  );
}
