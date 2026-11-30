import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useHistory } from "react-router-dom";
import { toast } from "react-toastify";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faAngleDoubleLeft,
  faAngleDoubleRight,
  faEnvelope,
  faFilePdf,
  faTrashAlt,
  faWandMagicSparkles,
} from "@fortawesome/free-solid-svg-icons";
import {
  convertedRouteFor,
  InboxDocumentType,
  InboxExtractionSource,
  InvoiceInboxItemDetail,
  InvoiceInboxService,
} from "../../Common/Services/InvoiceInboxService";
import {
  VendorInvoiceService,
  CreateDirectVendorInvoiceRequest,
} from "../../Common/Services/VendorInvoiceService";
import { VendorService } from "../../Common/Services/VendorService";
import { CustomerService } from "../../Common/Services/CustomerService";
import { ChartofAccountsService } from "../../Common/Services/ChartofAccountsService";
import { AccountingService } from "../../Common/Services/AccountingService";
import {
  QuotationService,
  type QuotationDetailReq,
} from "../../Common/Services/QuotationService";
import { OrderService, type OrderDetailReq } from "../../Common/Services/OrderService";
import {
  VendorOrderService,
  type VendorOrderDetailReq,
} from "../../Common/Services/VendorOrderService";
import {
  applyDirectVendorInvoiceImport,
  buildCustomerDocumentReview,
  buildVendorInvoiceReview,
  buildVendorOrderReview,
  buildVendorQuotationReview,
  DocumentExtractionService,
  type ExtractedVendorDraft,
  type VendorQuotationExtractionResult,
} from "../../Common/DocumentExtraction";
import { InventoryService, type RawMaterial } from "../../Common/Services/InventoryService";
import {
  ProductMasterService,
  type CustomerPartOption,
  type ProductMaster,
} from "../../Common/Services/ProductMasterService";
import { JobOrderService, type JobOrderMaster } from "../../Common/Services/JobOrderService";
import {
  DEFAULT_VENDOR_ORDER_LINE_TYPE,
  VENDOR_ORDER_LINE_TYPES,
  deriveOrderMaterialType,
} from "../../Common/Constants/vendorOrderLineTypes";
import RawMaterialCombobox from "../../Common/Components/RawMaterialCombobox";
import ProductMasterCombobox from "../../Common/Components/ProductMasterCombobox";
import CustomerPartCombobox, {
  VendorPartCombobox,
} from "../../Common/Components/CustomerPartCombobox";
import { useFormatting } from "../../Common/Hooks/useFormatting";
import { usePagePermissions } from "../../Common/Hooks/usePagePermissions";
import { todayIsoInTenantTimezone } from "../../Common/Utils/Formatting";
import { confirmDiscardChanges, onBackdropClick } from "../../Common/Utils/dismissGuard";
import { DOC_TYPE_META } from "./InvoiceInbox";
import InboxJobOrderSelect from "./InboxJobOrderSelect";
import { findByPart, matchJobOrders } from "./inboxLineLinking";
import { buildEmailPdfFile, emailHasContent } from "./inboxEmailPdf";
import "../../Common/Components/MasterSlideout/MasterSlideout.scss";
import "./DirectVendorInvoiceSlideout.scss";
import "./InvoiceInboxReviewSlideout.scss";

const VendorMasterSlideout = lazy(() => import("../Masters/VendorMasterSlideout"));

const PAGE_PATH = "/purchasing/invoice-inbox";

interface PaymentTermOption {
  id: number;
  name: string;
  days: number;
}

interface CoaOption {
  accountID: number;
  accountCode: string;
  accountName: string;
  accountType: string;
}

interface BillLineDraft {
  key: string;
  description: string;
  amount: string;
  accountId: number;
}

interface TradeLineDraft {
  key: string;
  /** Vendor documents only: RawMaterial, FinishedProduct, Tool, Service, ... */
  lineType: string;
  partNo: string;
  partName: string;
  /** Vendor documents only: matched job order ids / labels. */
  jobIds: number[];
  jobNumber: string;
  /** Job references from the PDF that are not existing job orders (shown as a hint). */
  unmatchedJobs: string[];
  qty: string;
  unit: string;
  unitPrice: string;
  discount: string;
  discountType: "Percent" | "Amount";
  notes: string;
  /** Customer documents only: per-line Est / Due date (blank = document default). */
  dueDate: string;
  /** Linked master record ids (set when a part is picked or auto-matched). */
  productId?: number;
  rawMaterialId?: number;
}

interface PartyOption {
  id: number;
  name: string;
  code: string;
  address?: string;
}

interface InvoiceInboxReviewSlideoutProps {
  itemId: number;
  onClose: (refreshList?: boolean) => void;
}

