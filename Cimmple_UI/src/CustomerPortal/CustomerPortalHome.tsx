import React, { useEffect, useState } from "react";
import { Form } from "react-bootstrap";
import { toast } from "react-toastify";
import AttachmentUploadSection, {
  ModuleAttachment,
} from "../Common/Components/AttachmentUploadSection";
import { AuthService } from "../Common/Services/AuthService";
import {
  CustomerRequestAttachment,
  CustomerRequestDetail,
  CustomerRequestMaster,
  CustomerRequestService,
} from "../Common/Services/CustomerRequestService";
import {
  getPendingFiles,
  revokeLocalAttachmentUrls,
} from "../Common/Services/FileUploadHelper";
import "./CustomerPortal.scss";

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
  tenantCode: string;
}

const emptyLine = (): CustomerRequestDetail => ({
  description: "",
  partRef: "",
  qty: 1,
  unit: "EA",
  notes: "",
});

const statusBadgeClass = (status?: string): string => {
  switch ((status || "").trim()) {
    case "Submitted":
      return "badge badge-info";
    case "InDiscussion":
      return "badge badge-warning";
    case "Quoted":
      return "badge badge-primary";
    case "QuoteAccepted":
    case "Ordered":
      return "badge badge-success";
    case "Cancelled":
      return "badge badge-danger";
    default:
      return "badge badge-secondary";
  }
};

const formatStatusLabel = (status?: string): string => {
  if (!status) return "-";
  return status.replace(/([a-z])([A-Z])/g, "$1 $2");
};

