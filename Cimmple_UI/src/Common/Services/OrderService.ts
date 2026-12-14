import Instense from "./Axios-config";
import { formatDateOnlyFromApi, toDateOnlyApiString } from "../Utils/Formatting";
import { appendFilesToFormData, postMultipart } from "./FileUploadHelper";
import { DuplicateResult, toDuplicateResult } from "../Utils/documentDuplication";

export interface OrderAttachment {
  id: number;
  name: string;
  size: number;
  fileUrl?: string;
  fileUniqueno?: number;
  uploadFile?: string;
  pageNo?: string;
  createdBy?: number;
  isPending?: boolean;
  localUrl?: string;
  file?: File;
  fileCode?: string;
  contentType?: string;
}

export interface OrderComment {
  id: number;
  text: string;
  createdAt: string;
  createdBy: string;
  mentionedUserIds?: number[];
}

export interface CopySourceOrder {
  orderId: number;
  orderNumber: number;
  orderDate: string;
  status: string;
  totalAmount: number;
  lineCount: number;
}

export interface CopySourceLine {
  itemNo: number;
  partNo: string;
  partName: string;
  unit: string;
  qtyOrdered: number;
  /** Unit price on the source order. */
  lastPrice: number;
  /** Product master price, when the part is linked to a product with a price set. */
  currentPrice: number | null;
  discount: number;
  discountType: "Percent" | "Amount";
  productId?: number;
  /** The source line was linked to a product that no longer exists. */
  productMissing: boolean;
  notes: string;
  /** Days between order date and due date on the source line (or product lead time). */
  leadDays: number;
}

export interface OrderMaster {
  orderID: number;
  orderNumber: number;
  customerID: number;
  customerCode: string;
  customerName: string;
  orderDate: string;
  totalAmount: number;
  status: string;
  quotationId?: number;
  quotationNo?: string;
  locationId?: number;
  Attachments?: OrderAttachment[];
  Comments?: OrderComment[];
}

export interface OrderDetail {
  id: number;
  itemNo: number;
  partName: string;
  partNo: string;
  dueDate: string;
  jobNumber: string;
  jobDesc: string;
  qtyOrdered: number;
  unit: string;
  unitPrice: number;
  jobPriority: number;
  discount: number;
  productId?: number;
  leadTime: string;
  notes: string;
  shippedQty: number;
  shippingStatus: string;
  invoicedQty: number;
  invoiceStatus: string;
}

export interface OrderMasterReq {
  OrderID: number;
  Tenantid: number;
  CustomerID: number;
  CustomerCode: string;
  PONumber: number;
  CustomerName: string;
  Address: string;
  CustomerPoNumber: string;
  OrderDate: string;
  TotalAmount: number;
  UserId: number;
  UserToken: number;
  Status: string;
  ShippingInstructions: string;
  ExternalCustomerPO: string;
  ExternalOrderDate?: string;
  BuyerName: string;
  QuotationId?: number;
  QuotationNo?: string;
  LocationId?: number;
  Details: OrderDetailReq[];
  Attachments?: OrderAttachment[];
  DeletedAttachmentIds?: number[];
  Comments?: OrderComment[];
}

export interface OrderDetailReq {
  ID: number;
  ItemNo: number;
  PartName: string;
  PartNo: string;
  DueDate: string;
  JobNumber: string;
  JobDesc: string;
  QtyOrdered: number;
  Unit: string;
  UnitPrice: number;
  JobPriority: number;
  Discount: number;
  DiscountType?: "Percent" | "Amount";
  ProductId?: number;
  LeadTime: string;
  Notes: string;
  ShippedQty: number;
  ShippingStatus: string;
  InvoicedQty: number;
  InvoiceStatus: string;
  FulfillmentMethod?: "Make" | "Buy" | string;
  VendorQuotationId?: number | null;
  VendorOrderId?: number | null;
}

