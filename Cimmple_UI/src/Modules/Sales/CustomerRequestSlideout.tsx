import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import AttachmentUploadSection, {
  ModuleAttachment,
} from "../../Common/Components/AttachmentUploadSection";
import {
  CustomerRequestAttachment,
  CustomerRequestDetail,
  CustomerRequestMaster,
  CustomerRequestService,
} from "../../Common/Services/CustomerRequestService";
import { useHistory } from "react-router-dom";
import "./CustomerRequestSlideout.scss";

const REQUEST_ATTACHMENT_EXTENSIONS = [
  "pdf", "png", "jpg", "jpeg", "gif", "bmp", "webp", "tif", "tiff",
  "dwg", "dxf", "step", "stp", "igs", "iges",
  "doc", "docx", "xls", "xlsx", "csv", "txt", "rtf",
  "ppt", "pptx", "msg", "eml",
];

const REQUEST_MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

const toModuleAttachment = (a: CustomerRequestAttachment): ModuleAttachment => ({
  id: a.id,
  name: a.name,
  size: a.size,
  fileUniqueno: a.fileUniqueno,
  uploadFile: a.uploadFile,
  fileUrl: a.fileUrl || a.uploadFile,
  fileCode: a.fileCode,
  createdBy: a.createdBy,
  contentType: a.contentType,
});

interface Props {
  requestId: number;
  onClose: (refresh?: boolean) => void;
}

