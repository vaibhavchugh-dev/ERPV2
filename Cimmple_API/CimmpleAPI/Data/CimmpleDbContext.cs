using Microsoft.EntityFrameworkCore;
using CimmpleAPI.Data.Models;

namespace CimmpleAPI.Data
{
    public class CimmpleDbContext : DbContext
    {
        public CimmpleDbContext(DbContextOptions<CimmpleDbContext> options) : base(options) { }

        // Master Entities
        public DbSet<CustomerMaster> CustomerMaster { get; set; }
        public DbSet<CustomerContact> CustomerContact { get; set; }
        public DbSet<CustomerBillingAddress> CustomerBillingAddress { get; set; }
        public DbSet<CustomerShippingAddressNew> CustomerShippingAddressNew { get; set; }

        // Vendor master (mirrors Customer master structure)
        public DbSet<VendorMaster> VendorMaster { get; set; }
        public DbSet<VendorContact> VendorContact { get; set; }
        public DbSet<VendorCOAMapping> VendorCOAMapping { get; set; }

        public DbSet<ProductMaster> ProductMaster { get; set; }
        public DbSet<PartBreakupSetup> PartBreakupSetup { get; set; }
        public DbSet<RawMaterialMaster> RawMaterialMaster { get; set; }

        public DbSet<BankMaster> BankMaster { get; set; }
        public DbSet<BankCOAMapping> BankCOAMapping { get; set; }

        public DbSet<ChartofAccounts> ChartofAccounts { get; set; }
        public DbSet<MainGroup> MainGroup { get; set; }
        public DbSet<SubGroup> SubGroup { get; set; }
        public DbSet<SubGroup2> SubGroup2 { get; set; }
        public DbSet<SubGroup3> SubGroup3 { get; set; }
        public DbSet<COARowtitle> COARowtitle { get; set; }

        public DbSet<Location> Locations { get; set; }
        public DbSet<LogoAttachment> LogoAttachment { get; set; }

        public DbSet<WorkstationMaster> WorkstationMaster { get; set; }
        public DbSet<UserWorkstationMapping> UserWorkstationMapping { get; set; }
        public DbSet<gcwConfig> gcwConfig { get; set; }

        public DbSet<NCRCodeMaster> NCRCodeMaster { get; set; }
        public DbSet<NonConformanceReport> NonConformanceReports { get; set; }
        public DbSet<ProcessMaster> ProcessMaster { get; set; }
        public DbSet<PriceBreakdownMaster> PriceBreakdownMaster { get; set; }

        // Generic categorisation (category types + values, shared across modules)
        public DbSet<CategoryType> CategoryType { get; set; }
        public DbSet<CategoryValue> CategoryValue { get; set; }

        // Job Template Entities
        public DbSet<JobTemplateMaster> JobTemplateMaster { get; set; }
        public DbSet<JobTemplateOperation> JobTemplateOperation { get; set; }
        public DbSet<JobTemplateMaterial> JobTemplateMaterial { get; set; }
        public DbSet<JobTemplateCategory> JobTemplateCategory { get; set; }
        public DbSet<JobTemplateAttachment> JobTemplateAttachment { get; set; }

        public DbSet<CreditCardMaster> CreditCardMaster { get; set; }
        public DbSet<EntityMaster> EntityMaster { get; set; }
        
        // Document Management Entities
        public DbSet<Document> Documents { get; set; }
        public DbSet<DocumentVersion> DocumentVersions { get; set; }
        public DbSet<DocumentFile> DocumentFiles { get; set; }
        public DbSet<DocumentCategory> DocumentCategories { get; set; }
        public DbSet<DocumentAccessLog> DocumentAccessLogs { get; set; }

        // Order Entities
        public DbSet<CustomerOrder> CustomerOrder { get; set; }
        public DbSet<CustomerOrderDetails> CustomerOrderDetails { get; set; }
        public DbSet<OrderAttachment> OrderAttachment { get; set; }

        public DbSet<QuotationOrder> QuotationOrder { get; set; }
        public DbSet<QuotationOrderDetails> QuotationOrderDetails { get; set; }
        public DbSet<QuotationOrderAttachment> QuotationOrderAttachment { get; set; }

        public DbSet<CustomerRequest> CustomerRequests { get; set; }
        public DbSet<CustomerRequestDetail> CustomerRequestDetails { get; set; }
        public DbSet<CustomerRequestAttachment> CustomerRequestAttachments { get; set; }

        // Job Order Entities
        public DbSet<JobOrderMaster> JobOrderMaster { get; set; }
        public DbSet<JobMaterialRequirement> JobMaterialRequirement { get; set; }

        public DbSet<VendorOrder> VendorOrders { get; set; }
        public DbSet<VendorOrderDetail> VendorOrderDetails { get; set; }
        public DbSet<VendorOrderAttachment> VendorOrderAttachments { get; set; }
        public DbSet<VendorOrderComment> VendorOrderComments { get; set; }
        public DbSet<VendorReceiving> VendorReceiving { get; set; }
        public DbSet<VendorQuotations> VendorQuotations { get; set; }
        public DbSet<VendorQuotationsDetails> VendorQuotationsDetails { get; set; }

        // Commented out missing vendor RFQ entities to fix compilation errors
        // public DbSet<VendorRFQMaster> VendorRFQMaster { get; set; }
        // public DbSet<VendorRFQDetails> VendorRFQDetails { get; set; }
        // public DbSet<VendorRFQitems> VendorRFQitems { get; set; }

        // Job Entities
        public DbSet<jobMaster> jobMaster { get; set; }
        public DbSet<jobdetails> jobDetails { get; set; }
        public DbSet<jobdetailstatus> jobdetailstatus { get; set; }
        public DbSet<JobTracker> JobTracker { get; set; }
        public DbSet<JobNCR> JobNCR { get; set; }
        public DbSet<JobAttachment> JobAttachment { get; set; }

        // Invoice Entities
        public DbSet<InvoiceMaster> InvoiceMaster { get; set; }
        public DbSet<InvoiceDetail> InvoiceDetail { get; set; }
        public DbSet<VendorInvoiceMaster> VendorInvoiceMaster { get; set; }
        public DbSet<VendorInvoiceDetail> VendorInvoiceDetail { get; set; }
        public DbSet<VendorInvoicing> VendorInvoicing { get; set; }
        public DbSet<Payment> Payment { get; set; }

        public DbSet<Tenant> Tenants { get; set; }
        public DbSet<TenantMasterImport> TenantMasterImports { get; set; }
        public DbSet<SignupRequest> SignupRequests { get; set; }