export class OrderService {
  public static GetOrders = async (
    request: { tenantid: number; locationId?: number }
  ): Promise<OrderMaster[] | null> => {
    // Use the tenantid from request if provided, otherwise fall back to localStorage
    let tenantID = request.tenantid || 0;
    
    // If still 0, try localStorage
    if (tenantID === 0) {
      const storage = JSON.parse(localStorage.getItem("storage") || "{}");
      tenantID = storage?.tenantID || 0;
    }
    
    // For development: if tenantID is not set, use a default value
    if (tenantID === 0 && process.env.NODE_ENV === 'development') {
      tenantID = 1; // Default tenant ID for development
    }

    const url = `/Order/GetOrders`;
    const params: Record<string, number> = { tenantid: tenantID };
    if (request.locationId && request.locationId > 0) {
      params.locationId = request.locationId;
    }
    return Instense.get(url, { params }).then((response) => {
      const result = response.data.result as OrderMaster[];
      return result;
    });
  };

  public static GetOrderById = async (
    orderId: number
  ): Promise<OrderMasterReq | null> => {
    // Get tenantID from localStorage
    const storage = JSON.parse(localStorage.getItem("storage") || "{}");
    let tenantID = storage?.tenantID || 0;
    
    // For development: if tenantID is not set, use a default value
    if (tenantID === 0 && process.env.NODE_ENV === 'development') {
      tenantID = 1; // Default tenant ID for development
    }

    const url = `/Order/GetOrderById`;
    return Instense.get(url, {
      params: { orderId, tenantId: tenantID },
    }).then((response) => {
      const result = response.data.result as any;
      
      // Format dates (calendar parts only — no timezone shift)
      const formatDate = (dateStr: string | null | undefined): string =>
        formatDateOnlyFromApi(dateStr);

      return {
        OrderID: result.orderID,
        Tenantid: tenantID,
        CustomerID: result.customerID,
        CustomerCode: result.customerCode || "",
        PONumber: result.poNumber || 0,
        CustomerName: result.customerName || "",
        Address: result.address || "",
        CustomerPoNumber: result.customerPoNumber || "",
        OrderDate: formatDate(result.orderDate),
        TotalAmount: result.totalAmount || 0,
        UserId: result.userId || 0,
        UserToken: result.userToken || 0,
        Status: result.status || "Draft",
        ShippingInstructions: result.shippingInstructions || "",
        ExternalCustomerPO: result.externalCustomerPO || "",
        ExternalOrderDate: result.externalOrderDate ? formatDate(result.externalOrderDate) : undefined,
        BuyerName: result.buyerName || "",
        QuotationId: result.quotationId,
        QuotationNo: result.quotationNo || "",
        LocationId: result.locationId,
        Attachments: (() => {
          if (Array.isArray(result.attachments) && result.attachments.length > 0) {
            return result.attachments.map((a: any) => ({
              id: a.id || a.Id || 0,
              name: a.name || a.Name || "",
              size: a.size || a.Size || 0,
              fileUrl: a.fileUrl || a.FileUrl || a.uploadFile || a.UploadFile || "",
              fileUniqueno: a.fileUniqueno || a.FileUniqueno || 0,
              uploadFile: a.uploadFile || a.UploadFile || a.fileUrl || a.FileUrl || "",
              pageNo: a.pageNo || a.PageNo || "0",
              createdBy: a.createdBy || a.CreatedBy || 0,
            }));
          } else if (Array.isArray(result.Attachments) && result.Attachments.length > 0) {
            return result.Attachments.map((a: any) => ({
              id: a.id || a.Id || 0,
              name: a.name || a.Name || "",
              size: a.size || a.Size || 0,
              fileUrl: a.fileUrl || a.FileUrl || a.uploadFile || a.UploadFile || "",
              fileUniqueno: a.fileUniqueno || a.FileUniqueno || 0,
              uploadFile: a.uploadFile || a.UploadFile || a.fileUrl || a.FileUrl || "",
              pageNo: a.pageNo || a.PageNo || "0",
              createdBy: a.createdBy || a.CreatedBy || 0,
            }));
          }
          return [];
        })(),
        Comments: Array.isArray(result.comments) && result.comments.length > 0
          ? result.comments.map((c: any) => ({
              id: c.id || c.Id || 0,
              text: c.text || c.Text || "",
              createdAt: c.createdAt || c.CreatedAt || new Date().toISOString(),
              createdBy: c.createdBy || c.CreatedBy || "User",
            }))
          : (Array.isArray(result.Comments) && result.Comments.length > 0
            ? result.Comments.map((c: any) => ({
                id: c.id || c.Id || 0,
                text: c.text || c.Text || "",
                createdAt: c.createdAt || c.CreatedAt || new Date().toISOString(),
                createdBy: c.createdBy || c.CreatedBy || "User",
              }))
            : []),
        Details: (result.details || []).map((d: any) => ({
          ID: d.id || 0,
          ItemNo: d.itemNo || 0,
          PartName: d.partName || "",
          PartNo: d.partNo || "",
          DueDate: formatDate(d.dueDate),
          JobNumber: d.jobNumber || "",
          JobDesc: d.jobDesc || "",
          QtyOrdered: d.qtyOrdered || 0,
          Unit: d.unit || "",
          UnitPrice: d.unitPrice || 0,
          JobPriority: d.jobPriority || 0,
          Discount: d.discount || 0,
          DiscountType: d.discountType === "Amount" ? "Amount" : "Percent",
          ProductId: d.productId,
          LeadTime: d.leadTime || "",
          Notes: d.notes || "",
          ShippedQty: d.shippedQty || 0,
          ShippingStatus: d.shippingStatus || "Not Started",
          InvoicedQty: d.invoicedQty || 0,
          InvoiceStatus: d.invoiceStatus || "Not Invoiced",
          FulfillmentMethod: d.fulfillmentMethod === "Buy" ? "Buy" : "Make",
          VendorQuotationId: d.vendorQuotationId || null,
          VendorOrderId: d.vendorOrderId || null,
        }))
      } as OrderMasterReq;
    });
  };

