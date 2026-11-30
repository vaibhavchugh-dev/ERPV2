import Instense from "./Axios-config";

export type InvoiceInboxStatus =
  | "New"
  | "Extracting"
  | "Extracted"
  | "Failed"
  | "NoAttachment"
  | "Converted"
  | "Discarded";

export type InboxDocumentType =
  | "customerQuotation"
  | "customerOrder"
  | "customerInvoice"
  | "vendorQuotation"
  | "vendorOrder"
  | "vendorInvoice";

export interface InvoiceInboxItem {
  id: number;
  locationId: number;
  documentType: InboxDocumentType;
  fromName?: string | null;
  fromEmail?: string | null;
  subject?: string | null;
  fileName?: string | null;
  fileSize: number;
  hasFile: boolean;
  status: InvoiceInboxStatus;
  /** False until someone opens the item in the review screen. */
  isRead?: boolean;
  hasAttachmentExtraction?: boolean;
  hasEmailExtraction?: boolean;
  extractedVendorName?: string | null;
  extractedInvoiceNo?: string | null;
  extractedTotal?: number | null;
  failureReason?: string | null;
  receivedUtc: string;
  vendorInvoiceId?: number | null;
  convertedRecordId?: number | null;
  convertedDocumentNo?: string | null;
}

export const convertedRouteFor = (docType: InboxDocumentType, recordId: number): string => {
  switch (docType) {
    case "customerQuotation":
      return `/quotations/customer?open=${recordId}`;
    case "customerOrder":
      return `/orders/customer?open=${recordId}`;
    case "customerInvoice":
      return `/orders/customer-invoices?open=${recordId}`;
    case "vendorQuotation":
      return `/quotations/vendor?open=${recordId}`;
    case "vendorOrder":
      return `/purchasing/vendor-orders?open=${recordId}`;
    case "vendorInvoice":
    default:
      return `/purchasing/vendor-invoices?open=${recordId}`;
  }
};

export interface InvoiceInboxItemDetail extends InvoiceInboxItem {
  bodyText?: string | null;
  bodyHtml?: string | null;
  /** Serialized extraction result (same shape as /DocumentExtraction). */
  extractionJson?: string | null;
  extractionProvider?: string | null;
  /** Result of the manual "Extract from email" run. */
  emailExtractionJson?: string | null;
  emailExtractionProvider?: string | null;
}

export type InboxExtractionSource = "attachment" | "email";

export interface InvoiceInboxCounts {
  open: number;
  unread: number;
  ready: number;
  processing: number;
  failed: number;
  converted: number;
  discarded: number;
}

export interface InvoiceInboxList {
  items: InvoiceInboxItem[];
  total: number;
  page: number;
  pageSize: number;
  counts: InvoiceInboxCounts;
}

export interface InvoiceInboxAddressEntry {
  code: string;
  documentType: InboxDocumentType;
  label: string;
  shortLabel: string;
  partyGroup: "Customer" | "Vendor" | string;
  description: string;
  address: string | null;
}

export interface InvoiceInboxAddress {
  locationId: number;
  /** Null until InboundMail:Domain is configured on the server. */
  address: string | null;
  domain?: string;
  configured: boolean;
  addresses?: InvoiceInboxAddressEntry[];
}

const errorMessage = (error: any, fallback: string): string => {
  const data = error?.response?.data;
  return (
    data?.message ||
    data?.error ||
    (typeof data === "string" && data ? data : null) ||
    error?.message ||
    fallback
  );
};

export class InvoiceInboxService {
  public static GetList = async (params: {
    status?: string;
    documentType?: string;
    searchTerm?: string;
    locationId?: number;
    page?: number;
    pageSize?: number;
  }): Promise<InvoiceInboxList> => {
    try {
      const response = await Instense.get("/InvoiceInbox/List", { params });
      return response.data.result as InvoiceInboxList;
    } catch (error: any) {
      throw new Error(errorMessage(error, "Failed to load the inbox"));
    }
  };

  public static GetItem = async (id: number): Promise<InvoiceInboxItemDetail> => {
    try {
      const response = await Instense.get(`/InvoiceInbox/Get/${id}`);
      return response.data.result as InvoiceInboxItemDetail;
    } catch (error: any) {
      throw new Error(errorMessage(error, "Failed to load the inbox item"));
    }
  };

  /** The emailed PDF as a blob (auth header required, so it cannot be a plain URL). */
  public static GetFile = async (id: number): Promise<Blob> => {
    try {
      const response = await Instense.get(`/InvoiceInbox/File/${id}`, {
        responseType: "blob",
      });
      return new Blob([response.data], { type: "application/pdf" });
    } catch (error: any) {
      throw new Error(errorMessage(error, "Failed to load the attachment"));
    }
  };

  public static MarkConverted = async (id: number, recordId: number): Promise<void> => {
    try {
      await Instense.post(`/InvoiceInbox/MarkConverted/${id}`, {
        recordId,
        vendorInvoiceId: recordId,
      });
    } catch (error: any) {
      throw new Error(errorMessage(error, "Failed to mark the item as converted"));
    }
  };

  public static MarkRead = async (id: number): Promise<void> => {
    try {
      await Instense.post(`/InvoiceInbox/MarkRead/${id}`);
    } catch (error: any) {
      throw new Error(errorMessage(error, "Failed to mark the item as read"));
    }
  };

  /** Stores a manual extraction run (raw /DocumentExtraction/Extract result) and flips the item to Extracted. */
  public static SaveExtraction = async (
    id: number,
    source: InboxExtractionSource,
    result: unknown,
    provider?: string
  ): Promise<void> => {
    try {
      await Instense.post(`/InvoiceInbox/SaveExtraction/${id}`, { source, result, provider });
    } catch (error: any) {
      throw new Error(errorMessage(error, "Failed to save the extraction"));
    }
  };

  public static Retry = async (id: number): Promise<void> => {
    try {
      await Instense.post(`/InvoiceInbox/Retry/${id}`);
    } catch (error: any) {
      throw new Error(errorMessage(error, "Failed to retry extraction"));
    }
  };

  public static Discard = async (id: number): Promise<void> => {
    try {
      await Instense.post(`/InvoiceInbox/Discard/${id}`);
    } catch (error: any) {
      throw new Error(errorMessage(error, "Failed to discard the item"));
    }
  };

  public static GetAddress = async (locationId?: number): Promise<InvoiceInboxAddress> => {
    try {
      const response = await Instense.get("/InvoiceInbox/Address", {
        params: locationId && locationId > 0 ? { locationId } : undefined,
      });
      return response.data.result as InvoiceInboxAddress;
    } catch (error: any) {
      throw new Error(errorMessage(error, "Failed to load the inbox addresses"));
    }
  };
}