        // User Entities
        public DbSet<UserDetail> UserDetails { get; set; }
        public DbSet<UserRole> UserRole { get; set; }
        public DbSet<UserInfo> UserInfo { get; set; }
        public DbSet<UserLogin> UserLogin { get; set; }
        public DbSet<UserMapping> UserMapping { get; set; }
        public DbSet<PermissionMaster> PermissionMaster { get; set; }
        public DbSet<PermissionRole> PermissionRole { get; set; }
        public DbSet<SystemSettings> SystemSettings { get; set; }
        public DbSet<UserPasswordHistory> UserPasswordHistory { get; set; }

        public DbSet<CimmpleAPI.Data.Models.Punch.FaceAttendanceLog> FaceAttendanceLog { get; set; }
        public DbSet<CimmpleAPI.Data.Models.Punch.EmployeeFace> EmployeeFace { get; set; }

        // Supporting Entities
        public DbSet<Comment> Comments { get; set; }
        public DbSet<Shipping> Shipping { get; set; }
        public DbSet<ShippingDetails> ShippingDetails { get; set; }
        public DbSet<Inventory> Inventory { get; set; }
        public DbSet<Category> Category { get; set; }
        public DbSet<ProductType> ProductType { get; set; }
        public DbSet<InventoryBalance> InventoryBalance { get; set; }
        public DbSet<InventoryTransaction> InventoryTransaction { get; set; }
        public DbSet<InventoryTransactionType> InventoryTransactionType { get; set; }
        public DbSet<InventoryLot> InventoryLot { get; set; }
        public DbSet<InventoryLotBalance> InventoryLotBalance { get; set; }
        public DbSet<InventoryReservation> InventoryReservation { get; set; }

        // Transaction Entities
        public DbSet<Transactions> Transactions { get; set; }
        public DbSet<Deposits> Deposits { get; set; }
        public DbSet<Withdrawals> Withdrawals { get; set; }
        public DbSet<Transfer> TransferEntries { get; set; }
        public DbSet<JournalEntry> JournalEntries { get; set; }
        public DbSet<JournalDetailsFrom> JournalEntryFrom { get; set; }
        public DbSet<JournalDetailsTo> JournalEntryTo { get; set; }
        public DbSet<TransCoa> TransCoa { get; set; }
        public DbSet<GlAccountingPeriodLock> GlAccountingPeriodLocks { get; set; }
        public DbSet<GlAuditEvent> GlAuditEvents { get; set; }
        public DbSet<AccountingDefaults> AccountingDefaults { get; set; }
        public DbSet<PayrollJournalLink> PayrollJournalLinks { get; set; }
        public DbSet<PaymentTerm> PaymentTerms { get; set; }
        public DbSet<ApApprovalLimit> ApApprovalLimits { get; set; }
        public DbSet<ArReminderLog> ArReminderLogs { get; set; }
        public DbSet<BankReconciliationPeriod> BankReconciliationPeriods { get; set; }
        public DbSet<BankReconciliationPeriodItem> BankReconciliationPeriodItems { get; set; }
        public DbSet<ReportSchedule> ReportSchedules { get; set; }
        public DbSet<Notification> Notifications { get; set; }
        public DbSet<EmailOutbox> EmailOutbox { get; set; }
        public DbSet<InvoiceInboxItem> InvoiceInboxItems { get; set; }
        public DbSet<WorkflowInstance> WorkflowInstances { get; set; }
        public DbSet<WorkflowTask> WorkflowTasks { get; set; }
        public DbSet<WorkflowHandoff> WorkflowHandoffs { get; set; }
        public DbSet<WorkflowEvent> WorkflowEvents { get; set; }
        public DbSet<Conversation> Conversations { get; set; }
        public DbSet<ConversationParticipant> ConversationParticipants { get; set; }
        public DbSet<ConversationMessage> ConversationMessages { get; set; }
        public DbSet<SupportTicket> SupportTickets { get; set; }
        public DbSet<SupportTicketMessage> SupportTicketMessages { get; set; }