  public static SaveOrder = async (
    request: OrderMasterReq,
    newFiles?: File[]
  ): Promise<{
    id: number;
    poNumber?: number;
    message: string;
    attachments?: OrderAttachment[];
  }> => {
    const storage = JSON.parse(localStorage.getItem("storage") || "{}");
    let tenantID = storage?.tenantID || 0;
    
    // For development: if tenantID is not set, use a default value
    if (tenantID === 0 && process.env.NODE_ENV === 'development') {
      tenantID = 1; // Default tenant ID for development
    }

    request.Tenantid = tenantID;

    // Convert date strings to date-only yyyy-MM-dd (no timezone shift)
    const convertDate = (dateStr: string): string => toDateOnlyApiString(dateStr);

    // Existing attachments only (no pending File blobs in JSON). New files go in multipart.
    const existingAttachments = (request.Attachments || []).filter(
      (a) => !(a as any).isPending && !(a as any).file
    );

    const payload: any = {
      OrderID: request.OrderID || 0,
      Tenantid: request.Tenantid || tenantID,
      CustomerID: request.CustomerID || 0,
      CustomerCode: request.CustomerCode || "",
      PONumber: request.PONumber || 0,
      CustomerName: request.CustomerName || "",
      Address: request.Address || "",
      CustomerPoNumber: request.CustomerPoNumber || "",
      OrderDate: convertDate(request.OrderDate),
      TotalAmount: request.TotalAmount || 0,
      UserId: request.UserId || 0,
      UserToken: request.UserToken || 0,
      Status: request.Status || "Draft",
      ShippingInstructions: request.ShippingInstructions || "",
      ExternalCustomerPO: request.ExternalCustomerPO || "",
      ExternalOrderDate: request.ExternalOrderDate ? convertDate(request.ExternalOrderDate) : null,
      BuyerName: request.BuyerName || "",
      QuotationId: request.QuotationId || null,
      QuotationNo: request.QuotationNo || "",
      LocationId: request.LocationId || null,
      Details: (request.Details || []).map(d => ({
        ID: d.ID || 0,
        ItemNo: d.ItemNo || 0,
        PartName: d.PartName || "",
        PartNo: d.PartNo || "",
        DueDate: convertDate(d.DueDate || d.LeadTime || ""),
        JobNumber: d.JobNumber || "",
        JobDesc: d.JobDesc || "",
        QtyOrdered: d.QtyOrdered || 0,
        Unit: d.Unit || "",
        UnitPrice: d.UnitPrice || 0,
        JobPriority: d.JobPriority || 0,
        Discount: d.Discount || 0,
        DiscountType: d.DiscountType === "Amount" ? "Amount" : "Percent",
        ProductId: d.ProductId || null,
        LeadTime: d.LeadTime || "",
        Notes: d.Notes || "",
        FulfillmentMethod: d.FulfillmentMethod === "Buy" ? "Buy" : "Make",
        VendorQuotationId: d.VendorQuotationId || null,
        VendorOrderId: d.VendorOrderId || null,
      })),
      Attachments: existingAttachments.map(a => ({
        Id: Math.floor(a.id || 0),
        Name: a.name || "",
        Size: a.size || 0,
        FileUrl: a.fileUrl || a.uploadFile || "",
        FileUniqueno: a.fileUniqueno || 0,
        UploadFile: a.uploadFile || a.fileUrl || "",
        PageNo: a.pageNo || "0",
        CreatedBy: a.createdBy || 0,
      })),
      DeletedAttachmentIds: request.DeletedAttachmentIds || [],
      Comments: (request.Comments || []).map(c => ({
        Id: Math.floor(c.id || 0),
        Text: c.text || "",
        CreatedAt: c.createdAt || new Date().toISOString(),
        CreatedBy: c.createdBy || "User",
        MentionedUserIds: Array.isArray(c.mentionedUserIds)
          ? c.mentionedUserIds.filter((id) => Number(id) > 0).map((id) => Number(id))
          : undefined,
      }))
    };

    const cleanPayload = JSON.parse(JSON.stringify(payload, (key, value) => {
      if (value === undefined) {
        return null;
      }
      return value;
    }));

    const formData = new FormData();
    formData.append("formField", JSON.stringify(cleanPayload));
    appendFilesToFormData(formData, newFiles || []);

    const url = `/Order/SaveOrder`;
    return postMultipart<{ result?: any }>(url, formData).then((responseData) => {
      const result = responseData.result;
      if (result && result.id) {
        return {
          id: result.id,
          poNumber: result.poNumber,
          message: result.message || "Order saved successfully",
          attachments: Array.isArray(result.attachments)
            ? result.attachments.map((a: any) => ({
                id: a.id || a.Id || 0,
                name: a.name || a.Name || "",
                size: a.size || a.Size || 0,
                fileUrl: a.fileUrl || a.FileUrl || a.uploadFile || a.UploadFile || "",
                fileUniqueno: a.fileUniqueno || a.FileUniqueno || 0,
                uploadFile: a.uploadFile || a.UploadFile || "",
                pageNo: a.pageNo || a.PageNo || "0",
                createdBy: a.createdBy || a.CreatedBy || 0,
              }))
            : undefined,
        };
      }
      return { id: request.OrderID || 0, message: "Order saved successfully" };
    });
  };

