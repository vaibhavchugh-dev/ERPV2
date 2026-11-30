using CimmpleAPI.Data;
using CimmpleAPI.Data.Models;
using CimmpleAPI.Services.InvoiceInbox;
using CimmpleAPI.Utilities;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace CimmpleAPI.Controllers
{
    /// <summary>
    /// Draft Inbox: vendor invoices emailed to a per-location inbound address.
    /// <c>Inbound</c> is the anonymous provider webhook (authenticated by signature / shared secret);
    /// everything else is a normal signed-in ERP endpoint.
    /// </summary>
    [ApiController]
    [Route("api/[controller]")]
    public class InvoiceInboxController : ApiBaseController
    {
        private const long InboundMaxRequestBytes = 60L * 1024 * 1024;

        private readonly CimmpleDbContext _context;
        private readonly IConfiguration _configuration;
        private readonly IWebHostEnvironment _environment;
        private readonly InboundMailSettings _settings;
        private readonly InvoiceInboxService _inbox;
        private readonly InvoiceInboxExtractionService _extraction;
        private readonly ILogger<InvoiceInboxController> _logger;

        public InvoiceInboxController(
            CimmpleDbContext context,
            IConfiguration configuration,
            IWebHostEnvironment environment,
            IOptions<InboundMailSettings> settings,
            InvoiceInboxService inbox,
            InvoiceInboxExtractionService extraction,
            ILogger<InvoiceInboxController> logger)
        {
            _context = context;
            _configuration = configuration;
            _environment = environment;
            _settings = settings.Value;
            _inbox = inbox;
            _extraction = extraction;
            _logger = logger;
        }

        // ------------------------------------------------------------------ webhook

        /// <summary>
        /// Inbound-mail provider webhook (Mailgun-style multipart form: recipient, sender, subject,
        /// Message-Id, body-plain, body-html, attachment files).
        /// 200 = stored; 406 = permanently rejected (no retry); 5xx = provider should redeliver.
        /// </summary>
        [AllowAnonymous]
        [HttpPost("Inbound")]
        [RequestSizeLimit(InboundMaxRequestBytes)]
        [RequestFormLimits(MultipartBodyLengthLimit = InboundMaxRequestBytes)]
        public async Task<IActionResult> Inbound(CancellationToken ct)
        {
            if (!_settings.Enabled)
                return StatusCode(503, new { message = "Invoice inbox is disabled." });

            if (!Request.HasFormContentType)
                return BadRequest(new { message = "Expected a form post." });

            try
            {
                await InvoiceInboxSchemaService.EnsureAsync(_context);
                var form = await Request.ReadFormAsync(ct);
                var queryKey = Request.Query["key"].ToString();
                if (!InboundMailVerifier.IsAuthentic(_settings, form, queryKey, _environment.IsDevelopment()))
                {
                    _logger.LogWarning("Invoice inbox: webhook call rejected (bad or missing signature)");
                    return Unauthorized(new { message = "Invalid signature." });
                }

                var result = await _inbox.ReceiveAsync(form, ct);
                if (result.Outcome == InboundReceiveOutcome.UnknownRecipient)
                {
                    _logger.LogInformation("Invoice inbox: mail rejected - {Reason}", result.Message);
                    return StatusCode(406, new { message = result.Message });
                }

                return Ok(new { created = result.Created, skipped = result.Skipped });
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                throw;
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Invoice inbox: could not process inbound mail");
                return StatusCode(500, new { message = "Could not process inbound mail." });
            }
        }

        // ------------------------------------------------------------------ list / detail

        /// <summary>
        /// status: Open (default: everything still to be handled), Converted, Discarded, All,
        /// or one exact status.
        /// </summary>
        [HttpGet("List")]
        public async Task<IActionResult> List(
            [FromQuery] string status = "Open",
            [FromQuery] string? documentType = null,
            [FromQuery] string? searchTerm = null,
            [FromQuery] int? locationId = null,
            [FromQuery] int page = 1,
            [FromQuery] int pageSize = 50,
            CancellationToken ct = default)
        {
            if (Blocked(out var blocked)) return blocked!;
            var tenantId = GetTenantId();
            if (tenantId <= 0) return Unauthorized(new { message = "Tenant not resolved." });
            await InvoiceInboxSchemaService.EnsureAsync(_context);

            if (!TryResolveListLocationFilter(locationId, out var filterLocationId, out var forbid, out var restrict))
                return forbid!;

            pageSize = Math.Clamp(pageSize, 1, 200);
            page = Math.Max(1, page);

            var scoped = _context.InvoiceInboxItems.AsNoTracking().Where(x => x.TenantId == tenantId);
            if (filterLocationId.HasValue)
                scoped = scoped.Where(x => x.LocationId == filterLocationId.Value);
            else if (restrict != null)
                scoped = scoped.Where(x => restrict.Contains(x.LocationId));

            if (!string.IsNullOrWhiteSpace(documentType)
                && !documentType.Equals("All", StringComparison.OrdinalIgnoreCase))
            {
                var dt = documentType.Trim();
                scoped = scoped.Where(x => x.DocumentType == dt);
            }

            if (!string.IsNullOrWhiteSpace(searchTerm))
            {
                var term = searchTerm.Trim();
                scoped = scoped.Where(x =>
                    (x.Subject != null && x.Subject.Contains(term))
                    || (x.FromEmail != null && x.FromEmail.Contains(term))
                    || (x.FromName != null && x.FromName.Contains(term))
                    || (x.FileName != null && x.FileName.Contains(term))
                    || (x.ExtractedVendorName != null && x.ExtractedVendorName.Contains(term))
                    || (x.ExtractedInvoiceNo != null && x.ExtractedInvoiceNo.Contains(term)));
            }

            var counts = await scoped
                .GroupBy(x => x.Status)
                .Select(g => new { status = g.Key, count = g.Count() })
                .ToListAsync(ct);
            int Count(params string[] statuses) => counts.Where(c => statuses.Contains(c.status)).Sum(c => c.count);

            var openStatuses = new[]
            {
                InvoiceInboxItem.StatusNew, InvoiceInboxItem.StatusExtracting, InvoiceInboxItem.StatusExtracted,
                InvoiceInboxItem.StatusFailed, InvoiceInboxItem.StatusNoAttachment
            };

            // "New" matches the list badge: nothing extracted yet, including no PDF, a failed run, or one still reading.
            var newStatuses = new[]
            {
                InvoiceInboxItem.StatusNew, InvoiceInboxItem.StatusNoAttachment,
                InvoiceInboxItem.StatusFailed, InvoiceInboxItem.StatusExtracting
            };
            var newCount = Count(newStatuses);

            var filtered = scoped;
            var wanted = (status ?? "Open").Trim();
            if (wanted.Equals("Open", StringComparison.OrdinalIgnoreCase))
                filtered = filtered.Where(x => openStatuses.Contains(x.Status));
            else if (wanted.Equals("New", StringComparison.OrdinalIgnoreCase)
                     || wanted.Equals("Unread", StringComparison.OrdinalIgnoreCase))
                filtered = filtered.Where(x => newStatuses.Contains(x.Status));
            else if (!wanted.Equals("All", StringComparison.OrdinalIgnoreCase))
                filtered = filtered.Where(x => x.Status == wanted);

            var total = await filtered.CountAsync(ct);
            var rawItems = await filtered
                .OrderByDescending(x => x.ReceivedUtc)
                .ThenByDescending(x => x.Id)
                .Skip((page - 1) * pageSize)
                .Take(pageSize)
                .Select(x => new
                {
                    id = x.Id,
                    locationId = x.LocationId,
                    documentType = x.DocumentType,
                    fromName = x.FromName,
                    fromEmail = x.FromEmail,
                    subject = x.Subject,
                    fileName = x.FileName,
                    fileSize = x.FileSize,
                    hasFile = x.BlobName != null,
                    status = x.Status,
                    isRead = x.IsRead,
                    hasAttachmentExtraction = x.ExtractionJson != null,
                    hasEmailExtraction = x.EmailExtractionJson != null,
                    extractedVendorName = x.ExtractedVendorName,
                    extractedInvoiceNo = x.ExtractedInvoiceNo,
                    extractedTotal = x.ExtractedTotal,
                    failureReason = x.FailureReason,
                    receivedUtc = x.ReceivedUtc,
                    vendorInvoiceId = x.VendorInvoiceId,
                    convertedRecordId = x.ConvertedRecordId ?? x.VendorInvoiceId
                })
                .ToListAsync(ct);

            var convertedDocNos = await ResolveConvertedDocNosAsync(
                tenantId,
                rawItems
                    .Where(x => x.status == InvoiceInboxItem.StatusConverted && (x.convertedRecordId ?? 0) > 0)
                    .Select(x => (
                        DocType: string.IsNullOrWhiteSpace(x.documentType) ? InvoiceInboxItem.DocTypeVendorInvoice : x.documentType,
                        RecordId: x.convertedRecordId!.Value)),
                ct);

            var items = rawItems.Select(x =>
            {
                string? docNo = null;
                if (x.status == InvoiceInboxItem.StatusConverted && (x.convertedRecordId ?? 0) > 0)
                {
                    var key = (
                        string.IsNullOrWhiteSpace(x.documentType) ? InvoiceInboxItem.DocTypeVendorInvoice : x.documentType,
                        x.convertedRecordId!.Value);
                    convertedDocNos.TryGetValue(key, out docNo);
                }

                return new
                {
                    x.id,
                    x.locationId,
                    x.documentType,
                    x.fromName,
                    x.fromEmail,
                    x.subject,
                    x.fileName,
                    x.fileSize,
                    x.hasFile,
                    x.status,
                    x.isRead,
                    x.hasAttachmentExtraction,
                    x.hasEmailExtraction,
                    x.extractedVendorName,
                    x.extractedInvoiceNo,
                    x.extractedTotal,
                    x.failureReason,
                    x.receivedUtc,
                    x.vendorInvoiceId,
                    x.convertedRecordId,
                    convertedDocumentNo = docNo
                };
            }).ToList();

            return Ok(new
            {
                result = new
                {
                    items,
                    total,
                    page,
                    pageSize,
                    counts = new
                    {
                        open = Count(openStatuses),
                        ready = Count(InvoiceInboxItem.StatusExtracted),
                        unread = newCount,
                        processing = Count(InvoiceInboxItem.StatusExtracting),
                        failed = Count(InvoiceInboxItem.StatusFailed, InvoiceInboxItem.StatusNoAttachment),
                        converted = Count(InvoiceInboxItem.StatusConverted),
                        discarded = Count(InvoiceInboxItem.StatusDiscarded)
                    }
                }
            });
        }

        [HttpGet("Get/{id:int}")]
        public async Task<IActionResult> GetItem(int id, CancellationToken ct)
        {
            var (item, error) = await LoadAccessibleAsync(id, tracking: false, ct);
            if (item == null) return error!;

            var convertedId = item.ConvertedRecordId ?? item.VendorInvoiceId;
            string? convertedDocNo = null;
            if (item.Status == InvoiceInboxItem.StatusConverted && (convertedId ?? 0) > 0)
            {
                var docType = string.IsNullOrWhiteSpace(item.DocumentType)
                    ? InvoiceInboxItem.DocTypeVendorInvoice
                    : item.DocumentType;
                var map = await ResolveConvertedDocNosAsync(
                    item.TenantId,
                    new[] { (docType, convertedId!.Value) },
                    ct);
                map.TryGetValue((docType, convertedId.Value), out convertedDocNo);
            }

            return Ok(new
            {
                result = new
                {
                    id = item.Id,
                    locationId = item.LocationId,
                    documentType = item.DocumentType,
                    fromName = item.FromName,
                    fromEmail = item.FromEmail,
                    subject = item.Subject,
                    bodyText = item.BodyText,
                    bodyHtml = string.IsNullOrWhiteSpace(item.BodyText) ? item.BodyHtml : null,
                    fileName = item.FileName,
                    fileSize = item.FileSize,
                    hasFile = item.BlobName != null,
                    status = item.Status,
                    isRead = item.IsRead,
                    extractionJson = item.ExtractionJson,
                    extractionProvider = item.ExtractionProvider,
                    emailExtractionJson = item.EmailExtractionJson,
                    emailExtractionProvider = item.EmailExtractionProvider,
                    hasAttachmentExtraction = item.ExtractionJson != null,
                    hasEmailExtraction = item.EmailExtractionJson != null,
                    extractedVendorName = item.ExtractedVendorName,
                    extractedInvoiceNo = item.ExtractedInvoiceNo,
                    extractedTotal = item.ExtractedTotal,
                    failureReason = item.FailureReason,
                    receivedUtc = item.ReceivedUtc,
                    vendorInvoiceId = item.VendorInvoiceId,
                    convertedRecordId = convertedId,
                    convertedDocumentNo = convertedDocNo
                }
            });
        }

        /// <summary>The emailed PDF, for the review pane.</summary>
        [HttpGet("File/{id:int}")]
        public async Task<IActionResult> GetFile(int id, CancellationToken ct)
        {
            var (item, error) = await LoadAccessibleAsync(id, tracking: false, ct);
            if (item == null) return error!;
            if (string.IsNullOrWhiteSpace(item.BlobName))
                return NotFound(new { message = "This email has no attachment." });

            var fileInfo = ModuleFileStorage.CreateFileInfo(item.TenantId, InvoiceInboxService.BlobFolder, item.BlobName);
            var bytes = ModuleFileStorage.DownloadBytes(_context, _configuration, fileInfo);
            if (bytes == null || bytes.Length == 0)
                return NotFound(new { message = "Attachment file was not found." });

            Response.Headers["X-Content-Type-Options"] = "nosniff";
            return File(bytes, "application/pdf");
        }

        // ------------------------------------------------------------------ actions

        public class MarkConvertedRequest
        {
            public int VendorInvoiceId { get; set; }
            public int RecordId { get; set; }
        }

        /// <summary>Called after the document was created from this item (links the two).</summary>
        [HttpPost("MarkConverted/{id:int}")]
        public async Task<IActionResult> MarkConverted(int id, [FromBody] MarkConvertedRequest? request, CancellationToken ct)
        {
            var (item, error) = await LoadAccessibleAsync(id, tracking: true, ct);
            if (item == null) return error!;

            var recordId = request?.RecordId > 0 ? request.RecordId : (request?.VendorInvoiceId ?? 0);
            var docType = string.IsNullOrWhiteSpace(item.DocumentType)
                ? InvoiceInboxItem.DocTypeVendorInvoice
                : item.DocumentType;

            if (recordId <= 0 && !string.Equals(docType, InvoiceInboxItem.DocTypeCustomerInvoice, StringComparison.OrdinalIgnoreCase))
                return BadRequest(new { message = "Created record id is required." });

            var tenantId = GetTenantId();
            if (recordId > 0)
            {
                var exists = docType switch
                {
                    InvoiceInboxItem.DocTypeVendorInvoice => await _context.VendorInvoiceMaster.AsNoTracking()
                        .AnyAsync(v => v.Id == recordId && v.TenantId == tenantId, ct),
                    InvoiceInboxItem.DocTypeVendorOrder => await _context.VendorOrders.AsNoTracking()
                        .AnyAsync(v => v.OrderID == recordId && v.Tenantid == tenantId, ct),
                    InvoiceInboxItem.DocTypeVendorQuotation => await _context.VendorQuotations.AsNoTracking()
                        .AnyAsync(v => v.OrderID == recordId && v.Tenantid == tenantId, ct),
                    InvoiceInboxItem.DocTypeCustomerOrder => await _context.CustomerOrder.AsNoTracking()
                        .AnyAsync(v => v.OrderID == recordId && v.Tenantid == tenantId, ct),
                    InvoiceInboxItem.DocTypeCustomerQuotation => await _context.QuotationOrder.AsNoTracking()
                        .AnyAsync(v => v.OrderID == recordId && v.Tenantid == tenantId, ct),
                    InvoiceInboxItem.DocTypeCustomerInvoice => await _context.InvoiceMaster.AsNoTracking()
                        .AnyAsync(v => v.Id == recordId && v.TenantId == tenantId, ct),
                    _ => false
                };
                if (!exists)
                    return BadRequest(new { message = "Created document was not found." });
            }

            if (item.Status == InvoiceInboxItem.StatusConverted)
            {
                var existingId = item.ConvertedRecordId ?? item.VendorInvoiceId ?? 0;
                return existingId == recordId
                    ? Ok(new { result = new { message = "Already linked." } })
                    : BadRequest(new { message = "This item was already converted to another record." });
            }

            if (item.Status == InvoiceInboxItem.StatusDiscarded)
                return BadRequest(new { message = "This item was discarded." });

            item.Status = InvoiceInboxItem.StatusConverted;
            item.ConvertedRecordId = recordId > 0 ? recordId : null;
            if (string.Equals(docType, InvoiceInboxItem.DocTypeVendorInvoice, StringComparison.OrdinalIgnoreCase) && recordId > 0)
                item.VendorInvoiceId = recordId;
            item.ConvertedBy = GetUserId();
            item.ConvertedUtc = DateTime.UtcNow;
            item.LockedUntilUtc = null;
            await _context.SaveChangesAsync(ct);

            return Ok(new { result = new { message = "Marked as converted." } });
        }

        /// <summary>Marks the item as read (called when the review screen opens it).</summary>
        [HttpPost("MarkRead/{id:int}")]
        public async Task<IActionResult> MarkRead(int id, CancellationToken ct)
        {
            var (item, error) = await LoadAccessibleAsync(id, tracking: false, ct);
            if (item == null) return error!;

            if (!item.IsRead)
            {
                var now = DateTime.UtcNow;
                await _context.InvoiceInboxItems
                    .Where(x => x.Id == id && x.TenantId == item.TenantId && !x.IsRead)
                    .ExecuteUpdateAsync(s => s
                        .SetProperty(x => x.IsRead, true)
                        .SetProperty(x => x.ReadUtc, now), ct);
            }

            return Ok(new { result = new { message = "Marked as read." } });
        }

        public class SaveExtractionRequest
        {
            /// <summary>"attachment" (the PDF) or "email" (subject + body).</summary>
            public string Source { get; set; } = "attachment";

            /// <summary>The raw extraction result returned by <c>/api/DocumentExtraction/Extract</c>.</summary>
            public System.Text.Json.JsonElement Result { get; set; }

            public string? Provider { get; set; }
        }

        /// <summary>
        /// Records a manual extraction run from the review screen: stores the result for the chosen source,
        /// moves the item to <c>Extracted</c>, and refreshes the party / document no. / total shown in the list.
        /// </summary>
        [HttpPost("SaveExtraction/{id:int}")]
        public async Task<IActionResult> SaveExtraction(int id, [FromBody] SaveExtractionRequest? request, CancellationToken ct)
        {
            var (item, error) = await LoadAccessibleAsync(id, tracking: true, ct);
            if (item == null) return error!;

            if (request == null || request.Result.ValueKind != System.Text.Json.JsonValueKind.Object)
                return BadRequest(new { message = "An extraction result is required." });

            if (item.Status == InvoiceInboxItem.StatusConverted || item.Status == InvoiceInboxItem.StatusDiscarded)
                return BadRequest(new { message = "This item can no longer be extracted." });

            var source = (request.Source ?? "").Trim().ToLowerInvariant();
            if (source != "attachment" && source != "email")
                return BadRequest(new { message = "Source must be 'attachment' or 'email'." });
            if (source == "attachment" && string.IsNullOrWhiteSpace(item.BlobName))
                return BadRequest(new { message = "This item has no attachment." });

            var json = request.Result.GetRawText();
            var provider = string.IsNullOrWhiteSpace(request.Provider) ? null : request.Provider.Trim();
            if (provider != null && provider.Length > 50) provider = provider[..50];

            if (source == "email")
            {
                item.EmailExtractionJson = json;
                item.EmailExtractionProvider = provider;
            }
            else
            {
                item.ExtractionJson = json;
                item.ExtractionProvider = provider;
            }

            // Keep the list summary (party / doc no / total) in step with whatever was just extracted.
            try
            {
                var dto = System.Text.Json.JsonSerializer.Deserialize<CimmpleAPI.Data.Dtos.VendorQuotationExtractionDto>(
                    json, new System.Text.Json.JsonSerializerOptions(System.Text.Json.JsonSerializerDefaults.Web));
                if (dto != null)
                {
                    var docKind = Services.DocumentExtraction.DocumentExtractionKinds.IsKnown(item.DocumentType)
                        ? item.DocumentType
                        : Services.DocumentExtraction.DocumentExtractionKinds.VendorInvoice;
                    var (party, docNo, total) = InvoiceInboxExtractionService.Summarize(dto, docKind);
                    if (!string.IsNullOrWhiteSpace(party)) item.ExtractedVendorName = party.Length > 300 ? party[..300] : party;
                    if (!string.IsNullOrWhiteSpace(docNo)) item.ExtractedInvoiceNo = docNo.Length > 100 ? docNo[..100] : docNo;
                    if (total != null) item.ExtractedTotal = total;
                }
            }
            catch (System.Text.Json.JsonException)
            {
                // The raw JSON is still stored; only the list summary is skipped.
            }

            var now = DateTime.UtcNow;
            item.Status = InvoiceInboxItem.StatusExtracted;
            item.FailureReason = null;
            item.ProcessedUtc = now;
            item.LockedUntilUtc = null;
            if (!item.IsRead)
            {
                item.IsRead = true;
                item.ReadUtc = now;
            }

            await _context.SaveChangesAsync(ct);
            return Ok(new { result = new { message = "Extraction saved." } });
        }

        /// <summary>Re-run extraction for a Failed (or already Extracted) item.</summary>
        [HttpPost("Retry/{id:int}")]
        public async Task<IActionResult> Retry(int id, CancellationToken ct)
        {
            var (item, error) = await LoadAccessibleAsync(id, tracking: false, ct);
            if (item == null) return error!;

            var queued = await _extraction.RequeueAsync(item.TenantId, id, ct);
            if (!queued)
                return BadRequest(new { message = "Only items with a PDF that failed or finished extraction can be retried." });

            return Ok(new { result = new { message = "Queued for extraction." } });
        }

        [HttpPost("Discard/{id:int}")]
        public async Task<IActionResult> Discard(int id, CancellationToken ct)
        {
            var (item, error) = await LoadAccessibleAsync(id, tracking: true, ct);
            if (item == null) return error!;

            if (item.Status == InvoiceInboxItem.StatusConverted)
                return BadRequest(new { message = "A converted item cannot be discarded." });

            item.Status = InvoiceInboxItem.StatusDiscarded;
            item.LockedUntilUtc = null;
            await _context.SaveChangesAsync(ct);
            return Ok(new { result = new { message = "Discarded." } });
        }

        // ------------------------------------------------------------------ address

        /// <summary>The inbound email address for a site: <c>{locationId}-inv@{domain}</c>.</summary>
        [HttpGet("Address")]
        public async Task<IActionResult> GetAddress([FromQuery] int? locationId, CancellationToken ct)
        {
            if (Blocked(out var blocked)) return blocked!;
            if (!TryResolveLocationId(locationId, out var resolved, out var forbid)) return forbid!;
            if (resolved <= 0)
                return BadRequest(new { message = "Select a working site to see its inbox address." });

            var tenantId = GetTenantId();
            var locType = await _context.Locations.AsNoTracking()
                .Where(l => l.LocationId == resolved && l.TenantId == tenantId)
                .Select(l => (int?)l.LocType)
                .FirstOrDefaultAsync(ct);
            if (locType == null || !InvoiceInboxService.IsMailSite(locType.Value))
                return BadRequest(new { message = "Invoices can only be received at a business site or warehouse." });

            return Ok(new
            {
                result = new
                {
                    locationId = resolved,
                    address = _inbox.BuildAddress(resolved),
                    domain = (_settings.Domain ?? "").Trim().TrimStart('@'),
                    configured = !string.IsNullOrWhiteSpace(_settings.Domain) && _settings.Enabled,
                    addresses = _inbox.BuildAddresses(resolved)
                }
            });
        }

        // ------------------------------------------------------------------ helpers

        private bool Blocked(out IActionResult? result)
        {
            // Vendor-portal sessions skip the ERP permission filter; this is an internal screen.
            if (IsVendorPortal())
            {
                result = StatusCode(403, new { message = "Access denied" });
                return true;
            }

            result = null;
            return false;
        }

        private async Task<(InvoiceInboxItem? Item, IActionResult? Error)> LoadAccessibleAsync(
            int id, bool tracking, CancellationToken ct)
        {
            if (Blocked(out var blocked)) return (null, blocked);

            var tenantId = GetTenantId();
            if (tenantId <= 0) return (null, Unauthorized(new { message = "Tenant not resolved." }));

            var query = tracking ? _context.InvoiceInboxItems : _context.InvoiceInboxItems.AsNoTracking();
            var item = await query.FirstOrDefaultAsync(x => x.Id == id && x.TenantId == tenantId, ct);
            if (item == null) return (null, NotFound(new { message = "Inbox item not found." }));

            if (!CanAccessLocation(item.LocationId))
                return (null, StatusCode(403, new { message = "You do not have access to this location." }));

            return (item, null);
        }

        private static string FormatSequenceDocNo(string prefix, int poNumber)
        {
            if (poNumber <= 0) return string.Empty;
            var display = poNumber < 1000 ? poNumber + 999 : poNumber;
            return $"{prefix}#{display}";
        }

        private async Task<Dictionary<(string DocType, int RecordId), string>> ResolveConvertedDocNosAsync(
            int tenantId,
            IEnumerable<(string DocType, int RecordId)> refs,
            CancellationToken ct)
        {
            var result = new Dictionary<(string DocType, int RecordId), string>();
            var grouped = refs
                .Where(r => r.RecordId > 0)
                .Distinct()
                .GroupBy(r => r.DocType, StringComparer.OrdinalIgnoreCase);

            foreach (var group in grouped)
            {
                var ids = group.Select(g => g.RecordId).Distinct().ToList();
                if (ids.Count == 0) continue;

                var docType = group.Key;
                if (docType.Equals(InvoiceInboxItem.DocTypeVendorInvoice, StringComparison.OrdinalIgnoreCase))
                {
                    var rows = await _context.VendorInvoiceMaster.AsNoTracking()
                        .Where(v => v.TenantId == tenantId && ids.Contains(v.Id))
                        .Select(v => new { v.Id, v.InvoiceNo })
                        .ToListAsync(ct);
                    foreach (var r in rows)
                    {
                        if (!string.IsNullOrWhiteSpace(r.InvoiceNo))
                            result[(docType, r.Id)] = r.InvoiceNo.Trim();
                    }
                }
                else if (docType.Equals(InvoiceInboxItem.DocTypeVendorOrder, StringComparison.OrdinalIgnoreCase))
                {
                    var rows = await _context.VendorOrders.AsNoTracking()
                        .Where(v => v.Tenantid == tenantId && ids.Contains(v.OrderID))
                        .Select(v => new { v.OrderID, v.PONumber })
                        .ToListAsync(ct);
                    foreach (var r in rows)
                    {
                        var label = FormatSequenceDocNo("VO", r.PONumber);
                        if (!string.IsNullOrEmpty(label)) result[(docType, r.OrderID)] = label;
                    }
                }
                else if (docType.Equals(InvoiceInboxItem.DocTypeVendorQuotation, StringComparison.OrdinalIgnoreCase))
                {
                    var rows = await _context.VendorQuotations.AsNoTracking()
                        .Where(v => v.Tenantid == tenantId && ids.Contains(v.OrderID))
                        .Select(v => new { v.OrderID, v.PONumber })
                        .ToListAsync(ct);
                    foreach (var r in rows)
                    {
                        var label = FormatSequenceDocNo("VQ", r.PONumber);
                        if (!string.IsNullOrEmpty(label)) result[(docType, r.OrderID)] = label;
                    }
                }
                else if (docType.Equals(InvoiceInboxItem.DocTypeCustomerOrder, StringComparison.OrdinalIgnoreCase))
                {
                    var rows = await _context.CustomerOrder.AsNoTracking()
                        .Where(v => v.Tenantid == tenantId && ids.Contains(v.OrderID))
                        .Select(v => new { v.OrderID, v.PONumber })
                        .ToListAsync(ct);
                    foreach (var r in rows)
                    {
                        var label = FormatSequenceDocNo("CO", r.PONumber);
                        if (!string.IsNullOrEmpty(label)) result[(docType, r.OrderID)] = label;
                    }
                }
                else if (docType.Equals(InvoiceInboxItem.DocTypeCustomerQuotation, StringComparison.OrdinalIgnoreCase))
                {
                    var rows = await _context.QuotationOrder.AsNoTracking()
                        .Where(v => v.Tenantid == tenantId && ids.Contains(v.OrderID))
                        .Select(v => new { v.OrderID, v.PONumber })
                        .ToListAsync(ct);
                    foreach (var r in rows)
                    {
                        var label = FormatSequenceDocNo("CQ", r.PONumber);
                        if (!string.IsNullOrEmpty(label)) result[(docType, r.OrderID)] = label;
                    }
                }
                else if (docType.Equals(InvoiceInboxItem.DocTypeCustomerInvoice, StringComparison.OrdinalIgnoreCase))
                {
                    var rows = await _context.InvoiceMaster.AsNoTracking()
                        .Where(v => v.TenantId == tenantId && ids.Contains(v.Id))
                        .Select(v => new { v.Id, v.PrefixInvoiceNo, v.InvoiceNo })
                        .ToListAsync(ct);
                    foreach (var r in rows)
                    {
                        var label = !string.IsNullOrWhiteSpace(r.PrefixInvoiceNo)
                            ? r.PrefixInvoiceNo.Trim()
                            : (r.InvoiceNo > 0 ? r.InvoiceNo.ToString() : string.Empty);
                        if (!string.IsNullOrEmpty(label)) result[(docType, r.Id)] = label;
                    }
                }
            }

            return result;
        }
    }
}