        protected override void OnModelCreating(ModelBuilder modelBuilder)
        {
            base.OnModelCreating(modelBuilder);

            // ERP tables live in CimmpleFlow (CimmpleERPDB also has CimmplePay / CimmplePunch).
            modelBuilder.HasDefaultSchema(DbSchema.Flow);

            modelBuilder.Entity<WorkflowInstance>(entity =>
            {
                entity.ToTable("WorkflowInstance");
                entity.Property(e => e.Status).HasMaxLength(32);
                entity.Property(e => e.PrincipalStageCode).HasMaxLength(32);
                entity.HasIndex(e => new { e.TenantId, e.CustomerOrderId })
                    .IsUnique()
                    .HasFilter("[CustomerOrderId] IS NOT NULL");
                entity.HasIndex(e => new { e.TenantId, e.QuotationId })
                    .IsUnique()
                    .HasFilter("[CustomerOrderId] IS NULL AND [QuotationId] IS NOT NULL");
            });

            modelBuilder.Entity<WorkflowTask>(entity =>
            {
                entity.ToTable("WorkflowTask");
                entity.Property(e => e.StageCode).HasMaxLength(32);
                entity.Property(e => e.TaskType).HasMaxLength(64);
                entity.Property(e => e.SourceType).HasMaxLength(64);
                entity.Property(e => e.Status).HasMaxLength(32);
                entity.Property(e => e.Priority).HasMaxLength(32);
                entity.Property(e => e.Blocker).HasMaxLength(500);
                entity.Property(e => e.NextAction).HasMaxLength(500);
                entity.HasIndex(e => new { e.TenantId, e.SourceType, e.SourceId, e.TaskType }).IsUnique();
                entity.HasIndex(e => e.WorkflowInstanceId);
            });

            modelBuilder.Entity<WorkflowHandoff>(entity =>
            {
                entity.ToTable("WorkflowHandoff");
                entity.Property(e => e.Instruction).HasMaxLength(1000);
                entity.Property(e => e.Status).HasMaxLength(32);
                entity.HasIndex(e => e.WorkflowTaskId);
            });

            modelBuilder.Entity<WorkflowEvent>(entity =>
            {
                entity.ToTable("WorkflowEvent");
                entity.Property(e => e.EventType).HasMaxLength(64);
                entity.Property(e => e.Summary).HasMaxLength(500);
                entity.HasIndex(e => new { e.WorkflowInstanceId, e.CreatedAt });
            });
            
            // Configure PriceBreakdownMaster table name
            modelBuilder.Entity<PriceBreakdownMaster>()
                .ToTable("PriceBreakdownMaster");

            modelBuilder.Entity<ProcessMaster>(entity =>
            {
                entity.ToTable("ProcessMaster");
                entity.Property(e => e.ProcessCode).HasMaxLength(50);
                entity.Property(e => e.ProcessName).HasMaxLength(200);
                entity.Property(e => e.ProcessCategory).HasMaxLength(50);
                entity.Property(e => e.ledgercode).HasMaxLength(50);
                entity.Property(e => e.StandardCostPerHour).HasColumnType("decimal(18,2)");
                entity.Property(e => e.IsSystem).HasDefaultValue(false);
                entity.HasIndex(e => new { e.Tenantid, e.ProcessName });
                entity.HasIndex(e => new { e.Tenantid, e.ProcessCode });
            });

            // =============================================
            // CATEGORY CONFIGURATIONS
            // =============================================

            modelBuilder.Entity<CategoryType>(entity =>
            {
                entity.ToTable("CategoryType");
                entity.Property(e => e.Code).HasMaxLength(50);
                entity.Property(e => e.Name).HasMaxLength(100);
                entity.Property(e => e.Description).HasMaxLength(500);
                entity.Property(e => e.AllowUserValues).HasDefaultValue(true);
                entity.Property(e => e.IsActive).HasDefaultValue(true);
                entity.Property(e => e.IsSystem).HasDefaultValue(false);
                entity.HasIndex(e => new { e.Tenantid, e.Name }).IsUnique();
            });

            modelBuilder.Entity<CategoryValue>(entity =>
            {
                entity.ToTable("CategoryValue");
                entity.Property(e => e.Code).HasMaxLength(50);
                entity.Property(e => e.Name).HasMaxLength(150);
                entity.Property(e => e.Description).HasMaxLength(500);
                entity.Property(e => e.IsActive).HasDefaultValue(true);
                entity.Property(e => e.IsSystem).HasDefaultValue(false);
                entity.HasIndex(e => new { e.CategoryTypeId, e.Name }).IsUnique();
                entity.HasIndex(e => new { e.Tenantid, e.CategoryTypeId });
                entity.HasOne(e => e.CategoryType)
                    .WithMany(t => t.Values)
                    .HasForeignKey(e => e.CategoryTypeId)
                    .OnDelete(DeleteBehavior.Cascade);
            });

            // =============================================
            // JOB TEMPLATE CONFIGURATIONS
            // =============================================

            modelBuilder.Entity<JobTemplateMaster>(entity =>
            {
                entity.ToTable("JobTemplateMaster");
                entity.Property(e => e.TemplateCode).HasMaxLength(50);
                entity.Property(e => e.TemplateName).HasMaxLength(200);
                entity.Property(e => e.DefaultMaterial).HasMaxLength(200);
                entity.Property(e => e.MaterialGrade).HasMaxLength(100);
                entity.Property(e => e.RawMaterialSize).HasMaxLength(100);
                entity.Property(e => e.Tool).HasMaxLength(200);
                entity.Property(e => e.Fixture).HasMaxLength(200);
                entity.Property(e => e.Workholding).HasMaxLength(200);
                entity.Property(e => e.Gauge).HasMaxLength(200);
                entity.Property(e => e.InspectionType).HasMaxLength(100);
                entity.Property(e => e.Status).HasDefaultValue(1);
                entity.Property(e => e.Revision).HasDefaultValue(1);
                entity.Property(e => e.IsSystem).HasDefaultValue(false);
                entity.Property(e => e.EstimatedSetupTimeMinutes).HasColumnType("decimal(18,2)");
                entity.Property(e => e.EstimatedCycleTimeMinutes).HasColumnType("decimal(18,2)");
                entity.Property(e => e.EstimatedLabourTimeMinutes).HasColumnType("decimal(18,2)");
                entity.Property(e => e.EstimatedMachineTimeMinutes).HasColumnType("decimal(18,2)");
                entity.HasIndex(e => new { e.Tenantid, e.TemplateCode }).IsUnique();
                entity.HasIndex(e => new { e.Tenantid, e.TemplateName });
                entity.HasIndex(e => new { e.Tenantid, e.Status });
            });

            modelBuilder.Entity<JobTemplateOperation>(entity =>
            {
                entity.ToTable("JobTemplateOperation");
                entity.Property(e => e.IsMandatory).HasDefaultValue(true);
                entity.Property(e => e.QualityCheckRequired).HasDefaultValue(false);
                entity.Property(e => e.SetupTimeMinutes).HasColumnType("decimal(18,2)");
                entity.Property(e => e.CycleTimeMinutes).HasColumnType("decimal(18,2)");
                entity.HasIndex(e => new { e.JobTemplateId, e.SequenceNumber }).IsUnique();
                entity.HasOne(e => e.JobTemplate)
                    .WithMany(t => t.Operations)
                    .HasForeignKey(e => e.JobTemplateId)
                    .OnDelete(DeleteBehavior.Cascade);
            });

            modelBuilder.Entity<JobTemplateMaterial>(entity =>
            {
                entity.ToTable("JobTemplateMaterial");
                entity.Property(e => e.Quantity).HasColumnType("decimal(18,2)");
                entity.Property(e => e.Notes).HasMaxLength(200);
                entity.HasIndex(e => new { e.JobTemplateId, e.SequenceNumber });
                entity.HasOne(e => e.JobTemplate)
                    .WithMany(t => t.Materials)
                    .HasForeignKey(e => e.JobTemplateId)
                    .OnDelete(DeleteBehavior.Cascade);
                entity.HasOne(e => e.Product)
                    .WithMany()
                    .HasForeignKey(e => e.ProductId)
                    .OnDelete(DeleteBehavior.Restrict);
                entity.HasOne(e => e.RawMaterial)
                    .WithMany()
                    .HasForeignKey(e => e.RawMaterialId)
                    .OnDelete(DeleteBehavior.Restrict);
            });

            modelBuilder.Entity<JobTemplateCategory>(entity =>
            {
                entity.ToTable("JobTemplateCategory");
                entity.HasIndex(e => new { e.JobTemplateId, e.CategoryValueId }).IsUnique();
                entity.HasIndex(e => e.CategoryValueId);
                entity.HasOne(e => e.JobTemplate)
                    .WithMany(t => t.Categories)
                    .HasForeignKey(e => e.JobTemplateId)
                    .OnDelete(DeleteBehavior.Cascade);
                // Restrict so a value still in use cannot be deleted out from under a template
                entity.HasOne(e => e.CategoryValue)
                    .WithMany()
                    .HasForeignKey(e => e.CategoryValueId)
                    .OnDelete(DeleteBehavior.Restrict);
            });

            modelBuilder.Entity<JobTemplateAttachment>(entity =>
            {
                entity.ToTable("JobTemplateAttachment");
                entity.Property(e => e.AttachmentType).HasMaxLength(50);
                entity.Property(e => e.FileName).HasMaxLength(255);
                entity.Property(e => e.FileUrl).HasMaxLength(500);
                entity.Property(e => e.ContentType).HasMaxLength(100);
                entity.HasIndex(e => e.JobTemplateId);
                entity.HasOne(e => e.JobTemplate)
                    .WithMany(t => t.Attachments)
                    .HasForeignKey(e => e.JobTemplateId)
                    .OnDelete(DeleteBehavior.Cascade);
            });

            
            // Configure CreditCardMaster table name
            modelBuilder.Entity<CreditCardMaster>(entity =>
            {
                entity.ToTable("CreditCardMaster");
                entity.Property(e => e.COA).HasMaxLength(100).IsRequired(false);
            });
            
            // Configure model relationships and constraints here

            // =============================================
            // VENDOR ORDER CONFIGURATIONS
            // =============================================

            modelBuilder.Entity<VendorOrder>(entity =>
            {
                entity.ToTable("VendorOrders");
                entity.HasKey(e => e.OrderID);
                entity.Property(e => e.MaterialType).HasDefaultValue("Material");
                entity.Property(e => e.OrderType).HasDefaultValue("Vendor");
                // Explicitly configure all string properties to be nullable to handle existing NULL values in database
                entity.Property(e => e.VendorCode).IsRequired(false);
                entity.Property(e => e.VendorName).IsRequired(false);
                entity.Property(e => e.Address).IsRequired(false);
                entity.Property(e => e.VendorPoNumber).IsRequired(false);
                entity.Property(e => e.Status).IsRequired(false);
                entity.Property(e => e.ShippingInstructions).IsRequired(false);
                entity.Property(e => e.ExternalVendorPO).IsRequired(false);
                entity.Property(e => e.BuyerName).IsRequired(false);
                entity.Property(e => e.VendorRefNo).IsRequired(false);
                entity.Property(e => e.OrderType).IsRequired(false);
                entity.Property(e => e.MaterialType).IsRequired(false);
                entity.Property(e => e.QuotationNo).IsRequired(false);
                entity.Property(e => e.AdditionalNotes).IsRequired(false);
            });

            modelBuilder.Entity<VendorOrderDetail>(entity =>
            {
                entity.ToTable("VendorOrderDetails");
                entity.HasKey(e => e.ID);
                // Required fields - must have values
                entity.Property(e => e.JobId).IsRequired();
                entity.Property(e => e.Tenantid).IsRequired();
                entity.Property(e => e.glcode).IsRequired();
                entity.Property(e => e.Received).IsRequired();
                // Map PartName to itemname (required column)
                entity.Property(e => e.PartName).HasColumnName("itemname").IsRequired();
                // Map DueDate property to DueDateString column (if exists)
                entity.Property(e => e.DueDate).HasColumnName("DueDateString").IsRequired(false);
                // Map DueDateDateTime to DueDate (required DateTime column)
                entity.Property(e => e.DueDateDateTime).HasColumnName("DueDate").IsRequired();
                // Required string columns (NOT NULL in database)
                entity.Property(e => e.JobNumber).IsRequired();
                entity.Property(e => e.JobDesc).IsRequired();
                entity.Property(e => e.Unit).IsRequired();
                // Explicitly configure other string properties to be nullable to handle existing NULL values in database
                entity.Property(e => e.PartNo).IsRequired(false);
                entity.Property(e => e.LeadTime).IsRequired(false);
                entity.Property(e => e.Notes).IsRequired(false);
                entity.Property(e => e.ShippingStatus).IsRequired(false);
                entity.Property(e => e.InvoiceStatus).IsRequired(false);
                // Map ProductId to productid column
                entity.Property(e => e.ProductId).HasColumnName("productid");
                entity.Property(e => e.RawMaterialId).HasColumnName("RawMaterialId");
                entity.HasIndex(e => e.RawMaterialId);
                entity.HasOne(d => d.VendorOrder)
                    .WithMany(o => o.VendorOrderDetails)
                    .HasForeignKey(d => d.OrderID);
            });

            modelBuilder.Entity<VendorOrderAttachment>(entity =>
            {
                entity.ToTable("VendorOrderAttachments");
                entity.HasKey(e => e.Id);
                // Explicitly configure all string properties to be nullable to handle existing NULL values in database
                entity.Property(e => e.Name).IsRequired(false);
                entity.Property(e => e.FileUrl).IsRequired(false);
                entity.Property(e => e.UploadFile).IsRequired(false);
                entity.HasOne(a => a.VendorOrder)
                    .WithMany(o => o.VendorOrderAttachments)
                    .HasForeignKey(a => a.OrderID);
            });

            modelBuilder.Entity<VendorOrderComment>(entity =>
            {
                entity.ToTable("VendorOrderComments");
                entity.HasKey(e => e.Id);
                // Explicitly configure all string properties to be nullable to handle existing NULL values in database
                entity.Property(e => e.Text).IsRequired(false);
                entity.Property(e => e.CreatedBy).IsRequired(false);
                entity.HasOne(c => c.VendorOrder)
                    .WithMany(o => o.VendorOrderComments)
                    .HasForeignKey(c => c.OrderID);
            });

            modelBuilder.Entity<VendorReceiving>(entity =>
            {
                entity.ToTable("VendorReceiving");
                entity.HasKey(e => e.ID);
                entity.Property(e => e.VendorOrderDetailID).IsRequired();
                entity.Property(e => e.ReceivedQty).IsRequired();
                entity.Property(e => e.ReceivedDate).IsRequired();
                entity.Property(e => e.ReceivedBy).IsRequired();
                entity.Property(e => e.Tenantid).IsRequired();
                entity.Property(e => e.Notes).IsRequired(false);
                entity.HasOne(r => r.VendorOrderDetail)
                    .WithMany(d => d.VendorReceivings)
                    .HasForeignKey(r => r.VendorOrderDetailID);
            });

            modelBuilder.Entity<VendorInvoicing>(entity =>
            {
                entity.ToTable("VendorInvoicing");
                entity.HasKey(e => e.ID);
                entity.Property(e => e.VendorInvoiceDetailID).IsRequired();
                entity.Property(e => e.VendorOrderDetailID).IsRequired();
                entity.Property(e => e.InvoicedQty).IsRequired();
                entity.Property(e => e.InvoicedDate).IsRequired();
                entity.Property(e => e.InvoicedBy).IsRequired();
                entity.Property(e => e.Tenantid).IsRequired();
                entity.Property(e => e.Notes).IsRequired(false);
                entity.HasOne(i => i.VendorOrderDetail)
                    .WithMany(d => d.VendorInvoicings)
                    .HasForeignKey(i => i.VendorOrderDetailID)
                    .OnDelete(DeleteBehavior.Restrict);
            });

            // =============================================
            // VENDOR QUOTATIONS CONFIGURATIONS
            // =============================================

            modelBuilder.Entity<VendorQuotations>(entity =>
            {
                entity.ToTable("VendorQuotations");
                entity.HasKey(e => e.OrderID);
                // Explicitly configure all string properties to be nullable to handle existing NULL values in database
                entity.Property(e => e.Status).IsRequired(false);
                entity.Property(e => e.VendorName).IsRequired(false);
                entity.Property(e => e.VendorOrderType).IsRequired(false);
                entity.Property(e => e.VendorPoNumber).IsRequired(false);
                entity.Property(e => e.address).IsRequired(false);
                entity.Property(e => e.contactName).IsRequired(false);
                entity.Property(e => e.ship_via).IsRequired(false);
                entity.Property(e => e.shippingInstructions).IsRequired(false);
                entity.Property(e => e.vendorcode).IsRequired(false);
                entity.Property(e => e.AdditionalNotes).IsRequired(false);
                entity.Property(e => e.AttachmentsJson).IsRequired(false);
                entity.Property(e => e.CommentsJson).IsRequired(false);
            });

            modelBuilder.Entity<VendorQuotationsDetails>(entity =>
            {
                entity.ToTable("VendorQuotationsDetails");
                entity.HasKey(e => e.ID);
                // Explicitly configure all string properties to be nullable to handle existing NULL values in database
                entity.Property(e => e.JobDesc).IsRequired(false);
                entity.Property(e => e.JobNumber).IsRequired(false);
                entity.Property(e => e.Received).IsRequired(false);
                entity.Property(e => e.Unit).IsRequired(false);
                entity.Property(e => e.glcode).IsRequired(false);
                entity.Property(e => e.itemname).IsRequired(false);
                entity.Property(e => e.PartNo).IsRequired(false);
                entity.Property(e => e.notes).IsRequired(false);
                entity.Property(e => e.AttachmentsJson).IsRequired(false);
                entity.HasOne(d => d.VendorQuotation)
                    .WithMany(o => o.VendorQuotationsDetails)
                    .HasForeignKey(d => d.OrderID);
            });

            modelBuilder.Entity<CustomerRequest>(entity =>
            {
                entity.ToTable("CustomerRequests");
                entity.HasKey(e => e.RequestId);
                entity.HasIndex(e => new { e.TenantId, e.Status });
                entity.HasIndex(e => new { e.TenantId, e.PortalUserId });
                entity.Property(e => e.Title).HasMaxLength(500);
                entity.Property(e => e.Status).HasMaxLength(32);
                entity.HasMany(e => e.Details)
                    .WithOne(d => d.Request!)
                    .HasForeignKey(d => d.RequestId)
                    .OnDelete(DeleteBehavior.Cascade);
            });

            modelBuilder.Entity<CustomerRequestDetail>(entity =>
            {
                entity.ToTable("CustomerRequestDetails");
                entity.HasKey(e => e.Id);
                entity.Property(e => e.Description).HasMaxLength(1000);
                entity.Property(e => e.PartRef).HasMaxLength(200);
                entity.Property(e => e.Unit).HasMaxLength(50);
            });

            modelBuilder.Entity<CustomerRequestAttachment>(entity =>
            {
                entity.ToTable("CustomerRequestAttachments");
                entity.HasKey(e => e.Id);
            });

            // =============================================
            // DOCUMENT MANAGEMENT CONFIGURATIONS
            // =============================================

            modelBuilder.Entity<Document>(entity =>
            {
                entity.ToTable("Documents");
                entity.HasKey(e => e.Id);
                entity.HasIndex(e => new { e.TenantId, e.IsDeleted, e.IsActive });
                entity.HasIndex(e => new { e.RelatedEntityType, e.RelatedEntityId });
                entity.HasOne(d => d.Category)
                    .WithMany(c => c.Documents)
                    .HasForeignKey(d => d.CategoryId)
                    .OnDelete(DeleteBehavior.SetNull);
                entity.HasOne(d => d.CurrentVersion)
                    .WithMany()
                    .HasForeignKey(d => d.CurrentVersionId)
                    .OnDelete(DeleteBehavior.SetNull);
            });

            modelBuilder.Entity<DocumentVersion>(entity =>
            {
                entity.ToTable("DocumentVersions");
                entity.HasKey(e => e.Id);
                entity.HasIndex(e => new { e.DocumentId, e.VersionNumber }).IsUnique();
                entity.HasIndex(e => e.TenantId);
                entity.HasOne(v => v.Document)
                    .WithMany(d => d.Versions)
                    .HasForeignKey(v => v.DocumentId)
                    .OnDelete(DeleteBehavior.Cascade);
            });

            modelBuilder.Entity<DocumentFile>(entity =>
            {
                entity.ToTable("DocumentFiles");
                entity.HasKey(e => e.Id);
                entity.HasIndex(e => e.TenantId);
                entity.HasOne(f => f.Document)
                    .WithMany(d => d.Files)
                    .HasForeignKey(f => f.DocumentId)
                    .OnDelete(DeleteBehavior.Cascade);
            });

            modelBuilder.Entity<DocumentCategory>(entity =>
            {
                entity.ToTable("DocumentCategories");
                entity.HasKey(e => e.Id);
                entity.HasIndex(e => new { e.CategoryName, e.TenantId }).IsUnique();
            });

            modelBuilder.Entity<DocumentAccessLog>(entity =>
            {
                entity.ToTable("DocumentAccessLog");
                entity.HasKey(e => e.Id);
                entity.HasIndex(e => new { e.DocumentId, e.ActionDate });
                entity.HasIndex(e => e.TenantId);
                entity.HasOne(l => l.Document)
                    .WithMany()
                    .HasForeignKey(l => l.DocumentId)
                    .OnDelete(DeleteBehavior.Cascade);
                entity.HasOne(l => l.Version)
                    .WithMany()
                    .HasForeignKey(l => l.VersionId)
                    .OnDelete(DeleteBehavior.SetNull);
            });

            modelBuilder.Entity<JobMaterialRequirement>(entity =>
            {
                entity.ToTable("JobMaterialRequirement");
                entity.Property(e => e.QuantityNeeded).HasColumnType("decimal(18,2)");
                entity.Property(e => e.Notes).HasMaxLength(200);
                entity.HasIndex(e => e.JobOrderId);
                entity.HasOne(e => e.JobOrder)
                    .WithMany()
                    .HasForeignKey(e => e.JobOrderId)
                    .OnDelete(DeleteBehavior.Cascade);
                entity.HasOne(e => e.Product)
                    .WithMany()
                    .HasForeignKey(e => e.ProductId)
                    .OnDelete(DeleteBehavior.Restrict);
                entity.HasOne(e => e.RawMaterial)
                    .WithMany()
                    .HasForeignKey(e => e.RawMaterialId)
                    .OnDelete(DeleteBehavior.Restrict);
            });

            // =============================================
            // INVENTORY MODULE CONFIGURATIONS
            // =============================================

            modelBuilder.Entity<Location>(entity =>
            {
                entity.ToTable("Locations");
                entity.HasKey(e => e.LocationId);
                entity.HasIndex(e => new { e.TenantId, e.ParentLocationId });
                entity.HasOne(e => e.Parent)
                    .WithMany(e => e.Children)
                    .HasForeignKey(e => e.ParentLocationId)
                    .OnDelete(DeleteBehavior.Restrict);
            });

            modelBuilder.Entity<RawMaterialMaster>(entity =>
            {
                entity.ToTable("RawMaterialMaster");
                entity.HasKey(e => e.Id);
                entity.HasIndex(e => new { e.Tenantid, e.PartNo });
                entity.Property(e => e.IsActive).HasDefaultValue(true);
                entity.HasOne(e => e.ParentRawMaterial)
                    .WithMany()
                    .HasForeignKey(e => e.ParentRawMaterialId)
                    .OnDelete(DeleteBehavior.Restrict);
                entity.HasOne(e => e.DefaultLocation)
                    .WithMany()
                    .HasForeignKey(e => e.DefaultLocationId)
                    .OnDelete(DeleteBehavior.SetNull);
            });

            modelBuilder.Entity<InventoryBalance>(entity =>
            {
                entity.ToTable("InventoryBalance");
                entity.HasKey(e => e.Id);
                entity.HasIndex(e => new { e.ProductId, e.LocationId, e.Tenantid }).HasFilter("[ProductId] IS NOT NULL");
                entity.HasIndex(e => new { e.RawMaterialId, e.LocationId, e.Tenantid }).HasFilter("[RawMaterialId] IS NOT NULL");
                entity.HasIndex(e => e.Tenantid);
                entity.HasOne(e => e.Product)
                    .WithMany()
                    .HasForeignKey(e => e.ProductId)
                    .OnDelete(DeleteBehavior.Restrict);
                entity.HasOne(e => e.RawMaterial)
                    .WithMany()
                    .HasForeignKey(e => e.RawMaterialId)
                    .OnDelete(DeleteBehavior.Restrict);
                entity.HasOne(e => e.Location)
                    .WithMany()
                    .HasForeignKey(e => e.LocationId)
                    .OnDelete(DeleteBehavior.Restrict);
            });

            modelBuilder.Entity<InventoryTransactionType>(entity =>
            {
                entity.ToTable("InventoryTransactionType");
                entity.HasKey(e => e.Id);
                entity.HasIndex(e => e.Code).IsUnique();
            });

            modelBuilder.Entity<InventoryTransaction>(entity =>
            {
                entity.ToTable("InventoryTransaction");
                entity.HasKey(e => e.Id);
                entity.HasIndex(e => new { e.ProductId, e.LocationId, e.TransactionDate });
                entity.HasIndex(e => new { e.RawMaterialId, e.LocationId, e.TransactionDate });
                entity.HasIndex(e => e.Tenantid);
                entity.HasOne(e => e.Product)
                    .WithMany()
                    .HasForeignKey(e => e.ProductId)
                    .OnDelete(DeleteBehavior.Restrict);
                entity.HasOne(e => e.RawMaterial)
                    .WithMany()
                    .HasForeignKey(e => e.RawMaterialId)
                    .OnDelete(DeleteBehavior.Restrict);
                entity.HasOne(e => e.Location)
                    .WithMany()
                    .HasForeignKey(e => e.LocationId)
                    .OnDelete(DeleteBehavior.Restrict);
                entity.HasOne(e => e.TransactionType)
                    .WithMany()
                    .HasForeignKey(e => e.TransactionTypeId)
                    .OnDelete(DeleteBehavior.Restrict);
                entity.HasOne(e => e.Lot)
                    .WithMany()
                    .HasForeignKey(e => e.LotId)
                    .OnDelete(DeleteBehavior.SetNull);
            });

            modelBuilder.Entity<InventoryLot>(entity =>
            {
                entity.ToTable("InventoryLot");
                entity.HasKey(e => e.Id);
                entity.HasIndex(e => new { e.LotNumber, e.Tenantid });
                entity.HasOne(e => e.Product)
                    .WithMany()
                    .HasForeignKey(e => e.ProductId)
                    .OnDelete(DeleteBehavior.Restrict);
                entity.HasOne(e => e.RawMaterial)
                    .WithMany()
                    .HasForeignKey(e => e.RawMaterialId)
                    .OnDelete(DeleteBehavior.Restrict);
            });

            modelBuilder.Entity<InventoryLotBalance>(entity =>
            {
                entity.ToTable("InventoryLotBalance");
                entity.HasKey(e => e.Id);
                entity.HasIndex(e => new { e.LotId, e.LocationId, e.Tenantid }).IsUnique();
                entity.HasOne(e => e.Lot)
                    .WithMany()
                    .HasForeignKey(e => e.LotId)
                    .OnDelete(DeleteBehavior.Cascade);
                entity.HasOne(e => e.Location)
                    .WithMany()
                    .HasForeignKey(e => e.LocationId)
                    .OnDelete(DeleteBehavior.Restrict);
            });

            modelBuilder.Entity<GlAccountingPeriodLock>(entity =>
            {
                entity.ToTable("GlAccountingPeriodLocks");
                entity.HasKey(e => e.Id);
                entity.HasIndex(e => new { e.TenantId, e.PeriodKey }).IsUnique();
            });

            modelBuilder.Entity<GlAuditEvent>(entity =>
            {
                entity.ToTable("GlAuditEvents");
                entity.HasKey(e => e.Id);
                entity.HasIndex(e => new { e.TenantId, e.OccurredUtc });
            });

            modelBuilder.Entity<AccountingDefaults>(entity =>
            {
                entity.ToTable("AccountingDefaults");
                entity.HasKey(e => e.Id);
                entity.HasIndex(e => e.TenantId).IsUnique();
                entity.Property(e => e.CompanyName).HasMaxLength(200);
                entity.Property(e => e.FiscalYearStart).HasMaxLength(10);
                entity.Property(e => e.DefaultCurrency).HasMaxLength(10);
                entity.Property(e => e.TaxRate).HasColumnType("decimal(18,2)");
                entity.Property(e => e.TaxRegistrationNumber).HasMaxLength(50);
            });

            modelBuilder.Entity<PayrollJournalLink>(entity =>
            {
                entity.ToTable("PayrollJournalLink");
                entity.HasKey(e => e.Id);
                entity.Property(e => e.Source).HasMaxLength(32);
                entity.Property(e => e.ExternalRunId).HasMaxLength(64);
                entity.Property(e => e.ProviderName).HasMaxLength(64);
                entity.Property(e => e.ReferenceNumber).HasMaxLength(100);
                entity.Property(e => e.Status).HasMaxLength(32);
                entity.Property(e => e.Description).HasMaxLength(500);
                entity.Property(e => e.TotalDebits).HasColumnType("decimal(18,2)");
                entity.Property(e => e.PaymentAmount).HasColumnType("decimal(18,2)");
                entity.Property(e => e.TaxRemittanceAmount).HasColumnType("decimal(18,2)");
                entity.HasIndex(e => new { e.TenantId, e.ReferenceNumber });
            });

            modelBuilder.Entity<PaymentTerm>(entity =>
            {
                entity.ToTable("PaymentTerm");
                entity.HasKey(e => e.Id);
                entity.Property(e => e.Name).HasMaxLength(100);
                entity.Property(e => e.Description).HasMaxLength(500);
                entity.HasIndex(e => new { e.TenantId, e.Name });
            });

            modelBuilder.Entity<ApApprovalLimit>(entity =>
            {
                entity.ToTable("ApApprovalLimit");
                entity.HasKey(e => e.Id);
                entity.Property(e => e.LimitAmount).HasColumnType("decimal(18,2)");
                entity.HasIndex(e => new { e.TenantId, e.RoleId });
            });

            modelBuilder.Entity<ArReminderLog>(entity =>
            {
                entity.ToTable("ArReminderLog");
                entity.HasKey(e => e.Id);
                entity.Property(e => e.ToEmail).HasMaxLength(255);
                entity.Property(e => e.Status).HasMaxLength(32);
                entity.Property(e => e.Error).HasMaxLength(2000);
                entity.HasIndex(e => new { e.TenantId, e.InvoiceId });
            });

            modelBuilder.Entity<BankReconciliationPeriod>(entity =>
            {
                entity.ToTable("BankReconciliationPeriod");
                entity.HasKey(e => e.Id);
                entity.Property(e => e.BeginningBalance).HasColumnType("decimal(18,2)");
                entity.Property(e => e.EndingBalance).HasColumnType("decimal(18,2)");
                entity.Property(e => e.ClearedBalance).HasColumnType("decimal(18,2)");
                entity.Property(e => e.Status).HasMaxLength(32);
                entity.HasIndex(e => new { e.TenantId, e.BankId, e.StatementDate });
            });

            modelBuilder.Entity<BankReconciliationPeriodItem>(entity =>
            {
                entity.ToTable("BankReconciliationPeriodItem");
                entity.HasKey(e => e.Id);
                entity.HasIndex(e => new { e.PeriodId, e.TransactionId }).IsUnique();
                entity.HasIndex(e => e.TransactionId);
            });

            modelBuilder.Entity<ReportSchedule>(entity =>
            {
                entity.ToTable("ReportSchedule");
                entity.HasKey(e => e.Id);
                entity.Property(e => e.ReportCategory).HasMaxLength(32);
                entity.Property(e => e.ReportType).HasMaxLength(100);
                entity.Property(e => e.ReportName).HasMaxLength(200);
                entity.Property(e => e.DateRange).HasMaxLength(50);
                entity.Property(e => e.Format).HasMaxLength(16);
                entity.Property(e => e.Frequency).HasMaxLength(16);
                entity.Property(e => e.TimeZoneId).HasMaxLength(100);
                entity.Property(e => e.ToEmails).HasMaxLength(1000);
                entity.Property(e => e.CcEmails).HasMaxLength(1000);
                entity.Property(e => e.Subject).HasMaxLength(300);
                entity.Property(e => e.LastRunStatus).HasMaxLength(32);
                entity.Property(e => e.LastRunError).HasMaxLength(2000);
                entity.HasIndex(e => new { e.TenantId, e.IsEnabled, e.NextRunUtc });
                entity.HasIndex(e => new { e.IsEnabled, e.NextRunUtc });
            });

            modelBuilder.Entity<Notification>(entity =>
            {
                entity.ToTable("Notifications");
                entity.HasKey(e => e.Id);
                entity.Property(e => e.Type).HasMaxLength(64);
                entity.Property(e => e.Title).HasMaxLength(200);
                entity.Property(e => e.Body).HasMaxLength(4000);
                entity.Property(e => e.EntityType).HasMaxLength(64);
                entity.Property(e => e.LinkPath).HasMaxLength(500);
                entity.HasIndex(e => new { e.TenantId, e.RecipientUserId, e.IsRead, e.CreatedAt });
            });

            modelBuilder.Entity<Tenant>(entity =>
            {
                entity.ToTable("Tenant");
                entity.HasKey(e => e.TenantId);
                entity.Property(e => e.Name).HasMaxLength(200);
                entity.Property(e => e.Code).HasMaxLength(50);
                entity.Property(e => e.Status).HasMaxLength(20);
                entity.Property(e => e.Plan).HasMaxLength(50);
                entity.Property(e => e.Industry).HasMaxLength(50);
                entity.Property(e => e.ContactName).HasMaxLength(200);
                entity.Property(e => e.ContactEmail).HasMaxLength(200);
                entity.Property(e => e.Notes).HasMaxLength(2000);
                entity.Property(e => e.LastProvisioningError).HasMaxLength(2000);
                entity.Property(e => e.CreatedBy).HasMaxLength(100);
                entity.HasIndex(e => e.Code).IsUnique().HasFilter("[Code] IS NOT NULL");
            });

            modelBuilder.Entity<TenantMasterImport>(entity =>
            {
                entity.ToTable("TenantMasterImport");
                entity.HasKey(e => e.Id);
                entity.Property(e => e.MasterName).HasMaxLength(40);
                entity.Property(e => e.Source).HasMaxLength(20);
                entity.Property(e => e.FileName).HasMaxLength(260);
                entity.Property(e => e.CreatedBy).HasMaxLength(100);
                entity.HasIndex(e => new { e.TenantId, e.MasterName, e.CreatedUtc });
            });

            modelBuilder.Entity<SignupRequest>(entity =>
            {
                entity.ToTable("SignupRequest");
                entity.HasKey(e => e.Id);
                entity.Property(e => e.FirstName).HasMaxLength(100);
                entity.Property(e => e.LastName).HasMaxLength(100);
                entity.Property(e => e.CompanyName).HasMaxLength(200);
                entity.Property(e => e.Email).HasMaxLength(200);
                entity.Property(e => e.IpAddress).HasMaxLength(45);
                entity.Property(e => e.Status).HasMaxLength(32);
                entity.Property(e => e.LastError).HasMaxLength(2000);
                entity.HasIndex(e => new { e.Status, e.NextAttemptUtc });
                entity.HasIndex(e => new { e.IpAddress, e.CreatedUtc });
                entity.HasIndex(e => new { e.Email, e.CreatedUtc });
            });

            modelBuilder.Entity<EmailOutbox>(entity =>
            {
                entity.ToTable("EmailOutbox");
                entity.HasKey(e => e.Id);
                entity.Property(e => e.Status).HasMaxLength(32);
                entity.Property(e => e.ToAddresses).HasMaxLength(1000);
                entity.Property(e => e.CcAddresses).HasMaxLength(1000);
                entity.Property(e => e.Subject).HasMaxLength(300);
                entity.Property(e => e.LastError).HasMaxLength(2000);
                entity.Property(e => e.LockedBy).HasMaxLength(128);
                entity.HasIndex(e => new { e.Status, e.CreatedUtc });
                entity.HasIndex(e => new { e.Status, e.LockedUntilUtc });
            });

            modelBuilder.Entity<InvoiceInboxItem>(entity =>
            {
                entity.ToTable("InvoiceInboxItem");
                entity.HasKey(e => e.Id);
                entity.Property(e => e.DocumentType).HasMaxLength(40);
                entity.Property(e => e.Source).HasMaxLength(20);
                entity.Property(e => e.FromName).HasMaxLength(300);
                entity.Property(e => e.FromEmail).HasMaxLength(320);
                entity.Property(e => e.Subject).HasMaxLength(500);
                entity.Property(e => e.MessageId).HasMaxLength(300);
                entity.Property(e => e.FileName).HasMaxLength(500);
                entity.Property(e => e.ContentType).HasMaxLength(100);
                entity.Property(e => e.BlobName).HasMaxLength(300);
                entity.Property(e => e.Status).HasMaxLength(32);
                entity.Property(e => e.ExtractionProvider).HasMaxLength(50);
                entity.Property(e => e.ExtractedVendorName).HasMaxLength(300);
                entity.Property(e => e.ExtractedInvoiceNo).HasMaxLength(100);
                entity.Property(e => e.ExtractedTotal).HasColumnType("decimal(18,2)");
                entity.Property(e => e.FailureReason).HasMaxLength(2000);
                entity.HasIndex(e => new { e.TenantId, e.MessageId, e.AttachmentIndex }).IsUnique();
                entity.HasIndex(e => new { e.TenantId, e.Status, e.ReceivedUtc });
                entity.HasIndex(e => new { e.Status, e.LockedUntilUtc });
            });

            modelBuilder.Entity<Conversation>(entity =>
            {
                entity.ToTable("Conversations");
                entity.HasKey(e => e.Id);
                entity.Property(e => e.Subject).HasMaxLength(200);
                entity.HasIndex(e => new { e.TenantId, e.LastMessageAt });
            });

            modelBuilder.Entity<ConversationParticipant>(entity =>
            {
                entity.ToTable("ConversationParticipants");
                entity.HasKey(e => e.Id);
                entity.HasIndex(e => new { e.ConversationId, e.UserId }).IsUnique();
                entity.HasIndex(e => new { e.TenantId, e.UserId });
            });

            modelBuilder.Entity<ConversationMessage>(entity =>
            {
                entity.ToTable("ConversationMessages");
                entity.HasKey(e => e.Id);
                entity.Property(e => e.Body).HasMaxLength(4000);
                entity.HasIndex(e => new { e.ConversationId, e.CreatedAt });
            });

            modelBuilder.Entity<SupportTicket>(entity =>
            {
                entity.ToTable("SupportTickets");
                entity.HasKey(e => e.Id);
                entity.Property(e => e.Product).HasMaxLength(40);
                entity.Property(e => e.Category).HasMaxLength(40);
                entity.Property(e => e.Subject).HasMaxLength(200);
                entity.Property(e => e.Description).HasMaxLength(4000);
                entity.Property(e => e.Status).HasMaxLength(32);
                entity.Property(e => e.AppSource).HasMaxLength(20);
                entity.Property(e => e.AppVersion).HasMaxLength(40);
                entity.Property(e => e.UserAgent).HasMaxLength(500);
                entity.Property(e => e.EntityType).HasMaxLength(80);
                entity.Property(e => e.LinkPath).HasMaxLength(500);
                entity.Property(e => e.AttachmentBlobName).HasMaxLength(260);
                entity.Property(e => e.AttachmentFileName).HasMaxLength(260);
                entity.Property(e => e.EmailError).HasMaxLength(500);
                entity.HasIndex(e => new { e.TenantId, e.CreatedByUserId, e.CreatedAt });
                entity.HasIndex(e => new { e.TenantId, e.Status });
                entity.HasIndex(e => new { e.Product, e.Status, e.UpdatedAt });
            });

            modelBuilder.Entity<SupportTicketMessage>(entity =>
            {
                entity.ToTable("SupportTicketMessages");
                entity.HasKey(e => e.Id);
                entity.Property(e => e.AuthorType).HasMaxLength(20);
                entity.Property(e => e.AuthorName).HasMaxLength(120);
                entity.Property(e => e.Body).HasMaxLength(4000);
                entity.Property(e => e.EmailError).HasMaxLength(500);
                entity.HasIndex(e => new { e.TicketId, e.CreatedAt });
            });

            modelBuilder.Entity<CimmpleAPI.Data.Models.Punch.FaceAttendanceLog>(entity =>
            {
                entity.ToTable("FaceAttendanceLog", DbSchema.Punch);
                entity.HasKey(e => e.Id);
                entity.Property(e => e.UserName).HasMaxLength(255);
                entity.Property(e => e.Direction).HasMaxLength(50);
                entity.Property(e => e.FailureReason).HasMaxLength(500);
                entity.Property(e => e.AzurePersonId).HasMaxLength(255);
                entity.Property(e => e.VerificationType).HasMaxLength(100);
                entity.HasIndex(e => new { e.TenantId, e.UserUniqueId, e.PunchTime });
            });

            modelBuilder.Entity<CimmpleAPI.Data.Models.Punch.EmployeeFace>(entity =>
            {
                entity.ToTable("EmployeeFace", DbSchema.Punch);
                entity.HasKey(e => e.Id);
                entity.HasIndex(e => new { e.TenantId, e.UserUniqueId }).IsUnique();
                entity.Property(e => e.AzurePersonId).HasMaxLength(255);
                entity.Property(e => e.AzurePersistedFaceId).HasMaxLength(255);
                entity.Property(e => e.AwsPersonId).HasMaxLength(255);
                entity.Property(e => e.PendingImagePath).HasMaxLength(500);
            });

            // Seed default transaction types
            modelBuilder.Entity<InventoryTransactionType>().HasData(
                new InventoryTransactionType { Id = 1, Code = "RECEIPT", Name = "Receipt", IsPositive = true },
                new InventoryTransactionType { Id = 2, Code = "ISSUE", Name = "Issue", IsPositive = false },
                new InventoryTransactionType { Id = 3, Code = "TRANSFER_IN", Name = "Transfer In", IsPositive = true },
                new InventoryTransactionType { Id = 4, Code = "TRANSFER_OUT", Name = "Transfer Out", IsPositive = false },
                new InventoryTransactionType { Id = 5, Code = "ADJUSTMENT", Name = "Adjustment", IsPositive = true }
            );
        }
    }
}
