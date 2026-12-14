import Instense from "./Axios-config";

export interface CustomerRequestDetail {
  id?: number;
  itemNo?: number;
  description: string;
  partRef?: string;
  qty: number;
  unit?: string;
  notes?: string;
  productId?: number | null;
}

export interface CustomerRequestAttachment {
  id: number;
  name: string;
  size: number;
  fileUniqueno?: number;
  uploadFile?: string;
  fileUrl?: string;
  fileCode?: string;
  createdBy?: number;
  contentType?: string;
}

export interface CustomerRequestMaster {
  requestId: number;
  title: string;
  status: string;
  customerId?: number | null;
  companyName?: string;
  contactName?: string;
  contactEmail?: string;
  desiredDate?: string;
  createdUtc?: string;
  updatedUtc?: string;
  quotationId?: number | null;
  customerOrderId?: number | null;
  portalUserId?: number;
  lineCount?: number;
  description?: string;
  locationId?: number | null;
  attachmentsJson?: string;
  attachments?: CustomerRequestAttachment[];
  commentsJson?: string;
  details?: CustomerRequestDetail[];
}

export class CustomerRequestService {
  public static async list(status?: string) {
    const { data } = await Instense.get("/CustomerRequest/List", {
      params: status ? { status } : {},
    });
    return data as CustomerRequestMaster[];
  }

  public static async portalInfo() {
    const { data } = await Instense.get("/CustomerRequest/PortalInfo");
    return data as {
      tenantId: number;
      name: string;
      tenantCode: string | null;
      portalPath: string | null;
      message: string;
    };
  }

  public static async getById(requestId: number) {
    const { data } = await Instense.get("/CustomerRequest/GetById", {
      params: { requestId },
    });
    return data as CustomerRequestMaster;
  }

  public static async save(payload: any) {
    const { data } = await Instense.post("/CustomerRequest/Save", payload);
    return data as { requestId: number; status: string };
  }

  public static async saveComments(requestId: number, commentsJson: string) {
    const { data } = await Instense.post("/CustomerRequest/SaveComments", {
      requestId,
      commentsJson,
    });
    return data;
  }

  public static async suggestMatches(portalUserId: number) {
    const { data } = await Instense.get("/CustomerRequest/SuggestCustomerMatches", {
      params: { portalUserId },
    });
    return data;
  }

  public static async linkCustomer(portalUserId: number, customerId: number) {
    const { data } = await Instense.post("/CustomerRequest/LinkCustomer", {
      portalUserId,
      customerId,
    });
    return data;
  }

  public static async createCustomerFromPortalUser(portalUserId: number, companyName?: string) {
    const { data } = await Instense.post("/CustomerRequest/CreateCustomerFromPortalUser", {
      portalUserId,
      companyName,
    });
    return data;
  }

  public static async createQuotationFromRequest(requestId: number) {
    const { data } = await Instense.post("/CustomerRequest/CreateQuotationFromRequest", {
      requestId,
    });
    return data as { quotationId: number; poNumber: number; requestId: number };
  }

  public static async acceptQuotation(quotationId: number) {
    const { data } = await Instense.post("/CustomerRequest/AcceptQuotation", { quotationId });
    return data;
  }

  public static async getLinkedQuotation(requestId: number) {
    const { data } = await Instense.get("/CustomerRequest/GetLinkedQuotation", {
      params: { requestId },
    });
    return data;
  }

  public static async setLineFulfillment(lines: { orderDetailId: number; fulfillmentMethod: string }[]) {
    const { data } = await Instense.post("/CustomerRequest/SetLineFulfillment", { lines });
    return data;
  }

  public static async createVendorRfqFromOrderLines(customerOrderId: number, orderDetailIds: number[]) {
    const { data } = await Instense.post("/CustomerRequest/CreateVendorRfqFromOrderLines", {
      customerOrderId,
      orderDetailIds,
    });
    return data as { vendorQuotationId: number; poNumber: number; lineCount: number; message: string };
  }

  public static async listAttachments(requestId: number) {
    const { data } = await Instense.get("/CustomerRequest/ListAttachments", {
      params: { requestId },
    });
    return (Array.isArray(data) ? data : []) as CustomerRequestAttachment[];
  }

  public static async uploadAttachment(requestId: number, file: File) {
    const formData = new FormData();
    formData.append("requestId", String(requestId));
    formData.append("file", file);
    const { data } = await Instense.post("/CustomerRequest/UploadAttachment", formData, {
      headers: { "Content-Type": "multipart/form-data" },
    });
    return data as CustomerRequestAttachment;
  }

  public static async deleteAttachment(attachmentId: number) {
    const { data } = await Instense.delete("/CustomerRequest/DeleteAttachment", {
      params: { attachmentId },
    });
    return data;
  }

  public static async downloadAttachment(attachmentId: number, fileName: string) {
    const { data } = await Instense.get("/CustomerRequest/DownloadAttachment", {
      params: { attachmentId },
      responseType: "blob",
    });
    const blob = data as Blob;
    const url = URL.createObjectURL(blob);
    try {
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", fileName || "attachment");
      document.body.appendChild(link);
      link.click();
      link.remove();
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}