const CustomerRequestSlideout: React.FC<Props> = ({ requestId, onClose }) => {
  const history = useHistory();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [request, setRequest] = useState<CustomerRequestMaster | null>(null);
  const [details, setDetails] = useState<CustomerRequestDetail[]>([]);
  const [comment, setComment] = useState("");
  const [internalOnly, setInternalOnly] = useState(false);
  const [matches, setMatches] = useState<any[]>([]);
  const [portalUser, setPortalUser] = useState<any>(null);
  const [attachments, setAttachments] = useState<ModuleAttachment[]>([]);

  const load = async () => {
    setLoading(true);
    try {
      const data = await CustomerRequestService.getById(requestId);
      setRequest(data);
      setAttachments((data.attachments || []).map(toModuleAttachment));
      setDetails((data.details || []).map((d: any) => ({
        id: d.id,
        itemNo: d.itemNo,
        description: d.description,
        partRef: d.partRef,
        qty: d.qty,
        unit: d.unit,
        notes: d.notes,
        productId: d.productId,
      })));
      if (data.portalUserId) {
        const suggest = await CustomerRequestService.suggestMatches(data.portalUserId);
        setPortalUser(suggest.portalUser);
        setMatches(suggest.matches || []);
      }
    } catch (e: any) {
      toast.error(e?.response?.data?.error || e.message || "Failed to load request");
      onClose(false);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (requestId > 0) load();
  }, [requestId]);

  const parseComments = (): any[] => {
    try {
      return JSON.parse(request?.commentsJson || "[]");
    } catch {
      return [];
    }
  };

  const handleAddComment = async () => {
    if (!request || !comment.trim()) return;
    const storage = JSON.parse(localStorage.getItem("storage") || "{}");
    const next = [
      ...parseComments(),
      {
        id: `c-${Date.now()}`,
        text: comment.trim(),
        author: storage.userName || "ERP",
        createdAt: new Date().toISOString(),
        isInternal: internalOnly,
      },
    ];
    try {
      const res = await CustomerRequestService.saveComments(request.requestId, JSON.stringify(next));
      setRequest({ ...request, commentsJson: res.commentsJson || JSON.stringify(next) });
      setComment("");
      toast.success("Comment saved");
    } catch (e: any) {
      toast.error(e?.response?.data?.error || "Failed to save comment");
    }
  };

  const handleLink = async (customerId: number) => {
    if (!request?.portalUserId) return;
    setSaving(true);
    try {
      await CustomerRequestService.linkCustomer(request.portalUserId, customerId);
      toast.success("Customer linked");
      await load();
    } catch (e: any) {
      toast.error(e?.response?.data?.error || "Link failed");
    } finally {
      setSaving(false);
    }
  };

  const handleCreateCustomer = async () => {
    if (!request?.portalUserId) return;
    setSaving(true);
    try {
      const res = await CustomerRequestService.createCustomerFromPortalUser(
        request.portalUserId,
        request.companyName || portalUser?.portalCompanyName
      );
      const customerId = res?.customerId as number | undefined;
      toast.success("Customer created — complete the record");
      onClose(true);
      if (customerId && customerId > 0) {
        history.push(`/masters/customer?open=${customerId}`);
      } else {
        await load();
      }
    } catch (e: any) {
      toast.error(e?.response?.data?.error || "Create customer failed");
    } finally {
      setSaving(false);
    }
  };

  const handleCarveQuote = async () => {
    if (!request) return;
    setSaving(true);
    try {
      const res = await CustomerRequestService.createQuotationFromRequest(request.requestId);
      toast.success(`Draft CQ#${res.poNumber} created`);
      onClose(true);
      history.push(`/quotations/customer?open=${res.quotationId}`);
    } catch (e: any) {
      toast.error(e?.response?.data?.error || "Could not create quotation");
    } finally {
      setSaving(false);
    }
  };

  const handleAcceptQuote = async () => {
    if (!request?.quotationId) return;
    setSaving(true);
    try {
      await CustomerRequestService.acceptQuotation(request.quotationId);
      toast.success("Quotation marked Accepted");
      await load();
    } catch (e: any) {
      toast.error(e?.response?.data?.error || "Accept failed");
    } finally {
      setSaving(false);
    }
  };

  if (loading || !request) {
    return (
      <div className="customer-request-slideout-overlay">
        <div className="customer-request-slideout">
          <div className="page-loading"><div className="loading-spinner" /></div>
        </div>
      </div>
    );
  }

  const comments = parseComments();

  return (
    <div className="customer-request-slideout-overlay" onClick={() => onClose(false)}>
      <div className="customer-request-slideout" onClick={(e) => e.stopPropagation()}>
        <div className="crs-header">
          <div>
            <h2>CR#{request.requestId}</h2>
            <p>{request.title}</p>
          </div>
          <button type="button" className="btn-close" onClick={() => onClose(false)} />
        </div>

        <div className="crs-body">
          <section>
            <h3>Summary</h3>
            <div className="crs-grid">
              <div><label>Status</label><div>{request.status}</div></div>
              <div><label>Company</label><div>{request.companyName || "-"}</div></div>
              <div><label>Contact</label><div>{request.contactName || "-"}</div></div>
              <div><label>Email</label><div>{request.contactEmail || "-"}</div></div>
              <div><label>Customer</label><div>{request.customerId ? `ID ${request.customerId}` : "Unmatched"}</div></div>
              <div><label>Quotation</label><div>{request.quotationId ? `Linked #${request.quotationId}` : "-"}</div></div>
            </div>
            {request.description && <p className="crs-desc">{request.description}</p>}
          </section>

          <section>
            <h3>Line items</h3>
            <table className="crs-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Description</th>
                  <th>Part ref</th>
                  <th>Qty</th>
                  <th>Unit</th>
                </tr>
              </thead>
              <tbody>
                {details.map((d, i) => (
                  <tr key={i}>
                    <td>{i + 1}</td>
                    <td>{d.description}</td>
                    <td>{d.partRef || "-"}</td>
                    <td>{d.qty}</td>
                    <td>{d.unit || "EA"}</td>
                  </tr>
                ))}
                {details.length === 0 && (
                  <tr><td colSpan={5}>No lines</td></tr>
                )}
              </tbody>
            </table>
          </section>

          <section>
            <h3>Attachments</h3>
            <AttachmentUploadSection
              attachments={attachments}
              orderId={request.requestId}
              disabled={saving}
              maxFileSizeBytes={REQUEST_MAX_UPLOAD_BYTES}
              acceptedExtensions={REQUEST_ATTACHMENT_EXTENSIONS}
              onAttachmentsChange={setAttachments}
              onUploadFiles={async (files) => {
                const added: ModuleAttachment[] = [];
                for (const file of files) {
                  const uploaded = await CustomerRequestService.uploadAttachment(
                    request.requestId,
                    file
                  );
                  added.push(toModuleAttachment(uploaded));
                }
                setAttachments((prev) => [...prev, ...added]);
                toast.success(
                  files.length === 1
                    ? "Attachment uploaded"
                    : `${files.length} attachments uploaded`
                );
              }}
              onDeleteAttachment={async (attachment) => {
                if (!window.confirm(`Remove ${attachment.name}?`)) return;
                if (attachment.isPending || !attachment.id || attachment.id <= 0) {
                  if (attachment.localUrl) URL.revokeObjectURL(attachment.localUrl);
                  setAttachments((prev) => prev.filter((a) => a.id !== attachment.id));
                  return;
                }
                await CustomerRequestService.deleteAttachment(attachment.id);
                setAttachments((prev) => prev.filter((a) => a.id !== attachment.id));
                toast.success("Attachment removed");
              }}
              onDownloadAttachment={async (attachment) => {
                if (!attachment.id || attachment.id <= 0) {
                  throw new Error("Attachment is not available for download yet");
                }
                await CustomerRequestService.downloadAttachment(
                  attachment.id,
                  attachment.name
                );
              }}
            />
          </section>

          <section>
            <h3>Match customer</h3>
            {!request.customerId && (
              <div className="crs-actions">
                <button type="button" className="btn btn-primary" disabled={saving} onClick={handleCreateCustomer}>
                  Create new customer
                </button>
              </div>
            )}
            <ul className="crs-matches">
              {matches.map((m) => (
                <li key={m.customer_id}>
                  <div>
                    <strong>{m.company_name}</strong> ({m.customercode}) — score {m.score}
                    <div className="muted">{(m.reasons || []).join(", ")}</div>
                  </div>
                  {!request.customerId && (
                    <button type="button" className="btn btn-sm btn-outline-primary" disabled={saving} onClick={() => handleLink(m.customer_id)}>
                      Link
                    </button>
                  )}
                </li>
              ))}
              {matches.length === 0 && <li className="muted">No suggested matches</li>}
            </ul>
          </section>

          <section>
            <h3>Discussion</h3>
            <div className="crs-comments">
              {comments.map((c) => (
                <div key={c.id} className={`crs-comment ${c.isInternal ? "internal" : ""}`}>
                  <div className="meta">
                    <strong>{c.author}</strong>
                    {c.isInternal && <span className="badge">Internal</span>}
                    <span>{c.createdAt ? new Date(c.createdAt).toLocaleString() : ""}</span>
                  </div>
                  <div>{c.text}</div>
                </div>
              ))}
            </div>
            <textarea
              className="form-control"
              rows={3}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Add a comment…"
            />
            <label className="crs-internal">
              <input type="checkbox" checked={internalOnly} onChange={(e) => setInternalOnly(e.target.checked)} />
              Internal only (hidden from customer)
            </label>
            <button type="button" className="btn btn-secondary" onClick={handleAddComment}>Post comment</button>
          </section>
        </div>

        <div className="crs-footer">
          <button type="button" className="btn btn-light" onClick={() => onClose(true)}>Close</button>
          {request.quotationId && request.status !== "QuoteAccepted" && request.status !== "Ordered" && (
            <button type="button" className="btn btn-outline-success" disabled={saving} onClick={handleAcceptQuote}>
              Mark quote accepted
            </button>
          )}
          {request.quotationId && (
            <button
              type="button"
              className="btn btn-outline-primary"
              onClick={() => history.push(`/quotations/customer?open=${request.quotationId}`)}
            >
              Open quotation
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary"
            disabled={saving || !request.customerId}
            onClick={handleCarveQuote}
            title={!request.customerId ? "Link or create a customer first" : "Create draft CQ from this request"}
          >
            Create quotation
          </button>
        </div>
      </div>
    </div>
  );
};

export default CustomerRequestSlideout;