const CustomerPortalHome: React.FC<Props> = ({ tenantCode }) => {
  const storage = JSON.parse(localStorage.getItem("customerStorage") || "{}");
  const [requests, setRequests] = useState<CustomerRequestMaster[]>([]);
  const [selectedId, setSelectedId] = useState(0);
  const [detail, setDetail] = useState<CustomerRequestMaster | null>(null);
  const [linkedQuote, setLinkedQuote] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [desiredDate, setDesiredDate] = useState("");
  const [lines, setLines] = useState<CustomerRequestDetail[]>([emptyLine()]);
  const [comment, setComment] = useState("");
  const [createAttachments, setCreateAttachments] = useState<ModuleAttachment[]>([]);
  const [detailAttachments, setDetailAttachments] = useState<ModuleAttachment[]>([]);

  const loadList = async () => {
    setLoading(true);
    try {
      const data = await CustomerRequestService.list();
      setRequests(Array.isArray(data) ? data : []);
    } catch (e: any) {
      toast.error(e?.response?.data?.error || "Failed to load requests");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadList();
  }, []);

  const openRequest = async (id: number) => {
    setSelectedId(id);
    setCreating(false);
    setDetailLoading(true);
    try {
      const data = await CustomerRequestService.getById(id);
      setDetail(data);
      setDetailAttachments((data.attachments || []).map(toModuleAttachment));
      const q = await CustomerRequestService.getLinkedQuotation(id);
      setLinkedQuote(q);
    } catch (e: any) {
      toast.error(e?.response?.data?.error || "Failed to open request");
    } finally {
      setDetailLoading(false);
    }
  };

  const closeDetail = () => {
    setSelectedId(0);
    setDetail(null);
    setLinkedQuote(null);
    setDetailAttachments([]);
    setComment("");
  };

  const startCreate = () => {
    revokeLocalAttachmentUrls(createAttachments);
    closeDetail();
    setCreating(true);
    setTitle("");
    setDescription("");
    setDesiredDate("");
    setLines([emptyLine()]);
    setCreateAttachments([]);
  };

  const updateLine = (idx: number, patch: Partial<CustomerRequestDetail>) => {
    setLines((prev) => prev.map((line, i) => (i === idx ? { ...line, ...patch } : line)));
  };

  const removeLine = (idx: number) => {
    setLines((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== idx)));
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      toast.error("Title is required");
      return;
    }
    const validLines = lines.filter((l) => l.description.trim());
    if (validLines.length === 0) {
      toast.error("Add at least one line with a description");
      return;
    }
    setSubmitting(true);
    try {
      const res = await CustomerRequestService.save({
        requestId: 0,
        title: title.trim(),
        description,
        desiredDate: desiredDate ? new Date(`${desiredDate}T00:00:00`).toISOString() : null,
        details: validLines.map((l, i) => ({
          ...l,
          itemNo: i + 1,
          description: l.description.trim(),
          partRef: l.partRef?.trim() || "",
          unit: l.unit?.trim() || "EA",
          notes: l.notes?.trim() || "",
          qty: Number(l.qty) > 0 ? Number(l.qty) : 1,
        })),
      });

      const pendingFiles = getPendingFiles(createAttachments);
      let uploadFailures = 0;
      for (const file of pendingFiles) {
        try {
          await CustomerRequestService.uploadAttachment(res.requestId, file);
        } catch {
          uploadFailures += 1;
        }
      }
      revokeLocalAttachmentUrls(createAttachments);
      setCreateAttachments([]);

      if (uploadFailures > 0) {
        toast.warning(
          `Request submitted, but ${uploadFailures} attachment${uploadFailures === 1 ? "" : "s"} failed to upload`
        );
      } else {
        toast.success(
          pendingFiles.length > 0
            ? "Request submitted with attachments"
            : "Request submitted"
        );
      }
      setCreating(false);
      await loadList();
      await openRequest(res.requestId);
    } catch (err: any) {
      toast.error(err?.response?.data?.error || "Submit failed");
    } finally {
      setSubmitting(false);
    }
  };

  const handleComment = async () => {
    if (!detail || !comment.trim()) return;
    const existing = (() => {
      try {
        return JSON.parse(detail.commentsJson || "[]");
      } catch {
        return [];
      }
    })();
    const next = [
      ...existing,
      {
        id: `c-${Date.now()}`,
        text: comment.trim(),
        author: storage.userName || storage.email || "Customer",
        createdAt: new Date().toISOString(),
        isInternal: false,
      },
    ];
    try {
      const res = await CustomerRequestService.saveComments(detail.requestId, JSON.stringify(next));
      setDetail({ ...detail, commentsJson: res.commentsJson || JSON.stringify(next) });
      setComment("");
      toast.success("Comment posted");
    } catch (e: any) {
      toast.error(e?.response?.data?.error || "Failed to post comment");
    }
  };

  const handleAccept = async () => {
    if (!linkedQuote?.orderID && !linkedQuote?.OrderID) return;
    const qid = linkedQuote.orderID || linkedQuote.OrderID;
    try {
      await CustomerRequestService.acceptQuotation(qid);
      toast.success("Quote accepted");
      await openRequest(selectedId);
      await loadList();
    } catch (e: any) {
      toast.error(e?.response?.data?.error || "Accept failed");
    }
  };

  const logout = () => {
    AuthService.clearCustomerSession();
    window.location.href = `/customer/${tenantCode}/login`;
  };

  const comments = (() => {
    try {
      return JSON.parse(detail?.commentsJson || "[]");
    } catch {
      return [];
    }
  })();

  const quoteStatus = linkedQuote?.status || linkedQuote?.Status || "";
  const quoteTotal = linkedQuote?.totalAmount ?? linkedQuote?.TotalAmount ?? 0;
  const quoteNumber = linkedQuote?.poNumber || linkedQuote?.PONumber;
  const canAcceptQuote =
    !!linkedQuote && quoteStatus !== "Accepted" && quoteStatus !== "Converted";

  return (
    <div className="customer-portal">
      <header className="cp-header">
        <div className="cp-brand">
          <strong>Cimmple</strong>
          <span className="cp-brand-sub">Request portal · {tenantCode}</span>
        </div>
        <div className="cp-header-right">
          <span className="cp-user">{storage.portalCompanyName || storage.userName || storage.email}</span>
          <button type="button" className="btn-secondary btn-sm" onClick={logout}>
            Sign out
          </button>
        </div>
      </header>

      <div className="cp-layout">
        <aside className="cp-list">
          <div className="cp-list-head">
            <h2>Your requests</h2>
            <button type="button" className="btn-primary btn-sm" onClick={startCreate}>
              New request
            </button>
          </div>
          {loading && (
            <div className="page-loading cp-inline-loading">
              <div className="loading-spinner" />
            </div>
          )}
          {!loading && requests.length === 0 && (
            <div className="cp-empty">No requests yet. Create your first requirement request.</div>
          )}
          <ul>
            {requests.map((r) => (
              <li
                key={r.requestId}
                className={selectedId === r.requestId ? "active" : ""}
                onClick={() => openRequest(r.requestId)}
              >
                <div className="cp-list-row-top">
                  <span className="entity-number">CR#{r.requestId}</span>
                  <span className={statusBadgeClass(r.status)}>{formatStatusLabel(r.status)}</span>
                </div>
                <div className="title">{r.title}</div>
                <div className="meta">
                  {r.lineCount != null ? `${r.lineCount} line${r.lineCount === 1 ? "" : "s"}` : ""}
                  {r.createdUtc ? ` · ${new Date(r.createdUtc).toLocaleDateString()}` : ""}
                </div>
              </li>
            ))}
          </ul>
        </aside>

        <main className="cp-main">
          {creating && (
            <Form onSubmit={handleCreate} className="cp-panel cp-form">
              <div className="cp-panel-header">
                <div>
                  <h2>New requirement request</h2>
                  <p className="muted">Describe what you need. Your supplier will follow up with a quotation.</p>
                </div>
              </div>

              <section className="cp-section">
                <h3 className="form-section-title">Request details</h3>
                <div className="cp-form-grid">
                  <Form.Group className="cp-field cp-field-span">
                    <Form.Label>Title</Form.Label>
                    <Form.Control
                      className="form-input"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="Short summary of the requirement"
                      required
                    />
                  </Form.Group>
                  <Form.Group className="cp-field">
                    <Form.Label>Desired date</Form.Label>
                    <Form.Control
                      className="form-input"
                      type="date"
                      value={desiredDate}
                      onChange={(e) => setDesiredDate(e.target.value)}
                    />
                  </Form.Group>
                  <Form.Group className="cp-field cp-field-span">
                    <Form.Label>Description</Form.Label>
                    <Form.Control
                      className="form-textarea"
                      as="textarea"
                      rows={4}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Context, specs, drawings references, delivery notes…"
                    />
                  </Form.Group>
                </div>
              </section>

              <section className="cp-section">
                <h3 className="form-section-title">Attachments</h3>
                <p className="muted cp-attach-hint">
                  Add drawings, PDFs, or specs (DWG, DXF, STEP, PDF, images, Office). Max 25 MB each.
                </p>
                <AttachmentUploadSection
                  attachments={createAttachments}
                  orderId={0}
                  deferUploadUntilSave
                  disabled={submitting}
                  maxFileSizeBytes={REQUEST_MAX_UPLOAD_BYTES}
                  acceptedExtensions={REQUEST_ATTACHMENT_EXTENSIONS}
                  onAttachmentsChange={setCreateAttachments}
                  onDeleteAttachment={async (attachment) => {
                    if (attachment.localUrl) URL.revokeObjectURL(attachment.localUrl);
                    setCreateAttachments((prev) => prev.filter((a) => a.id !== attachment.id));
                  }}
                  onDownloadAttachment={async (attachment) => {
                    if (attachment.localUrl) {
                      const link = document.createElement("a");
                      link.href = attachment.localUrl;
                      link.download = attachment.name;
                      document.body.appendChild(link);
                      link.click();
                      link.remove();
                      return;
                    }
                    throw new Error("File is not available yet");
                  }}
                />
              </section>

              <section className="cp-section">
                <div className="cp-section-head">
                  <h3 className="form-section-title">Line items</h3>
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={() => setLines([...lines, emptyLine()])}
                  >
                    + Add line
                  </button>
                </div>
                <div className="cp-line-editor">
                  <div className="cp-line-editor-head">
                    <span>Description</span>
                    <span>Part ref</span>
                    <span>Qty</span>
                    <span>Unit</span>
                    <span>Notes</span>
                    <span />
                  </div>
                  {lines.map((line, idx) => (
                    <div className="cp-line" key={idx}>
                      <Form.Control
                        className="form-input"
                        placeholder="Item description"
                        value={line.description}
                        onChange={(e) => updateLine(idx, { description: e.target.value })}
                      />
                      <Form.Control
                        className="form-input"
                        placeholder="Optional"
                        value={line.partRef || ""}
                        onChange={(e) => updateLine(idx, { partRef: e.target.value })}
                      />
                      <Form.Control
                        className="form-input"
                        type="number"
                        min={1}
                        value={line.qty}
                        onChange={(e) => updateLine(idx, { qty: Number(e.target.value) || 1 })}
                      />
                      <Form.Control
                        className="form-input"
                        placeholder="EA"
                        value={line.unit || ""}
                        onChange={(e) => updateLine(idx, { unit: e.target.value })}
                      />
                      <Form.Control
                        className="form-input"
                        placeholder="Optional"
                        value={line.notes || ""}
                        onChange={(e) => updateLine(idx, { notes: e.target.value })}
                      />
                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        onClick={() => removeLine(idx)}
                        disabled={lines.length <= 1}
                        title="Remove line"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              </section>

              <div className="cp-form-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => {
                    revokeLocalAttachmentUrls(createAttachments);
                    setCreateAttachments([]);
                    setCreating(false);
                  }}
                >
                  Cancel
                </button>
                <button type="submit" className="btn-primary" disabled={submitting}>
                  {submitting ? "Submitting…" : "Submit request"}
                </button>
              </div>
            </Form>
          )}

          {!creating && !detail && (
            <div className="cp-panel cp-welcome">
              <h2>Welcome</h2>
              <p className="muted">
                Select a request from the list, or start a new requirement request for {tenantCode}.
              </p>
              <button type="button" className="btn-primary" onClick={startCreate}>
                New request
              </button>
            </div>
          )}

          {(detailLoading || detail) && !creating && (
            <div
              className="cp-slideout-overlay"
              onClick={closeDetail}
              role="presentation"
            >
              <div
                className="cp-slideout"
                onClick={(e) => e.stopPropagation()}
                role="dialog"
                aria-modal="true"
                aria-label="Request detail"
              >
          {detailLoading && (
            <div className="cp-slideout-body">
              <div className="page-loading">
                <div className="loading-spinner" />
              </div>
            </div>
          )}

          {!detailLoading && detail && (
            <>
              <div className="cp-slideout-header">
                <div>
                  <div className="cp-detail-kicker">
                    <span className="entity-number">CR#{detail.requestId}</span>
                    <span className={statusBadgeClass(detail.status)}>
                      {formatStatusLabel(detail.status)}
                    </span>
                  </div>
                  <h2>{detail.title}</h2>
                </div>
                <button type="button" className="btn-close" aria-label="Close" onClick={closeDetail} />
              </div>
              <div className="cp-slideout-body cp-detail">

              <section className="cp-section">
                <h3>Summary</h3>
                <div className="cp-summary-grid">
                  <div>
                    <label>Company</label>
                    <div>{detail.companyName || storage.portalCompanyName || "-"}</div>
                  </div>
                  <div>
                    <label>Contact</label>
                    <div>{detail.contactName || storage.userName || "-"}</div>
                  </div>
                  <div>
                    <label>Email</label>
                    <div>{detail.contactEmail || storage.email || "-"}</div>
                  </div>
                  <div>
                    <label>Desired date</label>
                    <div>
                      {detail.desiredDate
                        ? new Date(detail.desiredDate).toLocaleDateString()
                        : "-"}
                    </div>
                  </div>
                  <div>
                    <label>Submitted</label>
                    <div>
                      {detail.createdUtc
                        ? new Date(detail.createdUtc).toLocaleString()
                        : "-"}
                    </div>
                  </div>
                  <div>
                    <label>Quotation</label>
                    <div>
                      {detail.quotationId
                        ? `Linked${quoteNumber ? ` · CQ#${quoteNumber}` : ""}`
                        : "Not yet quoted"}
                    </div>
                  </div>
                </div>
                {detail.description && <p className="cp-desc">{detail.description}</p>}
              </section>

              <section className="cp-section">
                <h3>Line items</h3>
                <table className="cp-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Description</th>
                      <th>Part ref</th>
                      <th>Qty</th>
                      <th>Unit</th>
                      <th>Notes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(detail.details || []).length === 0 && (
                      <tr>
                        <td colSpan={6} className="muted">No line items</td>
                      </tr>
                    )}
                    {(detail.details || []).map((d: any, i: number) => (
                      <tr key={d.id || i}>
                        <td>{d.itemNo || i + 1}</td>
                        <td>{d.description}</td>
                        <td>{d.partRef || "-"}</td>
                        <td>{d.qty}</td>
                        <td>{d.unit || "EA"}</td>
                        <td>{d.notes || "-"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>

              <section className="cp-section">
                <h3>Attachments</h3>
                <p className="muted cp-attach-hint">
                  Drawings and supporting documents for this request.
                </p>
                <AttachmentUploadSection
                  attachments={detailAttachments}
                  orderId={detail.requestId}
                  disabled={
                    detail.status === "Ordered" || detail.status === "Cancelled"
                  }
                  maxFileSizeBytes={REQUEST_MAX_UPLOAD_BYTES}
                  acceptedExtensions={REQUEST_ATTACHMENT_EXTENSIONS}
                  onAttachmentsChange={setDetailAttachments}
                  onUploadFiles={async (files) => {
                    const added: ModuleAttachment[] = [];
                    for (const file of files) {
                      const uploaded = await CustomerRequestService.uploadAttachment(
                        detail.requestId,
                        file
                      );
                      added.push(toModuleAttachment(uploaded));
                    }
                    setDetailAttachments((prev) => [...prev, ...added]);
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
                      setDetailAttachments((prev) =>
                        prev.filter((a) => a.id !== attachment.id)
                      );
                      return;
                    }
                    await CustomerRequestService.deleteAttachment(attachment.id);
                    setDetailAttachments((prev) =>
                      prev.filter((a) => a.id !== attachment.id)
                    );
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

              {linkedQuote && (
                <section className="cp-section">
                  <div className="cp-quote">
                    <div className="cp-quote-main">
                      <div className="cp-quote-kicker">
                        <span className="entity-number">CQ#{quoteNumber}</span>
                        <span className={statusBadgeClass(
                          quoteStatus === "Accepted" || quoteStatus === "Converted"
                            ? "QuoteAccepted"
                            : "Quoted"
                        )}>
                          {quoteStatus || "Quoted"}
                        </span>
                      </div>
                      <h3>Quotation ready for review</h3>
                      <p className="muted">
                        Total{" "}
                        <strong>
                          {typeof quoteTotal === "number"
                            ? quoteTotal.toLocaleString(undefined, {
                                style: "currency",
                                currency: "USD",
                              })
                            : quoteTotal}
                        </strong>
                      </p>
                    </div>
                    {canAcceptQuote && (
                      <button type="button" className="btn-primary" onClick={handleAccept}>
                        Accept quotation
                      </button>
                    )}
                  </div>
                </section>
              )}

              <section className="cp-section">
                <h3>Discussion</h3>
                <div className="cp-comments">
                  {comments.length === 0 && (
                    <div className="cp-empty">No messages yet. Ask a question or add more detail.</div>
                  )}
                  {comments.map((c: any) => (
                    <div key={c.id} className="cp-comment">
                      <div className="meta">
                        <strong>{c.author}</strong>
                        <span>{c.createdAt ? new Date(c.createdAt).toLocaleString() : ""}</span>
                      </div>
                      <div className="cp-comment-body">{c.text}</div>
                    </div>
                  ))}
                </div>
                <Form.Control
                  className="form-textarea"
                  as="textarea"
                  rows={3}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="Ask a question or add details…"
                />
                <div className="cp-form-actions">
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={handleComment}
                    disabled={!comment.trim()}
                  >
                    Post comment
                  </button>
                </div>
              </section>
              </div>
              <div className="cp-slideout-footer">
                <button type="button" className="btn-secondary" onClick={closeDetail}>
                  Close
                </button>
              </div>
            </>
          )}
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
};

export default CustomerPortalHome;
