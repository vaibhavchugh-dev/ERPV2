import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import MasterListPage from "../../Common/Components/MasterListPage/MasterListPage";
import { CustomerRequestMaster, CustomerRequestService } from "../../Common/Services/CustomerRequestService";
import { formatDateOnlyFromApi } from "../../Common/Utils/Formatting";
import CustomerRequestSlideout from "./CustomerRequestSlideout";
import "./CustomerRequests.scss";

const CustomerRequests: React.FC = () => {
  const [rows, setRows] = useState<CustomerRequestMaster[]>([]);
  const [loading, setLoading] = useState(false);
  const [statusFilter, setStatusFilter] = useState("all");
  const [showSlideout, setShowSlideout] = useState(false);
  const [selectedId, setSelectedId] = useState(0);
  const [portalPath, setPortalPath] = useState<string | null>(null);
  const [portalHint, setPortalHint] = useState("");

  const load = async () => {
    setLoading(true);
    try {
      const data = await CustomerRequestService.list(statusFilter === "all" ? undefined : statusFilter);
      setRows(Array.isArray(data) ? data : []);
    } catch (e: any) {
      toast.error(e?.response?.data?.error || e.message || "Failed to load requests");
      setRows([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [statusFilter]);

  useEffect(() => {
    CustomerRequestService.portalInfo()
      .then((info) => {
        setPortalPath(info.portalPath);
        setPortalHint(info.message || "");
      })
      .catch(() => {
        setPortalPath(null);
      });
  }, []);

  const columns = [
    { key: "requestId", label: "Request #", sortable: true, render: (v: any) => <span className="entity-number">CR#{v}</span> },
    { key: "title", label: "Title", sortable: true },
    { key: "companyName", label: "Company", sortable: true },
    { key: "contactEmail", label: "Email", sortable: true },
    {
      key: "customerId",
      label: "Customer",
      sortable: true,
      render: (v: any) => (v ? <span className="badge badge-success">Linked</span> : <span className="badge badge-warning">Unmatched</span>),
    },
    {
      key: "status",
      label: "Status",
      sortable: true,
      render: (v: any) => <span className="badge badge-secondary">{v || "-"}</span>,
    },
    {
      key: "updatedUtc",
      label: "Updated",
      sortable: true,
      render: (v: any) => formatDateOnlyFromApi(v, true) || "-",
    },
    {
      key: "quotationId",
      label: "CQ",
      sortable: false,
      render: (v: any) => (v ? `CQ linked` : "-"),
    },
  ];

  return (
    <div className="customer-requests">
      {(portalPath || portalHint) && (
        <div className="customer-requests-portal-banner">
          {portalPath ? (
            <>
              <span>Customer portal (shared by all customers &amp; prospects for this shop): </span>
              <a href={portalPath} target="_blank" rel="noopener noreferrer">{window.location.origin}{portalPath}</a>
            </>
          ) : (
            <span>{portalHint}</span>
          )}
        </div>
      )}
      <MasterListPage
        title="Customer Requests"
        columns={columns as any}
        data={rows as any}
        loading={loading}
        onRowClick={(row) => {
          setSelectedId((row as CustomerRequestMaster).requestId);
          setShowSlideout(true);
        }}
        searchPlaceholder="Search requests..."
        emptyMessage="No customer requests yet"
        getRowId={(row) => (row as CustomerRequestMaster).requestId}
        filters={[
          {
            label: "Status",
            value: statusFilter,
            onChange: setStatusFilter,
            options: [
              { value: "all", label: "All statuses" },
              { value: "Submitted", label: "Submitted" },
              { value: "InDiscussion", label: "In discussion" },
              { value: "Quoted", label: "Quoted" },
              { value: "QuoteAccepted", label: "Quote accepted" },
              { value: "Ordered", label: "Ordered" },
              { value: "Cancelled", label: "Cancelled" },
            ],
          },
        ]}
      />
      {showSlideout && (
        <CustomerRequestSlideout
          requestId={selectedId}
          onClose={(refresh) => {
            setShowSlideout(false);
            setSelectedId(0);
            if (refresh) load();
          }}
        />
      )}
    </div>
  );
};

export default CustomerRequests;
