using System;
using System.Collections.Generic;
using System.ComponentModel.DataAnnotations;

namespace CimmpleAPI.Data.Models
{
    public static class CustomerRequestStatus
    {
        public const string Submitted = "Submitted";
        public const string InDiscussion = "InDiscussion";
        public const string Quoted = "Quoted";
        public const string QuoteAccepted = "QuoteAccepted";
        public const string Ordered = "Ordered";
        public const string Cancelled = "Cancelled";
    }

    public class CustomerRequest
    {
        [Key]
        public int RequestId { get; set; }
        public int TenantId { get; set; }
        public int? LocationId { get; set; }
        /// <summary>Null until ERP links or creates a CustomerMaster row.</summary>
        public int? CustomerId { get; set; }
        public int PortalUserId { get; set; }
        public string Status { get; set; } = CustomerRequestStatus.Submitted;
        public string Title { get; set; } = "";
        public string? Description { get; set; }
        public string? CompanyName { get; set; }
        public string? ContactName { get; set; }
        public string? ContactEmail { get; set; }
        public DateTime? DesiredDate { get; set; }
        public DateTime CreatedUtc { get; set; }
        public DateTime UpdatedUtc { get; set; }
        /// <summary>Latest carved quotation (CQ OrderID).</summary>
        public int? QuotationId { get; set; }
        public int? CustomerOrderId { get; set; }
        public string? AttachmentsJson { get; set; }
        public string? CommentsJson { get; set; }

        public virtual ICollection<CustomerRequestDetail> Details { get; set; } = new List<CustomerRequestDetail>();
    }

    public class CustomerRequestDetail
    {
        [Key]
        public int Id { get; set; }
        public int RequestId { get; set; }
        public int ItemNo { get; set; }
        public string Description { get; set; } = "";
        public string? PartRef { get; set; }
        public decimal Qty { get; set; }
        public string? Unit { get; set; }
        public string? Notes { get; set; }
        public int? ProductId { get; set; }
        public int TenantId { get; set; }

        public virtual CustomerRequest? Request { get; set; }
    }

    public class CustomerRequestAttachment
    {
        [Key]
        public int Id { get; set; }
        public int RequestId { get; set; }
        public string Name { get; set; } = "";
        public int Size { get; set; }
        public int FileUniqueno { get; set; }
        public string UploadFile { get; set; } = "";
        public int TenantId { get; set; }
        public string? FileCode { get; set; }
        public int CreatedBy { get; set; }
    }
}