  public static OrderSaveFile = async (
    orderId: number,
    files: File[]
  ): Promise<OrderAttachment[]> => {
    const storage = JSON.parse(localStorage.getItem("storage") || "{}");
    let tenantID = storage?.tenantID || 0;
    if (tenantID === 0 && process.env.NODE_ENV === "development") {
      tenantID = 1;
    }

    const formData = new FormData();
    appendFilesToFormData(formData, files);
    formData.append(
      "formField",
      JSON.stringify({
        OrderId: orderId,
        OrderID: orderId,
        TenantId: tenantID,
        TenantID: tenantID,
        Tenantid: tenantID,
      })
    );
    formData.append("orderId", String(orderId));
    formData.append("tenantId", String(tenantID));

    const url = `/Order/OrderSaveFile`;
    return postMultipart<{ result?: { attachments?: any[] } }>(url, formData).then((data) => {
      const result = data.result;
      const attachments = result?.attachments || [];
      return attachments.map((a: any) => ({
        id: a.id || a.Id || 0,
        name: a.name || a.Name || "",
        size: a.size || a.Size || 0,
        fileUrl: a.fileUrl || a.FileUrl || a.uploadFile || a.UploadFile || "",
        fileUniqueno: a.fileUniqueno || a.FileUniqueno || 0,
        uploadFile: a.uploadFile || a.UploadFile || "",
        pageNo: a.pageNo || a.PageNo || "0",
        createdBy: a.createdBy || a.CreatedBy || 0,
      }));
    });
  };

