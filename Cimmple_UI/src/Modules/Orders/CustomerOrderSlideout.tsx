import React, { useState, useEffect, useRef, useCallback, Suspense, lazy } from "react";
import { createPortal } from "react-dom";
import { useHistory } from "react-router-dom";
import { toast } from "react-toastify";
import { duplicateResultNotes } from "../../Common/Utils/documentDuplication";
import { confirmDiscardChanges } from "../../Common/Utils/dismissGuard";
import {
  OrderService,
  OrderMasterReq,
  OrderDetailReq,
} from "../../Common/Services/OrderService";
import { PdfService } from "../../Common/Services/PdfService";
import { JobOrderService } from "../../Common/Services/JobOrderService";
import { CustomerRequestService } from "../../Common/Services/CustomerRequestService";
import { CustomerService } from "../../Common/Services/CustomerService";
import { CustomerPartOption } from "../../Common/Services/ProductMasterService";
import { ShippingService, ShippableItem, Shipment } from "../../Common/Services/ShippingService";
import { InvoiceService, InvoiceableItem, Invoice } from "../../Common/Services/InvoiceService";
import ShippingModal from "./ShippingModal";
import InvoiceModal from "./InvoiceModal";
import CustomerShipmentDetailModal from "./CustomerShipmentDetailModal";
import CustomerInvoiceDetailModal from "./CustomerInvoiceDetailModal";
import CopyFromPastOrderDialog, { CopyFromPastOrderResult } from "./CopyFromPastOrderDialog";
import { formatPrefixedDocNumber } from "../../Common/Utils/displayDocNumberSearch";
import DeletionImpactDialog, { DeletionImpactResult } from "../../Common/Components/DeletionImpactDialog";
import DeleteIconButton from "../../Common/Components/DeleteIconButton";
import SendDocumentEmailDialog from "../../Common/Components/SendDocumentEmailDialog";
import CustomerPartCombobox, { formatPartHistoryHint } from "../../Common/Components/CustomerPartCombobox";
import AttachmentUploadSection, { ModuleAttachment } from "../../Common/Components/AttachmentUploadSection";
import CommentsSection, { EntityComment } from "../../Common/Components/CommentsSection";
import DocumentViewerWorkspace, { DocumentViewerFile } from "../../Common/Components/DocumentViewerWorkspace";
import AttachmentDocumentCache from "../../Common/Services/AttachmentDocumentCache";
import {
  getPendingFiles,
  revokeLocalAttachmentUrls,
  getApiErrorMessage,
  isApiForbidden,
  clearOpenQueryFromUrl,
  createPendingAttachments,
} from "../../Common/Services/FileUploadHelper";
import { Icons } from "../../Common/Components/MasterSlideout/SharedFieldConfigs";
import { isBlankQuoteOrOrderLine } from "../../Common/Constants/vendorOrderLineTypes";
import {
  todayDateOnlyDisplay,
  toHtmlDateInputValue,
  fromHtmlDateInputValue,
  formatDateOnlyFromApi,
} from "../../Common/Utils/Formatting";
import { useFormatting } from "../../Common/Hooks/useFormatting";
import { usePagePermissions } from "../../Common/Hooks/usePagePermissions";
import SlideoutHydratingOverlay from "../../Common/Components/SlideoutHydratingOverlay";
import { getShipmentTrackingUrl } from "../../Common/Utils/shipmentTracking";
import {
  DocumentExtractionSlideout,
  createEmptyExtractionSession,
  clearExtractionSession,
  hasExtractionProgress,
  applyCustomerOrderImport,
  formHasMeaningfulLines,
  isCustomerExtractionReview,
  type DocumentExtractionSession,
  type DocumentExtractionImportPayload,
  type ExtractedCustomerDraft,
} from "../../Common/DocumentExtraction";
import "./CustomerOrderSlideout.scss";

const PAGE_PATH = "/orders/customer";

const JobOrderSlideout = lazy(() => import("../JobOrders/JobOrderSlideout"));
const CustomerMasterSlideout = lazy(() => import("../Masters/CustomerMasterSlideout"));

interface CustomerOrderSlideoutProps {
  orderId: number;
  onClose: (refreshList?: boolean) => void;
  onSaved?: (orderId: number) => void;
}