const addDaysToIsoDate = (isoDate: string, days: number): string => {
  const [y, m, d] = isoDate.split("-").map(Number);
  const date = new Date(y, m - 1, d + days);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

const newLineKey = () => `L-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

const emptyBillLine = (accountId = 0): BillLineDraft => ({
  key: newLineKey(),
  description: "",
  amount: "",
  accountId,
});

const emptyTradeLine = (): TradeLineDraft => ({
  key: newLineKey(),
  lineType: DEFAULT_VENDOR_ORDER_LINE_TYPE,
  partNo: "",
  partName: "",
  jobIds: [],
  jobNumber: "",
  unmatchedJobs: [],
  qty: "1",
  unit: "EA",
  unitPrice: "",
  discount: "0",
  discountType: "Percent",
  notes: "",
  dueDate: "",
});

const tradeLineTotal = (line: TradeLineDraft): number => {
  const qty = parseFloat(line.qty) || 0;
  const price = parseFloat(line.unitPrice) || 0;
  const gross = qty * price;
  const disc = Math.max(parseFloat(line.discount) || 0, 0);
  const net =
    line.discountType === "Amount"
      ? gross - Math.min(disc, gross)
      : gross * (1 - Math.min(disc, 100) / 100);
  return Math.round(Math.max(0, net) * 100) / 100;
};

type ExtractionReviewLine = {
  partNo: string;
  partName: string;
  jobNumber: string;
  qtyOrdered: number;
  unit: string;
  unitPrice: number;
  discount: number;
  discountType: "Amount" | "Percent";
  notes: string;
  included: boolean;
};

/** Turn reviewed extraction lines into editable lines, matching job references to existing job orders. */
const draftsFromReview = (
  lines: ExtractionReviewLine[],
  jobs: JobOrderMaster[] | null
): TradeLineDraft[] =>
  (lines || [])
    .filter((l) => l.included)
    .map<TradeLineDraft>((l) => {
      const jobMatch = jobs ? matchJobOrders(jobs, l.jobNumber) : null;
      // A line with only remarks (no part / description) uses them as the description.
      const onlyNotes = !l.partNo && !l.partName && !!l.notes;
      return {
        key: newLineKey(),
        lineType: DEFAULT_VENDOR_ORDER_LINE_TYPE,
        partNo: l.partNo || "",
        partName: onlyNotes ? l.notes : l.partName || "",
        jobIds: jobMatch?.ids || [],
        jobNumber: jobMatch?.labels.join(", ") || "",
        unmatchedJobs: jobMatch?.unmatched || [],
        qty: String(l.qtyOrdered > 0 ? l.qtyOrdered : 1),
        unit: l.unit || "EA",
        unitPrice: l.unitPrice > 0 ? String(l.unitPrice) : "",
        discount: l.discount > 0 ? String(l.discount) : "0",
        discountType: l.discountType === "Amount" ? "Amount" : "Percent",
        notes: onlyNotes ? "" : l.notes || "",
        dueDate: "",
      };
    });

const InvoiceInboxReviewSlideout: React.FC<InvoiceInboxReviewSlideoutProps> = ({
  itemId,
  onClose,
}) => {
  const history = useHistory();
  const { formatCurrency, formatUtcToTimezone, currencySymbol, discountColumnLabel } =
    useFormatting();
  const { canAdd, canDelete } = usePagePermissions(PAGE_PATH);
  const { canAdd: canAddVendor } = usePagePermissions("/masters/vendor");

  const [item, setItem] = useState<InvoiceInboxItemDetail | null>(null);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  // Email tab is shown first by default; user can switch to Attachment (PDF)
  const [leftTab, setLeftTab] = useState<"email" | "pdf">("email");

  const [vendors, setVendors] = useState<PartyOption[]>([]);
  const [customers, setCustomers] = useState<PartyOption[]>([]);
  const [coaAccounts, setCoaAccounts] = useState<CoaOption[]>([]);
  const [paymentTerms, setPaymentTerms] = useState<PaymentTermOption[]>([]);
  const [defaultExpenseAccountId, setDefaultExpenseAccountId] = useState(0);

  // Shared header fields
  const [partyId, setPartyId] = useState(0);
  const [docNumber, setDocNumber] = useState("");
  const [refNumber, setRefNumber] = useState("");
  const [docDate, setDocDate] = useState(() => todayIsoInTenantTimezone());
  const [dueDate, setDueDate] = useState(() =>
    addDaysToIsoDate(todayIsoInTenantTimezone(), 30)
  );
  const [paymentTermId, setPaymentTermId] = useState(0);
  // Contact person (vendor docs) / buyer name (customer docs): auto-filled from the party's default contact.
  const [buyerName, setBuyerName] = useState("");
  // Quotation # (vendor order / customer order only).
  const [quotationNo, setQuotationNo] = useState("");
  const [shippingInstructions, setShippingInstructions] = useState("");
  const [notes, setNotes] = useState("");

  // Vendor invoice specific fields
  const [taxRate, setTaxRate] = useState(0);
  const [taxAmount, setTaxAmount] = useState(0);
  const [taxAmountManual, setTaxAmountManual] = useState(false);
  const [freightCharge, setFreightCharge] = useState(0);
  const [billLines, setBillLines] = useState<BillLineDraft[]>([emptyBillLine()]);

  // Trade document lines (CQ, CO, VQ, VO, CI)
  const [tradeLines, setTradeLines] = useState<TradeLineDraft[]>([emptyTradeLine()]);
  const [jobOrders, setJobOrders] = useState<JobOrderMaster[]>([]);
  // Lines show a compact row; job / discount / notes details open on demand.
  // Collapse the email / attachment pane to give the form the full width.
  const [leftCollapsed, setLeftCollapsed] = useState(false);
  // Master data used to link extracted parts to existing records (loaded once, reused on re-match).
  const productsRef = useRef<ProductMaster[] | null>(null);
  const rawMaterialsRef = useRef<Map<number, RawMaterial[]>>(new Map());

  const [extractedTotal, setExtractedTotal] = useState<number | null>(null);
  const [unmatchedVendorDraft, setUnmatchedVendorDraft] =
    useState<ExtractedVendorDraft | null>(null);
  const [unmatchedPartyHint, setUnmatchedPartyHint] = useState("");
  const [showCreateVendor, setShowCreateVendor] = useState(false);

  const [bootstrapping, setBootstrapping] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const docType: InboxDocumentType = item?.documentType || "vendorInvoice";
  const docMeta = DOC_TYPE_META[docType] || DOC_TYPE_META.vendorInvoice;
  const isCustomerDoc = docMeta.group === "Customer";
  const isVendorInvoice = docType === "vendorInvoice";
  const isCustomerInvoice = docType === "customerInvoice";
  const readOnly = item?.status === "Converted" || item?.status === "Discarded";

  const markDirty = () => setIsDirty(true);

  const loadVendors = useCallback(async (): Promise<PartyOption[]> => {
    const storage = JSON.parse(localStorage.getItem("storage") || "{}");
    const list = await VendorService.GetVendorlist({ tenantid: storage?.tenantID || 0 });
    const mapped: PartyOption[] = (Array.isArray(list) ? list : [])
      .filter((v: any) => (v.status || "Active").toLowerCase() !== "inactive")
      .map((v: any) => ({
        id: v.vendor_id,
        name: v.company_name || "",
        code: v.vendorcode || "",
        address: v.address || "",
      }));
    setVendors(mapped);
    return mapped;
  }, []);

  const loadCustomers = useCallback(async (): Promise<PartyOption[]> => {
    const storage = JSON.parse(localStorage.getItem("storage") || "{}");
    const list = await CustomerService.GetCustomerlist({ tenantid: storage?.tenantID || 0 });
    const mapped: PartyOption[] = (Array.isArray(list) ? list : [])
      .filter((c: any) => (c.status || "Active").toLowerCase() !== "inactive")
      .map((c: any) => ({
        id: c.customer_id,
        name: c.company_name || "",
        code: c.customercode || "",
        address: c.address || "",
      }));
    setCustomers(mapped);
    return mapped;
  }, []);

  const applyVendorDefaults = useCallback(
    async (
      nextVendorId: number,
      terms: PaymentTermOption[],
      companyExpenseId: number,
      options?: { preserveDueDate?: boolean; fromInvoiceDate?: string }
    ): Promise<number> => {
      if (nextVendorId <= 0) return companyExpenseId;
      try {
        const vendor = await VendorService.GetVendorById(nextVendorId);
        if (!vendor) return companyExpenseId;

        const expenseId = Number((vendor as any).defaultExpenseAccountId) || companyExpenseId || 0;
        if (expenseId > 0) {
          setBillLines((prev) =>
            prev.map((line) =>
              line.accountId === 0 || line.accountId === companyExpenseId
                ? { ...line, accountId: expenseId }
                : line
            )
          );
        }

        if (!options?.preserveDueDate) {
          const vendorTerm = ((vendor as any).term || "").trim();
          if (vendorTerm && terms.length > 0) {
            const match =
              terms.find((t) => t.name.toLowerCase() === vendorTerm.toLowerCase()) ||
              terms.find((t) => vendorTerm.toUpperCase().includes(`NET${t.days}`)) ||
              terms.find((t) => vendorTerm.includes(String(t.days)));
            if (match) {
              setPaymentTermId(match.id);
              setDueDate(
                addDaysToIsoDate(options?.fromInvoiceDate || todayIsoInTenantTimezone(), match.days)
              );
            }
          }
        }
        return expenseId;
      } catch (error) {
        console.error("Error loading vendor defaults:", error);
        return companyExpenseId;
      }
    },
    []
  );

  /**
   * Link extracted lines to existing master records (never creates anything):
   * vendor lines match Raw Material Master (for this vendor) then Product Master; customer
   * lines match Product Master. Part # is matched first, the description only when the
   * document has no part number. Lines already linked are left alone.
   */
  const linkTradeLines = useCallback(
    async (
      lines: TradeLineDraft[],
      kind: "vendor" | "customer",
      vendorId: number
    ): Promise<TradeLineDraft[]> => {
      const needsLink = lines.some(
        (l) => !l.productId && !l.rawMaterialId && (l.partNo.trim() || l.partName.trim())
      );
      if (!needsLink) return lines;

      if (!productsRef.current) {
        try {
          productsRef.current = await ProductMasterService.GetProductMasterList();
        } catch {
          productsRef.current = [];
        }
      }
      const products = (productsRef.current || []).filter((p) => (p.productId || 0) > 0);

      let materials: RawMaterial[] = [];
      if (kind === "vendor" && vendorId > 0) {
        const cached = rawMaterialsRef.current.get(vendorId);
        if (cached) {
          materials = cached;
        } else {
          try {
            materials =
              (await InventoryService.GetRawMaterials({ includeInactive: true, vendorId })) || [];
          } catch {
            materials = [];
          }
          rawMaterialsRef.current.set(vendorId, materials);
        }
      }

      const asProduct = (line: TradeLineDraft, p: ProductMaster): TradeLineDraft => ({
        ...line,
        productId: p.productId,
        rawMaterialId: undefined,
        partNo: p.partNo || line.partNo,
        partName: line.partName || p.partName || "",
        unitPrice: line.unitPrice || (p.avgUnitPrice > 0 ? String(p.avgUnitPrice) : ""),
      });

      return lines.map((line) => {
        if (line.productId || line.rawMaterialId) return line;
        const partNo = line.partNo.trim();
        const partName = line.partName.trim();
        if (!partNo && !partName) return line;

        const findProduct = () =>
          findByPart(products, (p) => p.partNo, (p) => p.partName, partNo, partName);

        if (kind === "customer") {
          const p = findProduct();
          return p ? asProduct(line, p) : line;
        }

        if (line.lineType === "RawMaterial") {
          const rm = findByPart(materials, (m) => m.partNo, (m) => m.partName, partNo, partName);
          if (rm) {
            return {
              ...line,
              rawMaterialId: rm.id,
              productId: undefined,
              partNo: rm.partNo || line.partNo,
              partName: line.partName || rm.partName || "",
              unitPrice: line.unitPrice || (rm.unitCost > 0 ? String(rm.unitCost) : ""),
            };
          }
          const p = findProduct();
          return p ? { ...asProduct(line, p), lineType: "FinishedProduct" } : line;
        }

        if (line.lineType === "FinishedProduct") {
          const p = findProduct();
          return p ? asProduct(line, p) : line;
        }
        return line;
      });
    },
    []
  );

  // ---- Manual extraction: from the email (subject + body) or from the PDF attachment ----
  type ApplyOptions = {
    /** Only fill header fields that are still blank (used for a second source). */
    fillOnly: boolean;
    /** What to do with lines when the form already has some. */
    lines: "replace" | "append" | "keep";
  };
  type PendingMerge = {
    source: InboxExtractionSource;
    parsed: VendorQuotationExtractionResult;
  };

  const [extracting, setExtracting] = useState<InboxExtractionSource | null>(null);
  const [extractedFrom, setExtractedFrom] = useState<Record<InboxExtractionSource, boolean>>({
    attachment: false,
    email: false,
  });
  const [pendingMerge, setPendingMerge] = useState<PendingMerge | null>(null);
  const storedRef = useRef<Partial<Record<InboxExtractionSource, VendorQuotationExtractionResult>>>({});
  const masterRef = useRef<{
    vendors: PartyOption[];
    customers: PartyOption[];
    jobs: JobOrderMaster[];
    terms: PaymentTermOption[];
    companyExpenseId: number;
  }>({ vendors: [], customers: [], jobs: [], terms: [], companyExpenseId: 0 });
  const datesExtractedRef = useRef(false);
  const defaultTaxRateRef = useRef(0);
  // True once the list needs a refresh (item opened for the first time, or an extraction was saved).
  const listDirtyRef = useRef(false);
  const formRef = useRef({
    partyId: 0,
    docNumber: "",
    refNumber: "",
  });
  formRef.current = { partyId, docNumber, refNumber };

  const isRealTradeLine = (l: TradeLineDraft) =>
    Boolean(
      l.partNo.trim() || l.partName.trim() || l.productId || l.rawMaterialId || (parseFloat(l.unitPrice) || 0) > 0
    );
  const isRealBillLine = (l: BillLineDraft) =>
    Boolean(l.description.trim() || (parseFloat(l.amount) || 0) > 0);

  const mergeLines = <T,>(
    existing: T[],
    incoming: T[],
    isReal: (l: T) => boolean,
    mode: ApplyOptions["lines"]
  ): T[] => {
    if (incoming.length === 0) return existing;
    const existingReal = existing.filter(isReal);
    if (mode === "replace" || existingReal.length === 0) return incoming;
    if (mode === "keep") return existing;
    return [...existingReal, ...incoming];
  };

  /** Maps an extraction result onto the form (same mappers as the on-page Import PDF). */
  const applyExtraction = useCallback(
    async (
      dt: InboxDocumentType,
      parsed: VendorQuotationExtractionResult,
      opts: ApplyOptions,
      fallbackName: string
    ) => {
      const master = masterRef.current;
      const form = formRef.current;
      const fill = opts.fillOnly;
      const canSet = (current: string) => !fill || !current.trim();
      const customerSide =
        dt === "customerQuotation" || dt === "customerOrder" || dt === "customerInvoice";
      const keepDates = fill && datesExtractedRef.current;
      const setDates = (orderDate: string | undefined, due: string | undefined) => {
        if (keepDates) return;
        const effective = orderDate || todayIsoInTenantTimezone();
        if (orderDate) setDocDate(orderDate);
        setDueDate(due || addDaysToIsoDate(effective, 30));
        if (orderDate || due) datesExtractedRef.current = true;
      };

      if (dt === "vendorInvoice") {
        const review = buildVendorInvoiceReview(
          parsed,
          master.vendors.map((v) => ({
            vendor_id: v.id,
            company_name: v.name,
            vendorcode: v.code,
          }))
        );
        const mapped = applyDirectVendorInvoiceImport({
          currentLines: [],
          review,
          mode: "override",
          defaultAccountId: master.companyExpenseId,
          newLineKey,
        });

        let incoming = mapped.lines;
        if (mapped.invoiceNo && canSet(form.docNumber)) setDocNumber(mapped.invoiceNo);
        const effectiveDate = mapped.invoiceDate || todayIsoInTenantTimezone();
        setDates(mapped.invoiceDate, mapped.dueDate);
        if (!fill) {
          if (mapped.taxRate !== undefined) setTaxRate(mapped.taxRate);
          if (mapped.hasExtractedTax && mapped.taxAmount !== undefined) {
            setTaxAmountManual(true);
            setTaxAmount(mapped.taxAmount);
          }
          if (mapped.freightCharge !== undefined) setFreightCharge(mapped.freightCharge);
          setExtractedTotal(mapped.extractedTotal);
        }

        if (review.matchedVendorId > 0 && (!fill || form.partyId <= 0)) {
          setPartyId(review.matchedVendorId);
          setUnmatchedVendorDraft(null);
          setUnmatchedPartyHint("");
          const vendorExpenseId = await applyVendorDefaults(
            review.matchedVendorId,
            master.terms,
            master.companyExpenseId,
            { preserveDueDate: keepDates || Boolean(mapped.dueDate), fromInvoiceDate: effectiveDate }
          );
          if (vendorExpenseId > 0) {
            incoming = incoming.map((line) =>
              line.accountId === 0 || line.accountId === master.companyExpenseId
                ? { ...line, accountId: vendorExpenseId }
                : line
            );
          }
        } else if (
          review.matchedVendorId <= 0 &&
          form.partyId <= 0 &&
          (review.extractedVendorDraft || review.vendorNameHint)
        ) {
          setUnmatchedVendorDraft(
            review.extractedVendorDraft || {
              company_name: review.vendorNameHint.split(",")[0]?.trim() || "",
              email: "",
              phone_number: "",
              address: "",
              apartment: "",
              City: "",
              states: "",
              zipcode: "",
              country: "US",
              shippingaddress: "",
              shippingApartment: "",
              shippingCity: "",
              shippingStates: "",
              shippingZipCode: "",
              shippingCountry: "",
              contactFirstName: "",
              contactLastName: "",
              contactEmail: "",
              contactPhone: "",
            }
          );
          setUnmatchedPartyHint(review.vendorNameHint || fallbackName);
        }
        setBillLines((prev) => mergeLines(prev, incoming, isRealBillLine, opts.lines));
        return;
      }

      if (customerSide) {
        const review = buildCustomerDocumentReview(
          parsed,
          master.customers.map((c) => ({
            customer_id: c.id,
            company_name: c.name,
            customercode: c.code,
          }))
        );
        if (review.matchedCustomerId > 0 && (!fill || form.partyId <= 0)) {
          setPartyId(review.matchedCustomerId);
          setUnmatchedPartyHint("");
        } else if (review.matchedCustomerId <= 0 && form.partyId <= 0 && (review.customerNameHint || fallbackName)) {
          setUnmatchedPartyHint(review.customerNameHint || fallbackName);
        }
        setDates(review.orderDate, review.dueDate);
        const docNo = (
          parsed.invoiceNumber || parsed.poNumber || parsed.quotationNumber || review.customerPoNumber || ""
        ).trim();
        if (canSet(form.docNumber)) setDocNumber(docNo);
        const ref = (parsed.quotationNumber || review.customerPoNumber || "").trim();
        if (canSet(form.refNumber)) setRefNumber(ref);
        if (!fill) {
          if (typeof parsed.taxRate === "number") setTaxRate(parsed.taxRate);
          if (typeof parsed.taxAmount === "number") {
            setTaxAmountManual(true);
            setTaxAmount(parsed.taxAmount);
          }
          if (typeof parsed.freightCharge === "number") setFreightCharge(parsed.freightCharge);
          if (typeof parsed.totalAmount === "number" && parsed.totalAmount > 0) {
            setExtractedTotal(parsed.totalAmount);
          }
        }
        const mapped = draftsFromReview(review.lines, null);
        const linked = await linkTradeLines(mapped, "customer", 0);
        setTradeLines((prev) => mergeLines(prev, linked, isRealTradeLine, opts.lines));
        return;
      }

      // vendorQuotation or vendorOrder
      const candidates = master.vendors.map((v) => ({
        vendor_id: v.id,
        company_name: v.name,
        vendorcode: v.code,
      }));
      const review =
        dt === "vendorOrder"
          ? buildVendorOrderReview(parsed, candidates)
          : buildVendorQuotationReview(parsed, candidates);

      let vendorIdForLink = form.partyId;
      if (review.matchedVendorId > 0 && (!fill || form.partyId <= 0)) {
        vendorIdForLink = review.matchedVendorId;
        setPartyId(review.matchedVendorId);
        setUnmatchedVendorDraft(null);
        setUnmatchedPartyHint("");
      } else if (
        review.matchedVendorId <= 0 &&
        form.partyId <= 0 &&
        (review.extractedVendorDraft || review.vendorNameHint)
      ) {
        setUnmatchedVendorDraft(review.extractedVendorDraft);
        setUnmatchedPartyHint(review.vendorNameHint || fallbackName);
      }
      setDates(review.orderDate, review.dueDate);
      const docNo = (parsed.poNumber || parsed.quotationNumber || review.vendorPoNumber || "").trim();
      if (canSet(form.docNumber)) setDocNumber(docNo);
      const ref = (parsed.quotationNumber || parsed.poNumber || "").trim();
      if (canSet(form.refNumber)) setRefNumber(ref);
      if (!fill && typeof parsed.totalAmount === "number" && parsed.totalAmount > 0) {
        setExtractedTotal(parsed.totalAmount);
      }
      const mapped = draftsFromReview(review.lines, master.jobs);
      const linked = await linkTradeLines(mapped, "vendor", vendorIdForLink);
      setTradeLines((prev) => mergeLines(prev, linked, isRealTradeLine, opts.lines));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [applyVendorDefaults, linkTradeLines]
  );

  const runApply = useCallback(
    async (
      dt: InboxDocumentType,
      source: InboxExtractionSource,
      parsed: VendorQuotationExtractionResult,
      opts: ApplyOptions,
      fallbackName: string
    ) => {
      await applyExtraction(dt, parsed, opts, fallbackName);
      storedRef.current[source] = parsed;
      setExtractedFrom((prev) => ({ ...prev, [source]: true }));
    },
    [applyExtraction]
  );

  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;

    const bootstrap = async () => {
      setBootstrapping(true);
      setLoadError("");
      try {
        const storage = JSON.parse(localStorage.getItem("storage") || "{}");
        const tenantID = storage?.tenantID || 0;

        const detail = await InvoiceInboxService.GetItem(itemId);
        if (cancelled) return;
        setItem(detail);
        setLeftTab("email");

        // Opening an item marks it read; the list refreshes when this screen closes.
        if (detail.isRead === false) {
          listDirtyRef.current = true;
          InvoiceInboxService.MarkRead(itemId).catch(() => undefined);
        }

        if (detail.hasFile) {
          InvoiceInboxService.GetFile(itemId)
            .then((blob) => {
              if (cancelled) return;
              objectUrl = URL.createObjectURL(blob);
              setPdfUrl(objectUrl);
            })
            .catch(() => {
              if (!cancelled) toast.error("Could not load the PDF preview");
            });
        }

        const isOpen = detail.status !== "Converted" && detail.status !== "Discarded";
        if (!isOpen) return;

        const dt: InboxDocumentType = detail.documentType || "vendorInvoice";
        const customerSide =
          dt === "customerQuotation" || dt === "customerOrder" || dt === "customerInvoice";

        // Master data the extraction mappers match against.
        if (dt === "vendorInvoice") {
          const [vendorList, accounts, settings] = await Promise.all([
            loadVendors(),
            ChartofAccountsService.GetChartofAccounts({ tenantid: tenantID }),
            AccountingService.GetAccountingSettings(),
          ]);
          if (cancelled) return;

          const activeAccounts = (accounts || []).filter((a) => a.isActive !== false);
          setCoaAccounts(
            activeAccounts.map((a) => ({
              accountID: a.accountID,
              accountCode: a.accountCode || "",
              accountName: a.accountName || "",
              accountType: a.accountType || "",
            }))
          );

          const companyExpenseId = Number(settings?.defaultExpenseAccountId) || 0;
          setDefaultExpenseAccountId(companyExpenseId);
          defaultTaxRateRef.current = Number(settings?.taxRate) || 0;
          setTaxRate(defaultTaxRateRef.current);

          const terms: PaymentTermOption[] = (settings?.paymentTerms || [])
            .filter((t: any) => t.isActive !== false)
            .map((t: any) => ({
              id: Number(t.id) || 0,
              name: t.name || "",
              days: Number(t.days) || 0,
            }))
            .filter((t: PaymentTermOption) => t.id > 0);
          setPaymentTerms(terms);
          masterRef.current = {
            ...masterRef.current,
            vendors: vendorList,
            terms,
            companyExpenseId,
          };
          setBillLines([emptyBillLine(companyExpenseId)]);
        } else if (customerSide) {
          const custList = await loadCustomers();
          if (cancelled) return;
          masterRef.current = { ...masterRef.current, customers: custList };
        } else {
          const [vendorList, jobs] = await Promise.all([
            loadVendors(),
            JobOrderService.GetJobOrders({ tenantid: tenantID })
              .then((r) => (Array.isArray(r) ? r : []))
              .catch(() => [] as JobOrderMaster[]),
          ]);
          if (cancelled) return;
          setJobOrders(jobs);
          masterRef.current = { ...masterRef.current, vendors: vendorList, jobs };
        }

        // Re-apply anything already extracted: the attachment first, then the email fills what is left.
        const readStored = (json?: string | null): VendorQuotationExtractionResult | null => {
          if (!json) return null;
          try {
            return JSON.parse(json) as VendorQuotationExtractionResult;
          } catch {
            toast.info("The extracted data could not be read. Enter details manually.");
            return null;
          }
        };
        const stored: Array<[InboxExtractionSource, VendorQuotationExtractionResult | null]> = [
          ["attachment", readStored(detail.extractionJson)],
          ["email", readStored(detail.emailExtractionJson)],
        ];
        let first = true;
        for (const [source, parsed] of stored) {
          if (!parsed) continue;
          await runApply(
            dt,
            source,
            parsed,
            first ? { fillOnly: false, lines: "replace" } : { fillOnly: true, lines: "keep" },
            detail.extractedVendorName || ""
          );
          first = false;
          if (cancelled) return;
        }
      } catch (error: any) {
        if (!cancelled) setLoadError(error?.message || "Failed to load this inbox item");
      } finally {
        if (!cancelled) setBootstrapping(false);
      }
    };

    bootstrap();
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [itemId, loadVendors, loadCustomers, runApply]);

  const expenseAccounts = useMemo(() => {
    const expenseLike = coaAccounts.filter((a) => {
      const t = (a.accountType || "").toLowerCase();
      return (
        t.includes("expense") ||
        t.includes("cost of") ||
        t.includes("cogs") ||
        t.includes("overhead")
      );
    });
    return expenseLike.length > 0 ? expenseLike : coaAccounts;
  }, [coaAccounts]);

  const billSubtotal = useMemo(
    () =>
      Math.round(
        billLines.reduce((sum, line) => {
          const n = parseFloat(line.amount);
          return sum + (Number.isFinite(n) ? n : 0);
        }, 0) * 100
      ) / 100,
    [billLines]
  );

  const tradeSubtotal = useMemo(
    () => Math.round(tradeLines.reduce((sum, line) => sum + tradeLineTotal(line), 0) * 100) / 100,
    [tradeLines]
  );

  useEffect(() => {
    if (!isVendorInvoice || taxAmountManual) return;
    setTaxAmount(Math.round(billSubtotal * (taxRate / 100) * 100) / 100);
  }, [isVendorInvoice, billSubtotal, taxRate, taxAmountManual]);

  const billTotal = useMemo(
    () => Math.round((billSubtotal + taxAmount + (freightCharge || 0)) * 100) / 100,
    [billSubtotal, taxAmount, freightCharge]
  );

  const applyPaymentTerm = (termId: number, fromInvoiceDate = docDate) => {
    setPaymentTermId(termId);
    if (termId <= 0) return;
    const term = paymentTerms.find((t) => t.id === termId);
    if (term) setDueDate(addDaysToIsoDate(fromInvoiceDate, term.days));
  };

  // Contact person / buyer name follow the chosen party's default contact (same as the regular screens).
  useEffect(() => {
    if (isVendorInvoice || isCustomerInvoice) return;
    if (partyId <= 0) {
      setBuyerName("");
      return;
    }
    let cancelled = false;
    const pickName = (contacts: any[] | undefined): string => {
      const list = Array.isArray(contacts) ? contacts : [];
      const c = list.find((x) => x?.isDefault) || list[0];
      return c ? `${c.firstname || ""} ${c.lastname || ""}`.trim() : "";
    };
    (async () => {
      try {
        const full: any = isCustomerDoc
          ? await CustomerService.GetCustomerById(partyId)
          : await VendorService.GetVendorById(partyId);
        if (cancelled) return;
        setBuyerName(
          isCustomerDoc
            ? pickName(full?.CustomerContact || full?.customerContact)
            : pickName(full?.VendorContact || full?.vendorContact)
        );
      } catch {
        if (!cancelled) setBuyerName("");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [partyId, isCustomerDoc, isVendorInvoice, isCustomerInvoice]);

  const handlePartyChange = async (nextId: number) => {
    markDirty();
    setPartyId(nextId);
    setErrors((prev) => ({ ...prev, partyId: "" }));
    if (nextId > 0) {
      setUnmatchedVendorDraft(null);
      setUnmatchedPartyHint("");
    }
    if (isVendorInvoice) {
      await applyVendorDefaults(nextId, paymentTerms, defaultExpenseAccountId, {
        fromInvoiceDate: docDate,
      });
    } else if (!isCustomerDoc && nextId > 0) {
      // Vendor changed: link any still-unlinked parts against this vendor's raw materials.
      const linked = await linkTradeLines(tradeLines, "vendor", nextId);
      const byKey = new Map(linked.map((l) => [l.key, l]));
      setTradeLines((prev) =>
        prev.map((l) => (!l.productId && !l.rawMaterialId ? byKey.get(l.key) || l : l))
      );
    }
  };

  const updateBillLine = (key: string, field: keyof BillLineDraft, value: string | number) => {
    markDirty();
    setBillLines((prev) =>
      prev.map((line) => (line.key === key ? { ...line, [field]: value } : line))
    );
  };

  const addBillLine = () => {
    markDirty();
    const fallbackAccount =
      billLines[0]?.accountId || defaultExpenseAccountId || expenseAccounts[0]?.accountID || 0;
    setBillLines((prev) => [...prev, emptyBillLine(fallbackAccount)]);
  };

  const removeBillLine = (key: string) => {
    markDirty();
    setBillLines((prev) => (prev.length <= 1 ? prev : prev.filter((l) => l.key !== key)));
  };

  const mutateTradeLine = (key: string, fn: (line: TradeLineDraft) => TradeLineDraft) => {
    markDirty();
    setTradeLines((prev) => prev.map((line) => (line.key === key ? fn(line) : line)));
  };

  const updateTradeLine = (
    key: string,
    field: "partNo" | "partName" | "qty" | "unit" | "unitPrice" | "discount" | "notes" | "dueDate",
    value: string
  ) => {
    mutateTradeLine(key, (line) => ({ ...line, [field]: value }));
  };

  /** Free-typed Part # — drops any previous link (same as typing in the regular screens). */
  const handlePartNoTyped = (key: string, partNo: string) =>
    mutateTradeLine(key, (line) => ({
      ...line,
      partNo,
      productId: undefined,
      rawMaterialId: undefined,
    }));

  const handleLineTypeChange = (key: string, lineType: string) =>
    mutateTradeLine(key, (line) => ({
      ...line,
      lineType,
      productId: undefined,
      rawMaterialId: undefined,
    }));

  const handleRawMaterialPicked = (key: string, material: RawMaterial) =>
    mutateTradeLine(key, (line) => ({
      ...line,
      lineType: "RawMaterial",
      partNo: material.partNo || line.partNo,
      partName: material.partName || line.partName,
      unit: material.unit || line.unit || "EA",
      unitPrice: material.unitCost > 0 ? String(material.unitCost) : line.unitPrice,
      rawMaterialId: material.id,
      productId: undefined,
    }));

  const handleProductPicked = (key: string, product: ProductMaster, vendorSide: boolean) =>
    mutateTradeLine(key, (line) => ({
      ...line,
      lineType: vendorSide ? "FinishedProduct" : line.lineType,
      partNo: product.partNo || line.partNo,
      partName: product.partName || line.partName,
      unit: product.unit || line.unit || "EA",
      unitPrice: product.avgUnitPrice > 0 ? String(product.avgUnitPrice) : line.unitPrice,
      productId: product.productId,
      rawMaterialId: undefined,
    }));

  /** Part picked from customer / vendor history (customer docs, and vendor Tool/Service/... lines). */
  const handleHistoryPartPicked = (key: string, part: CustomerPartOption) =>
    mutateTradeLine(key, (line) => ({
      ...line,
      partNo: part.partNo,
      partName: part.partName || line.partName,
      unit: part.unit || line.unit || "EA",
      unitPrice: part.unitPrice > 0 ? String(part.unitPrice) : line.unitPrice,
      productId: part.productId ?? line.productId,
      rawMaterialId: undefined,
      qty: part.suggestedQty && part.suggestedQty > 0 ? String(part.suggestedQty) : line.qty,
    }));

  const handleJobsChange = (key: string, ids: number[]) =>
    mutateTradeLine(key, (line) => ({
      ...line,
      jobIds: ids,
      jobNumber: ids
        .map((id) => jobOrders.find((jo) => jo.jobOrderID === id))
        .filter((jo): jo is JobOrderMaster => !!jo)
        .map((jo) => (jo.jobNumber || `JO#${jo.jobOrderNumber}`).trim())
        .join(", "),
      unmatchedJobs: [],
    }));

  const addTradeLine = () => {
    markDirty();
    const line = emptyTradeLine();
    setTradeLines((prev) => [...prev, line]);
  };


  const removeTradeLine = (key: string) => {
    markDirty();
    setTradeLines((prev) => (prev.length <= 1 ? prev : prev.filter((l) => l.key !== key)));
  };

  const validate = (): boolean => {
    const next: Record<string, string> = {};
    if (isCustomerInvoice) return true;

    if (partyId <= 0) {
      next.partyId = isCustomerDoc ? "Customer is required" : "Vendor is required";
    }
    if (!docDate) next.docDate = "Date is required";
    if (isVendorInvoice && !dueDate) next.dueDate = "Due date is required";
    // Customer documents have no header due date (each line carries its own date).
    if (!isCustomerDoc && docDate && dueDate && dueDate < docDate) {
      next.dueDate = "Due date cannot be before document date";
    }

    if (isVendorInvoice) {
      const validLines = billLines.filter(
        (l) => l.description.trim() || (parseFloat(l.amount) || 0) > 0
      );
      if (validLines.length === 0) {
        next.lines = "Add at least one line with description and amount";
      } else {
        for (const line of validLines) {
          if (!line.description.trim()) {
            next.lines = "Each line requires a description";
            break;
          }
          const amt = parseFloat(line.amount);
          if (!Number.isFinite(amt) || amt <= 0) {
            next.lines = "Each line amount must be greater than zero";
            break;
          }
        }
      }
    } else {
      const validLines = tradeLines.filter(
        (l) => l.partName.trim() || l.partNo.trim()
      );
      if (validLines.length === 0) {
        next.lines = "Add at least one line item";
      }
    }

    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleDismiss = () => {
    if (saving || busyAction) return;
    if (confirmDiscardChanges(isDirty)) onClose(listDirtyRef.current);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!item || saving || readOnly || !canAdd) return;
    if (!validate()) {
      toast.error("Please fix the highlighted fields");
      return;
    }

    setSaving(true);
    let createdId = 0;
    let successMsg = `${docMeta.label} created`;

    try {
      const storage = JSON.parse(localStorage.getItem("storage") || "{}");
      const tenantID = storage?.tenantID || 0;
      const userId = storage?.userId || 0;
      const userToken = storage?.userToken || 0;
      const party = (isCustomerDoc ? customers : vendors).find((p) => p.id === partyId);

      if (docType === "vendorInvoice") {
        const lineItems = billLines
          .filter((l) => l.description.trim() && (parseFloat(l.amount) || 0) > 0)
          .map((l) => {
            const amount = Math.round(parseFloat(l.amount) * 100) / 100;
            return {
              description: l.description.trim(),
              amount,
              accountId: l.accountId > 0 ? l.accountId : undefined,
              quantity: 1,
              unitPrice: amount,
            };
          });

        const request: CreateDirectVendorInvoiceRequest = {
          vendorId: partyId,
          vendorCode: party?.code,
          vendorName: party?.name,
          invoiceNo: docNumber.trim() || undefined,
          locationId: item.locationId > 0 ? item.locationId : undefined,
          invoiceDate: docDate,
          dueDate,
          paymentTermId: paymentTermId > 0 ? paymentTermId : undefined,
          notes: notes.trim() || undefined,
          taxRate,
          taxAmount,
          freightCharge: freightCharge || 0,
          lineItems,
        };

        const created = await VendorInvoiceService.CreateDirectVendorInvoice(request);
        if (!created) throw new Error("Failed to create vendor invoice");
        createdId = created.id;
        successMsg =
          created.message || `Vendor invoice ${created.invoiceNumber} created and posted to AP`;
      } else if (docType === "vendorQuotation") {
        const details: QuotationDetailReq[] = tradeLines
          .filter((l) => l.partName.trim() || l.partNo.trim())
          .map((l, idx) => ({
            ID: 0,
            ItemNo: idx + 1,
            PartName: l.partName.trim() || l.partNo.trim(),
            PartNo: l.partNo.trim(),
            LineType: l.lineType || DEFAULT_VENDOR_ORDER_LINE_TYPE,
            ProductId: l.productId,
            RawMaterialId: l.rawMaterialId,
            DueDate: dueDate || docDate,
            JobNumber: l.jobNumber.trim(),
            JobDesc: "",
            QtyOrdered: Math.max(1, parseFloat(l.qty) || 1),
            Unit: l.unit.trim() || "EA",
            UnitPrice: Math.max(0, parseFloat(l.unitPrice) || 0),
            JobPriority: 0,
            Discount: Math.max(0, parseFloat(l.discount) || 0),
            DiscountType: l.discountType,
            LeadTime: "",
            Notes: l.notes.trim(),
          }));

        const created = await QuotationService.SaveVendorQuotation({
          OrderID: 0,
          Tenantid: tenantID,
          VendorID: partyId,
          VendorCode: party?.code || "",
          PONumber: 0,
          VendorName: party?.name || "",
          Address: party?.address || "",
          VendorPoNumber: docNumber.trim(),
          OrderDate: docDate,
          TotalAmount: tradeSubtotal,
          UserId: userId,
          UserToken: userToken,
          Status: "Open",
          ShippingInstructions: shippingInstructions.trim(),
          ExternalVendorPO: docNumber.trim(),
          ExternalOrderDate: dueDate || undefined,
          BuyerName: buyerName,
          VendorRefNo: "",
          LocationId: item.locationId > 0 ? item.locationId : undefined,
          Details: details,
        });
        createdId = created.id;
        successMsg = created.message || "Vendor quotation created";
      } else if (docType === "vendorOrder") {
        const details: VendorOrderDetailReq[] = tradeLines
          .filter((l) => l.partName.trim() || l.partNo.trim())
          .map((l, idx) => ({
            ID: 0,
            ItemNo: idx + 1,
            PartName: l.partName.trim() || l.partNo.trim(),
            PartNo: l.partNo.trim(),
            LineType: l.lineType || DEFAULT_VENDOR_ORDER_LINE_TYPE,
            ProductId: l.productId,
            RawMaterialId: l.rawMaterialId,
            DueDate: dueDate || docDate,
            JobNumber: l.jobNumber.trim(),
            JobDesc: "",
            QtyOrdered: Math.max(1, parseFloat(l.qty) || 1),
            Unit: l.unit.trim() || "EA",
            UnitPrice: Math.max(0, parseFloat(l.unitPrice) || 0),
            JobPriority: 0,
            Discount: Math.max(0, parseFloat(l.discount) || 0),
            DiscountType: l.discountType,
            LeadTime: "",
            Notes: l.notes.trim(),
            ShippedQty: 0,
            ShippingStatus: "Pending",
            InvoicedQty: 0,
            InvoiceStatus: "Uninvoiced",
          }));

        const created = await VendorOrderService.SaveVendorOrder({
          OrderID: 0,
          Tenantid: tenantID,
          VendorID: partyId,
          VendorCode: party?.code || "",
          PONumber: 0,
          VendorName: party?.name || "",
          Address: party?.address || "",
          VendorPoNumber: docNumber.trim(),
          OrderDate: docDate,
          TotalAmount: tradeSubtotal,
          UserId: userId,
          UserToken: userToken,
          Status: "Open",
          ShippingInstructions: shippingInstructions.trim(),
          ExternalVendorPO: docNumber.trim(),
          ExternalOrderDate: dueDate || undefined,
          BuyerName: buyerName,
          VendorRefNo: "",
          OrderType: "Vendor",
          // Derived from the line types, exactly like the regular Vendor Order screen.
          MaterialType: deriveOrderMaterialType(
            details.map((d) => d.LineType || DEFAULT_VENDOR_ORDER_LINE_TYPE)
          ),
          QuotationId: 0,
          QuotationNo: quotationNo.trim(),
          LocationId: item.locationId > 0 ? item.locationId : undefined,
          Details: details,
        });
        if (!created?.id) throw new Error("Failed to create vendor order");
        createdId = created.id;
        successMsg = created.message || "Vendor order created";
      } else if (docType === "customerQuotation") {
        const details: QuotationDetailReq[] = tradeLines
          .filter((l) => l.partName.trim() || l.partNo.trim())
          .map((l, idx) => ({
            ID: 0,
            ItemNo: idx + 1,
            PartName: l.partName.trim() || l.partNo.trim(),
            PartNo: l.partNo.trim(),
            ProductId: l.productId,
            DueDate: l.dueDate || dueDate || docDate,
            JobNumber: "",
            JobDesc: "",
            QtyOrdered: Math.max(1, parseFloat(l.qty) || 1),
            Unit: l.unit.trim() || "EA",
            UnitPrice: Math.max(0, parseFloat(l.unitPrice) || 0),
            JobPriority: 0,
            Discount: Math.max(0, parseFloat(l.discount) || 0),
            DiscountType: l.discountType,
            LeadTime: "",
            Notes: l.notes.trim(),
          }));

        const created = await QuotationService.SaveQuotation({
          OrderID: 0,
          Tenantid: tenantID,
          CustomerID: partyId,
          CustomerCode: party?.code || "",
          PONumber: 0,
          CustomerName: party?.name || "",
          Address: party?.address || "",
          CustomerPoNumber: docNumber.trim(),
          OrderDate: docDate,
          TotalAmount: tradeSubtotal,
          UserId: userId,
          UserToken: userToken,
          Status: "Open",
          ShippingInstructions: "",
          ExternalCustomerPO: docNumber.trim(),
          BuyerName: buyerName,
          CustomerRefNo: refNumber.trim(),
          LocationId: item.locationId > 0 ? item.locationId : undefined,
          Details: details,
        });
        createdId = created.id;
        successMsg = created.message || "Customer quotation created";
      } else if (docType === "customerOrder") {
        const details: OrderDetailReq[] = tradeLines
          .filter((l) => l.partName.trim() || l.partNo.trim())
          .map((l, idx) => ({
            ID: 0,
            ItemNo: idx + 1,
            PartName: l.partName.trim() || l.partNo.trim(),
            PartNo: l.partNo.trim(),
            ProductId: l.productId,
            DueDate: l.dueDate || dueDate || docDate,
            JobNumber: "",
            JobDesc: "",
            QtyOrdered: Math.max(1, parseFloat(l.qty) || 1),
            Unit: l.unit.trim() || "EA",
            UnitPrice: Math.max(0, parseFloat(l.unitPrice) || 0),
            JobPriority: 0,
            Discount: Math.max(0, parseFloat(l.discount) || 0),
            DiscountType: l.discountType,
            LeadTime: "",
            Notes: l.notes.trim(),
            ShippedQty: 0,
            ShippingStatus: "Pending",
            InvoicedQty: 0,
            InvoiceStatus: "Uninvoiced",
          }));

        const created = await OrderService.SaveOrder({
          OrderID: 0,
          Tenantid: tenantID,
          CustomerID: partyId,
          CustomerCode: party?.code || "",
          PONumber: 0,
          CustomerName: party?.name || "",
          Address: party?.address || "",
          CustomerPoNumber: docNumber.trim(),
          OrderDate: docDate,
          TotalAmount: tradeSubtotal,
          UserId: userId,
          UserToken: userToken,
          Status: "Open",
          ShippingInstructions: "",
          ExternalCustomerPO: docNumber.trim(),
          BuyerName: buyerName,
          QuotationNo: quotationNo.trim(),
          LocationId: item.locationId > 0 ? item.locationId : undefined,
          Details: details,
        });
        createdId = created.id;
        successMsg = created.message || "Customer order created";
      } else if (docType === "customerInvoice") {
        createdId = 0;
        successMsg = "Customer invoice marked as reviewed";
      }
    } catch (error: any) {
      toast.error(error?.response?.data?.error || error?.message || `Failed to create ${docMeta.label}`);
      setSaving(false);
      return;
    }

    try {
      await InvoiceInboxService.MarkConverted(item.id, createdId);
      toast.success(successMsg);
    } catch (error: any) {
      toast.warning(
        `${successMsg}, but the inbox item could not be marked converted. ${error?.message || ""}`.trim()
      );
    }
    setSaving(false);
    onClose(true);
  };

  const handleExtract = async (source: InboxExtractionSource) => {
    if (!item || readOnly || extracting || saving || busyAction) return;
    if (source === "attachment" && !item.hasFile) return;

    const sourceLabel = source === "email" ? "email text" : "attachment";
    const other: InboxExtractionSource = source === "email" ? "attachment" : "email";
    const alreadyThis = extractedFrom[source];
    // A second, different source is merged (the user picks what happens to lines);
    // anything else replaces the form, so ask first when the user has already typed something.
    const willMerge = extractedFrom[other] && !alreadyThis;
    if (
      !willMerge &&
      isDirty &&
      !window.confirm(
        `Extracting from the ${sourceLabel} will replace the details you have entered. Continue?`
      )
    ) {
      return;
    }

    setExtracting(source);
    try {
      let file: File;
      if (source === "attachment") {
        const blob = await InvoiceInboxService.GetFile(item.id);
        file = new File([blob], item.fileName || "attachment.pdf", { type: "application/pdf" });
      } else {
        const email = {
          fromLabel,
          subject: item.subject,
          receivedLabel: item.receivedUtc ? formatUtcToTimezone(item.receivedUtc) : "",
          bodyText: item.bodyText,
          bodyHtml: item.bodyHtml,
        };
        if (!emailHasContent(email)) {
          toast.info("This email has no subject or text to extract from.");
          return;
        }
        file = buildEmailPdfFile(email);
      }

      const outcome = await DocumentExtractionService.Extract(docType, file);
      if (!outcome?.result) {
        toast.warning(`Nothing could be extracted from the ${sourceLabel}.`);
        return;
      }

      await InvoiceInboxService.SaveExtraction(item.id, source, outcome.result, outcome.provider);
      listDirtyRef.current = true;
      const json = JSON.stringify(outcome.result);
      setItem((prev) =>
        prev
          ? {
              ...prev,
              status: "Extracted",
              failureReason: null,
              ...(source === "email"
                ? { emailExtractionJson: json, emailExtractionProvider: outcome.provider }
                : { extractionJson: json, extractionProvider: outcome.provider }),
            }
          : prev
      );

      const fallbackName = item.extractedVendorName || "";
      if (willMerge) {
        setPendingMerge({ source, parsed: outcome.result });
      } else {
        await runApply(
          docType,
          source,
          outcome.result,
          { fillOnly: false, lines: "replace" },
          fallbackName
        );
        // Re-extracting one source must not drop what the other one provided.
        const otherParsed = storedRef.current[other];
        if (otherParsed) {
          await runApply(
            docType,
            other,
            otherParsed,
            { fillOnly: true, lines: "keep" },
            fallbackName
          );
        }
        toast.success(`Extracted from the ${sourceLabel}. Verify every field before saving.`);
      }
    } catch (error: any) {
      toast.error(error?.message || `Failed to extract from the ${sourceLabel}`);
    } finally {
      setExtracting(null);
    }
  };

  /** Back to a blank form (the saved extraction stays on the item and can be re-applied by extracting again). */
  const handleClearForm = () => {
    if (!item || readOnly || saving || busyAction || extracting) return;
    if (!window.confirm("Clear all fields in this form? The email and attachment are not affected.")) {
      return;
    }
    const today = todayIsoInTenantTimezone();
    setPartyId(0);
    setDocNumber("");
    setRefNumber("");
    setDocDate(today);
    setDueDate(addDaysToIsoDate(today, 30));
    setPaymentTermId(0);
    setBuyerName("");
    setQuotationNo("");
    setShippingInstructions("");
    setNotes("");
    setTaxRate(defaultTaxRateRef.current);
    setTaxAmount(0);
    setTaxAmountManual(false);
    setFreightCharge(0);
    setBillLines([emptyBillLine(masterRef.current.companyExpenseId)]);
    setTradeLines([emptyTradeLine()]);
    setExtractedTotal(null);
    setUnmatchedVendorDraft(null);
    setUnmatchedPartyHint("");
    setErrors({});
    setIsDirty(false);
    // Forget which sources were applied so the next extraction fills the blank form normally.
    storedRef.current = {};
    datesExtractedRef.current = false;
    setExtractedFrom({ attachment: false, email: false });
  };

  const handleResolveMerge = async (lines: "append" | "replace" | "keep") => {
    const pending = pendingMerge;
    if (!pending || !item) return;
    setPendingMerge(null);
    setExtracting(pending.source);
    try {
      await runApply(
        docType,
        pending.source,
        pending.parsed,
        { fillOnly: true, lines },
        item.extractedVendorName || ""
      );
      toast.success(
        `Details from the ${pending.source === "email" ? "email text" : "attachment"} added where fields were empty.`
      );
    } catch (error: any) {
      toast.error(error?.message || "Failed to apply the extracted details");
    } finally {
      setExtracting(null);
    }
  };

  const handleDiscard = async () => {
    if (!item || busyAction) return;
    if (!window.confirm("Discard this email? It will be removed from the inbox queue.")) return;
    setBusyAction(true);
    try {
      await InvoiceInboxService.Discard(item.id);
      toast.success("Discarded");
      onClose(true);
    } catch (error: any) {
      toast.error(error.message || "Failed to discard the item");
    } finally {
      setBusyAction(false);
    }
  };

  const renderTradeLine = (line: TradeLineDraft, index: number) => {
    const locked = !canAdd || isCustomerInvoice;
    const vendorSide = !isCustomerDoc;
    const scrollSelector = ".inbox-review-right";
    const hasParty = partyId > 0;
    const field = (n: number) => `inbox-line-field inbox-span-${n}`;

    const partInput = (() => {
      if (locked || !hasParty) {
        // Read-only, or no vendor/customer chosen yet: plain text so the extracted value stays editable.
        return (
          <input
            type="text"
            className="form-input"
            placeholder="Part #"
            value={line.partNo}
            disabled={locked}
            onChange={(e) => handlePartNoTyped(line.key, e.target.value)}
          />
        );
      }
      if (!vendorSide) {
        return (
          <CustomerPartCombobox
            value={line.partNo}
            customerId={partyId}
            customerSelected
            scrollContainerSelector={scrollSelector}
            onChange={(partNo) => handlePartNoTyped(line.key, partNo)}
            onSelectPart={(part) => handleHistoryPartPicked(line.key, part)}
          />
        );
      }
      if (line.lineType === "RawMaterial") {
        return (
          <RawMaterialCombobox
            value={line.partNo}
            rawMaterialId={line.rawMaterialId}
            suggestedPartName={line.partName}
            suggestedUnit={line.unit}
            suggestedUnitCost={parseFloat(line.unitPrice) || 0}
            vendorId={partyId}
            vendorSelected
            scrollContainerSelector={scrollSelector}
            onChange={(partNo) => handlePartNoTyped(line.key, partNo)}
            onSelect={(material) => handleRawMaterialPicked(line.key, material)}
          />
        );
      }
      if (line.lineType === "FinishedProduct") {
        return (
          <ProductMasterCombobox
            value={line.partNo}
            productId={line.productId}
            scrollContainerSelector={scrollSelector}
            onChange={(partNo) => handlePartNoTyped(line.key, partNo)}
            onSelect={(product) => handleProductPicked(line.key, product, true)}
          />
        );
      }
      return (
        <VendorPartCombobox
          value={line.partNo}
          vendorId={partyId}
          vendorSelected
          lineType={line.lineType}
          scrollContainerSelector={scrollSelector}
          onChange={(partNo) => handlePartNoTyped(line.key, partNo)}
          onSelectPart={(part) => handleHistoryPartPicked(line.key, part)}
        />
      );
    })();

    const linkText = line.rawMaterialId
      ? "Linked to Raw Material Master"
      : line.productId
      ? "Linked to Product Master"
      : "";

    const discountField = (
      <div className={field(3)}>
        <label>{discountColumnLabel}</label>
        <div className="inbox-line-discount">
          <select
            className="form-input"
            value={line.discountType}
            disabled={locked}
            title="Discount type"
            onChange={(e) =>
              mutateTradeLine(line.key, (l) => ({
                ...l,
                discountType: e.target.value === "Amount" ? "Amount" : "Percent",
              }))
            }
          >
            <option value="Percent">%</option>
            <option value="Amount">{currencySymbol}</option>
          </select>
          <input
            type="number"
            className="form-input amount-input"
            min="0"
            step="any"
            value={line.discount}
            disabled={locked}
            onChange={(e) => updateTradeLine(line.key, "discount", e.target.value)}
          />
        </div>
      </div>
    );

    return (
      <div className="inbox-line" key={line.key}>
        <div className="inbox-line-head">
          <span className="inbox-line-no">{index + 1}</span>
          {line.partNo.trim() && !isCustomerInvoice && (
            <span className={`inbox-line-link ${linkText ? "linked" : "unlinked"}`}>
              {linkText ? `✓ ${linkText}` : "Not in master — saved as typed"}
            </span>
          )}
          <span className="inbox-line-head-spacer" />
          <span className="inbox-line-total">
            <small>Line total</small>
            {formatCurrency(tradeLineTotal(line))}
          </span>
          {!isCustomerInvoice && (
            <button
              type="button"
              className="inbox-line-icon-btn danger"
              title="Remove line"
              disabled={tradeLines.length <= 1 || !canAdd}
              onClick={() => removeTradeLine(line.key)}
            >
              <FontAwesomeIcon icon={faTrashAlt} />
            </button>
          )}
        </div>

        <div className="inbox-line-body">
          {vendorSide && (
            <div className={field(3)}>
              <label>Line type</label>
              <select
                className="form-input"
                value={line.lineType}
                disabled={locked}
                onChange={(e) => handleLineTypeChange(line.key, e.target.value)}
              >
                {VENDOR_ORDER_LINE_TYPES.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className={field(vendorSide ? 4 : 5)}>
            <label>Part #</label>
            {partInput}
          </div>

          <div className={field(vendorSide ? 5 : 7)}>
            <label>Description</label>
            <input
              type="text"
              className="form-input"
              placeholder="Item / Part name"
              value={line.partName}
              title={line.partName}
              disabled={locked}
              onChange={(e) => updateTradeLine(line.key, "partName", e.target.value)}
            />
          </div>

          <div className={field(3)}>
            <label>Qty</label>
            <input
              type="number"
              className="form-input amount-input"
              min="0"
              step="any"
              value={line.qty}
              disabled={locked}
              onChange={(e) => updateTradeLine(line.key, "qty", e.target.value)}
            />
          </div>

          <div className={field(3)}>
            <label>Unit</label>
            <input
              type="text"
              className="form-input"
              value={line.unit}
              disabled={locked}
              onChange={(e) => updateTradeLine(line.key, "unit", e.target.value)}
            />
          </div>

          <div className={field(3)}>
            <label>Unit price</label>
            <input
              type="number"
              className="form-input amount-input"
              min="0"
              step="0.01"
              placeholder="0.00"
              value={line.unitPrice}
              disabled={locked}
              onChange={(e) => updateTradeLine(line.key, "unitPrice", e.target.value)}
            />
          </div>

          {discountField}

          {vendorSide ? (
            <div className={field(6)}>
              <label>Job No</label>
              <InboxJobOrderSelect
                jobOrders={jobOrders}
                selectedIds={line.jobIds}
                disabled={locked}
                onChange={(ids) => handleJobsChange(line.key, ids)}
              />
              {line.unmatchedJobs.length > 0 && line.jobIds.length === 0 && (
                <span className="inbox-line-hint">
                  Not found in Job Orders: {line.unmatchedJobs.join(", ")}
                </span>
              )}
            </div>
          ) : (
            <div className={field(4)}>
              <label>{docType === "customerQuotation" ? "Est Date" : "Due Date"}</label>
              <input
                type="date"
                className="form-input"
                value={line.dueDate || dueDate}
                disabled={locked}
                onChange={(e) => updateTradeLine(line.key, "dueDate", e.target.value)}
              />
            </div>
          )}

          <div className={field(vendorSide ? 6 : 8)}>
            <label>Notes</label>
            <input
              type="text"
              className="form-input"
              placeholder="Line notes"
              value={line.notes}
              disabled={locked}
              onChange={(e) => updateTradeLine(line.key, "notes", e.target.value)}
            />
          </div>
        </div>
      </div>
    );
  };

  const fromLabel = item
    ? item.fromName
      ? `${item.fromName}${item.fromEmail ? ` <${item.fromEmail}>` : ""}`
      : item.fromEmail || "Unknown sender"
    : "";

  const statusNotice = (() => {
    if (!item || readOnly) return null;
    if (item.status === "Failed") {
      return {
        tone: "danger",
        text: `The earlier automatic extraction failed: ${item.failureReason || "unknown error"}. Use the extract buttons above, or enter the details manually.`,
      };
    }
    if (item.status === "Extracting") {
      return {
        tone: "info",
        text: "An automatic extraction is still running. You can also extract from the email or attachment above.",
      };
    }
    if (item.status === "New" && !extractedFrom.email && !extractedFrom.attachment) {
      return {
        tone: "info",
        text: item.hasFile
          ? "Nothing has been extracted yet. Use “Extract from email” or “Extract from attachment” above, or enter the details manually."
          : "Nothing has been extracted yet. Use “Extract from email” above, or enter the details manually.",
      };
    }
    if (item.status === "NoAttachment" && !extractedFrom.email) {
      return {
        tone: "warning",
        text: "This email had no PDF attachment. Use “Extract from email” above, or enter the details manually.",
      };
    }
    return null;
  })();

  const submitLabel = (() => {
    if (saving) return "Saving…";
    switch (docType) {
      case "customerQuotation":
        return "Create Customer Quotation";
      case "customerOrder":
        return "Create Customer Order";
      case "customerInvoice":
        return "Mark as Reviewed";
      case "vendorQuotation":
        return "Create Vendor Quotation";
      case "vendorOrder":
        return "Create Vendor Order";
      case "vendorInvoice":
      default:
        return "Create Vendor Invoice";
    }
  })();

  const convertedId = item?.convertedRecordId || item?.vendorInvoiceId || 0;
  const partyOptions = isCustomerDoc ? customers : vendors;

  return (
    <div className="slideout-overlay" onClick={onBackdropClick(handleDismiss)}>
      <div
        className="form-card direct-vendor-invoice-slideout invoice-inbox-review"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="form-header">
          <div>
            <div className="inbox-review-title-row">
              <h2>Review {docMeta.label}</h2>
              <span className={`inbox-type-badge ${docMeta.tone}`}>{docMeta.short}</span>
              {item?.status === "Converted" && item.convertedDocumentNo && (
                <span className="badge badge-success">
                  Converted · {item.convertedDocumentNo}
                </span>
              )}
            </div>
            {item && (
              <p className="direct-bill-subtitle">
                From {fromLabel}
                {item.receivedUtc ? ` · received ${formatUtcToTimezone(item.receivedUtc)}` : ""}
              </p>
            )}
          </div>
          <button type="button" className="btn-close" onClick={handleDismiss} aria-label="Close">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        {bootstrapping ? (
          <div className="page-loading" style={{ minHeight: 280 }}>
            <div className="loading-spinner" />
            <p>Loading…</p>
          </div>
        ) : loadError ? (
          <div className="inbox-review-error" role="alert">
            <p>{loadError}</p>
            <button type="button" className="btn-cancel" onClick={() => onClose(listDirtyRef.current)}>
              Close
            </button>
          </div>
        ) : (
          <form className="airframe-form" onSubmit={handleSubmit}>
            <div className={`inbox-review-grid ${leftCollapsed ? "left-collapsed" : ""}`}>
              {/* LEFT PANE: Email tab first, then Attachment tab — both prominently highlighted */}
              <div className={`inbox-review-left ${leftCollapsed ? "collapsed" : ""}`}>
                {leftCollapsed ? (
                  <button
                    type="button"
                    className="inbox-left-rail"
                    onClick={() => setLeftCollapsed(false)}
                    title="Show email and attachment"
                  >
                    <FontAwesomeIcon icon={faAngleDoubleRight} />
                    <span>Email &amp; Attachment</span>
                  </button>
                ) : (
                  <>
                <div className="inbox-review-tabs" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={leftTab === "email"}
                    className={`inbox-tab-btn ${leftTab === "email" ? "active" : ""}`}
                    onClick={() => setLeftTab("email")}
                  >
                    <FontAwesomeIcon icon={faEnvelope} />
                    <span>Email</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={leftTab === "pdf"}
                    className={`inbox-tab-btn ${leftTab === "pdf" ? "active" : ""}`}
                    disabled={!item?.hasFile}
                    onClick={() => setLeftTab("pdf")}
                    title={item?.fileName || "PDF Attachment"}
                  >
                    <FontAwesomeIcon icon={faFilePdf} />
                    <span className="inbox-tab-label">Attachment</span>
                  </button>
                  <button
                    type="button"
                    className="inbox-collapse-btn"
                    onClick={() => setLeftCollapsed(true)}
                    title="Collapse to give the form more room"
                    aria-label="Collapse email and attachment"
                  >
                    <FontAwesomeIcon icon={faAngleDoubleLeft} />
                  </button>
                </div>

                <div className="inbox-review-pane">
                  {leftTab === "email" ? (
                    <div className="inbox-review-email">
                      <div className="inbox-review-email-meta">
                        <div>
                          <span>From</span>
                          <strong>{fromLabel}</strong>
                        </div>
                        <div>
                          <span>Subject</span>
                          <strong>{item?.subject || "(no subject)"}</strong>
                        </div>
                      </div>
                      {item?.bodyText ? (
                        <pre className="inbox-review-email-body">{item.bodyText}</pre>
                      ) : item?.bodyHtml ? (
                        <iframe
                          title="Email body"
                          sandbox=""
                          referrerPolicy="no-referrer"
                          srcDoc={item.bodyHtml}
                          className="inbox-review-frame"
                        />
                      ) : (
                        <div className="inbox-review-empty">This email has no text.</div>
                      )}
                    </div>
                  ) : pdfUrl ? (
                    <iframe title="Attachment PDF" src={pdfUrl} className="inbox-review-frame" />
                  ) : (
                    <div className="inbox-review-empty">
                      {item?.hasFile ? "Loading PDF…" : "No PDF attachment"}
                    </div>
                  )}
                </div>
                  </>
                )}
              </div>

              {/* RIGHT PANE: Dynamic fields based on fetched document type */}
              <div className="tab-content inbox-review-right" style={{ display: "block" }}>
                {readOnly && item ? (
                  <div className="inbox-review-readonly">
                    {item.status === "Converted" ? (
                      <>
                        <p>
                          This email was already converted to {docMeta.label}
                          {item.convertedDocumentNo ? (
                            <>
                              {" "}
                              <strong>{item.convertedDocumentNo}</strong>
                            </>
                          ) : null}
                          .
                        </p>
                        {convertedId > 0 ? (
                          <button
                            type="button"
                            className="btn-submit"
                            onClick={() =>
                              history.push(convertedRouteFor(docType, convertedId), {
                                returnTo: PAGE_PATH,
                              })
                            }
                          >
                            Open{" "}
                            {item.convertedDocumentNo
                              ? `${docMeta.label} (${item.convertedDocumentNo})`
                              : docMeta.label}
                          </button>
                        ) : null}
                      </>
                    ) : (
                      <p>This email was discarded.</p>
                    )}
                  </div>
                ) : (
                  <>
                    {item && (
                      <div className="inbox-extract-bar">
                        <div className="inbox-extract-actions">
                          <button
                            type="button"
                            className="btn-submit"
                            onClick={() => handleExtract("email")}
                            disabled={!!extracting || saving || busyAction || !canAdd}
                            title="Fill the form from the email subject and body"
                          >
                            <FontAwesomeIcon icon={faEnvelope} />
                            {extracting === "email"
                              ? "Extracting…"
                              : extractedFrom.email
                                ? "Re-extract from email"
                                : "Extract from email"}
                          </button>
                          <button
                            type="button"
                            className="btn-submit"
                            onClick={() => handleExtract("attachment")}
                            disabled={!!extracting || saving || busyAction || !canAdd || !item.hasFile}
                            title={item.hasFile ? "Fill the form from the PDF attachment" : "This email has no PDF attachment"}
                          >
                            <FontAwesomeIcon icon={faFilePdf} />
                            {extracting === "attachment"
                              ? "Extracting…"
                              : extractedFrom.attachment
                                ? "Re-extract from attachment"
                                : "Extract from attachment"}
                          </button>
                          <button
                            type="button"
                            className="btn-cancel"
                            onClick={handleClearForm}
                            disabled={!!extracting || saving || busyAction || !canAdd}
                            title="Reset every field in the form"
                          >
                            Clear form
                          </button>
                        </div>
                        <span className="inbox-extract-label">
                          <FontAwesomeIcon icon={faWandMagicSparkles} />
                          AI-powered extraction
                        </span>
                      </div>
                    )}

                    {statusNotice && (
                      <div className={`inbox-review-notice ${statusNotice.tone}`} role="status">
                        {statusNotice.text}
                      </div>
                    )}

                    {(extractedFrom.email || extractedFrom.attachment) && (
                      <div className="inbox-review-hint">
                        Prefilled from the{" "}
                        {extractedFrom.email && extractedFrom.attachment
                          ? "email and the PDF"
                          : extractedFrom.email
                            ? "email text"
                            : "PDF"}{" "}
                        ({docMeta.label}). Verify every field before saving.
                      </div>
                    )}

                    {!isCustomerDoc && unmatchedVendorDraft && partyId <= 0 && (
                      <div className="direct-extraction-vendor-miss" role="status">
                        <div className="direct-extraction-vendor-miss-text">
                          Vendor{" "}
                          <strong>
                            {unmatchedPartyHint || unmatchedVendorDraft.company_name || "from PDF"}
                          </strong>{" "}
                          was not found in Vendor Master.
                        </div>
                        <div className="direct-extraction-vendor-miss-actions">
                          {canAddVendor && (
                            <button
                              type="button"
                              className="btn-submit"
                              onClick={() => setShowCreateVendor(true)}
                            >
                              Create vendor
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn-cancel"
                            onClick={() => {
                              setUnmatchedVendorDraft(null);
                              setUnmatchedPartyHint("");
                            }}
                          >
                            Dismiss
                          </button>
                        </div>
                      </div>
                    )}

                    {isCustomerDoc && unmatchedPartyHint && partyId <= 0 && (
                      <div className="direct-extraction-vendor-miss" role="status">
                        <div className="direct-extraction-vendor-miss-text">
                          Customer <strong>{unmatchedPartyHint}</strong> was not matched in Customer
                          Master. Select a customer below.
                        </div>
                        <button
                          type="button"
                          className="btn-cancel"
                          onClick={() => setUnmatchedPartyHint("")}
                        >
                          Dismiss
                        </button>
                      </div>
                    )}

                    {isCustomerInvoice && (
                      <div className="inbox-review-notice info" role="status">
                        Customer Invoices are billed from shipped Customer Orders in ERPV2. Review
                        the extracted details below, then open Customer Orders or mark this email as
                        reviewed.
                        <div style={{ marginTop: "0.5rem", display: "flex", gap: "0.5rem" }}>
                          <button
                            type="button"
                            className="btn-cancel"
                            onClick={() => history.push("/orders/customer")}
                          >
                            Open Customer Orders
                          </button>
                          <button
                            type="button"
                            className="btn-cancel"
                            onClick={() => history.push("/orders/customer-invoices")}
                          >
                            Open Customer Invoices
                          </button>
                        </div>
                      </div>
                    )}

                    {isVendorInvoice ? (
                      /* =================== VENDOR INVOICE FORM =================== */
                      <>
                        {extractedTotal !== null && Math.abs(extractedTotal - billTotal) > 0.01 && (
                          <div className="direct-extraction-variance" role="status">
                            <div className="direct-extraction-variance-text">
                              PDF total is <strong>{formatCurrency(extractedTotal)}</strong>, but the
                              form total is <strong>{formatCurrency(billTotal)}</strong>. Review line
                              amounts, tax, and freight before saving.
                            </div>
                            <button
                              type="button"
                              className="btn-cancel"
                              onClick={() => setExtractedTotal(null)}
                            >
                              Dismiss
                            </button>
                          </div>
                        )}

                        <div className="form-row">
                          <div className="form-group">
                            <label htmlFor="inboxVendor">
                              Vendor <span className="required">*</span>
                            </label>
                            <select
                              id="inboxVendor"
                              className={`form-input ${errors.partyId ? "error" : ""}`}
                              value={partyId || ""}
                              disabled={!canAdd}
                              onChange={(e) => handlePartyChange(Number(e.target.value) || 0)}
                            >
                              <option value="">Select vendor…</option>
                              {vendors.map((v) => (
                                <option key={v.id} value={v.id}>
                                  {v.name}
                                  {v.code ? ` (${v.code})` : ""}
                                </option>
                              ))}
                            </select>
                            {errors.partyId && <span className="error-message">{errors.partyId}</span>}
                          </div>
                          <div className="form-group">
                            <label htmlFor="inboxInvoiceNo">Vendor Invoice #</label>
                            <input
                              id="inboxInvoiceNo"
                              type="text"
                              className="form-input"
                              placeholder="Vendor's bill number"
                              value={docNumber}
                              disabled={!canAdd}
                              onChange={(e) => {
                                markDirty();
                                setDocNumber(e.target.value);
                              }}
                            />
                          </div>
                        </div>

                        <div className="form-row">
                          <div className="form-group">
                            <label htmlFor="inboxInvoiceDate">
                              Invoice Date <span className="required">*</span>
                            </label>
                            <input
                              id="inboxInvoiceDate"
                              type="date"
                              className={`form-input ${errors.docDate ? "error" : ""}`}
                              value={docDate}
                              disabled={!canAdd}
                              onChange={(e) => {
                                markDirty();
                                const next = e.target.value;
                                setDocDate(next);
                                if (paymentTermId > 0) applyPaymentTerm(paymentTermId, next);
                                setErrors((prev) => ({ ...prev, docDate: "" }));
                              }}
                            />
                            {errors.docDate && <span className="error-message">{errors.docDate}</span>}
                          </div>
                          <div className="form-group">
                            <label htmlFor="inboxPaymentTerm">Payment Term</label>
                            <select
                              id="inboxPaymentTerm"
                              className="form-input"
                              value={paymentTermId || ""}
                              disabled={!canAdd}
                              onChange={(e) => {
                                markDirty();
                                applyPaymentTerm(Number(e.target.value) || 0);
                              }}
                            >
                              <option value="">Custom due date</option>
                              {paymentTerms.map((t) => (
                                <option key={t.id} value={t.id}>
                                  {t.name} ({t.days} days)
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="form-group">
                            <label htmlFor="inboxDueDate">
                              Due Date <span className="required">*</span>
                            </label>
                            <input
                              id="inboxDueDate"
                              type="date"
                              className={`form-input ${errors.dueDate ? "error" : ""}`}
                              value={dueDate}
                              disabled={!canAdd}
                              onChange={(e) => {
                                markDirty();
                                setDueDate(e.target.value);
                                setPaymentTermId(0);
                                setErrors((prev) => ({ ...prev, dueDate: "" }));
                              }}
                            />
                            {errors.dueDate && <span className="error-message">{errors.dueDate}</span>}
                          </div>
                        </div>

                        <div className="form-group">
                          <label htmlFor="inboxNotes">Notes</label>
                          <textarea
                            id="inboxNotes"
                            className="form-input"
                            rows={2}
                            placeholder="Optional memo"
                            value={notes}
                            disabled={!canAdd}
                            onChange={(e) => {
                              markDirty();
                              setNotes(e.target.value);
                            }}
                          />
                        </div>

                        <div className="direct-lines-header">
                          <h3>Line Items</h3>
                          {canAdd && (
                            <button type="button" className="btn-add-line" onClick={addBillLine}>
                              + Add line
                            </button>
                          )}
                        </div>
                        {errors.lines && <span className="error-message">{errors.lines}</span>}

                        <div className="direct-lines-table-wrap">
                          <table className="direct-lines-table">
                            <thead>
                              <tr>
                                <th style={{ width: "46%" }}>Description</th>
                                <th style={{ width: "34%" }}>Expense Account</th>
                                <th style={{ width: "14%" }}>Amount</th>
                                <th style={{ width: "6%" }} />
                              </tr>
                            </thead>
                            <tbody>
                              {billLines.map((line) => (
                                <tr key={line.key}>
                                  <td>
                                    <input
                                      type="text"
                                      className="form-input"
                                      placeholder="Description"
                                      value={line.description}
                                      disabled={!canAdd}
                                      onChange={(e) =>
                                        updateBillLine(line.key, "description", e.target.value)
                                      }
                                    />
                                  </td>
                                  <td>
                                    <select
                                      className="form-input"
                                      value={line.accountId || ""}
                                      disabled={!canAdd}
                                      onChange={(e) =>
                                        updateBillLine(
                                          line.key,
                                          "accountId",
                                          Number(e.target.value) || 0
                                        )
                                      }
                                    >
                                      <option value="">Default expense</option>
                                      {expenseAccounts.map((a) => (
                                        <option key={a.accountID} value={a.accountID}>
                                          {a.accountCode} — {a.accountName}
                                        </option>
                                      ))}
                                    </select>
                                  </td>
                                  <td>
                                    <input
                                      type="number"
                                      className="form-input amount-input"
                                      min="0"
                                      step="0.01"
                                      placeholder="0.00"
                                      value={line.amount}
                                      disabled={!canAdd}
                                      onChange={(e) =>
                                        updateBillLine(line.key, "amount", e.target.value)
                                      }
                                    />
                                  </td>
                                  <td>
                                    <button
                                      type="button"
                                      className="btn-remove-line"
                                      title="Remove line"
                                      disabled={billLines.length <= 1 || !canAdd}
                                      onClick={() => removeBillLine(line.key)}
                                    >
                                      ×
                                    </button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>

                        <div className="direct-totals">
                          <div className="direct-totals-fields">
                            <div className="form-group">
                              <label htmlFor="inboxTaxRate">Tax Rate %</label>
                              <input
                                id="inboxTaxRate"
                                type="number"
                                className="form-input"
                                min="0"
                                max="100"
                                step="0.01"
                                value={taxRate}
                                disabled={!canAdd}
                                onChange={(e) => {
                                  markDirty();
                                  setTaxAmountManual(false);
                                  setTaxRate(parseFloat(e.target.value) || 0);
                                }}
                              />
                            </div>
                            <div className="form-group">
                              <label htmlFor="inboxTaxAmount">Tax Amount</label>
                              <input
                                id="inboxTaxAmount"
                                type="number"
                                className="form-input"
                                min="0"
                                step="0.01"
                                value={taxAmount}
                                disabled={!canAdd}
                                onChange={(e) => {
                                  markDirty();
                                  setTaxAmountManual(true);
                                  setTaxAmount(parseFloat(e.target.value) || 0);
                                }}
                              />
                            </div>
                            <div className="form-group">
                              <label htmlFor="inboxFreight">Freight</label>
                              <input
                                id="inboxFreight"
                                type="number"
                                className="form-input"
                                min="0"
                                step="0.01"
                                value={freightCharge}
                                disabled={!canAdd}
                                onChange={(e) => {
                                  markDirty();
                                  setFreightCharge(parseFloat(e.target.value) || 0);
                                }}
                              />
                            </div>
                          </div>
                          <div className="direct-totals-summary">
                            <div>
                              <span>Subtotal</span>
                              <strong>{formatCurrency(billSubtotal)}</strong>
                            </div>
                            <div>
                              <span>Tax</span>
                              <strong>{formatCurrency(taxAmount)}</strong>
                            </div>
                            <div>
                              <span>Freight</span>
                              <strong>{formatCurrency(freightCharge || 0)}</strong>
                            </div>
                            <div className="direct-total-row">
                              <span>Total (AP)</span>
                              <strong>{formatCurrency(billTotal)}</strong>
                            </div>
                          </div>
                        </div>
                      </>
                    ) : (
                      /* =================== CQ / CO / CI / VQ / VO FORM =================== */
                      <>
                        {extractedTotal !== null &&
                          Math.abs(extractedTotal - tradeSubtotal) > 0.01 && (
                            <div className="direct-extraction-variance" role="status">
                              <div className="direct-extraction-variance-text">
                                PDF total is <strong>{formatCurrency(extractedTotal)}</strong>, and
                                the line items sum to{" "}
                                <strong>{formatCurrency(tradeSubtotal)}</strong>.
                              </div>
                              <button
                                type="button"
                                className="btn-cancel"
                                onClick={() => setExtractedTotal(null)}
                              >
                                Dismiss
                              </button>
                            </div>
                          )}

                        <div className="form-row">
                          <div className="form-group">
                            <label htmlFor="inboxParty">
                              {isCustomerDoc ? "Customer" : "Vendor"}{" "}
                              {!isCustomerInvoice && <span className="required">*</span>}
                            </label>
                            <select
                              id="inboxParty"
                              className={`form-input ${errors.partyId ? "error" : ""}`}
                              value={partyId || ""}
                              disabled={!canAdd || isCustomerInvoice}
                              onChange={(e) => handlePartyChange(Number(e.target.value) || 0)}
                            >
                              <option value="">
                                {isCustomerDoc ? "Select customer…" : "Select vendor…"}
                              </option>
                              {partyOptions.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.name}
                                  {p.code ? ` (${p.code})` : ""}
                                </option>
                              ))}
                            </select>
                            {errors.partyId && <span className="error-message">{errors.partyId}</span>}
                          </div>

                          <div className="form-group">
                            <label htmlFor="inboxDocDate">
                              {docType === "customerQuotation" || docType === "vendorQuotation"
                                ? "Quotation Date"
                                : docType === "customerInvoice"
                                ? "Invoice Date"
                                : "Order Date"}{" "}
                              {!isCustomerInvoice && <span className="required">*</span>}
                            </label>
                            <input
                              id="inboxDocDate"
                              type="date"
                              className={`form-input ${errors.docDate ? "error" : ""}`}
                              value={docDate}
                              disabled={!canAdd || isCustomerInvoice}
                              onChange={(e) => {
                                markDirty();
                                setDocDate(e.target.value);
                                setErrors((prev) => ({ ...prev, docDate: "" }));
                              }}
                            />
                            {errors.docDate && <span className="error-message">{errors.docDate}</span>}
                          </div>
                        </div>

                        <div className="form-row">
                          <div className="form-group">
                            <label htmlFor="inboxBuyerName">
                              {isCustomerDoc ? "Buyer Name" : "Contact Person"}
                            </label>
                            <input
                              id="inboxBuyerName"
                              type="text"
                              className="form-input"
                              placeholder={
                                isCustomerDoc
                                  ? "Buyer name from default contact"
                                  : "Contact person (auto-filled from vendor)"
                              }
                              value={buyerName}
                              readOnly
                            />
                          </div>

                          {!isCustomerDoc ? (
                            <div className="form-group">
                              <label htmlFor="inboxTradeDueDate">Due Date</label>
                              <input
                                id="inboxTradeDueDate"
                                type="date"
                                className={`form-input ${errors.dueDate ? "error" : ""}`}
                                value={dueDate}
                                min={docDate || undefined}
                                disabled={!canAdd}
                                onChange={(e) => {
                                  markDirty();
                                  setDueDate(e.target.value);
                                  setErrors((prev) => ({ ...prev, dueDate: "" }));
                                }}
                              />
                              {errors.dueDate && (
                                <span className="error-message">{errors.dueDate}</span>
                              )}
                            </div>
                          ) : docType === "customerQuotation" ? (
                            <div className="form-group">
                              <label htmlFor="inboxRefNo">Customer Ref #</label>
                              <input
                                id="inboxRefNo"
                                type="text"
                                className="form-input"
                                placeholder="Enter customer reference number"
                                value={refNumber}
                                disabled={!canAdd}
                                onChange={(e) => {
                                  markDirty();
                                  setRefNumber(e.target.value);
                                }}
                              />
                            </div>
                          ) : (
                            <div className="form-group">
                              <label htmlFor="inboxQuotationNo">Quotation #</label>
                              <input
                                id="inboxQuotationNo"
                                type="text"
                                className="form-input"
                                placeholder="Enter quotation number if converted from quotation"
                                value={quotationNo}
                                disabled={!canAdd || isCustomerInvoice}
                                onChange={(e) => {
                                  markDirty();
                                  setQuotationNo(e.target.value);
                                }}
                              />
                            </div>
                          )}
                        </div>

                        {!isCustomerDoc && (
                          <div className="form-row">
                            <div className="form-group">
                              <label htmlFor="inboxDocNo">Vendor PO Number</label>
                              <input
                                id="inboxDocNo"
                                type="text"
                                className="form-input"
                                placeholder="Vendor purchase order number"
                                value={docNumber}
                                disabled={!canAdd}
                                onChange={(e) => {
                                  markDirty();
                                  setDocNumber(e.target.value);
                                }}
                              />
                            </div>
                            <div className="form-group">
                              <label htmlFor="inboxShipping">Shipping Instructions</label>
                              <input
                                id="inboxShipping"
                                type="text"
                                className="form-input"
                                placeholder="Special shipping instructions"
                                value={shippingInstructions}
                                disabled={!canAdd}
                                onChange={(e) => {
                                  markDirty();
                                  setShippingInstructions(e.target.value);
                                }}
                              />
                            </div>
                          </div>
                        )}

                        {docType === "vendorOrder" && (
                          <div className="form-row">
                            <div className="form-group">
                              <label htmlFor="inboxVoQuotationNo">Quotation #</label>
                              <input
                                id="inboxVoQuotationNo"
                                type="text"
                                className="form-input"
                                placeholder="Enter quotation number if converted from quotation"
                                value={quotationNo}
                                disabled={!canAdd}
                                onChange={(e) => {
                                  markDirty();
                                  setQuotationNo(e.target.value);
                                }}
                              />
                            </div>
                          </div>
                        )}

                        <div className="direct-lines-header">
                          <h3>Line Items</h3>
                          <div className="inbox-lines-tools">
                            {canAdd && !isCustomerInvoice && (
                              <button type="button" className="btn-add-line" onClick={addTradeLine}>
                                + Add line
                              </button>
                            )}
                          </div>
                        </div>
                        {errors.lines && <span className="error-message">{errors.lines}</span>}

                        <div className="inbox-lines">
                          {tradeLines.map((line, index) => renderTradeLine(line, index))}
                        </div>

                        <div className="inbox-trade-summary">
                          <div className="direct-totals-summary">
                            <div className="direct-total-row" style={{ marginTop: 0, paddingTop: 0, borderTop: "none" }}>
                              <span>Total</span>
                              <strong>{formatCurrency(tradeSubtotal)}</strong>
                            </div>
                          </div>
                        </div>
                      </>
                    )}
                  </>
                )}
              </div>
            </div>

            <div className="form-actions inbox-review-actions">
              {!readOnly && canDelete && (
                <button
                  type="button"
                  className="btn-cancel inbox-review-discard"
                  onClick={handleDiscard}
                  disabled={saving || busyAction}
                >
                  Discard
                </button>
              )}
              <div className="inbox-review-actions-spacer" />
              <button
                type="button"
                className="btn-cancel"
                onClick={handleDismiss}
                disabled={saving || busyAction}
              >
                {readOnly ? "Close" : "Cancel"}
              </button>
              {!readOnly && canAdd && (
                <button
                  type="submit"
                  className="btn-submit"
                  disabled={saving || busyAction || !!extracting}
                >
                  {submitLabel}
                </button>
              )}
            </div>
          </form>
        )}

        {pendingMerge && (
          <div className="inbox-merge-overlay" role="dialog" aria-modal="true">
            <div className="inbox-merge-dialog">
              <h3>
                Add details from the {pendingMerge.source === "email" ? "email text" : "attachment"}
              </h3>
              <p>
                Empty fields will be filled from the new extraction; fields you already have stay as
                they are. What should happen to the line items?
              </p>
              <div className="inbox-merge-actions">
                <button type="button" className="btn-submit" onClick={() => handleResolveMerge("append")}>
                  Append new lines
                </button>
                <button type="button" className="btn-cancel" onClick={() => handleResolveMerge("replace")}>
                  Replace my lines
                </button>
                <button type="button" className="btn-cancel" onClick={() => handleResolveMerge("keep")}>
                  Keep my lines
                </button>
              </div>
            </div>
          </div>
        )}

        {showCreateVendor && (
          <Suspense fallback={null}>
            <VendorMasterSlideout
              vendorId={0}
              initialValues={unmatchedVendorDraft}
              onSaved={async (id) => {
                await loadVendors();
                await handlePartyChange(id);
                setUnmatchedVendorDraft(null);
                setUnmatchedPartyHint("");
                setShowCreateVendor(false);
              }}
              onClose={() => setShowCreateVendor(false)}
            />
          </Suspense>
        )}
      </div>
    </div>
  );
};

export default InvoiceInboxReviewSlideout;