  public static OrderGetFile = async (request: {
    orderId: number;
    fileUniqueno: number;
    signal?: AbortSignal;
  }): Promise<{ blob: Blob; contentType: string; fileName?: string }> => {
    const storage = JSON.parse(localStorage.getItem("storage") || "{}");
    let tenantID = storage?.tenantID || 0;
    if (tenantID === 0 && process.env.NODE_ENV === "development") {
      tenantID = 1;
    }

    const url = `/Order/OrderGetFile`;
    return Instense.get(url, {
      params: {
        orderId: request.orderId,
        fileUniqueno: request.fileUniqueno,
        tenantId: tenantID,
        download: false,
      },
      responseType: "blob",
      signal: request.signal,
    }).then((response: any) => {
      const blob: Blob = response.data;
      const headerType =
        (response.headers && (response.headers["content-type"] || response.headers["Content-Type"])) ||
        "";
      const contentType =
        (typeof headerType === "string" && headerType.split(";")[0].trim()) ||
        blob.type ||
        "application/octet-stream";
      const fileNameHeader =
        response.headers?.["x-file-name"] || response.headers?.["X-File-Name"] || undefined;
      return { blob, contentType, fileName: fileNameHeader };
    });
  };

  public static DownloadOrderAttachment = async (request: {
    orderId: number;
    fileUniqueno: number;
    name: string;
    uploadFile?: string;
    cachedBlobUrl?: string;
  }): Promise<void> => {
    if (request.cachedBlobUrl) {
      const link = document.createElement("a");
      link.href = request.cachedBlobUrl;
      link.setAttribute("download", request.name);
      link.click();
      return;
    }

    const storage = JSON.parse(localStorage.getItem("storage") || "{}");
    let tenantID = storage?.tenantID || 0;
    if (tenantID === 0 && process.env.NODE_ENV === "development") {
      tenantID = 1;
    }

    const url = `/Order/OrderGetFile`;
    return Instense.get(url, {
      params: {
        orderId: request.orderId,
        fileUniqueno: request.fileUniqueno,
        tenantId: tenantID,
        download: true,
      },
      responseType: "blob",
    }).then((response: any) => {
      const blobUrl = window.URL.createObjectURL(response.data);
      const link = document.createElement("a");
      link.href = blobUrl;
      link.setAttribute("download", request.name);
      link.click();
      window.URL.revokeObjectURL(blobUrl);
    });
  };

  public static CheckOrderDeletionImpact = async (
    orderId: number
  ): Promise<any> => {
    const storage = JSON.parse(localStorage.getItem("storage") || "{}");
    let tenantID = storage?.tenantID || 0;
    
    // For development: if tenantID is not set, use a default value
    if (tenantID === 0 && process.env.NODE_ENV === 'development') {
      tenantID = 1; // Default tenant ID for development
    }

    const url = `/Order/CheckOrderDeletionImpact`;
    return Instense.get(url, {
      params: { orderId, tenantId: tenantID },
    }).then((response) => {
      return response.data;
    });
  };