const CustomerOrderSlideout: React.FC<CustomerOrderSlideoutProps> = ({
  orderId,
  onClose,
  onSaved,
}) => {
  const history = useHistory();
  const { formatCurrency, currencySymbol, discountColumnLabel } = useFormatting();
  const {
    canEdit,
    canDelete,
    canPrint,
    canSend,
    canDuplicate,
    canAdd,
    can,
    ensure,
  } = usePagePermissions(PAGE_PATH);
  const isNew = orderId <= 0;
  const canSave = isNew ? canAdd : canEdit;
  const canShip = can("Ship");
  const { canDelete: canDeleteShipment } = usePagePermissions("/orders/customer-shipments");
  const { canDelete: canDeleteInvoice } = usePagePermissions("/orders/customer-invoices");
  const { canAdd: canAddCustomer } = usePagePermissions("/masters/customer");
  const canInvoice = can("Invoice");
  const canCreateJob = can("CreateJob");

  const [formData, setFormData] = useState<OrderMasterReq>({
    OrderID: 0,
    Tenantid: 0,
    CustomerID: 0,
    CustomerCode: "",
    PONumber: 0,
    CustomerName: "",
    Address: "",
    CustomerPoNumber: "",
    OrderDate: "",
    TotalAmount: 0,
    UserId: 0,
    UserToken: 0,
    Status: "Draft",
    ShippingInstructions: "",
    ExternalCustomerPO: "",
    ExternalOrderDate: undefined,
    BuyerName: "",
    QuotationId: undefined,
    QuotationNo: "",
    Details: [
      {
        ID: 0,
        ItemNo: 1,
        PartName: "",
        PartNo: "",
        DueDate: "",
        JobNumber: "",
        JobDesc: "",
        QtyOrdered: 1,
        Unit: "EA",
        UnitPrice: 0,
        JobPriority: 0,
        Discount: 0,
        DiscountType: "Percent",
        ProductId: undefined,
        LeadTime: "",
        Notes: "",
        ShippedQty: 0,
        ShippingStatus: "Not Started",
        InvoicedQty: 0,
        InvoiceStatus: "Not Invoiced",
      },
    ],
  });

  const [customers, setCustomers] = useState<Array<{ customer_id: number; company_name: string; customercode: string; status?: string }>>([]);
  const [loading, setLoading] = useState(false);
  const [isHydrating, setIsHydrating] = useState(orderId > 0);
  const [printing, setPrinting] = useState(false);
  const [showEmailDialog, setShowEmailDialog] = useState(false);
  const [isStateChanged, setIsStateChanged] = useState(false);
  const [errors, setErrors] = useState<{ [key: string]: string }>({});
  const [showDeletionDialog, setShowDeletionDialog] = useState(false);
  const [deletionImpact, setDeletionImpact] = useState<DeletionImpactResult | null>(null);
  // State for line item validation errors: Map of item index to field errors
  const [lineItemErrors, setLineItemErrors] = useState<Map<number, { [field: string]: string }>>(new Map());
  const [showTextEditorPopup, setShowTextEditorPopup] = useState(false);
  const [editingField, setEditingField] = useState<{ index: number; field: "PartName" | "Notes"; value: string } | null>(null);
  const [attachments, setAttachments] = useState<ModuleAttachment[]>([]);
  const [deletedAttachmentIds, setDeletedAttachmentIds] = useState<number[]>([]);
  const [documentViewerOpen, setDocumentViewerOpen] = useState(false);
  const [viewerDocuments, setViewerDocuments] = useState<DocumentViewerFile[]>([]);
  const [activeViewerIndex, setActiveViewerIndex] = useState(0);
  /** Session cache for lazily loaded attachment blobs; cleared when slideout closes. */
  const documentCacheRef = useRef(new AttachmentDocumentCache());
  const [comments, setComments] = useState<EntityComment[]>([]);
  // Store display values for numeric fields (as strings) to allow clearing
  const [numericDisplayValues, setNumericDisplayValues] = useState<Map<string, string>>(new Map());
  const [partHistoryByRow, setPartHistoryByRow] = useState<Map<number, CustomerPartOption | null>>(new Map());
  const [showCopyDialog, setShowCopyDialog] = useState(false);
  /** "Copied from" notes, written to the order's comments only when the order is saved. */
  const [pendingCopyNotes, setPendingCopyNotes] = useState<string[]>([]);
  const [showJobOrderSlideout, setShowJobOrderSlideout] = useState(false);
  const [showCreateCustomer, setShowCreateCustomer] = useState(false);
  const [customerCreateInitialValues, setCustomerCreateInitialValues] =
    useState<ExtractedCustomerDraft | null>(null);
  const [unmatchedCustomerDraft, setUnmatchedCustomerDraft] =
    useState<ExtractedCustomerDraft | null>(null);
  const [unmatchedCustomerHint, setUnmatchedCustomerHint] = useState("");
  const [showExtractionSlideout, setShowExtractionSlideout] = useState(false);
  const [extractionSession, setExtractionSession] = useState<DocumentExtractionSession>(
    () => createEmptyExtractionSession("customerOrder")
  );
  const [selectedJobOrderId, setSelectedJobOrderId] = useState<number>(0);
  const [jobOrderDetailIds, setJobOrderDetailIds] = useState<Map<number, number>>(new Map()); // Map of detail ID to job order ID
  const listNeedsRefreshRef = useRef(false);

  // Shipping related state
  const [showShippingModal, setShowShippingModal] = useState(false);
  const [shippableItems, setShippableItems] = useState<ShippableItem[]>([]);
  const [selectedShippingItems, setSelectedShippingItems] = useState<ShippableItem[]>([]);
  const [shippingLoading, setShippingLoading] = useState(false);
  const [shipments, setShipments] = useState<Shipment[]>([]);
  const [viewShipmentId, setViewShipmentId] = useState(0);

  // Invoice related state
  const [showInvoiceModal, setShowInvoiceModal] = useState(false);
  const [invoiceableItems, setInvoiceableItems] = useState<InvoiceableItem[]>([]);
  const [selectedInvoiceItems, setSelectedInvoiceItems] = useState<InvoiceableItem[]>([]);
  const [invoiceLoading, setInvoiceLoading] = useState(false);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [viewInvoiceId, setViewInvoiceId] = useState(0);
  
  // Default unit options for combobox
  const defaultUnitOptions = [
    "EA", "PC", "PCS", "SET", "PKG", "BOX", "PALLET",
    "LB", "KG", "OZ", "FT", "IN", "M", "YD", "CM",
    "GAL", "L", "QT", "HR", "DAY", "ROLL", "REEL", "BAG"
  ];
  
  // Function to get all available units (defaults + units from current order's line items)
  const getAllUnitOptions = (): string[] => {
    // Extract unique units from current order's line items
    const usedUnits = formData.Details
      .map(d => d.Unit)
      .filter(unit => unit && unit.trim() !== "")
      .map(unit => unit.trim().toUpperCase())
      .filter((unit, index, self) => self.indexOf(unit) === index); // Unique only
    
    // Combine with defaults and deduplicate using Array.from
    const allUnits = Array.from(new Set([...defaultUnitOptions, ...usedUnits]));
    return allUnits.sort();
  };
  
  // State for unit combobox dropdown visibility per row
  const [unitDropdownOpen, setUnitDropdownOpen] = useState<Map<number, boolean>>(new Map());
  // State for unit dropdown positions (for fixed positioning)
  const [unitDropdownPositions, setUnitDropdownPositions] = useState<Map<number, { top: number; left: number; width: number }>>(new Map());
  // Refs for unit input fields
  const unitInputRefs = useRef<Map<number, HTMLInputElement>>(new Map());

  // Function to update dropdown position based on input field
  const updateUnitDropdownPosition = (index: number) => {
    const input = unitInputRefs.current.get(index);
    if (input) {
      const rect = input.getBoundingClientRect();
      setUnitDropdownPositions(prev => {
        const newMap = new Map(prev);
        newMap.set(index, {
          top: rect.bottom + 4, // Use viewport coordinates (no scroll offset for fixed positioning)
          left: rect.left,
          width: rect.width
        });
        return newMap;
      });
    }
  };

  // Effect to handle scroll and resize events to update dropdown positions
  useEffect(() => {
    if (unitDropdownOpen.size === 0) return; // No dropdowns open, no need to listen

    const handleScrollOrResize = () => {
      // Update positions for all open dropdowns
      unitDropdownOpen.forEach((isOpen, index) => {
        if (isOpen) {
          const input = unitInputRefs.current.get(index);
          if (input) {
            const rect = input.getBoundingClientRect();
            setUnitDropdownPositions(prev => {
              const newMap = new Map(prev);
              newMap.set(index, {
                top: rect.bottom + 4,
                left: rect.left,
                width: rect.width
              });
              return newMap;
            });
          }
        }
      });
    };

    // Add event listeners to window and all scrollable containers
    window.addEventListener('scroll', handleScrollOrResize, true); // Use capture phase to catch all scroll events
    window.addEventListener('resize', handleScrollOrResize);
    
    // Also listen to scroll events on the slideout content area
    const slideoutContent = document.querySelector('.customer-order-slideout-content');
    if (slideoutContent) {
      slideoutContent.addEventListener('scroll', handleScrollOrResize, true);
    }

    return () => {
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
      if (slideoutContent) {
        slideoutContent.removeEventListener('scroll', handleScrollOrResize, true);
      }
    };
  }, [unitDropdownOpen]);

  useEffect(() => {
    const storage = JSON.parse(localStorage.getItem("storage") || "{}");
    const today = todayDateOnlyDisplay();
    
    setFormData((prev) => {
      // Always keep at least one blank line so the Line Items table is visible while loading.
      const defaultDetail: OrderDetailReq = {
        ID: 0,
        ItemNo: 1,
        PartName: "",
        PartNo: "",
        DueDate: today,
        JobNumber: "",
        JobDesc: "",
        QtyOrdered: 1,
        Unit: "EA",
        UnitPrice: 0,
        JobPriority: 0,
        Discount: 0,
        DiscountType: "Percent",
        ProductId: undefined,
        LeadTime: today,
        Notes: "",
        ShippedQty: 0,
        ShippingStatus: "Not Started",
        InvoicedQty: 0,
        InvoiceStatus: "Not Invoiced",
      };

      return {
        ...prev,
        Tenantid: storage?.tenantID || 0,
        UserId: storage?.userId || 0,
        UserToken: storage?.userToken || 0,
        ...(orderId === 0
          ? {
              OrderDate: prev.OrderDate || today,
              Details:
                prev.Details.length === 0 ||
                (prev.Details.length === 1 && isBlankQuoteOrOrderLine(prev.Details[0]))
                  ? [defaultDetail]
                  : prev.Details,
            }
          : {
              Details: [defaultDetail],
            }),
      };
    });

    loadCustomers();

    if (orderId > 0) {
      setIsHydrating(true);
      loadOrder(orderId);
    } else {
      setIsHydrating(false);
    }
  }, [orderId]);

  useEffect(() => {
    setPartHistoryByRow(new Map());
  }, [formData.CustomerID]);

  const loadCustomers = async () => {
    try {
      const storage = JSON.parse(localStorage.getItem("storage") || "{}");
      const tenantID = storage?.tenantID || 0;
      const result = await CustomerService.GetCustomerlist({ tenantid: tenantID });
      if (result) {
        setCustomers(result.map(c => ({
          customer_id: c.customer_id,
          company_name: c.company_name,
          customercode: c.customercode,
          status: c.status
        })));
      }
    } catch (error) {
      console.error("Error loading customers:", error);
    }
  };

  const loadOrder = async (targetOrderId?: number) => {
    const idToLoad = targetOrderId ?? orderId;
    if (!idToLoad || idToLoad <= 0) return;
    setLoading(true);
    setIsHydrating(true);
    try {
      const order = await OrderService.GetOrderById(idToLoad);
      if (!order) {
        setIsHydrating(false);
        setLoading(false);
        return;
      }

      setFormData({
        ...order,
        Details:
          order.Details && order.Details.length > 0
            ? order.Details
            : [
                {
                  ID: 0,
                  ItemNo: 1,
                  PartName: "",
                  PartNo: "",
                  DueDate: todayDateOnlyDisplay(),
                  JobNumber: "",
                  JobDesc: "",
                  QtyOrdered: 1,
                  Unit: "EA",
                  UnitPrice: 0,
                  JobPriority: 0,
                  Discount: 0,
                  DiscountType: "Percent" as const,
                  ProductId: undefined,
                  LeadTime: todayDateOnlyDisplay(),
                  Notes: "",
                  ShippedQty: 0,
                  ShippingStatus: "Not Started",
                  InvoicedQty: 0,
                  InvoiceStatus: "Not Invoiced",
                },
              ],
      });

      if (order.Attachments && Array.isArray(order.Attachments) && order.Attachments.length > 0) {
        const cleanedAttachments: ModuleAttachment[] = order.Attachments.map((a) => {
          let id = Math.floor(a.id || 0);
          const MAX_INT32 = 2147483647;
          if (id > MAX_INT32) {
            id = id % MAX_INT32;
          }
          return {
            id,
            name: a.name || "",
            size: a.size || 0,
            fileUrl: a.fileUrl || a.uploadFile || "",
            fileUniqueno: a.fileUniqueno || 0,
            uploadFile: a.uploadFile || a.fileUrl || "",
            pageNo: a.pageNo || "0",
            createdBy: a.createdBy || 0,
            isPending: false,
          };
        });
        setAttachments(cleanedAttachments);
      } else {
        setAttachments([]);
      }
      setDeletedAttachmentIds([]);

      if (order.Comments && Array.isArray(order.Comments) && order.Comments.length > 0) {
        const cleanedComments = order.Comments.map((c) => {
          let id = Math.floor(c.id || 0);
          const MAX_INT32 = 2147483647;
          if (id > MAX_INT32) {
            id = id % MAX_INT32;
          }
          return {
            id,
            text: c.text || "",
            createdAt: c.createdAt || new Date().toISOString(),
            createdBy: c.createdBy || "User",
          };
        });
        setComments(cleanedComments);
      } else {
        setComments([]);
      }

      setIsStateChanged(false);
      // Show header/lines immediately; related data loads in parallel below
      setLoading(false);
      setIsHydrating(false);

      if (order.Details && order.Details.length > 0) {
        const [jobOrders, shippable, shipmentsData, invoiceable, invoicesData] =
          await Promise.all([
            JobOrderService.GetJobOrdersByCustomerOrder(order.OrderID).catch((err) => {
              console.error("Error loading job orders:", err);
              return null;
            }),
            ShippingService.GetShippableItems(order.OrderID).catch((err) => {
              console.error("Error loading shippable items:", err);
              return null;
            }),
            ShippingService.GetShipments(order.OrderID).catch((err) => {
              console.error("Error loading shipments:", err);
              return null;
            }),
            InvoiceService.GetInvoiceableItems(order.OrderID).catch((err) => {
              console.error("Error loading invoiceable items:", err);
              return null;
            }),
            InvoiceService.GetInvoices(order.OrderID).catch((err) => {
              console.error("Error loading invoices:", err);
              return null;
            }),
          ]);

        if (jobOrders) {
          const detailIdMap = new Map<number, number>();
          jobOrders.forEach((jo) => {
            if (jo.customerOrderDetailID > 0 && jo.jobOrderID > 0) {
              detailIdMap.set(jo.customerOrderDetailID, jo.jobOrderID);
            }
          });
          setJobOrderDetailIds(detailIdMap);
        }

        if (shippable) {
          setShippableItems(shippable);
        }
        if (shipmentsData) {
          setShipments(shipmentsData);
        }
        if (invoiceable) {
          setInvoiceableItems(invoiceable);
        } else {
          setInvoiceableItems([]);
        }
        if (invoicesData) {
          setInvoices(invoicesData);
        } else {
          setInvoices([]);
        }
      }
    } catch (error: any) {
      console.error("Error loading order:", error);
      toast.error(getApiErrorMessage(error, "Error loading order"));
      setLoading(false);
      setIsHydrating(false);
      if (isApiForbidden(error)) {
        clearOpenQueryFromUrl();
        onClose();
        return;
      }
    }
  };

  const handleInputChange = (field: keyof OrderMasterReq, value: any) => {
    setFormData((prev) => {
      const newData = { ...prev, [field]: value };
      setIsStateChanged(true);
      return newData;
    });

    // Clear error for this field
    if (errors[field as string]) {
      setErrors((prev) => {
        const newErrors = { ...prev };
        delete newErrors[field as string];
        return newErrors;
      });
    }
  };

  const handleCustomerChange = async (customerId: number) => {
    if (!customerId || customerId <= 0) {
      setFormData((prev) => ({
        ...prev,
        CustomerID: 0,
        CustomerCode: "",
        CustomerName: "",
        BuyerName: "",
      }));
      setIsStateChanged(true);
      return;
    }

    const listed = customers.find((c) => c.customer_id === customerId);
    try {
      const customerDetails = await CustomerService.GetCustomerById(customerId);
      if (customerDetails) {
        const defaultContact =
          customerDetails.CustomerContact?.find((c) => c.isDefault) ||
          customerDetails.customerContact?.find((c) => c.isDefault);
        const buyerName = defaultContact
          ? `${defaultContact.firstname} ${defaultContact.lastname}`.trim()
          : "";

        setFormData((prev) => ({
          ...prev,
          CustomerID: customerId,
          CustomerCode: customerDetails.customercode || listed?.customercode || "",
          CustomerName: customerDetails.company_name || listed?.company_name || "",
          BuyerName: buyerName,
        }));
        setIsStateChanged(true);
        return;
      }
    } catch (error) {
      console.error("Error loading customer details:", error);
    }

    if (listed) {
      setFormData((prev) => ({
        ...prev,
        CustomerID: customerId,
        CustomerCode: listed.customercode,
        CustomerName: listed.company_name,
      }));
      setIsStateChanged(true);
    }
  };

  const isDetailInvoiced = (d?: OrderDetailReq | null): boolean => {
    if (!d) return false;
    const qty = Number(d.InvoicedQty ?? 0);
    if (qty > 0) return true;
    const status = String(d.InvoiceStatus ?? "").toLowerCase().trim();
    return (
      status === "fully invoiced" ||
      status === "partially invoiced" ||
      status === "invoiced"
    );
  };

  const isDetailShipped = (d?: OrderDetailReq | null): boolean => {
    if (!d) return false;
    return Number(d.ShippedQty ?? 0) > 0;
  };

  const getLineFloorQty = (d?: OrderDetailReq | null): number => {
    if (!d) return 0;
    return Math.max(Number(d.ShippedQty ?? 0), Number(d.InvoicedQty ?? 0));
  };

  const applyCustomerPart = (index: number, part: CustomerPartOption) => {
    const current = formData.Details[index];
    if (isDetailInvoiced(current)) {
      toast.error("Invoiced line items cannot be edited");
      return;
    }
    if (isDetailShipped(current)) {
      toast.error("Shipped line items cannot change part identity. Adjust shipments first.");
      return;
    }
    setFormData((prev) => {
      const newDetails = [...prev.Details];
      const row = newDetails[index];
      if (!row) return prev;
      newDetails[index] = {
        ...row,
        PartNo: part.partNo,
        PartName: part.partName || row.PartName,
        Unit: part.unit || row.Unit || "EA",
        UnitPrice: part.unitPrice > 0 ? part.unitPrice : row.UnitPrice,
        ProductId: part.productId ?? row.ProductId,
        QtyOrdered:
          part.suggestedQty && part.suggestedQty > 0
            ? part.suggestedQty
            : row.QtyOrdered || 1,
      };
      const total = newDetails.reduce((sum, d) => sum + calculateLineTotal(d), 0);
      return { ...prev, Details: newDetails, TotalAmount: total };
    });
    setLineItemErrors((prev) => {
      const newMap = new Map(prev);
      const itemErrors = newMap.get(index);
      if (itemErrors) {
        delete itemErrors.PartNo;
        delete itemErrors.PartName;
        if (Object.keys(itemErrors).length === 0) newMap.delete(index);
        else newMap.set(index, itemErrors);
      }
      return newMap;
    });
    setPartHistoryByRow((prev) => {
      const next = new Map(prev);
      const itemNo = formData.Details[index]?.ItemNo;
      if (itemNo != null) next.set(itemNo, part);
      return next;
    });
    setIsStateChanged(true);
  };

  const handleCopyFromPastOrder = (result: CopyFromPastOrderResult) => {
    const replace = result.mode === "replace";

    const newLines: OrderDetailReq[] = result.lines.map((l) => ({
      ID: 0,
      ItemNo: 0,
      PartName: l.partName,
      PartNo: l.partNo,
      DueDate: l.dueDate,
      JobNumber: "",
      JobDesc: "",
      QtyOrdered: l.qtyOrdered,
      Unit: l.unit || "EA",
      UnitPrice: l.unitPrice,
      JobPriority: 0,
      Discount: l.discount || 0,
      DiscountType: l.discountType,
      ProductId: l.productId,
      LeadTime: l.dueDate,
      Notes: l.notes || "",
      ShippedQty: 0,
      ShippingStatus: "Not Started",
      InvoicedQty: 0,
      InvoiceStatus: "Not Invoiced",
    }));

    setFormData((prev) => {
      const kept = replace
        ? []
        : prev.Details.filter((d) => d.ID > 0 || !isBlankQuoteOrOrderLine(d));
      const lastItemNo = kept.length > 0 ? Math.max(...kept.map((d) => d.ItemNo)) : 0;
      const Details = [
        ...kept,
        ...newLines.map((l, i) => ({ ...l, ItemNo: lastItemNo + i + 1 })),
      ];
      const TotalAmount = Details.reduce((sum, d) => sum + calculateLineTotal(d), 0);
      return { ...prev, Details, TotalAmount };
    });
    if (replace) setPartHistoryByRow(new Map());
    setLineItemErrors(new Map());
    setErrors((prev) => {
      const { Details: _details, ...rest } = prev;
      return rest;
    });
    setIsStateChanged(true);
    setShowCopyDialog(false);

    const sourceLabel = formatPrefixedDocNumber("CO", result.sourceOrder.orderNumber);
    const sourceDate = result.sourceOrder.orderDate
      ? ` (${formatDateOnlyFromApi(result.sourceOrder.orderDate, true)})`
      : "";
    setPendingCopyNotes((prev) => [
      ...prev,
      `${result.lines.length} line(s) copied from ${sourceLabel}${sourceDate}`,
    ]);
    toast.success(
      `${replace ? "Replaced lines with" : "Added"} ${result.lines.length} line(s) from ${sourceLabel}`
    );
  };

  const handleDetailChange = (index: number, field: keyof OrderDetailReq, value: any) => {
    const detailToEdit = formData.Details[index];
    const invoiced = isDetailInvoiced(detailToEdit);
    const shipped = isDetailShipped(detailToEdit);

    // Notes remain editable after ship/invoice (informational only).
    if (field !== "Notes") {
      if (invoiced) {
        toast.error("Invoiced line items cannot be edited. Void the invoice first.");
        return;
      }
      if (
        shipped &&
        (field === "PartNo" || field === "PartName" || field === "ProductId" || field === "Unit")
      ) {
        toast.error("Shipped line items cannot change part identity. Adjust shipments first.");
        return;
      }
      if (shipped && field === "QtyOrdered") {
        const floor = getLineFloorQty(detailToEdit);
        const nextQty = Number(value);
        if (nextQty < floor) {
          toast.error(`Quantity cannot be less than shipped quantity (${floor})`);
          return;
        }
      }
    }

    setFormData((prev) => {
      const newDetails = [...prev.Details];
      newDetails[index] = { ...newDetails[index], [field]: value };

      // Recalculate total using Percent/Amount-aware line totals
      const total = newDetails.reduce((sum, detail) => {
        return sum + calculateLineTotal(detail);
      }, 0);

      // Clear validation errors for this field when user makes changes
      setLineItemErrors((prevErrors) => {
        const newMap = new Map(prevErrors);
        const itemErrors = newMap.get(index);
        if (itemErrors) {
          // Clear errors for the changed field and related fields
          if (field === "PartNo" || field === "PartName") {
            delete itemErrors.PartNo;
            delete itemErrors.PartName;
          } else if (field === "LeadTime" || field === "DueDate") {
            // Clear DueDate error when either LeadTime or DueDate is changed
            delete itemErrors.DueDate;
          } else {
            delete itemErrors[field];
          }
          
          // If no errors left for this item, remove it from the map
          if (Object.keys(itemErrors).length === 0) {
            newMap.delete(index);
          } else {
            newMap.set(index, itemErrors);
          }
        }
        return newMap;
      });

      setIsStateChanged(true);
      return {
        ...prev,
        Details: newDetails,
        TotalAmount: total,
      };
    });
  };

  const handleAddDetail = () => {
    setFormData((prev) => {
      const newItemNo = prev.Details.length > 0 
        ? Math.max(...prev.Details.map(d => d.ItemNo)) + 1 
        : 1;
      
      const today = todayDateOnlyDisplay();
      const newDetail: OrderDetailReq = {
        ID: 0,
        ItemNo: newItemNo,
        PartName: "",
        PartNo: "",
        DueDate: today,
        JobNumber: "",
        JobDesc: "",
        QtyOrdered: 1,
        Unit: "EA",
        UnitPrice: 0,
        JobPriority: 0,
        Discount: 0,
        DiscountType: "Percent",
        ProductId: undefined,
        LeadTime: today,
        Notes: "",
        ShippedQty: 0,
        ShippingStatus: "Not Started",
        InvoicedQty: 0,
        InvoiceStatus: "Not Invoiced",
      };

      return {
        ...prev,
        Details: [...prev.Details, newDetail],
      };
    });
    setIsStateChanged(true);
  };

  const handleDeleteDetail = (index: number) => {
    const detail = formData.Details[index];

    if (isDetailInvoiced(detail)) {
      toast.error("Invoiced line items cannot be removed. Void the invoice first.");
      return;
    }
    if (isDetailShipped(detail)) {
      toast.error("Shipped line items cannot be removed. Adjust or delete shipments first.");
      return;
    }

    // Check if this line item has an associated Job Order
    const hasJobOrder = detail.ID > 0 && jobOrderDetailIds.has(detail.ID);

    let confirmed = false;

    if (hasJobOrder) {
      // Cascade delete warning for line items with associated Job Orders
      confirmed = window.confirm(
        `This line item has an associated Job Order. Deleting this line item will affect the related Job Order.\n\nAre you sure you want to delete this line item?`
      );
    } else {
      // Normal confirmation for line items without Job Orders
      confirmed = window.confirm("Are you sure you want to delete this line item?");
    }

    if (!confirmed) return;

    const removed = formData.Details[index];
    setFormData((prev) => {
      const newDetails = prev.Details.filter((_, i) => i !== index);

      // Recalculate total using effective prices from tiers
      const total = newDetails.reduce((sum, detail) => {
        return sum + calculateLineTotal(detail);
      }, 0);

      return {
        ...prev,
        Details: newDetails,
        TotalAmount: total,
      };
    });
    if (removed) {
      setPartHistoryByRow((prev) => {
        const next = new Map(prev);
        next.delete(removed.ItemNo);
        return next;
      });
      setLineItemErrors((prev) => {
        const next = new Map<number, { [field: string]: string }>();
        formData.Details.forEach((_, i) => {
          if (i === index) return;
          const errs = prev.get(i);
          if (!errs) return;
          const newIndex = i > index ? i - 1 : i;
          next.set(newIndex, errs);
        });
        return next;
      });
    }
    setIsStateChanged(true);
  };

  const handleCreateJobOrder = async (detail: OrderDetailReq, detailIndex: number) => {
    if (!ensure("CreateJob")) return;
    if (!detail.ID || detail.ID === 0) {
      toast.error("Please save the order first before creating a job order");
      return;
    }

    if (jobOrderDetailIds.has(detail.ID)) {
      // Job order already exists, open it
      const jobOrderId = jobOrderDetailIds.get(detail.ID);
      if (jobOrderId) {
        setSelectedJobOrderId(jobOrderId);
        setShowJobOrderSlideout(true);
      }
      return;
    }

    if (!window.confirm(`Create a job order for this line item (Item #${detail.ItemNo})?`)) {
      return;
    }

    setLoading(true);
    try {
      const result = await JobOrderService.CreateJobOrderFromOrderDetail(formData.OrderID, detail.ID);
      if (result && result.id > 0) {
        toast.success(`Job order created successfully! Job Order #: JO#${result.id < 1000 ? result.id + 999 : result.id}`);
        listNeedsRefreshRef.current = true;
        // Update the map to track this job order
        setJobOrderDetailIds(prev => {
          const newMap = new Map(prev);
          newMap.set(detail.ID, result.id);
          return newMap;
        });
        // Open the job order slideout
        setSelectedJobOrderId(result.id);
        setShowJobOrderSlideout(true);
      } else {
        toast.error("Failed to create job order");
      }
    } catch (error: any) {
      console.error("Error creating job order:", error);
      const apiMessage = error?.response?.data?.error;
      toast.error(apiMessage || "The job order could not be created.");
    } finally {
      setLoading(false);
    }
  };

  // Helper function to check if job order is completed (case-insensitive)
  const isJobOrderCompleted = (status: string | undefined | null): boolean => {
    if (!status) {
      return false;
    }
    return status.trim().toLowerCase() === "completed";
  };

  const isBuyLine = (detail: OrderDetailReq) =>
    (detail.FulfillmentMethod || "Make").trim().toLowerCase() === "buy";

  /** Make: JO completed (or no JO). Buy: VO received enough (buyReady). Invoice allows Buy if already shipped. */
  const isLineFulfillmentReady = (
    detail: OrderDetailReq | undefined,
    item: { hasJobOrder?: boolean; jobOrderStatus?: string; buyReady?: boolean; availableQty?: number } | undefined,
    forInvoice = false
  ) => {
    if (!item) return false;
    if (detail && isBuyLine(detail)) {
      if (forInvoice && (item.availableQty || 0) > 0) return true;
      return item.buyReady === true;
    }
    return !item.hasJobOrder || isJobOrderCompleted(item.jobOrderStatus);
  };

  const countReadyShippable = () =>
    shippableItems.filter((item) => {
      const d = formData.Details.find((x) => x.ID === item.id);
      return item.availableQty > 0 && isLineFulfillmentReady(d, item);
    }).length;

  const countReadyInvoiceable = () =>
    invoiceableItems.filter((item) => {
      const d = formData.Details.find((x) => x.ID === item.id);
      return item.availableQty > 0 && isLineFulfillmentReady(d, item, true);
    }).length;

  const handleCreateVendorRfqForLine = async (detail: OrderDetailReq) => {
    if (!detail.ID || detail.ID <= 0 || formData.OrderID <= 0) {
      toast.error("Please save the order first before creating a vendor RFQ");
      return;
    }
    if (detail.VendorQuotationId && detail.VendorQuotationId > 0) {
      history.push(`/quotations/vendor?open=${detail.VendorQuotationId}`);
      return;
    }
    if (!window.confirm(`Create a vendor RFQ for this Buy line (Item #${detail.ItemNo})?`)) {
      return;
    }
    setLoading(true);
    try {
      const res = await CustomerRequestService.createVendorRfqFromOrderLines(
        formData.OrderID,
        [detail.ID]
      );
      toast.success(res.message || `Vendor RFQ VQ#${res.poNumber} created`);
      listNeedsRefreshRef.current = true;
      await loadOrder(formData.OrderID);
      if (res.vendorQuotationId > 0) {
        history.push(`/quotations/vendor?open=${res.vendorQuotationId}`);
      }
    } catch (e: any) {
      toast.error(e?.response?.data?.error || e.message || "Failed to create vendor RFQ");
    } finally {
      setLoading(false);
    }
  };

  // Shipping functions
  const handleShipItem = (item: ShippableItem) => {
    if (!ensure("Ship")) return;
    if (item.availableQty <= 0) {
      toast.warning(`No available quantity to ship for ${item.partNo}`);
      return;
    }
    const detail = formData.Details.find((d) => d.ID === item.id);
    if (!isLineFulfillmentReady(detail, item)) {
      toast.warning(
        isBuyLine(detail || ({ FulfillmentMethod: "Make" } as OrderDetailReq))
          ? `Buy line ${item.partNo} is not ready — wait until the vendor PO is received`
          : `Job Order for ${item.partNo} is not completed yet`
      );
      return;
    }
    setSelectedShippingItems([item]);
    setShowShippingModal(true);
  };

  const handleBatchShip = () => {
    if (!ensure("Ship")) return;
    const readyItems = shippableItems.filter((item) => {
      const detail = formData.Details.find((d) => d.ID === item.id);
      return item.availableQty > 0 && isLineFulfillmentReady(detail, item);
    });
    if (readyItems.length === 0) {
      toast.warning("No items are ready to ship.");
      return;
    }
    setSelectedShippingItems(readyItems);
    setShowShippingModal(true);
  };

  const reloadOrderFromServer = async () => {
    const id = formData.OrderID > 0 ? formData.OrderID : orderId;
    if (id > 0) {
      listNeedsRefreshRef.current = true;
      await loadOrder(id);
    }
  };

  const handleShipmentCreated = async () => {
    try {
      const id = formData.OrderID > 0 ? formData.OrderID : orderId;
      listNeedsRefreshRef.current = true;
      await loadOrder(id);
      toast.success("Order updated with new shipping information");
    } catch (error) {
      console.error("Error refreshing data after shipment:", error);
      toast.error("Shipment created but failed to refresh data");
    }
  };

  const handleDeleteShipment = async (shipmentId: number) => {
    if (!window.confirm("Are you sure you want to delete this shipment? This will update the shipped quantities for the affected line items.")) {
      return;
    }

    try {
      await ShippingService.DeleteShipment(shipmentId);
      toast.success("Shipment deleted successfully");
      // Refresh data after deletion
      await handleShipmentCreated();
    } catch (error: any) {
      console.error("Error deleting shipment:", error);
      const errorMessage = error.response?.data?.error || error.message || "Unknown error occurred";
      toast.error(`Failed to delete shipment: ${errorMessage}`);
    }
  };

  // Invoice functions
  const handleInvoiceItem = (item: InvoiceableItem) => {
    if (!ensure("Invoice")) return;
    if (item.availableQty <= 0) {
      toast.warning(`No available quantity to invoice for ${item.partNo}`);
      return;
    }
    setSelectedInvoiceItems([item]);
    setShowInvoiceModal(true);
  };

  const handleBatchInvoice = () => {
    if (!ensure("Invoice")) return;
    const readyItems = invoiceableItems.filter((item) => {
      const detail = formData.Details.find((d) => d.ID === item.id);
      return item.availableQty > 0 && isLineFulfillmentReady(detail, item, true);
    });
    if (readyItems.length === 0) {
      const itemsWithQty = invoiceableItems.filter(item => item.availableQty > 0);
      if (itemsWithQty.length > 0) {
        toast.warning(
          `No items are ready to invoice. ${itemsWithQty.length} item(s) still waiting on JO completion or Buy PO receipt.`
        );
      } else {
        toast.warning("No items are ready to invoice. No items have available quantity to invoice.");
      }
      return;
    }
    setSelectedInvoiceItems(readyItems);
    setShowInvoiceModal(true);
  };

  const handleInvoiceCreated = async () => {
    try {
      const id = formData.OrderID > 0 ? formData.OrderID : orderId;
      listNeedsRefreshRef.current = true;
      await loadOrder(id);
      toast.success("Order updated with new invoice information");
    } catch (error) {
      console.error("Error refreshing data after invoice:", error);
      toast.error("Invoice created but failed to refresh data");
    }
  };

  const handleDeleteInvoice = async (invoiceId: number) => {
    if (!window.confirm("Are you sure you want to delete this invoice? This will update the invoiced quantities for the affected line items.")) {
      return;
    }

    try {
      await InvoiceService.DeleteInvoice(invoiceId);
      toast.success("Invoice deleted successfully");
      // Refresh data after deletion
      await handleInvoiceCreated();
    } catch (error: any) {
      console.error("Error deleting invoice:", error);
      const errorMessage = error.response?.data?.error || error.message || "Unknown error occurred";
      toast.error(`Failed to delete invoice: ${errorMessage}`);
    }
  };

  const validateForm = (): boolean => {
    const newErrors: { [key: string]: string } = {};
    const newLineItemErrors = new Map<number, { [field: string]: string }>();

    // Validate header fields
    if (!formData.CustomerID || formData.CustomerID <= 0) {
      newErrors.CustomerID = "Customer is required";
    }

    if (!formData.OrderDate) {
      newErrors.OrderDate = "Order date is required";
    }

    const orderDateIso = toHtmlDateInputValue(formData.OrderDate);

    // Validate line items (ignore the empty starter row)
    const filledDetails = formData.Details.filter((d) => !isBlankQuoteOrOrderLine(d));
    if (filledDetails.length === 0) {
      newErrors.Details = "At least one line item is required";
    } else {
      formData.Details.forEach((detail, index) => {
        if (isBlankQuoteOrOrderLine(detail)) return;
        const itemErrors: { [field: string]: string } = {};

        // PartNo OR PartName must be filled (at least one)
        if (!detail.PartNo?.trim() && !detail.PartName?.trim()) {
          itemErrors.PartNo = "Part Number or Part Description is required";
          itemErrors.PartName = "Part Number or Part Description is required";
        }

        // QtyOrdered must be > 0
        if (!detail.QtyOrdered || detail.QtyOrdered <= 0) {
          itemErrors.QtyOrdered = "Quantity must be greater than 0";
        }

        // Unit must be filled
        if (!detail.Unit?.trim()) {
          itemErrors.Unit = "Unit is required";
        }

        // UnitPrice must be >= 0
        if (detail.UnitPrice === undefined || detail.UnitPrice === null || detail.UnitPrice < 0) {
          itemErrors.UnitPrice = "Unit price must be 0 or greater";
        }

        const dueDateIso = toHtmlDateInputValue(detail.LeadTime || detail.DueDate);
        if (dueDateIso && orderDateIso && dueDateIso < orderDateIso) {
          itemErrors.DueDate = "Due Date cannot be earlier than the Order Date";
        }

        if (Object.keys(itemErrors).length > 0) {
          newLineItemErrors.set(index, itemErrors);
        }
      });
    }

    setErrors(newErrors);
    setLineItemErrors(newLineItemErrors);
    return Object.keys(newErrors).length === 0 && newLineItemErrors.size === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ensure(isNew ? "Add" : "Edit")) return;

    if (!validateForm()) {
      // Count line item errors
      const lineItemErrorCount = lineItemErrors.size;
      if (lineItemErrorCount > 0) {
        toast.error(`Please fix validation errors in ${lineItemErrorCount} line item(s)`);
      } else {
        toast.error("Please fix the errors in the form");
      }
      // Scroll to first error if possible
      const firstErrorIndex = Array.from(lineItemErrors.keys())[0];
      if (firstErrorIndex !== undefined) {
        const errorRow = document.querySelector(`tr:nth-child(${firstErrorIndex + 2})`); // +2 for header row
        if (errorRow) {
          errorRow.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
      }
      return;
    }

    setLoading(true);
    try {
      const pendingFiles = getPendingFiles(attachments);
      const hadDeletes = deletedAttachmentIds.length > 0;

      const persistedAttachments = (attachments || [])
        .filter((a) => !a.isPending)
        .map((a) => ({
          id: a.id,
          name: a.name,
          size: a.size,
          fileUrl: a.fileUrl || a.uploadFile || "",
          fileUniqueno: a.fileUniqueno || 0,
          uploadFile: a.uploadFile || a.fileUrl || "",
          pageNo: a.pageNo || "0",
          createdBy: a.createdBy || 0,
        }));

      const storage = JSON.parse(localStorage.getItem("storage") || "{}");
      let nextCommentId = (comments || []).reduce((m, c) => Math.max(m, c.id || 0), 0) + 1;
      const copyNoteComments: EntityComment[] = pendingCopyNotes.map((text) => ({
        id: nextCommentId++,
        text,
        createdAt: new Date().toISOString(),
        createdBy: storage?.userName || "User",
      }));

      const formDataToSave: OrderMasterReq = {
        ...formData,
        Details: formData.Details.filter((d) => !isBlankQuoteOrOrderLine(d)),
        Attachments: persistedAttachments,
        DeletedAttachmentIds: deletedAttachmentIds,
        Comments: [...(comments || []), ...copyNoteComments],
      };
      
      // Validate that we have the minimum required data
      if (!formDataToSave.CustomerID || formDataToSave.CustomerID <= 0) {
        toast.error("Customer is required");
        setLoading(false);
        return;
      }
      
      if (!formDataToSave.OrderDate) {
        toast.error("Order date is required");
        setLoading(false);
        return;
      }
      
      const result = await OrderService.SaveOrder(formDataToSave, pendingFiles);

      const savedId = result.id > 0 ? result.id : formDataToSave.OrderID;

      revokeLocalAttachmentUrls(attachments.filter((a) => a.isPending && a.localUrl));
      setDeletedAttachmentIds([]);
      if (copyNoteComments.length > 0) {
        setComments(formDataToSave.Comments || []);
        setPendingCopyNotes([]);
      }

      toast.success("Order saved successfully");

      if (savedId > 0) {
        const wasNew = orderId === 0;
        listNeedsRefreshRef.current = true;
        setFormData((prev) => ({
          ...prev,
          OrderID: savedId,
          ...(result.poNumber ? { PONumber: result.poNumber } : {}),
        }));
        if (wasNew) {
          // Parent updates orderId → useEffect loads once (avoid double full reload)
          onSaved?.(savedId);
        }
        if (!wasNew || pendingFiles.length > 0 || hadDeletes) {
          await loadOrder(savedId);
        }
      }

      setIsStateChanged(false);
      // Don't close the slideout - keep it open for further editing
    } catch (error: any) {
      console.error("Error saving order:", error);
      toast.error(`Error saving order: ${getApiErrorMessage(error, "Unknown error")}`);
    } finally {
      setLoading(false);
    }
  };

  const closeDocumentViewer = () => {
    setDocumentViewerOpen(false);
    setViewerDocuments([]);
    setActiveViewerIndex(0);
  };

  const handleOpenDocumentViewer = (
    _attachment: ModuleAttachment,
    index: number,
    documents: DocumentViewerFile[]
  ) => {
    const hydrated = documents.map((doc) => {
      if (doc.localUrl) return doc;
      const cached = documentCacheRef.current.get({
        id: doc.id,
        fileUniqueno: doc.fileUniqueno,
        isPending: doc.isPending,
        localUrl: doc.localUrl,
      });
      if (!cached) return doc;
      return {
        ...doc,
        localUrl: cached.blobUrl,
        contentType: cached.contentType || doc.contentType,
        size: cached.size || doc.size,
      };
    });
    setViewerDocuments(hydrated);
    setActiveViewerIndex(index);
    setDocumentViewerOpen(true);
  };

  const loadAttachmentIntoCache = useCallback(
    async (
      file: DocumentViewerFile,
      signal?: AbortSignal
    ): Promise<{ url: string; contentType?: string } | null> => {
      if (file.localUrl) {
        return { url: file.localUrl, contentType: file.contentType };
      }
      if (file.isPending) {
        return file.localUrl
          ? { url: file.localUrl, contentType: file.contentType }
          : null;
      }
      if (!file.fileUniqueno || formData.OrderID <= 0) {
        throw new Error("Attachment is not available for viewing yet");
      }

      const entry = await documentCacheRef.current.getOrLoad(
        { id: file.id, fileUniqueno: file.fileUniqueno },
        async () => {
          const { blob, contentType } = await OrderService.OrderGetFile({
            orderId: formData.OrderID,
            fileUniqueno: file.fileUniqueno!,
            signal,
          });
          const blobUrl = URL.createObjectURL(blob);
          return {
            attachmentId: file.id,
            fileUniqueno: file.fileUniqueno,
            name: file.name,
            size: file.size || blob.size,
            contentType,
            blobUrl,
            ownsUrl: true,
          };
        }
      );

      setViewerDocuments((prev) =>
        prev.map((d) =>
          String(d.id) === String(file.id) ||
          (file.fileUniqueno && d.fileUniqueno === file.fileUniqueno)
            ? {
                ...d,
                localUrl: entry.blobUrl,
                contentType: entry.contentType || d.contentType,
                size: entry.size || d.size,
              }
            : d
        )
      );

      return { url: entry.blobUrl, contentType: entry.contentType };
    },
    [formData.OrderID]
  );

  const handleNeedDocument = useCallback(
    (file: DocumentViewerFile, _index: number, signal: AbortSignal) =>
      loadAttachmentIntoCache(file, signal),
    [loadAttachmentIntoCache]
  );

  const handlePrefetchDocument = useCallback(
    (file: DocumentViewerFile) => {
      if (file.localUrl || file.isPending || !file.fileUniqueno || formData.OrderID <= 0) {
        return;
      }
      if (
        documentCacheRef.current.has({
          id: file.id,
          fileUniqueno: file.fileUniqueno,
        })
      ) {
        return;
      }
      loadAttachmentIntoCache(file).catch(() => {});
    },
    [formData.OrderID, loadAttachmentIntoCache]
  );

  const handleViewerDownload = async (file: DocumentViewerFile) => {
    const match = attachments.find(
      (a) => String(a.id) === String(file.id) || a.name === file.name
    );
    if (!match) return;

    if (match.isPending && match.localUrl) {
      const link = document.createElement("a");
      link.href = match.localUrl;
      link.download = match.name;
      link.click();
      return;
    }

    if (!match.fileUniqueno || formData.OrderID <= 0) {
      toast.error("Attachment is not available for download yet");
      return;
    }

    const cached = documentCacheRef.current.get({
      id: match.id,
      fileUniqueno: match.fileUniqueno,
    });

    await OrderService.DownloadOrderAttachment({
      orderId: formData.OrderID,
      fileUniqueno: match.fileUniqueno,
      name: match.name,
      uploadFile: match.uploadFile,
      cachedBlobUrl: cached?.blobUrl,
    });
  };

  useEffect(() => {
    return () => {
      documentCacheRef.current.clear();
      setExtractionSession((prev) => clearExtractionSession(prev));
    };
  }, []);

  const handleExtractionImport = async (payload: DocumentExtractionImportPayload) => {
    if (!isCustomerExtractionReview(payload.review)) return;

    let buyerName = "";
    if (payload.review.matchedCustomerId > 0) {
      try {
        const customerDetails = await CustomerService.GetCustomerById(
          payload.review.matchedCustomerId
        );
        if (customerDetails) {
          const defaultContact =
            customerDetails.CustomerContact?.find((c) => c.isDefault) ||
            customerDetails.customerContact?.find((c) => c.isDefault) ||
            customerDetails.CustomerContact?.[0] ||
            customerDetails.customerContact?.[0];
          if (defaultContact) {
            buyerName = `${defaultContact.firstname} ${defaultContact.lastname || ""}`.trim();
          }
        }
      } catch {
        // Non-fatal — import still proceeds with extracted fields.
      }
    }

    const { formPatch, details, warnings } = applyCustomerOrderImport({
      currentForm: formData,
      review: payload.review,
      mode: payload.mode,
    });

    setFormData((prev) => ({
      ...prev,
      ...formPatch,
      BuyerName: buyerName || prev.BuyerName,
      Details: details,
    }));
    setIsStateChanged(true);
    setErrors((prev) => {
      const next = { ...prev };
      if (formPatch.CustomerID) delete next.CustomerID;
      if (formPatch.OrderDate) delete next.OrderDate;
      return next;
    });

    if (
      payload.review.matchedCustomerId <= 0 &&
      (payload.review.extractedCustomerDraft || payload.review.customerNameHint)
    ) {
      setUnmatchedCustomerDraft(
        payload.review.extractedCustomerDraft || {
          company_name: payload.review.customerNameHint.split(",")[0]?.trim() || "",
          email: "",
          phone_number: "",
          address: "",
          apartment: "",
          City: "",
          states: "",
          zip: "",
          country: "US",
          shippingAddress: "",
          shippingApartment: "",
          shippingCity: "",
          shippingStates: "",
          shippingZipCode: "",
          shippingCountry: "US",
          contactFirstName: "",
          contactLastName: "",
          contactEmail: "",
          contactPhone: "",
        }
      );
      setUnmatchedCustomerHint(payload.review.customerNameHint || "");
    } else {
      setUnmatchedCustomerDraft(null);
      setUnmatchedCustomerHint("");
    }

    if (payload.attachSourceFile && payload.sourceFile) {
      const pending = createPendingAttachments([payload.sourceFile]);
      setAttachments((prev) => {
        const already = prev.some(
          (a) =>
            a.isPending &&
            a.name === payload.sourceFile!.name &&
            a.size === payload.sourceFile!.size
        );
        if (already) return prev;
        return [...prev, ...(pending as ModuleAttachment[])];
      });
    }

    warnings.forEach((w) => toast.warning(w));
    toast.success(
      "Extracted details added to the order. Review and save when ready."
    );
  };

  const openCreateCustomerFromExtraction = () => {
    if (!canAddCustomer) {
      toast.error("You do not have permission to create customers.");
      return;
    }
    setCustomerCreateInitialValues(unmatchedCustomerDraft);
    setShowCreateCustomer(true);
  };

  const handleCancel = () => {
    if (isStateChanged) {
      if (window.confirm("You have unsaved changes. Are you sure you want to cancel?")) {
        closeDocumentViewer();
        documentCacheRef.current.clear();
        setShowExtractionSlideout(false);
        setExtractionSession((prev) => clearExtractionSession(prev));
        onClose(listNeedsRefreshRef.current);
      }
    } else {
      closeDocumentViewer();
      documentCacheRef.current.clear();
      setShowExtractionSlideout(false);
      setExtractionSession((prev) => clearExtractionSession(prev));
      onClose(listNeedsRefreshRef.current);
    }
  };

  const handlePrint = async () => {
    if (!ensure("Print")) return;
    if (!formData.CustomerID || formData.Details.length === 0) {
      toast.error("Please ensure the order has a customer and at least one line item before printing");
      return;
    }
    if (printing) return;

    setPrinting(true);
    const toastId = toast.info("Generating Order PDF…", { autoClose: false });
    try {
      const orderNumber = formData.PONumber < 1000 
        ? `CO#${formData.PONumber + 999}` 
        : `CO#${formData.PONumber}`;

      // Generate PDF using API
      const blob = await PdfService.GenerateOrder(formData.OrderID > 0 ? formData.OrderID : orderId);
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `Order_${orderNumber}_${new Date().toISOString().split('T')[0]}.pdf`;
      link.click();
      window.URL.revokeObjectURL(url);
      
      toast.update(toastId, {
        render: "Order PDF ready",
        type: "success",
        autoClose: 3000,
      });
    } catch (error: any) {
      console.error("Error generating PDF:", error);
      toast.update(toastId, {
        render: `Error generating PDF: ${error.message || "Unknown error"}`,
        type: "error",
        autoClose: 5000,
      });
    } finally {
      setPrinting(false);
    }
  };

  const refreshDeletionImpact = async () => {
    try {
      const response = await OrderService.CheckOrderDeletionImpact(orderId);
      const impact = response.result as DeletionImpactResult;
      setDeletionImpact(impact);
    } catch (error: any) {
      console.error("Error refreshing deletion impact:", error);
      toast.error(`Error refreshing deletion impact: ${error.message || "Unknown error"}`);
    }
  };

  const handleDelete = async () => {
    if (!ensure("Delete")) return;
    setLoading(true);
    try {
      const response = await OrderService.CheckOrderDeletionImpact(orderId);
      const impact = response.result as DeletionImpactResult;
      setDeletionImpact(impact);
      setShowDeletionDialog(true);
    } catch (error: any) {
      console.error("Error checking deletion impact:", error);
      toast.error(`Error checking deletion impact: ${error.message || "Unknown error"}`);
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteDependency = async (dependencyType: string, itemId: number, deleteEndpoint: string) => {
    try {
      // Extract the service and method from the endpoint
      if (deleteEndpoint.includes('/Invoice/DeleteInvoice')) {
        await InvoiceService.DeleteInvoice(itemId);
        toast.success(`${dependencyType} deleted successfully`);
      } else if (deleteEndpoint.includes('/Shipping/DeleteShipment')) {
        await ShippingService.DeleteShipment(itemId);
        toast.success(`${dependencyType} deleted successfully`);
      } else if (deleteEndpoint.includes('/JobOrder/DeleteJobOrder')) {
        await JobOrderService.DeleteJobOrder(itemId);
        toast.success(`${dependencyType} deleted successfully`);
      } else {
        // Fallback: use fetch for unknown endpoints
        const storage = JSON.parse(localStorage.getItem("storage") || "{}");
        const tenantID = storage?.tenantID || 0;
        const url = `/api${deleteEndpoint}`;
        await fetch(url, { method: 'DELETE' });
        toast.success(`${dependencyType} deleted successfully`);
      }
    } catch (error: any) {
      console.error(`Error deleting ${dependencyType}:`, error);
      toast.error(`Error deleting ${dependencyType}: ${error.message || "Unknown error"}`);
      throw error;
    }
  };

  const handleDeleteAll = async () => {
    if (!deletionImpact || !deletionImpact.blockingDependencies) {
      return;
    }

    setLoading(true);
    try {
      // Collect all dependencies to delete
      const allDependencies: Array<{ type: string; id: number; name: string; endpoint: string }> = [];
      
      deletionImpact.blockingDependencies.forEach(dependency => {
        dependency.items.forEach(item => {
          allDependencies.push({
            type: dependency.entityType,
            id: item.id,
            name: item.name,
            endpoint: item.deleteEndpoint
          });
        });
      });

      // Delete all dependencies sequentially
      for (const dep of allDependencies) {
        try {
          await handleDeleteDependency(dep.type, dep.id, dep.endpoint);
        } catch (error: any) {
          console.error(`Error deleting ${dep.name}:`, error);
          toast.error(`Failed to delete ${dep.name}. Stopping deletion process.`);
          setLoading(false);
          // Refresh impact to show current state
          await refreshDeletionImpact();
          return;
        }
      }

      // Wait a moment for backend to process
      await new Promise(resolve => setTimeout(resolve, 500));

      // Refresh impact check to verify all dependencies are gone
      await refreshDeletionImpact();

      // Check if we can now delete the order
      const updatedResponse = await OrderService.CheckOrderDeletionImpact(orderId);
      const updatedImpact = updatedResponse.result as DeletionImpactResult;

      if (updatedImpact.canDelete) {
        // All dependencies deleted, now delete the order
        await OrderService.DeleteOrder(orderId);
        toast.success("All dependencies and order deleted successfully");
        setShowDeletionDialog(false);
        onClose(true);
      } else {
        // Still have blocking dependencies (shouldn't happen, but handle it)
        setDeletionImpact(updatedImpact);
        toast.warning("Some dependencies could not be deleted. Please try again.");
      }
    } catch (error: any) {
      console.error("Error in delete all process:", error);
      toast.error(`Error during deletion: ${error.message || "Unknown error"}`);
    } finally {
      setLoading(false);
    }
  };

  const confirmDeletion = async () => {
    setLoading(true);
    try {
      await OrderService.DeleteOrder(orderId);
      toast.success("Order deleted successfully");
      setShowDeletionDialog(false);
      onClose(true);
    } catch (error: any) {
      console.error("Error deleting order:", error);
      toast.error(`Error deleting order: ${error.message || "Unknown error"}`);
    } finally {
      setLoading(false);
    }
  };

  const handleDuplicate = async () => {
    if (!ensure("Duplicate")) return;
    const id = formData.OrderID > 0 ? formData.OrderID : orderId;
    if (id <= 0) return;
    const confirmText =
      "Create a Draft copy of this order dated today?\n\n" +
      "Line due dates move forward by the same lead time. Customer PO, job links and comments are not copied." +
      (isStateChanged ? "\n\nUnsaved changes on this order are not included." : "");
    if (!window.confirm(confirmText)) return;

    setLoading(true);
    try {
      const result = await OrderService.DuplicateOrder(id);
      listNeedsRefreshRef.current = true;
      const notes = duplicateResultNotes(result);
      if (notes.length > 0) {
        toast.warning(`Order duplicated. ${notes.join(" ")}`, { autoClose: 8000 });
      } else {
        toast.success("Order duplicated. You are now viewing the copy.");
      }
      if (result.id > 0 && onSaved) {
        setIsStateChanged(false);
        setPendingCopyNotes([]);
        onSaved(result.id);
      } else {
        onClose(true);
      }
    } catch (error: any) {
      console.error("Error duplicating order:", error);
      toast.error(`Error duplicating order: ${error.message || "Unknown error"}`);
    } finally {
      setLoading(false);
    }
  };

  const convertToDateInputFormat = (dateStr: string): string =>
    toHtmlDateInputValue(dateStr);

  const convertFromDateInputFormat = (dateStr: string): string =>
    fromHtmlDateInputValue(dateStr);

  const getFirstLine = (text: string): string => {
    if (!text) return "";
    // Get the first line (split by newline and take first part)
    const firstLine = text.split(/\r?\n/)[0];
    return firstLine;
  };

  // Calculate line total (supports Percent or Amount discount)
  const calculateLineTotal = (detail: OrderDetailReq): number => {
    const qty = Number(detail.QtyOrdered) || 0;
    const unitPrice = Number(detail.UnitPrice) || 0;
    const discount = Number(detail.Discount) || 0;
    const subtotal = qty * unitPrice;
    if (subtotal <= 0) {
      return 0;
    }
    const discountAmount =
      detail.DiscountType === "Amount"
        ? Math.min(Math.max(discount, 0), subtotal)
        : subtotal * (Math.min(Math.max(discount, 0), 100) / 100);
    return Math.max(0, subtotal - discountAmount);
  };

  const effectiveOrderId = formData.OrderID > 0 ? formData.OrderID : orderId;

  const canCopyFromPastOrder = ![
    "Partially Shipped",
    "Shipped",
    "Partially Invoiced",
    "Fully Invoiced",
    "Completed",
    "Cancelled",
  ].includes(formData.Status);
  const existingLines = formData.Details.filter((d) => d.ID > 0 || !isBlankQuoteOrOrderLine(d));

  return (
    <div
      className="customer-order-slideout-overlay"
      onClick={() => {
        if (
          !showShippingModal &&
          !showInvoiceModal &&
          !showTextEditorPopup &&
          !showCopyDialog &&
          !showCreateCustomer &&
          !showExtractionSlideout &&
          !showJobOrderSlideout &&
          viewShipmentId <= 0 &&
          viewInvoiceId <= 0
        ) {
          handleCancel();
        }
      }}
    >
      {documentViewerOpen &&
        createPortal(
          <div
            style={{
              position: "fixed",
              inset: 0,
              zIndex: 10050,
              background: "rgba(15, 23, 42, 0.55)",
              display: "flex",
              alignItems: "stretch",
              justifyContent: "center",
              padding: "1.5rem",
            }}
            onClick={(e) => {
              e.stopPropagation();
              closeDocumentViewer();
            }}
          >
            <div
              style={{
                flex: 1,
                maxWidth: "1100px",
                background: "#fff",
                borderRadius: "0.5rem",
                overflow: "hidden",
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <DocumentViewerWorkspace
                documents={viewerDocuments}
                activeIndex={activeViewerIndex}
                onActiveIndexChange={setActiveViewerIndex}
                onClose={closeDocumentViewer}
                onNeedDocument={handleNeedDocument}
                onPrefetchDocument={handlePrefetchDocument}
                onDownload={(file) => {
                  handleViewerDownload(file).catch((error: any) => {
                    toast.error(error?.message || "Failed to download attachment");
                  });
                }}
                mode="view"
              />
            </div>
          </div>,
          document.body
        )}
      <div className="customer-order-slideout-card" onClick={(e) => e.stopPropagation()}>
        <SlideoutHydratingOverlay show={isHydrating} label="Loading order…" />
        <div className="customer-order-slideout-header">
          <div>
            <h2>{effectiveOrderId > 0 ? "Edit Order" : "New Order"}</h2>
            {effectiveOrderId > 0 && formData.PONumber > 0 && (
              <div style={{ fontSize: "0.875rem", color: "#6b7280", marginTop: "0.25rem" }}>
                Order Number: {formData.PONumber < 1000 ? `CO#${formData.PONumber + 999}` : `CO#${formData.PONumber}`}
              </div>
            )}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "1rem" }}>
            {effectiveOrderId > 0 && canSave && (
              <button
                type="button"
                className="btn-secondary"
                disabled={loading}
                onClick={async () => {
                  const buyIds = formData.Details
                    .filter((d) => d.ID > 0 && d.FulfillmentMethod === "Buy" && !d.VendorQuotationId)
                    .map((d) => d.ID);
                  if (buyIds.length === 0) {
                    toast.warning("Select Buy on saved lines that are not already on a vendor RFQ");
                    return;
                  }
                  try {
                    setLoading(true);
                    const res = await CustomerRequestService.createVendorRfqFromOrderLines(
                      effectiveOrderId,
                      buyIds
                    );
                    toast.success(res.message || `Vendor RFQ VQ#${res.poNumber} created`);
                    await loadOrder(effectiveOrderId);
                  } catch (e: any) {
                    toast.error(e?.response?.data?.error || e.message || "Failed to create vendor RFQ");
                  } finally {
                    setLoading(false);
                  }
                }}
                title="Create a vendor RFQ from Buy lines (then multi-send from Vendor Quotations)"
              >
                Create vendor RFQ
              </button>
            )}
            {isNew && canSave && (
              <button
                type="button"
                className="btn-secondary customer-order-import-pdf-btn"
                onClick={() => setShowExtractionSlideout(true)}
                title={
                  hasExtractionProgress(extractionSession)
                    ? `Resume PDF import${extractionSession.fileName ? `: ${extractionSession.fileName}` : ""}`
                    : "Upload a customer order PDF and extract details with AI"
                }
              >
                <svg
                  className="customer-order-import-pdf-icon"
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path
                    fill="#DC2626"
                    d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6z"
                  />
                  <path fill="#FECACA" d="M14 2v6h6l-6-6z" />
                  <rect x="4.5" y="12.5" width="15" height="6.5" rx="1.2" fill="#B91C1C" />
                  <text
                    x="12"
                    y="17.6"
                    textAnchor="middle"
                    fill="#fff"
                    fontSize="6"
                    fontWeight="700"
                    fontFamily="Arial, Helvetica, sans-serif"
                  >
                    PDF
                  </text>
                </svg>
                {hasExtractionProgress(extractionSession)
                  ? "Resume PDF import"
                  : "Import from PDF"}
              </button>
            )}
            {effectiveOrderId > 0 && (
              <>
                {canPrint && (
                <button
                  type="button"
                  className="btn-icon"
                  onClick={handlePrint}
                  disabled={printing}
                  title={printing ? "Generating PDF…" : "Print"}
                  style={{ color: "#6366f1", opacity: printing ? 0.6 : 1 }}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <polyline points="6 9 6 2 18 2 18 9"></polyline>
                    <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"></path>
                    <rect x="6" y="14" width="12" height="8"></rect>
                  </svg>
                </button>
                )}
                {canSend && (
                <button
                  type="button"
                  className="btn-icon"
                  onClick={() => setShowEmailDialog(true)}
                  title="Email"
                  style={{ color: "#6366f1" }}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"></path>
                    <polyline points="22,6 12,13 2,6"></polyline>
                  </svg>
                </button>
                )}
                {canDuplicate && (
                <button
                  type="button"
                  className="btn-icon"
                  onClick={handleDuplicate}
                  title="Duplicate"
                  style={{ color: "#6366f1" }}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                  </svg>
                </button>
                )}
                {canDelete && (
                <button
                  type="button"
                  className="btn-icon btn-icon-danger"
                  onClick={handleDelete}
                  title="Delete"
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <polyline points="3 6 5 6 21 6"></polyline>
                    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                  </svg>
                </button>
                )}
              </>
            )}
            <div className="status-field-inline">
              <div className={`input-group ${formData.Status === "In Progress" || formData.Status === "Partially Shipped" || formData.Status === "Shipped" || formData.Status === "Partially Invoiced" || formData.Status === "Fully Invoiced" || formData.Status === "Completed" ? "status-active-group" : "status-inactive-group"}`} style={{ maxWidth: "200px" }}>
                <div className="input-group-prepend">
                  <span className="input-group-icon">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline>
                    </svg>
                  </span>
                </div>
                <select
                  className={`form-input ${formData.Status === "In Progress" || formData.Status === "Partially Shipped" || formData.Status === "Shipped" || formData.Status === "Partially Invoiced" || formData.Status === "Fully Invoiced" || formData.Status === "Completed" ? "status-active" : "status-inactive"}`}
                  value={formData.Status}
                  onChange={(e) => handleInputChange("Status", e.target.value)}
                >
                  <option value="Draft">Draft</option>
                  <option value="In Progress">In Progress</option>
                  <option value="Partially Shipped">Partially Shipped</option>
                  <option value="Shipped">Shipped</option>
                  <option value="Partially Invoiced">Partially Invoiced</option>
                  <option value="Fully Invoiced">Fully Invoiced</option>
                  <option value="Completed">Completed</option>
                  <option value="Cancelled">Cancelled</option>
                </select>
              </div>
            </div>
            <button type="button" className="btn-close" onClick={handleCancel}>
              ×
            </button>
          </div>
        </div>

        <form className="customer-order-slideout-form" onSubmit={handleSubmit}>
          <div className="customer-order-slideout-content">
            {unmatchedCustomerDraft && formData.CustomerID <= 0 && (
              <div className="extraction-vendor-miss-message" role="status">
                <div className="extraction-vendor-miss-text">
                  Customer{" "}
                  <strong>
                    {unmatchedCustomerHint ||
                      unmatchedCustomerDraft.company_name ||
                      "from PDF"}
                  </strong>{" "}
                  was not found in Customer Master.
                  {unmatchedCustomerDraft.address || unmatchedCustomerDraft.City
                    ? " Address and contact details from the PDF can be used to create it."
                    : " You can create it from the extracted details."}
                </div>
                <div className="extraction-vendor-miss-actions">
                  {canAddCustomer && (
                    <button
                      type="button"
                      className="btn-submit"
                      onClick={openCreateCustomerFromExtraction}
                    >
                      Create customer
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn-cancel"
                    onClick={() => {
                      setUnmatchedCustomerDraft(null);
                      setUnmatchedCustomerHint("");
                    }}
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            )}

            {/* Basic Information */}
            <div className="form-row">
              <div className="form-group">
                <label htmlFor="CustomerID">Customer <span className="required">*</span></label>
                <div className="party-select-with-add">
                  <div className={`input-group ${errors.CustomerID ? "has-error" : ""}`}>
                    <div className="input-group-prepend">
                      <span className="input-group-icon">🏢</span>
                    </div>
                    <select
                      id="CustomerID"
                      name="CustomerID"
                      className={`form-input ${errors.CustomerID ? "error" : ""}`}
                      value={formData.CustomerID}
                      onChange={(e) => handleCustomerChange(parseInt(e.target.value))}
                      required
                    >
                      <option value="0">Select Customer</option>
                      {customers
                        .filter((customer) => customer.status !== "Inactive" || customer.customer_id === formData.CustomerID)
                        .map((customer) => (
                          <option key={customer.customer_id} value={customer.customer_id}>
                            {customer.company_name} ({customer.customercode}){customer.status === "Inactive" ? " - Inactive" : ""}
                          </option>
                        ))}
                    </select>
                  </div>
                  {canAddCustomer && (
                    <button
                      type="button"
                      className="btn-add-party"
                      title="Add new customer"
                      onClick={() => {
                        setCustomerCreateInitialValues(null);
                        setShowCreateCustomer(true);
                      }}
                    >
                      +
                    </button>
                  )}
                </div>
                {errors.CustomerID && <span className="error-message">{errors.CustomerID}</span>}
              </div>
              <div className="form-group">
                <label htmlFor="OrderDate">Order Date <span className="required">*</span></label>
                <div className={`input-group ${errors.OrderDate ? "has-error" : ""}`}>
                  <div className="input-group-prepend">
                    <span className="input-group-icon">📅</span>
                  </div>
                  <input
                    type="date"
                    id="OrderDate"
                    name="OrderDate"
                    className={`form-input ${errors.OrderDate ? "error" : ""}`}
                    value={convertToDateInputFormat(formData.OrderDate)}
                    onChange={(e) => handleInputChange("OrderDate", convertFromDateInputFormat(e.target.value))}
                    required
                  />
                </div>
                {errors.OrderDate && <span className="error-message">{errors.OrderDate}</span>}
              </div>
            </div>

            <div className="form-row">
              <div className="form-group">
                <label htmlFor="BuyerName">Buyer Name</label>
                <div className="input-group">
                  <div className="input-group-prepend">
                    <span className="input-group-icon">👤</span>
                  </div>
                  <input
                    type="text"
                    id="BuyerName"
                    name="BuyerName"
                    className="form-input"
                    placeholder="Buyer name from default contact"
                    value={formData.BuyerName}
                    onChange={(e) => handleInputChange("BuyerName", e.target.value)}
                    readOnly
                  />
                </div>
              </div>
              <div className="form-group">
                <label htmlFor="QuotationNo">Quotation #</label>
                <div className="input-group">
                  <div className="input-group-prepend">
                    <span className="input-group-icon">📄</span>
                  </div>
                  <input
                    type="text"
                    id="QuotationNo"
                    name="QuotationNo"
                    className="form-input"
                    placeholder="Enter quotation number if converted from quotation"
                    value={formData.QuotationNo || ""}
                    onChange={(e) => handleInputChange("QuotationNo", e.target.value)}
                  />
                </div>
              </div>
            </div>

            {/* Line Items */}
            <div style={{ marginTop: "2rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
                <h3>Line Items</h3>
                <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
                  {canCopyFromPastOrder && (
                    <button
                      type="button"
                      onClick={() => setShowCopyDialog(true)}
                      disabled={!formData.CustomerID || formData.CustomerID <= 0}
                      title={
                        formData.CustomerID
                          ? "Add lines from one of this customer's past orders"
                          : "Select a customer first"
                      }
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "0.5rem",
                        padding: "0.5rem 1rem",
                        backgroundColor: "#ffffff",
                        color: "#374151",
                        border: "1px solid #d1d5db",
                        borderRadius: "0.375rem",
                        fontSize: "0.875rem",
                        fontWeight: 500,
                        cursor: !formData.CustomerID ? "not-allowed" : "pointer",
                        opacity: !formData.CustomerID ? 0.6 : 1,
                      }}
                    >
                      Copy from past order
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleAddDetail}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "0.5rem",
                      padding: "0.5rem 1rem",
                      backgroundColor: "#6366f1",
                      color: "white",
                      border: "none",
                      borderRadius: "0.375rem",
                      fontSize: "0.875rem",
                      fontWeight: 500,
                      cursor: "pointer",
                      transition: "all 0.15s",
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.backgroundColor = "#4f46e5";
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.backgroundColor = "#6366f1";
                    }}
                  >
                    + Add Item
                  </button>
                </div>
              </div>
              {errors.Details && <span className="error-message">{errors.Details}</span>}
              
              <div className="line-items-table-container" style={{ overflowX: "auto" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse" }}>
                    <thead>
                      <tr style={{ backgroundColor: "#f3f4f6", borderBottom: "2px solid #e5e7eb" }}>
                        <th style={{ padding: "0.75rem", textAlign: "left", fontSize: "0.875rem", fontWeight: 600 }}>Item #</th>
                        <th style={{ padding: "0.75rem", textAlign: "left", fontSize: "0.875rem", fontWeight: 600 }}>Part No</th>
                        <th style={{ padding: "0.75rem", textAlign: "left", fontSize: "0.875rem", fontWeight: 600 }}>Part Description</th>
                        <th style={{ padding: "0.75rem", textAlign: "left", fontSize: "0.875rem", fontWeight: 600 }}>Due Date</th>
                        <th style={{ padding: "0.75rem", textAlign: "left", fontSize: "0.875rem", fontWeight: 600 }}>Unit</th>
                        <th style={{ padding: "0.75rem", textAlign: "left", fontSize: "0.875rem", fontWeight: 600 }}>Qty</th>
                        <th style={{ padding: "0.75rem", textAlign: "left", fontSize: "0.875rem", fontWeight: 600 }}>Unit Price</th>
                        <th style={{ padding: "0.75rem", textAlign: "left", fontSize: "0.875rem", fontWeight: 600 }}>{discountColumnLabel}</th>
                        <th style={{ padding: "0.75rem", textAlign: "left", fontSize: "0.875rem", fontWeight: 600 }}>Total</th>
                        <th style={{ padding: "0.75rem", textAlign: "left", fontSize: "0.875rem", fontWeight: 600 }}>Notes</th>
                        <th style={{ padding: "0.75rem", textAlign: "left", fontSize: "0.875rem", fontWeight: 600 }}>Make/Buy</th>
                        <th style={{ padding: "0.75rem", textAlign: "center", fontSize: "0.875rem", fontWeight: 600 }}>JO / VQ</th>
                        <th style={{ padding: "0.75rem", textAlign: "center", fontSize: "0.875rem", fontWeight: 600 }}>Shipped</th>
                        <th style={{ padding: "0.75rem", textAlign: "center", fontSize: "0.875rem", fontWeight: 600 }}>Invoiced</th>
                        <th style={{ padding: "0.75rem", textAlign: "center", fontSize: "0.875rem", fontWeight: 600 }}>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {formData.Details.map((detail, index) => {
                        const lineTotal = calculateLineTotal(detail);
                        const itemErrors = lineItemErrors.get(index) || {};
                        const hasPartError = !!(itemErrors.PartNo || itemErrors.PartName);
                        const historyHint = formatPartHistoryHint(partHistoryByRow.get(detail.ItemNo));
                        const isInvoiced = isDetailInvoiced(detail);
                        const isShipped = isDetailShipped(detail);
                        const isIdentityLocked = isInvoiced || isShipped;
                        const isCommercialLocked = isInvoiced;
                        const lockedBg = isCommercialLocked || isIdentityLocked ? "#f3f4f6" : undefined;
                        const lockedCursor =
                          isCommercialLocked || isIdentityLocked ? "not-allowed" : undefined;
                        return (
                          <React.Fragment key={detail.ItemNo}>
                          <tr style={{ borderBottom: historyHint ? "none" : "1px solid #e5e7eb", verticalAlign: "middle" }}>
                            <td style={{ padding: "0.75rem" }}>
                              <div
                                className="line-cell-value"
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  minHeight: "2.5rem",
                                  fontSize: "0.875rem",
                                  lineHeight: 1.25,
                                }}
                              >
                                {detail.ItemNo}
                              </div>
                            </td>
                            <td style={{ padding: "0.75rem", position: "relative" }}>
                              <CustomerPartCombobox
                                value={detail.PartNo}
                                customerId={formData.CustomerID}
                                customerSelected={!!formData.CustomerID && formData.CustomerID > 0}
                                excludeOrderId={effectiveOrderId}
                                hasError={hasPartError}
                                disabled={isIdentityLocked}
                                scrollContainerSelector=".customer-order-slideout-content"
                                onChange={(partNo) => handleDetailChange(index, "PartNo", partNo)}
                                onSelectPart={(part) => applyCustomerPart(index, part)}
                                onHistoryMatch={(part) => {
                                  setPartHistoryByRow((prev) => {
                                    const next = new Map(prev);
                                    next.set(detail.ItemNo, part);
                                    return next;
                                  });
                                }}
                              />
                              {itemErrors.PartNo && (
                                <div style={{ 
                                  position: "absolute",
                                  top: "100%",
                                  left: 0,
                                  right: 0,
                                  fontSize: "0.75rem", 
                                  color: "#ef4444", 
                                  marginTop: "0.25rem",
                                  backgroundColor: "#ffffff",
                                  zIndex: 10,
                                  padding: "0.25rem",
                                  boxShadow: "0 2px 4px rgba(0,0,0,0.1)"
                                }}>
                                  {itemErrors.PartNo}
                                </div>
                              )}
                            </td>
                            <td style={{ padding: "0.75rem", position: "relative" }}>
                              <input
                                type="text"
                                className="form-input"
                                style={{ 
                                  width: "100%", 
                                  minWidth: "150px", 
                                  cursor: isIdentityLocked ? "not-allowed" : "pointer",
                                  backgroundColor: isIdentityLocked ? "#f3f4f6" : undefined,
                                  textOverflow: "ellipsis",
                                  overflow: "hidden",
                                  whiteSpace: "nowrap",
                                  borderColor: hasPartError ? "#ef4444" : undefined,
                                  borderWidth: hasPartError ? "2px" : "1px"
                                }}
                                value={getFirstLine(detail.PartName || "")}
                                onClick={() => {
                                  if (isIdentityLocked) return;
                                  setEditingField({ index, field: "PartName", value: detail.PartName });
                                  setShowTextEditorPopup(true);
                                }}
                                placeholder="Click to edit description"
                                readOnly
                                disabled={isIdentityLocked}
                                title={
                                  isInvoiced
                                    ? "Description locked: line has been invoiced"
                                    : isShipped
                                      ? "Description locked: line has been shipped"
                                      : detail.PartName || "Click to edit description"
                                }
                              />
                              {itemErrors.PartName && (
                                <div style={{ 
                                  position: "absolute",
                                  top: "100%",
                                  left: 0,
                                  right: 0,
                                  fontSize: "0.75rem", 
                                  color: "#ef4444", 
                                  marginTop: "0.25rem",
                                  backgroundColor: "#ffffff",
                                  zIndex: 10,
                                  padding: "0.25rem",
                                  boxShadow: "0 2px 4px rgba(0,0,0,0.1)"
                                }}>
                                  {itemErrors.PartName}
                                </div>
                              )}
                            </td>
                            <td style={{ padding: "0.75rem", position: "relative" }}>
                              <input
                                type="date"
                                className="form-input"
                                disabled={isCommercialLocked}
                                style={{ 
                                  width: "100%", 
                                  minWidth: "120px",
                                  backgroundColor: isCommercialLocked ? "#f3f4f6" : undefined,
                                  cursor: isCommercialLocked ? "not-allowed" : undefined,
                                  borderColor: itemErrors.DueDate ? "#ef4444" : undefined,
                                  borderWidth: itemErrors.DueDate ? "2px" : "1px"
                                }}
                                value={convertToDateInputFormat(detail.LeadTime || detail.DueDate)}
                                min={convertToDateInputFormat(formData.OrderDate) || undefined}
                                title={isInvoiced ? "Due date locked: line has been invoiced" : undefined}
                                onChange={(e) => {
                                  const estDate = convertFromDateInputFormat(e.target.value);
                                  handleDetailChange(index, "LeadTime", estDate);
                                  handleDetailChange(index, "DueDate", estDate);
                                }}
                              />
                              {itemErrors.DueDate && (
                                <div style={{ 
                                  position: "absolute",
                                  top: "100%",
                                  left: 0,
                                  right: 0,
                                  fontSize: "0.75rem", 
                                  color: "#ef4444", 
                                  marginTop: "0.25rem",
                                  backgroundColor: "#ffffff",
                                  zIndex: 10,
                                  padding: "0.25rem",
                                  boxShadow: "0 2px 4px rgba(0,0,0,0.1)"
                                }}>
                                  {itemErrors.DueDate}
                                </div>
                              )}
                            </td>
                            <td style={{ padding: "0.75rem", position: "relative", zIndex: 1 }}>
                              <div style={{ position: "relative", zIndex: 1 }}>
                                <input
                                  type="text"
                                  className="form-input"
                                  disabled={isIdentityLocked}
                                  title={
                                    isInvoiced
                                      ? "Unit locked: line has been invoiced"
                                      : isShipped
                                        ? "Unit locked: line has been shipped"
                                        : undefined
                                  }
                                  style={{ 
                                    width: "100%", 
                                    minWidth: "80px", 
                                    paddingRight: "2rem",
                                    backgroundColor: lockedBg,
                                    cursor: lockedCursor,
                                    borderColor: itemErrors.Unit ? "#ef4444" : undefined,
                                    borderWidth: itemErrors.Unit ? "2px" : "1px"
                                  }}
                                  value={detail.Unit || ""}
                                  onChange={(e) => {
                                    if (isIdentityLocked) return;
                                    handleDetailChange(index, "Unit", e.target.value);
                                    // Filter options as user types
                                    setUnitDropdownOpen(prev => {
                                      const newMap = new Map(prev);
                                      newMap.set(index, true);
                                      return newMap;
                                    });
                                  }}
                                  ref={(el) => {
                                    if (el) {
                                      unitInputRefs.current.set(index, el);
                                    } else {
                                      unitInputRefs.current.delete(index);
                                    }
                                  }}
                                  onFocus={(e) => {
                                    if (isIdentityLocked) return;
                                    updateUnitDropdownPosition(index);
                                    setUnitDropdownOpen(prev => {
                                      const newMap = new Map(prev);
                                      newMap.set(index, true);
                                      return newMap;
                                    });
                                  }}
                                  onBlur={(e) => {
                                    // Delay closing to allow clicking on dropdown items
                                    setTimeout(() => {
                                      setUnitDropdownOpen(prev => {
                                        const newMap = new Map(prev);
                                        newMap.set(index, false);
                                        return newMap;
                                      });
                                    }, 200);
                                  }}
                                  placeholder="Unit"
                                />
                                <button
                                  type="button"
                                  disabled={isIdentityLocked}
                                  onClick={(e) => {
                                    if (isIdentityLocked) return;
                                    updateUnitDropdownPosition(index);
                                    setUnitDropdownOpen(prev => {
                                      const newMap = new Map(prev);
                                      newMap.set(index, !newMap.get(index));
                                      return newMap;
                                    });
                                  }}
                                  style={{
                                    position: "absolute",
                                    right: "0.5rem",
                                    top: "50%",
                                    transform: "translateY(-50%)",
                                    background: "none",
                                    border: "none",
                                    cursor: isIdentityLocked ? "not-allowed" : "pointer",
                                    fontSize: "0.75rem",
                                    color: "#6b7280",
                                    padding: "0.25rem",
                                  }}
                                >
                                  ▼
                                </button>
                                {unitDropdownOpen.get(index) && unitDropdownPositions.get(index) && 
                                  createPortal(
                                    <div
                                      style={{
                                        position: "fixed",
                                        top: `${unitDropdownPositions.get(index)!.top}px`,
                                        left: `${unitDropdownPositions.get(index)!.left}px`,
                                        width: `${unitDropdownPositions.get(index)!.width}px`,
                                        backgroundColor: "#ffffff",
                                        border: "1px solid #e5e7eb",
                                        borderRadius: "0.375rem",
                                        boxShadow: "0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06)",
                                        maxHeight: "200px",
                                        overflowY: "auto",
                                        zIndex: 9999,
                                      }}
                                    >
                                      {getAllUnitOptions()
                                        .filter(unit => 
                                          !detail.Unit || 
                                          unit.toLowerCase().includes(detail.Unit.toLowerCase())
                                        )
                                        .map((unit) => (
                                          <div
                                            key={unit}
                                            onMouseDown={(e) => {
                                              // Use onMouseDown instead of onClick to prevent blur from firing first
                                              e.preventDefault();
                                              handleDetailChange(index, "Unit", unit);
                                              setUnitDropdownOpen(prev => {
                                                const newMap = new Map(prev);
                                                newMap.set(index, false);
                                                return newMap;
                                              });
                                            }}
                                            style={{
                                              padding: "0.5rem 0.75rem",
                                              cursor: "pointer",
                                              fontSize: "0.875rem",
                                              borderBottom: "1px solid #f3f4f6",
                                            }}
                                            onMouseEnter={(e) => {
                                              e.currentTarget.style.backgroundColor = "#f3f4f6";
                                            }}
                                            onMouseLeave={(e) => {
                                              e.currentTarget.style.backgroundColor = "#ffffff";
                                            }}
                                          >
                                            {unit}
                                          </div>
                                        ))}
                                      {getAllUnitOptions().filter(unit => 
                                        !detail.Unit || 
                                        unit.toLowerCase().includes(detail.Unit.toLowerCase())
                                      ).length === 0 && (
                                        <div
                                          style={{
                                            padding: "0.5rem 0.75rem",
                                            fontSize: "0.875rem",
                                            color: "#6b7280",
                                            fontStyle: "italic",
                                          }}
                                        >
                                          No matches. Press Enter to use custom value.
                                        </div>
                                      )}
                                    </div>,
                                    document.body
                                  )
                                }
                                {itemErrors.Unit && (
                                  <div style={{ 
                                    position: "absolute",
                                    top: "100%",
                                    left: 0,
                                    right: 0,
                                    fontSize: "0.75rem", 
                                    color: "#ef4444", 
                                    marginTop: "0.25rem",
                                    backgroundColor: "#ffffff",
                                    zIndex: 10,
                                    padding: "0.25rem",
                                    boxShadow: "0 2px 4px rgba(0,0,0,0.1)"
                                  }}>
                                    {itemErrors.Unit}
                                  </div>
                                )}
                              </div>
                            </td>
                            <td style={{ padding: "0.75rem", position: "relative" }}>
                              <input
                                type="text"
                                inputMode="numeric"
                                className="form-input no-spinner"
                                disabled={isCommercialLocked}
                                title={
                                  isInvoiced
                                    ? "Quantity locked: line has been invoiced"
                                    : isShipped
                                      ? `Quantity cannot be less than shipped (${getLineFloorQty(detail)})`
                                      : undefined
                                }
                                style={{ 
                                  width: "100%", 
                                  minWidth: "80px",
                                  backgroundColor: isCommercialLocked ? "#f3f4f6" : undefined,
                                  cursor: isCommercialLocked ? "not-allowed" : undefined,
                                  borderColor: itemErrors.QtyOrdered ? "#ef4444" : undefined,
                                  borderWidth: itemErrors.QtyOrdered ? "2px" : "1px"
                                }}
                                value={numericDisplayValues.get(`qty-${index}`) ?? (detail.QtyOrdered === 0 ? "" : detail.QtyOrdered.toString())}
                                onChange={(e) => {
                                  if (isCommercialLocked) return;
                                  const inputVal = e.target.value.replace(/[^0-9]/g, '');
                                  // Update display value immediately
                                  setNumericDisplayValues(prev => {
                                    const newMap = new Map(prev);
                                    if (inputVal === "") {
                                      newMap.set(`qty-${index}`, "");
                                      handleDetailChange(index, "QtyOrdered", 0);
                                    } else {
                                      newMap.set(`qty-${index}`, inputVal);
                                      const val = parseInt(inputVal);
                                      if (!isNaN(val) && val >= 0) {
                                        handleDetailChange(index, "QtyOrdered", val);
                                      }
                                    }
                                    return newMap;
                                  });
                                }}
                                onBlur={(e) => {
                                  if (isCommercialLocked) return;
                                  // Convert empty to 1 (default) only on blur and clear display value
                                  const val = e.target.value === "" ? 1 : parseInt(e.target.value) || 1;
                                  handleDetailChange(index, "QtyOrdered", val);
                                  setNumericDisplayValues(prev => {
                                    const newMap = new Map(prev);
                                    newMap.delete(`qty-${index}`);
                                    return newMap;
                                  });
                                }}
                              />
                              {itemErrors.QtyOrdered && (
                                <div style={{ 
                                  position: "absolute",
                                  top: "100%",
                                  left: 0,
                                  right: 0,
                                  fontSize: "0.75rem", 
                                  color: "#ef4444", 
                                  marginTop: "0.25rem",
                                  backgroundColor: "#ffffff",
                                  zIndex: 10,
                                  padding: "0.25rem",
                                  boxShadow: "0 2px 4px rgba(0,0,0,0.1)"
                                }}>
                                  {itemErrors.QtyOrdered}
                                </div>
                              )}
                            </td>
                            <td style={{ padding: "0.75rem", position: "relative" }}>
                              <input
                                type="text"
                                inputMode="decimal"
                                className="form-input no-spinner"
                                disabled={isCommercialLocked}
                                title={isInvoiced ? "Price locked: line has been invoiced" : undefined}
                                style={{ 
                                  width: "100%", 
                                  minWidth: "100px",
                                  backgroundColor: isCommercialLocked ? "#f3f4f6" : undefined,
                                  cursor: isCommercialLocked ? "not-allowed" : undefined,
                                  borderColor: itemErrors.UnitPrice ? "#ef4444" : undefined,
                                  borderWidth: itemErrors.UnitPrice ? "2px" : "1px"
                                }}
                                value={numericDisplayValues.get(`price-${index}`) ?? (detail.UnitPrice === 0 ? "" : detail.UnitPrice.toString())}
                                onChange={(e) => {
                                  if (isCommercialLocked) return;
                                  const inputVal = e.target.value.replace(/[^0-9.]/g, '').replace(/\./g, (match, offset, string) => {
                                    return string.indexOf('.') === offset ? match : '';
                                  });
                                  // Update display value immediately
                                  setNumericDisplayValues(prev => {
                                    const newMap = new Map(prev);
                                    if (inputVal === "" || inputVal === ".") {
                                      newMap.set(`price-${index}`, inputVal);
                                      handleDetailChange(index, "UnitPrice", 0);
                                    } else {
                                      newMap.set(`price-${index}`, inputVal);
                                      const val = parseFloat(inputVal);
                                      if (!isNaN(val) && val >= 0) {
                                        handleDetailChange(index, "UnitPrice", val);
                                      }
                                    }
                                    return newMap;
                                  });
                                }}
                                onBlur={(e) => {
                                  if (isCommercialLocked) return;
                                  // Convert empty to 0 only on blur and clear display value
                                  const val = e.target.value === "" || e.target.value === "." ? 0 : parseFloat(e.target.value) || 0;
                                  handleDetailChange(index, "UnitPrice", val);
                                  setNumericDisplayValues(prev => {
                                    const newMap = new Map(prev);
                                    newMap.delete(`price-${index}`);
                                    return newMap;
                                  });
                                }}
                              />
                              {itemErrors.UnitPrice && (
                                <div style={{ 
                                  position: "absolute",
                                  top: "100%",
                                  left: 0,
                                  right: 0,
                                  fontSize: "0.75rem", 
                                  color: "#ef4444", 
                                  marginTop: "0.25rem",
                                  backgroundColor: "#ffffff",
                                  zIndex: 10,
                                  padding: "0.25rem",
                                  boxShadow: "0 2px 4px rgba(0,0,0,0.1)"
                                }}>
                                  {itemErrors.UnitPrice}
                                </div>
                              )}
                            </td>
                            <td style={{ padding: "0.75rem" }}>
                              <div style={{ display: "flex", gap: "0.25rem", alignItems: "center", minWidth: "140px" }}>
                                <select
                                  className="form-input"
                                  disabled={isCommercialLocked}
                                  style={{
                                    width: "52px",
                                    padding: "0.35rem",
                                    flexShrink: 0,
                                    backgroundColor: isCommercialLocked ? "#f3f4f6" : undefined,
                                    cursor: isCommercialLocked ? "not-allowed" : undefined,
                                  }}
                                  value={detail.DiscountType === "Amount" ? "Amount" : "Percent"}
                                  onChange={(e) =>
                                    handleDetailChange(
                                      index,
                                      "DiscountType",
                                      e.target.value === "Amount" ? "Amount" : "Percent"
                                    )
                                  }
                                  title={isInvoiced ? "Discount locked: line has been invoiced" : "Discount type"}
                                >
                                  <option value="Percent">%</option>
                                  <option value="Amount">{currencySymbol}</option>
                                </select>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  className="form-input no-spinner"
                                  disabled={isCommercialLocked}
                                  title={isInvoiced ? "Discount locked: line has been invoiced" : undefined}
                                  style={{
                                    width: "100%",
                                    minWidth: "70px",
                                    backgroundColor: isCommercialLocked ? "#f3f4f6" : undefined,
                                    cursor: isCommercialLocked ? "not-allowed" : undefined,
                                  }}
                                  value={numericDisplayValues.get(`discount-${index}`) ?? (detail.Discount === 0 ? "" : detail.Discount.toString())}
                                  onChange={(e) => {
                                    if (isCommercialLocked) return;
                                    const inputVal = e.target.value.replace(/[^0-9.]/g, '').replace(/\./g, (match, offset, string) => {
                                      return string.indexOf('.') === offset ? match : '';
                                    });
                                    setNumericDisplayValues(prev => {
                                      const newMap = new Map(prev);
                                      newMap.set(`discount-${index}`, inputVal);
                                      return newMap;
                                    });
                                    if (inputVal === "" || inputVal === ".") {
                                      handleDetailChange(index, "Discount", 0);
                                    } else {
                                      const val = parseFloat(inputVal);
                                      if (!isNaN(val) && val >= 0) {
                                        handleDetailChange(index, "Discount", val);
                                      }
                                    }
                                  }}
                                  onBlur={(e) => {
                                    if (isCommercialLocked) return;
                                    // Convert empty to 0 only on blur and clear display value
                                    const val = e.target.value === "" || e.target.value === "." ? 0 : parseFloat(e.target.value) || 0;
                                    handleDetailChange(index, "Discount", val);
                                    setNumericDisplayValues(prev => {
                                      const newMap = new Map(prev);
                                      newMap.delete(`discount-${index}`);
                                      return newMap;
                                    });
                                  }}
                                />
                              </div>
                            </td>
                            <td style={{ padding: "0.75rem", fontWeight: 600 }}>
                              <div
                                className="line-cell-value"
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  minHeight: "2.5rem",
                                  fontSize: "0.875rem",
                                  lineHeight: 1.25,
                                  whiteSpace: "nowrap",
                                }}
                              >
                                {formatCurrency(lineTotal)}
                              </div>
                            </td>
                            <td style={{ padding: "0.75rem" }}>
                              <input
                                type="text"
                                className="form-input"
                                style={{ 
                                  width: "100%", 
                                  minWidth: "120px", 
                                  cursor: "pointer",
                                  textOverflow: "ellipsis",
                                  overflow: "hidden",
                                  whiteSpace: "nowrap"
                                }}
                                value={getFirstLine(detail.Notes || "")}
                                onClick={() => {
                                  setEditingField({ index, field: "Notes", value: detail.Notes });
                                  setShowTextEditorPopup(true);
                                }}
                                placeholder="Click to edit notes"
                                readOnly
                                title={detail.Notes || "Click to edit notes"}
                              />
                            </td>
                            <td style={{ padding: "0.75rem" }}>
                              <select
                                className="form-input"
                                style={{ minWidth: "90px" }}
                                value={detail.FulfillmentMethod === "Buy" ? "Buy" : "Make"}
                                onChange={(e) => handleDetailChange(index, "FulfillmentMethod", e.target.value)}
                                disabled={detail.VendorQuotationId != null && detail.VendorQuotationId > 0}
                                title={
                                  detail.VendorQuotationId
                                    ? `Vendor RFQ #${detail.VendorQuotationId}`
                                    : "Make in-house or buy from vendor"
                                }
                              >
                                <option value="Make">Make</option>
                                <option value="Buy">Buy</option>
                              </select>
                            </td>
                            <td style={{ padding: "0.75rem", textAlign: "center" }}>
                              <div
                                className="line-cell-value"
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  gap: "0.35rem",
                                  minHeight: "2.5rem",
                                  flexWrap: "wrap",
                                }}
                              >
                              {isBuyLine(detail) ? (
                                detail.VendorQuotationId && detail.VendorQuotationId > 0 ? (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        history.push(`/quotations/vendor?open=${detail.VendorQuotationId}`)
                                      }
                                      style={{
                                        padding: "0.25rem 0.5rem",
                                        backgroundColor: "#10b981",
                                        color: "white",
                                        border: "none",
                                        borderRadius: "0.25rem",
                                        fontSize: "0.75rem",
                                        cursor: "pointer",
                                        fontWeight: 500,
                                      }}
                                      title="View vendor RFQ"
                                    >
                                      View VQ
                                    </button>
                                    {detail.VendorOrderId && detail.VendorOrderId > 0 && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          history.push(`/purchasing/vendor-orders?open=${detail.VendorOrderId}`)
                                        }
                                        style={{
                                          padding: "0.25rem 0.5rem",
                                          backgroundColor: "#0ea5e9",
                                          color: "white",
                                          border: "none",
                                          borderRadius: "0.25rem",
                                          fontSize: "0.75rem",
                                          cursor: "pointer",
                                          fontWeight: 500,
                                        }}
                                        title="Open linked vendor order / PO"
                                      >
                                        View PO
                                      </button>
                                    )}
                                  </>
                                ) : canSave ? (
                                  <button
                                    type="button"
                                    onClick={() => handleCreateVendorRfqForLine(detail)}
                                    disabled={detail.ID === 0 || loading}
                                    style={{
                                      padding: "0.25rem 0.5rem",
                                      backgroundColor: detail.ID === 0 ? "#9ca3af" : "#6366f1",
                                      color: "white",
                                      border: "none",
                                      borderRadius: "0.25rem",
                                      fontSize: "0.75rem",
                                      cursor: detail.ID === 0 ? "not-allowed" : "pointer",
                                      fontWeight: 500,
                                    }}
                                    title={detail.ID === 0 ? "Save order first" : "Create vendor RFQ for this Buy line"}
                                  >
                                    Create VQ
                                  </button>
                                ) : (
                                  <span style={{ color: "#9ca3af", fontSize: "0.75rem" }}>—</span>
                                )
                              ) : detail.ID > 0 && jobOrderDetailIds.has(detail.ID) ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const jobOrderId = jobOrderDetailIds.get(detail.ID);
                                    if (jobOrderId) {
                                      setSelectedJobOrderId(jobOrderId);
                                      setShowJobOrderSlideout(true);
                                    }
                                  }}
                                  style={{
                                    padding: "0.25rem 0.5rem",
                                    backgroundColor: "#10b981",
                                    color: "white",
                                    border: "none",
                                    borderRadius: "0.25rem",
                                    fontSize: "0.75rem",
                                    cursor: "pointer",
                                    fontWeight: 500,
                                  }}
                                  title="View Job Order"
                                >
                                  View JO
                                </button>
                              ) : canCreateJob ? (
                                <button
                                  type="button"
                                  onClick={() => handleCreateJobOrder(detail, index)}
                                  disabled={detail.ID === 0 || loading}
                                  style={{
                                    padding: "0.25rem 0.5rem",
                                    backgroundColor: detail.ID === 0 ? "#9ca3af" : "#6366f1",
                                    color: "white",
                                    border: "none",
                                    borderRadius: "0.25rem",
                                    fontSize: "0.75rem",
                                    cursor: detail.ID === 0 ? "not-allowed" : "pointer",
                                    fontWeight: 500,
                                  }}
                                  title={detail.ID === 0 ? "Save order first" : "Create Job Order"}
                                >
                                  Create JO
                                </button>
                              ) : (
                                <span style={{ color: "#9ca3af", fontSize: "0.75rem" }}>—</span>
                              )}
                              </div>
                            </td>
                            <td style={{ padding: "0.75rem", textAlign: "center", fontSize: "0.875rem" }}>
                              <div
                                className="line-cell-value"
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  minHeight: "2.5rem",
                                  lineHeight: 1.25,
                                }}
                              >
                                {detail.ShippedQty || 0}
                              </div>
                            </td>
                            <td style={{ padding: "0.75rem", textAlign: "center", fontSize: "0.875rem" }}>
                              <div
                                className="line-cell-value"
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  minHeight: "2.5rem",
                                  lineHeight: 1.25,
                                }}
                              >
                                {detail.InvoicedQty || 0}
                              </div>
                            </td>
                            <td style={{ padding: "0.75rem", textAlign: "center" }}>
                              <div
                                className="line-cell-value"
                                style={{
                                  display: "flex",
                                  gap: "0.25rem",
                                  justifyContent: "center",
                                  alignItems: "center",
                                  minHeight: "2.5rem",
                                }}
                              >
                                {/* Ship Button */}
                                {canShip && (() => {
                                  const shippableItem = shippableItems.find(item => item.id === detail.ID);
                                  const itemCanShip = !!shippableItem
                                    && shippableItem.availableQty > 0
                                    && isLineFulfillmentReady(detail, shippableItem);

                                  return itemCanShip ? (
                                    <button
                                      type="button"
                                      className="btn-icon"
                                      onClick={() => handleShipItem(shippableItem)}
                                      title={`Ship ${shippableItem.availableQty} units`}
                                      style={{
                                        backgroundColor: "#10b981",
                                        color: "white"
                                      }}
                                      onMouseEnter={(e) => e.currentTarget.style.backgroundColor = "#059669"}
                                      onMouseLeave={(e) => e.currentTarget.style.backgroundColor = "#10b981"}
                                    >
                                      🚚
                                    </button>
                                  ) : null;
                                })()}

                                {/* Invoice Button */}
                                {canInvoice && (() => {
                                  const invoiceableItem = invoiceableItems.find(item => item.id === detail.ID);
                                  const itemCanInvoice = invoiceableItem && invoiceableItem.availableQty > 0;

                                  return itemCanInvoice ? (
                                    <button
                                      type="button"
                                      className="btn-icon"
                                      onClick={() => handleInvoiceItem(invoiceableItem)}
                                      title={`Invoice ${invoiceableItem.availableQty} units`}
                                      style={{
                                        backgroundColor: "#8b5cf6",
                                        color: "white"
                                      }}
                                      onMouseEnter={(e) => e.currentTarget.style.backgroundColor = "#7c3aed"}
                                      onMouseLeave={(e) => e.currentTarget.style.backgroundColor = "#8b5cf6"}
                                    >
                                      💰
                                    </button>
                                  ) : null;
                                })()}

                                {/* Delete Button */}
                                {(() => {
                                  const hasJobOrder = detail.ID > 0 && jobOrderDetailIds.has(detail.ID);
                                  const deleteLocked = hasJobOrder || isInvoiced || isShipped;
                                  const deleteTitle = hasJobOrder
                                    ? "Cannot delete: Job Order exists for this line item"
                                    : isInvoiced
                                      ? "Cannot delete: line has been invoiced"
                                      : isShipped
                                        ? "Cannot delete: line has been shipped"
                                        : undefined;
                                  return canEdit ? (
                                    <DeleteIconButton
                                      label="Delete line"
                                      onClick={() => !deleteLocked && handleDeleteDetail(index)}
                                      disabled={deleteLocked}
                                      title={deleteTitle}
                                    />
                                  ) : null;
                                })()}
                              </div>
                            </td>
                          </tr>
                          {historyHint ? (
                            <tr style={{ borderBottom: "1px solid #e5e7eb" }}>
                              <td style={{ padding: 0, border: "none" }} />
                              <td
                                colSpan={13}
                                style={{
                                  padding: "0 0.75rem 0.5rem",
                                  fontSize: "0.6875rem",
                                  color: "#6b7280",
                                  lineHeight: 1.3,
                                }}
                                title={historyHint}
                              >
                                {historyHint}
                              </td>
                            </tr>
                          ) : null}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr style={{ backgroundColor: "#f9fafb", fontWeight: 600 }}>
                        <td colSpan={8} style={{ padding: "0.75rem", textAlign: "right" }}>Total Amount:</td>
                        <td style={{ padding: "0.75rem", textAlign: "left", fontWeight: 600 }}>
                          {formatCurrency(formData.TotalAmount)}
                        </td>
                        <td colSpan={5} style={{ padding: "0.75rem" }}></td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
            </div>

            {/* Shipments Section */}
            <div style={{ marginTop: "2rem", padding: "1.5rem", backgroundColor: "#f9fafb", borderRadius: "0.5rem", border: "1px solid #e5e7eb" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
                <h3 style={{ margin: "0 0 1rem 0", fontSize: "1rem", fontWeight: 600 }}>📦 Shipment History</h3>
                {canShip && (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={handleBatchShip}
                  disabled={loading || countReadyShippable() === 0}
                  title="Create a new shipment for all ready-to-ship items"
                  style={{
                    padding: "0.5rem 1rem",
                    backgroundColor: countReadyShippable() > 0 ? "#3b82f6" : "#9ca3af",
                    color: "white",
                    border: "none",
                    borderRadius: "0.375rem",
                    cursor: countReadyShippable() > 0 ? "pointer" : "not-allowed",
                    fontSize: "0.875rem",
                    fontWeight: "500"
                  }}
                >
                  🚚 Create Shipment
                </button>
                )}
              </div>

              {shipments.length === 0 ? (
                <p style={{ margin: "0", color: "#6b7280", fontSize: "0.875rem" }}>
                  No shipments created yet. Items will appear here once shipped.
                </p>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
                  {shipments.map((shipment) => {
                    const trackingUrl = getShipmentTrackingUrl(shipment.courier, shipment.trackingNumber);
                    return (
                    <div key={shipment.id} style={{
                      padding: "1rem",
                      backgroundColor: "#ffffff",
                      borderRadius: "0.375rem",
                      border: "1px solid #e5e7eb",
                      boxShadow: "0 1px 3px rgba(0, 0, 0, 0.1)"
                    }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "0.75rem" }}>
                        <div>
                          <button
                            type="button"
                            className="link-button"
                            onClick={() => setViewShipmentId(shipment.id)}
                            title="Open shipment"
                            style={{ fontSize: "0.875rem" }}
                          >
                            Shipment #{shipment.shipmentNo}
                          </button>
                          <div style={{ fontSize: "0.75rem", color: "#6b7280" }}>
                            {formatDateOnlyFromApi(shipment.shipmentDate, true)}
                          </div>
                        </div>
                        <div style={{ display: "flex", gap: "0.75rem", alignItems: "flex-start" }}>
                          <div style={{ textAlign: "right" }}>
                            <div style={{ fontSize: "0.75rem", color: "#374151", fontWeight: "500" }}>
                              {shipment.courier}
                            </div>
                            <div style={{ fontSize: "0.75rem", color: "#6b7280" }}>
                              {shipment.boxes} box{shipment.boxes !== 1 ? 'es' : ''}
                            </div>
                            {shipment.trackingNumber && (
                              <div style={{ fontSize: "0.75rem", fontWeight: "500" }}>
                                Tracking:{" "}
                                {trackingUrl ? (
                                  <a
                                    className="link-button"
                                    href={trackingUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title="Track shipment"
                                    style={{ fontSize: "0.75rem" }}
                                  >
                                    {shipment.trackingNumber}
                                  </a>
                                ) : (
                                  <button
                                    type="button"
                                    className="link-button"
                                    title="Tracking number"
                                    style={{ fontSize: "0.75rem" }}
                                    onClick={() => toast.info(`Tracking number: ${shipment.trackingNumber}`)}
                                  >
                                    {shipment.trackingNumber}
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                          {canDeleteShipment && (
                          <DeleteIconButton
                            label="Delete shipment"
                            onClick={() => handleDeleteShipment(shipment.id)}
                          />
                          )}
                        </div>
                      </div>

                      <div style={{ borderTop: "1px solid #e5e7eb", paddingTop: "0.75rem" }}>
                        <div style={{ fontSize: "0.875rem", fontWeight: "500", marginBottom: "0.5rem", color: "#374151" }}>
                          Items Shipped ({shipment.items.reduce((sum, item) => sum + item.qtyShipped, 0)} units total):
                        </div>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
                          {shipment.items.map((item, index) => (
                            <span key={index} style={{
                              display: "inline-flex",
                              alignItems: "center",
                              padding: "0.25rem 0.75rem",
                              backgroundColor: "#f3f4f6",
                              borderRadius: "0.25rem",
                              fontSize: "0.75rem",
                              fontWeight: "500",
                              color: "#374151"
                            }}>
                              {item.partNo}: {item.qtyShipped} units
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Invoices Section */}
            <div style={{ marginTop: "2rem", padding: "1.5rem", backgroundColor: "#f9fafb", borderRadius: "0.5rem", border: "1px solid #e5e7eb" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
                <h3 style={{ margin: "0 0 1rem 0", fontSize: "1rem", fontWeight: 600 }}>💰 Invoice History</h3>
                {canInvoice && (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={handleBatchInvoice}
                  disabled={loading || countReadyInvoiceable() === 0}
                  title="Create a new invoice for ready-to-invoice items"
                  style={{
                    padding: "0.5rem 1rem",
                    backgroundColor: countReadyInvoiceable() > 0 ? "#8b5cf6" : "#9ca3af",
                    color: "white",
                    border: "none",
                    borderRadius: "0.375rem",
                    cursor: countReadyInvoiceable() > 0 ? "pointer" : "not-allowed",
                    fontSize: "0.875rem",
                    fontWeight: "500"
                  }}
                >
                  Create Invoice
                </button>
                )}
              </div>

              {invoices.length === 0 ? (
                <p style={{ margin: "0", color: "#6b7280", fontSize: "0.875rem" }}>
                  No invoices created yet. Items will appear here once invoiced.
                </p>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
                  {invoices.map((invoice) => (
                    <div key={invoice.id} style={{
                      padding: "1rem",
                      backgroundColor: "#ffffff",
                      borderRadius: "0.375rem",
                      border: "1px solid #e5e7eb",
                      boxShadow: "0 1px 3px rgba(0, 0, 0, 0.1)"
                    }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "0.75rem" }}>
                        <div>
                          <button
                            type="button"
                            className="link-button"
                            onClick={() => setViewInvoiceId(invoice.id)}
                            title="Open invoice"
                            style={{ fontSize: "0.875rem" }}
                          >
                            Invoice #{invoice.invoiceNo}
                          </button>
                          <div style={{ fontSize: "0.75rem", color: "#6b7280" }}>
                            {formatDateOnlyFromApi(invoice.invoiceDate, true)} • Due: {formatDateOnlyFromApi(invoice.dueDate, true)}
                          </div>
                          <div style={{ fontSize: "0.75rem", fontWeight: "500", color: invoice.status === "Paid" ? "#10b981" : invoice.status === "Overdue" ? "#ef4444" : "#f59e0b" }}>
                            Status: {invoice.status}
                          </div>
                        </div>
                        <div style={{ display: "flex", gap: "0.75rem", alignItems: "flex-start" }}>
                          <div style={{ textAlign: "right" }}>
                            <div style={{ fontSize: "0.875rem", color: "#374151", fontWeight: "500" }}>
                              Amount: {formatCurrency(invoice.totalAmount)}
                            </div>
                          </div>
                          {canDeleteInvoice && (
                          <DeleteIconButton
                            label="Delete invoice"
                            onClick={() => handleDeleteInvoice(invoice.id)}
                          />
                          )}
                        </div>
                      </div>

                      <div style={{ borderTop: "1px solid #e5e7eb", paddingTop: "0.75rem" }}>
                        <div style={{ fontSize: "0.875rem", fontWeight: "500", marginBottom: "0.5rem", color: "#374151" }}>
                          Items Invoiced ({invoice.items.reduce((sum, item) => sum + item.qtyInvoiced, 0)} units total):
                        </div>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
                          {invoice.items.map((item, index) => (
                            <span key={index} style={{
                              display: "inline-flex",
                              alignItems: "center",
                              padding: "0.25rem 0.75rem",
                              backgroundColor: "#f3f4f6",
                              borderRadius: "0.25rem",
                              fontSize: "0.75rem",
                              fontWeight: "500",
                              color: "#374151"
                            }}>
                              {item.description.split(' - ')[1] || item.description}: {item.qtyInvoiced} units ({formatCurrency(item.amount)})
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Attachments Section */}
            <AttachmentUploadSection
              attachments={attachments}
              orderId={formData.OrderID}
              disabled={loading}
              deferUploadUntilSave
              onAttachmentsChange={(next) => {
                setAttachments(next);
                setIsStateChanged(true);
              }}
              onDeleteAttachment={async (attachment) => {
                if (attachment.isPending || !attachment.id || attachment.id <= 0 || !attachment.fileUniqueno) {
                  if (attachment.localUrl) {
                    URL.revokeObjectURL(attachment.localUrl);
                  }
                  setAttachments((prev) => prev.filter((a) => a.id !== attachment.id));
                  setIsStateChanged(true);
                  return;
                }

                documentCacheRef.current.remove({
                  id: attachment.id,
                  fileUniqueno: attachment.fileUniqueno,
                });
                setDeletedAttachmentIds((prev) =>
                  prev.includes(attachment.id) ? prev : [...prev, attachment.id]
                );
                setAttachments((prev) => prev.filter((a) => a.id !== attachment.id));
                setIsStateChanged(true);
                toast.info("Attachment will be removed when you save the order");
              }}
              onDownloadAttachment={async (attachment) => {
                if (!attachment.fileUniqueno || formData.OrderID <= 0) {
                  throw new Error("Attachment is not available for download yet");
                }
                const cached = documentCacheRef.current.get({
                  id: attachment.id,
                  fileUniqueno: attachment.fileUniqueno,
                });
                await OrderService.DownloadOrderAttachment({
                  orderId: formData.OrderID,
                  fileUniqueno: attachment.fileUniqueno,
                  name: attachment.name,
                  uploadFile: attachment.uploadFile,
                  cachedBlobUrl: cached?.blobUrl,
                });
              }}
              onViewAttachment={handleOpenDocumentViewer}
            />

            <CommentsSection
              comments={comments}
              onChange={(next) => {
                setComments(next);
                if (!(effectiveOrderId > 0)) setIsStateChanged(true);
              }}
              persistContext={
                effectiveOrderId > 0
                  ? {
                      entityType: "CustomerOrder",
                      entityId: effectiveOrderId,
                      entityLabel:
                        formData.PONumber > 0
                          ? `Customer Order CO-${formData.PONumber}`
                          : `Customer Order #${effectiveOrderId}`,
                      linkPath: `/orders/customer?open=${effectiveOrderId}`,
                    }
                  : null
              }
            />
          </div>

          <div className="form-actions">
            <button type="button" className="btn-cancel" onClick={handleCancel}>
              Cancel
            </button>
            {canSave && (
            <button type="submit" className="btn-submit" disabled={loading}>
              {loading ? "Saving..." : "Save"}
            </button>
            )}
          </div>
        </form>
      </div>


      {/* Text Editor Popup */}
      {showTextEditorPopup && editingField && (
        <TextEditorPopup
          title={editingField.field === "PartName" ? "Part Description" : "Notes"}
          value={editingField.value}
          onSave={(value) => {
            handleDetailChange(editingField.index, editingField.field, value);
            setShowTextEditorPopup(false);
            setEditingField(null);
          }}
          onClose={() => {
            setShowTextEditorPopup(false);
            setEditingField(null);
          }}
        />
      )}

      {/* Job Order Slideout */}
      {showJobOrderSlideout && (
        <Suspense fallback={null}>
          <JobOrderSlideout
            jobOrderId={selectedJobOrderId}
            onClose={async () => {
              setShowJobOrderSlideout(false);
              setSelectedJobOrderId(0);
              const id = formData.OrderID > 0 ? formData.OrderID : orderId;
              if (id > 0) {
                await loadOrder(id);
              }
            }}
            onSaved={async () => {
              const id = formData.OrderID > 0 ? formData.OrderID : orderId;
              if (id > 0) {
                await loadOrder(id);
              }
            }}
          />
        </Suspense>
      )}

      {showCreateCustomer && (
        <Suspense fallback={null}>
          <CustomerMasterSlideout
            customerId={0}
            initialValues={customerCreateInitialValues}
            onSaved={async (id) => {
              await loadCustomers();
              await handleCustomerChange(id);
              setUnmatchedCustomerDraft(null);
              setUnmatchedCustomerHint("");
              setCustomerCreateInitialValues(null);
              setShowCreateCustomer(false);
            }}
            onClose={() => {
              setShowCreateCustomer(false);
              setCustomerCreateInitialValues(null);
            }}
          />
        </Suspense>
      )}

      {showExtractionSlideout && isNew
        ? createPortal(
            <DocumentExtractionSlideout
              kind="customerOrder"
              session={extractionSession}
              onSessionChange={setExtractionSession}
              onClose={() => setShowExtractionSlideout(false)}
              customers={customers.map((c) => ({
                customer_id: c.customer_id,
                company_name: c.company_name,
                customercode: c.customercode,
              }))}
              hostHasExistingLines={formHasMeaningfulLines(formData.Details as any)}
              onImport={handleExtractionImport}
            />,
            document.body
          )
        : null}

      {/* Shipping Modal */}
      {showShippingModal && selectedShippingItems.length > 0 && (
        <ShippingModal
          isOpen={showShippingModal}
          onClose={() => {
            setShowShippingModal(false);
            setSelectedShippingItems([]);
          }}
          orderId={orderId}
          shippableItems={shippableItems}
          selectedItems={selectedShippingItems}
          onShipmentCreated={handleShipmentCreated}
        />
      )}

      {viewShipmentId > 0 && createPortal(
        <div
          style={{ position: "fixed", inset: 0, zIndex: 1100 }}
          onClick={(e) => e.stopPropagation()}
        >
          <CustomerShipmentDetailModal
            isOpen
            shipmentId={viewShipmentId}
            onClose={(refresh) => {
              setViewShipmentId(0);
              if (refresh) {
                reloadOrderFromServer();
              }
            }}
            onShipmentDeleted={() => {
              listNeedsRefreshRef.current = true;
            }}
          />
        </div>,
        document.body
      )}

      {viewInvoiceId > 0 && createPortal(
        <div
          style={{ position: "fixed", inset: 0, zIndex: 1100 }}
          onClick={(e) => e.stopPropagation()}
        >
          <CustomerInvoiceDetailModal
            isOpen
            invoiceId={viewInvoiceId}
            onClose={(refresh) => {
              setViewInvoiceId(0);
              if (refresh) {
                reloadOrderFromServer();
              }
            }}
            onPaymentComplete={() => {
              listNeedsRefreshRef.current = true;
              reloadOrderFromServer();
            }}
            onInvoiceDeleted={() => {
              listNeedsRefreshRef.current = true;
            }}
          />
        </div>,
        document.body
      )}

      {/* Invoice Modal */}
      {showInvoiceModal && selectedInvoiceItems.length > 0 && (
        <InvoiceModal
          isOpen={showInvoiceModal}
          onClose={() => {
            setShowInvoiceModal(false);
            setSelectedInvoiceItems([]);
          }}
          orderId={orderId}
          invoiceableItems={invoiceableItems}
          selectedItems={selectedInvoiceItems}
          onInvoiceCreated={handleInvoiceCreated}
        />
      )}

      <CopyFromPastOrderDialog
        isOpen={showCopyDialog}
        customerId={formData.CustomerID}
        customerName={formData.CustomerName}
        excludeOrderId={effectiveOrderId}
        orderDate={formData.OrderDate}
        locationId={
          formData.LocationId && formData.LocationId > 0
            ? formData.LocationId
            : Number(localStorage.getItem("locationId") || 0) || undefined
        }
        existingPartNos={existingLines.map((d) => d.PartNo || "")}
        hasExistingLines={existingLines.length > 0}
        canReplace={existingLines.every((d) => d.ID <= 0)}
        onCancel={() => setShowCopyDialog(false)}
        onConfirm={handleCopyFromPastOrder}
      />

      {/* Deletion Impact Dialog */}
      <DeletionImpactDialog
        isOpen={showDeletionDialog}
        entityName={`Customer Order #${formData.PONumber || orderId}`}
        impact={deletionImpact}
        onConfirm={confirmDeletion}
        onCancel={() => {
          setShowDeletionDialog(false);
          setDeletionImpact(null);
        }}
        onDeleteDependency={handleDeleteDependency}
        onRefreshImpact={refreshDeletionImpact}
        onDeleteAll={handleDeleteAll}
        isLoading={loading}
      />

      <SendDocumentEmailDialog
        open={showEmailDialog}
        kind="order"
        documentId={effectiveOrderId}
        documentLabel={
          formData.PONumber > 0
            ? formData.PONumber < 1000
              ? `CO#${formData.PONumber + 999}`
              : `CO#${formData.PONumber}`
            : undefined
        }
        onClose={() => setShowEmailDialog(false)}
      />
    </div>
  );
};

// Text Editor Popup Component
interface TextEditorPopupProps {
  title: string;
  value: string;
  onSave: (value: string) => void;
  onClose: () => void;
}

// Text Editor Popup Component
interface TextEditorPopupProps {
  title: string;
  value: string;
  onSave: (value: string) => void;
  onClose: () => void;
}

const TextEditorPopup: React.FC<TextEditorPopupProps> = ({ title, value, onSave, onClose }) => {
  const [textValue, setTextValue] = useState(value);

  useEffect(() => {
    setTextValue(value);
  }, [value]);

  const handleSave = () => {
    onSave(textValue);
  };

  const handleDismiss = () => {
    if (confirmDiscardChanges(textValue !== value)) onClose();
  };

  return (
    <div className="text-editor-popup-overlay" onClick={(e) => { e.stopPropagation(); handleDismiss(); }}>
      <div className="text-editor-popup" onClick={(e) => e.stopPropagation()}>
        <div className="text-editor-popup-header">
          <h3>{title}</h3>
          <button type="button" className="btn-close" onClick={handleDismiss}>
            ×
          </button>
        </div>
        <div className="text-editor-popup-content">
          <textarea
            className="form-input"
            style={{
              width: "100%",
              minHeight: "200px",
              resize: "vertical",
              padding: "0.75rem",
              fontFamily: "inherit",
            }}
            value={textValue}
            onChange={(e) => setTextValue(e.target.value)}
            placeholder={`Enter ${title.toLowerCase()}`}
            autoFocus
          />
        </div>
        <div className="text-editor-popup-footer">
          <button type="button" className="btn-cancel" onClick={handleDismiss}>
            Cancel
          </button>
          <button type="button" className="btn-submit" onClick={handleSave}>
            Save
          </button>
        </div>
      </div>
    </div>
  );
};

export default CustomerOrderSlideout;