  public static DuplicateOrder = async (
    orderId: number
  ): Promise<DuplicateResult> => {
    const storage = JSON.parse(localStorage.getItem("storage") || "{}");
    let tenantID = storage?.tenantID || 0;
    if (tenantID === 0 && process.env.NODE_ENV === "development") {
      tenantID = 1;
    }

    const url = `/Order/DuplicateOrder`;
    return Instense.post(url, null, {
      params: { orderId, tenantId: tenantID },
    }).then((response) => toDuplicateResult(response.data.result, "Order duplicated successfully"));
  };

  public static GetRecentOrdersByCustomer = async (
    customerId: number,
    excludeOrderId = 0,
    options?: { locationId?: number }
  ): Promise<CopySourceOrder[]> => {
    const storage = JSON.parse(localStorage.getItem("storage") || "{}");
    let tenantID = storage?.tenantID || 0;
    if (tenantID === 0 && process.env.NODE_ENV === "development") {
      tenantID = 1;
    }

    const locationId = options?.locationId && options.locationId > 0 ? options.locationId : undefined;

    return Instense.get(`/Order/GetRecentOrdersByCustomer`, {
      params: {
        tenantId: tenantID,
        customerId,
        ...(excludeOrderId > 0 ? { excludeOrderId } : {}),
        ...(locationId ? { locationId } : {}),
      },
    }).then((response) => {
      const result = response.data?.result;
      if (!Array.isArray(result)) return [];
      return result.map((o: any) => ({
        orderId: o.orderId || o.OrderId || 0,
        orderNumber: o.orderNumber || o.OrderNumber || 0,
        orderDate: o.orderDate || o.OrderDate || "",
        status: o.status || o.Status || "Draft",
        totalAmount: o.totalAmount ?? o.TotalAmount ?? 0,
        lineCount: o.lineCount || o.LineCount || 0,
      }));
    });
  };

  public static GetOrderLinesForCopy = async (
    orderId: number
  ): Promise<{ orderId: number; orderNumber: number; orderDate: string; lines: CopySourceLine[] }> => {
    const storage = JSON.parse(localStorage.getItem("storage") || "{}");
    let tenantID = storage?.tenantID || 0;
    if (tenantID === 0 && process.env.NODE_ENV === "development") {
      tenantID = 1;
    }

    return Instense.get(`/Order/GetOrderLinesForCopy`, {
      params: { tenantId: tenantID, orderId },
    }).then((response) => {
      const result = response.data?.result;
      if (!result) {
        return { orderId, orderNumber: 0, orderDate: "", lines: [] };
      }
      return {
        orderId: result.orderId || orderId,
        orderNumber: result.orderNumber || 0,
        orderDate: result.orderDate || "",
        lines: Array.isArray(result.lines)
          ? result.lines.map((l: any) => ({
              itemNo: l.itemNo || 0,
              partNo: l.partNo || "",
              partName: l.partName || "",
              unit: l.unit || "EA",
              qtyOrdered: l.qtyOrdered || 0,
              lastPrice: l.lastPrice || 0,
              currentPrice: l.currentPrice ?? null,
              discount: l.discount || 0,
              discountType: l.discountType === "Amount" ? "Amount" : "Percent",
              productId: l.productId ?? undefined,
              productMissing: !!l.productMissing,
              notes: l.notes || "",
              leadDays: l.leadDays || 0,
            }))
          : [],
      };
    });
  };

  public static DeleteOrder = async (
    orderId: number
  ): Promise<any> => {
    const storage = JSON.parse(localStorage.getItem("storage") || "{}");
    let tenantID = storage?.tenantID || 0;
    
    // For development: if tenantID is not set, use a default value
    if (tenantID === 0 && process.env.NODE_ENV === 'development') {
      tenantID = 1; // Default tenant ID for development
    }

    const url = `/Order/DeleteOrder`;
    return Instense.delete(url, {
      params: { orderId, tenantId: tenantID },
    }).then((response) => {
      const result = response.data.result;
      return result;
    });
  };
}

export {};


