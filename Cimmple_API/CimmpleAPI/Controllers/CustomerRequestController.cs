using System.IO;
using System.Text.Json;
using CimmpleAPI.Data;
using CimmpleAPI.Data.Models;
using CimmpleAPI.Services;
using CimmpleAPI.Utilities;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace CimmpleAPI.Controllers
{
    [Authorize]
    [Route("api/[controller]")]
    public class CustomerRequestController : ApiBaseController
    {
        private static readonly HashSet<string> AllowedAttachmentExtensions = new(StringComparer.OrdinalIgnoreCase)
        {
            ".pdf", ".png", ".jpg", ".jpeg", ".gif", ".bmp", ".webp", ".tif", ".tiff",
            ".dwg", ".dxf", ".step", ".stp", ".igs", ".iges",
            ".doc", ".docx", ".xls", ".xlsx", ".csv", ".txt", ".rtf",
            ".ppt", ".pptx", ".msg", ".eml"
        };

        private const long MaxAttachmentSize = 25 * 1024 * 1024;

        private readonly CimmpleDbContext _db;
        private readonly IConfiguration _configuration;
        private readonly ILogger<CustomerRequestController> _logger;

        public CustomerRequestController(
            CimmpleDbContext db,
            IConfiguration configuration,
            ILogger<CustomerRequestController> logger)
        {
            _db = db;
            _configuration = configuration;
            _logger = logger;
        }

        [HttpGet("List")]
        public async Task<IActionResult> List([FromQuery] string? status = null)
        {
            var tenantId = GetTenantId();
            if (tenantId <= 0) return BadRequest(new { error = "Tenant is required" });

            try
            {
                await CustomerRequestSchemaService.EnsureAsync(_db);
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Customer request schema ensure failed");
                return StatusCode(500, new { error = "Customer request tables could not be prepared. Check API logs." });
            }

            var query = _db.CustomerRequests.AsNoTracking().Where(r => r.TenantId == tenantId);

            if (IsCustomerPortal())
            {
                var userId = GetUserId() ?? 0;
                query = query.Where(r => r.PortalUserId == userId);
            }
            else if (!string.IsNullOrWhiteSpace(status) && !string.Equals(status, "all", StringComparison.OrdinalIgnoreCase))
            {
                query = query.Where(r => r.Status == status);
            }

            try
            {
                var rows = await query
                    .OrderByDescending(r => r.UpdatedUtc)
                    .Select(r => new
                    {
                        r.RequestId,
                        r.Title,
                        r.Status,
                        r.CustomerId,
                        r.CompanyName,
                        r.ContactName,
                        r.ContactEmail,
                        r.DesiredDate,
                        r.CreatedUtc,
                        r.UpdatedUtc,
                        r.QuotationId,
                        r.CustomerOrderId,
                        r.PortalUserId,
                        lineCount = _db.CustomerRequestDetails.Count(d => d.RequestId == r.RequestId)
                    })
                    .ToListAsync();

                return Ok(rows);
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "CustomerRequest List failed for tenant {TenantId}", tenantId);
                return StatusCode(500, new { error = ex.Message });
            }
        }

        /// <summary>Public portal path for this tenant: /customer/{Tenant.Code}</summary>
        [HttpGet("PortalInfo")]
        public async Task<IActionResult> PortalInfo()
        {
            var tenantId = GetTenantId();
            if (tenantId <= 0) return BadRequest(new { error = "Tenant is required" });
            if (IsCustomerPortal()) return Forbid();

            var tenant = await _db.Tenants.AsNoTracking()
                .Where(t => t.TenantId == tenantId)
                .Select(t => new { t.TenantId, t.Code, t.Name })
                .FirstOrDefaultAsync();
            if (tenant == null) return NotFound(new { error = "Tenant not found" });

            var code = string.IsNullOrWhiteSpace(tenant.Code) ? null : tenant.Code.Trim();
            return Ok(new
            {
                tenant.TenantId,
                tenant.Name,
                tenantCode = code,
                portalPath = code == null ? null : $"/customer/{code}",
                message = code == null
                    ? "Set a Tenant Code in tenant admin so customers can use a stable portal URL."
                    : "All customers and prospects for this shop share this one portal URL."
            });
        }

        [HttpGet("GetById")]
        public async Task<IActionResult> GetById([FromQuery] int requestId)
        {
            var tenantId = GetTenantId();
            var request = await _db.CustomerRequests
                .AsNoTracking()
                .FirstOrDefaultAsync(r => r.RequestId == requestId && r.TenantId == tenantId);
            if (request == null) return NotFound(new { error = "Request not found" });
            if (!CanAccessRequest(request)) return Forbid();

            var details = await _db.CustomerRequestDetails.AsNoTracking()
                .Where(d => d.RequestId == requestId && d.TenantId == tenantId)
                .OrderBy(d => d.ItemNo)
                .ToListAsync();

            var comments = FilterCommentsForCaller(request.CommentsJson);
            var attachments = await ListAttachmentDtosAsync(requestId, tenantId);

            return Ok(new
            {
                request.RequestId,
                request.TenantId,
                request.LocationId,
                request.CustomerId,
                request.PortalUserId,
                request.Status,
                request.Title,
                request.Description,
                request.CompanyName,
                request.ContactName,
                request.ContactEmail,
                request.DesiredDate,
                request.CreatedUtc,
                request.UpdatedUtc,
                request.QuotationId,
                request.CustomerOrderId,
                request.AttachmentsJson,
                Attachments = attachments,
                CommentsJson = comments,
                Details = details
            });
        }

        [HttpGet("ListAttachments")]
        public async Task<IActionResult> ListAttachments([FromQuery] int requestId)
        {
            var tenantId = GetTenantId();
            var request = await _db.CustomerRequests.AsNoTracking()
                .FirstOrDefaultAsync(r => r.RequestId == requestId && r.TenantId == tenantId);
            if (request == null) return NotFound(new { error = "Request not found" });
            if (!CanAccessRequest(request)) return Forbid();

            return Ok(await ListAttachmentDtosAsync(requestId, tenantId));
        }

        [HttpPost("UploadAttachment")]
        [RequestSizeLimit(MaxAttachmentSize + (1 * 1024 * 1024))]
        public async Task<IActionResult> UploadAttachment(
            [FromForm] int requestId,
            [FromForm] IFormFile file)
        {
            var tenantId = GetTenantId();
            var userId = GetUserId() ?? 0;
            if (tenantId <= 0 || userId <= 0) return BadRequest(new { error = "Tenant and user are required" });
            if (file == null || file.Length == 0) return BadRequest(new { error = "A file is required" });
            if (file.Length > MaxAttachmentSize)
                return BadRequest(new { error = "File size exceeds maximum allowed size of 25MB" });

            var extension = Path.GetExtension(file.FileName).ToLowerInvariant();
            if (!AllowedAttachmentExtensions.Contains(extension))
            {
                return BadRequest(new
                {
                    error = $"Invalid file type '{extension}'. Allowed: drawings (DWG/DXF/STEP), PDF, images, and Office docs."
                });
            }

            var request = await _db.CustomerRequests
                .FirstOrDefaultAsync(r => r.RequestId == requestId && r.TenantId == tenantId);
            if (request == null) return NotFound(new { error = "Request not found" });
            if (!CanAccessRequest(request)) return Forbid();
            if (IsCustomerPortal()
                && (request.Status == CustomerRequestStatus.Ordered
                    || request.Status == CustomerRequestStatus.Cancelled))
            {
                return BadRequest(new { error = "Attachments cannot be added to a closed request" });
            }

            var nextFileUniqueNo = 1;
            if (await _db.CustomerRequestAttachments.AnyAsync())
            {
                nextFileUniqueNo = await _db.CustomerRequestAttachments.MaxAsync(a => a.FileUniqueno) + 1;
            }

            var displayName = ModuleFileStorage.SanitizeFileName(Path.GetFileName(file.FileName));
            var blobName = $"{requestId}/{nextFileUniqueNo}{extension}";
            var fileInfo = ModuleFileStorage.CreateFileInfo(
                tenantId,
                ModuleFileStorage.CustomerRequestsFolder,
                blobName,
                userId);

            var uploadedOk = await ModuleFileStorage.UploadAsync(_db, _configuration, file, fileInfo);
            if (!uploadedOk)
            {
                var connMissing = string.IsNullOrEmpty(
                    _configuration["AzureConnection:storageConnectionString"]
                    ?? _configuration["AzureConnString"]);
                return StatusCode(500, new
                {
                    error = connMissing
                        ? "Failed to upload file. Configure Azure storage connection."
                        : $"Failed to upload file '{displayName}'"
                });
            }

            var attachment = new CustomerRequestAttachment
            {
                RequestId = requestId,
                Name = displayName,
                Size = (int)Math.Min(file.Length, int.MaxValue),
                FileUniqueno = nextFileUniqueNo,
                UploadFile = blobName,
                TenantId = tenantId,
                FileCode = extension.TrimStart('.'),
                CreatedBy = userId
            };
            _db.CustomerRequestAttachments.Add(attachment);
            request.UpdatedUtc = DateTime.UtcNow;
            await _db.SaveChangesAsync();
            await SyncAttachmentsJsonAsync(request);

            return Ok(ToAttachmentDto(attachment));
        }

        [HttpDelete("DeleteAttachment")]
        public async Task<IActionResult> DeleteAttachment([FromQuery] int attachmentId)
        {
            var tenantId = GetTenantId();
            var userId = GetUserId() ?? 0;
            var attachment = await _db.CustomerRequestAttachments
                .FirstOrDefaultAsync(a => a.Id == attachmentId && a.TenantId == tenantId);
            if (attachment == null) return NotFound(new { error = "Attachment not found" });

            var request = await _db.CustomerRequests
                .FirstOrDefaultAsync(r => r.RequestId == attachment.RequestId && r.TenantId == tenantId);
            if (request == null) return NotFound(new { error = "Request not found" });
            if (!CanAccessRequest(request)) return Forbid();
            if (IsCustomerPortal()
                && (request.Status == CustomerRequestStatus.Ordered
                    || request.Status == CustomerRequestStatus.Cancelled))
            {
                return BadRequest(new { error = "Attachments cannot be removed from a closed request" });
            }

            var fileInfo = ModuleFileStorage.CreateFileInfo(
                tenantId,
                ModuleFileStorage.CustomerRequestsFolder,
                attachment.UploadFile,
                userId);

            _db.CustomerRequestAttachments.Remove(attachment);
            request.UpdatedUtc = DateTime.UtcNow;
            await _db.SaveChangesAsync();
            await SyncAttachmentsJsonAsync(request);

            try
            {
                await ModuleFileStorage.DeleteAsync(_db, _configuration, fileInfo);
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Blob delete failed for CustomerRequest attachment {AttachmentId}", attachmentId);
            }

            return Ok(new { message = "Attachment deleted" });
        }

        [HttpGet("DownloadAttachment")]
        public async Task<IActionResult> DownloadAttachment([FromQuery] int attachmentId)
        {
            var tenantId = GetTenantId();
            var attachment = await _db.CustomerRequestAttachments.AsNoTracking()
                .FirstOrDefaultAsync(a => a.Id == attachmentId && a.TenantId == tenantId);
            if (attachment == null) return NotFound(new { error = "Attachment not found" });

            var request = await _db.CustomerRequests.AsNoTracking()
                .FirstOrDefaultAsync(r => r.RequestId == attachment.RequestId && r.TenantId == tenantId);
            if (request == null) return NotFound(new { error = "Request not found" });
            if (!CanAccessRequest(request)) return Forbid();

            var fileInfo = ModuleFileStorage.CreateFileInfo(
                tenantId,
                ModuleFileStorage.CustomerRequestsFolder,
                attachment.UploadFile,
                GetUserId() ?? 0);
            var bytes = ModuleFileStorage.DownloadBytes(_db, _configuration, fileInfo);
            if (bytes == null || bytes.Length == 0)
                return NotFound(new { error = "Attachment file not found in storage" });

            var fileName = ModuleFileStorage.SanitizeFileName(attachment.Name);
            var contentType = ModuleFileStorage.GetContentType(fileName);
            Response.Headers["X-Content-Type-Options"] = "nosniff";
            return File(bytes, contentType, fileName);
        }

        [HttpPost("Save")]
        public async Task<IActionResult> Save([FromBody] CustomerRequestSaveReq body)
        {
            var tenantId = GetTenantId();
            var userId = GetUserId() ?? 0;
            if (tenantId <= 0 || userId <= 0) return BadRequest(new { error = "Tenant and user are required" });
            if (body == null || string.IsNullOrWhiteSpace(body.Title))
                return BadRequest(new { error = "Title is required" });

            CustomerRequest entity;
            if (body.RequestId > 0)
            {
                entity = await _db.CustomerRequests
                    .FirstOrDefaultAsync(r => r.RequestId == body.RequestId && r.TenantId == tenantId)
                    ?? null!;
                if (entity == null) return NotFound(new { error = "Request not found" });
                if (!CanAccessRequest(entity)) return Forbid();
                if (IsCustomerPortal()
                    && (entity.Status == CustomerRequestStatus.Ordered
                        || entity.Status == CustomerRequestStatus.Cancelled))
                {
                    return BadRequest(new { error = "This request can no longer be edited" });
                }
            }
            else
            {
                if (!IsCustomerPortal() && body.PortalUserId <= 0)
                    return BadRequest(new { error = "PortalUserId is required when ERP creates a request" });

                var portalUser = await _db.UserDetails.AsNoTracking()
                    .FirstOrDefaultAsync(u => u.User_UniqueID == (IsCustomerPortal() ? userId : body.PortalUserId)
                        && u.TenantID == tenantId);
                entity = new CustomerRequest
                {
                    TenantId = tenantId,
                    PortalUserId = IsCustomerPortal() ? userId : body.PortalUserId,
                    CustomerId = portalUser?.CustomerId,
                    CompanyName = portalUser?.PortalCompanyName,
                    ContactName = $"{portalUser?.FirstName} {portalUser?.LastName}".Trim(),
                    ContactEmail = portalUser?.Email,
                    Status = CustomerRequestStatus.Submitted,
                    CreatedUtc = DateTime.UtcNow
                };
                _db.CustomerRequests.Add(entity);
            }

            entity.Title = body.Title.Trim();
            entity.Description = body.Description;
            entity.DesiredDate = body.DesiredDate;
            entity.LocationId = body.LocationId ?? entity.LocationId;
            if (!string.IsNullOrWhiteSpace(body.CompanyName)) entity.CompanyName = body.CompanyName.Trim();
            if (!string.IsNullOrWhiteSpace(body.ContactName)) entity.ContactName = body.ContactName.Trim();
            if (!IsCustomerPortal() && !string.IsNullOrWhiteSpace(body.Status))
                entity.Status = body.Status;
            else if (IsCustomerPortal() && entity.RequestId > 0
                     && entity.Status == CustomerRequestStatus.Submitted)
                entity.Status = CustomerRequestStatus.InDiscussion;
            entity.UpdatedUtc = DateTime.UtcNow;

            await _db.SaveChangesAsync();

            if (body.Details != null)
            {
                var existing = await _db.CustomerRequestDetails
                    .Where(d => d.RequestId == entity.RequestId && d.TenantId == tenantId)
                    .ToListAsync();
                _db.CustomerRequestDetails.RemoveRange(existing);

                var itemNo = 1;
                foreach (var line in body.Details)
                {
                    if (string.IsNullOrWhiteSpace(line.Description)) continue;
                    _db.CustomerRequestDetails.Add(new CustomerRequestDetail
                    {
                        RequestId = entity.RequestId,
                        TenantId = tenantId,
                        ItemNo = itemNo++,
                        Description = line.Description.Trim(),
                        PartRef = line.PartRef,
                        Qty = line.Qty <= 0 ? 1 : line.Qty,
                        Unit = line.Unit,
                        Notes = line.Notes,
                        ProductId = line.ProductId
                    });
                }
                await _db.SaveChangesAsync();
            }

            return Ok(new { requestId = entity.RequestId, status = entity.Status });
        }

        [HttpPost("SaveComments")]
        public async Task<IActionResult> SaveComments([FromBody] CustomerRequestCommentsReq body)
        {
            var tenantId = GetTenantId();
            var request = await _db.CustomerRequests
                .FirstOrDefaultAsync(r => r.RequestId == body.RequestId && r.TenantId == tenantId);
            if (request == null) return NotFound(new { error = "Request not found" });
            if (!CanAccessRequest(request)) return Forbid();

            if (IsCustomerPortal())
            {
                // Portal cannot mark internal; strip any internal flags they send.
                try
                {
                    var comments = JsonSerializer.Deserialize<List<Dictionary<string, JsonElement>>>(body.CommentsJson ?? "[]")
                                   ?? new List<Dictionary<string, JsonElement>>();
                    foreach (var c in comments)
                    {
                        c["isInternal"] = JsonSerializer.SerializeToElement(false);
                    }
                    request.CommentsJson = JsonSerializer.Serialize(comments);
                }
                catch
                {
                    request.CommentsJson = body.CommentsJson;
                }
            }
            else
            {
                request.CommentsJson = body.CommentsJson;
            }

            if (request.Status == CustomerRequestStatus.Submitted)
                request.Status = CustomerRequestStatus.InDiscussion;
            request.UpdatedUtc = DateTime.UtcNow;
            await _db.SaveChangesAsync();
            return Ok(new { ok = true, commentsJson = FilterCommentsForCaller(request.CommentsJson) });
        }

        [HttpGet("SuggestCustomerMatches")]
        public async Task<IActionResult> SuggestCustomerMatches([FromQuery] int portalUserId)
        {
            if (IsCustomerPortal()) return Forbid();
            var tenantId = GetTenantId();
            var user = await _db.UserDetails.AsNoTracking()
                .FirstOrDefaultAsync(u => u.User_UniqueID == portalUserId && u.TenantID == tenantId);
            if (user == null) return NotFound(new { error = "Portal user not found" });

            var email = (user.Email ?? "").Trim().ToLowerInvariant();
            var company = (user.PortalCompanyName ?? "").Trim().ToLowerInvariant();

            var customers = await _db.CustomerMaster.AsNoTracking()
                .Where(c => c.Tenantid == tenantId)
                .ToListAsync();

            var customerIds = customers.Select(c => c.customer_id).ToList();
            var contactEmails = await _db.CustomerContact.AsNoTracking()
                .Where(cc => customerIds.Contains(cc.customer_id))
                .Select(cc => new { cc.customer_id, cc.email })
                .ToListAsync();

            var scored = customers.Select(c =>
            {
                var score = 0;
                var reasons = new List<string>();
                var cEmail = (c.email ?? "").Trim().ToLowerInvariant();
                var cContact = (c.ContactEmail ?? "").Trim().ToLowerInvariant();
                if (!string.IsNullOrEmpty(email)
                    && (cEmail == email || cContact == email
                        || contactEmails.Any(ce => ce.customer_id == c.customer_id
                            && (ce.email ?? "").Trim().ToLowerInvariant() == email)))
                {
                    score += 100;
                    reasons.Add("email");
                }
                var cName = (c.company_name ?? "").Trim().ToLowerInvariant();
                if (!string.IsNullOrEmpty(company) && !string.IsNullOrEmpty(cName)
                    && (cName == company || cName.Contains(company) || company.Contains(cName)))
                {
                    score += 40;
                    reasons.Add("company");
                }
                return new
                {
                    c.customer_id,
                    c.customercode,
                    c.company_name,
                    c.email,
                    c.ContactEmail,
                    score,
                    reasons
                };
            })
            .Where(x => x.score > 0)
            .OrderByDescending(x => x.score)
            .Take(20)
            .ToList();

            return Ok(new
            {
                portalUser = new
                {
                    user.User_UniqueID,
                    user.Email,
                    user.FirstName,
                    user.LastName,
                    user.PortalCompanyName,
                    user.CustomerId,
                    user.Phone1
                },
                matches = scored
            });
        }

        [HttpPost("LinkCustomer")]
        public async Task<IActionResult> LinkCustomer([FromBody] LinkCustomerReq body)
        {
            if (IsCustomerPortal()) return Forbid();
            var tenantId = GetTenantId();
            var user = await _db.UserDetails
                .FirstOrDefaultAsync(u => u.User_UniqueID == body.PortalUserId && u.TenantID == tenantId);
            if (user == null) return NotFound(new { error = "Portal user not found" });

            var customer = await _db.CustomerMaster
                .FirstOrDefaultAsync(c => c.customer_id == body.CustomerId && c.Tenantid == tenantId);
            if (customer == null) return NotFound(new { error = "Customer not found" });

            user.CustomerId = customer.customer_id;
            var openRequests = await _db.CustomerRequests
                .Where(r => r.TenantId == tenantId && r.PortalUserId == user.User_UniqueID && r.CustomerId == null)
                .ToListAsync();
            foreach (var r in openRequests)
            {
                r.CustomerId = customer.customer_id;
                r.CompanyName = customer.company_name;
                r.UpdatedUtc = DateTime.UtcNow;
            }
            await _db.SaveChangesAsync();
            return Ok(new { customerId = customer.customer_id, customercode = customer.customercode, linkedRequests = openRequests.Count });
        }

        [HttpPost("CreateCustomerFromPortalUser")]
        public async Task<IActionResult> CreateCustomerFromPortalUser([FromBody] CreateCustomerFromPortalReq body)
        {
            if (IsCustomerPortal()) return Forbid();
            var tenantId = GetTenantId();
            var user = await _db.UserDetails
                .FirstOrDefaultAsync(u => u.User_UniqueID == body.PortalUserId && u.TenantID == tenantId);
            if (user == null) return NotFound(new { error = "Portal user not found" });

            var existingCodes = await _db.CustomerMaster.AsNoTracking()
                .Where(c => c.Tenantid == tenantId)
                .Select(c => c.customercode)
                .ToListAsync();
            var code = NextSimpleCustomerCode(existingCodes);

            // CustomerMaster has many legacy NOT NULL string columns without defaults.
            var customer = new CustomerMaster
            {
                Tenantid = tenantId,
                customercode = code,
                company_name = string.IsNullOrWhiteSpace(body.CompanyName)
                    ? (user.PortalCompanyName ?? "New Customer")
                    : body.CompanyName.Trim(),
                companyAlias = "",
                email = user.Email ?? "",
                ContactEmail = user.Email ?? "",
                Pointofcontact = $"{user.FirstName} {user.LastName}".Trim(),
                phone_number = user.Phone1 ?? "",
                WebAddress = "",
                firstname = user.FirstName ?? "",
                last_name = user.LastName ?? "",
                address = "",
                apartment = "",
                city = "",
                state = "",
                zip = "",
                country = "US",
                shippingAddress = "",
                shippingApartment = "",
                shippingCity = "",
                shippingStates = "",
                shippingZipCode = "",
                shippingCountry = "US",
                status = "Active",
                registration_date = DateTime.UtcNow
            };
            _db.CustomerMaster.Add(customer);
            await _db.SaveChangesAsync();

            user.CustomerId = customer.customer_id;
            var openRequests = await _db.CustomerRequests
                .Where(r => r.TenantId == tenantId && r.PortalUserId == user.User_UniqueID)
                .ToListAsync();
            foreach (var r in openRequests)
            {
                r.CustomerId = customer.customer_id;
                r.CompanyName = customer.company_name;
                r.UpdatedUtc = DateTime.UtcNow;
            }
            await _db.SaveChangesAsync();

            return Ok(new
            {
                customerId = customer.customer_id,
                customercode = customer.customercode,
                companyName = customer.company_name,
                linkedRequests = openRequests.Count
            });
        }

        [HttpPost("CreateQuotationFromRequest")]
        public async Task<IActionResult> CreateQuotationFromRequest([FromBody] CreateQuotationFromRequestReq body)
        {
            if (IsCustomerPortal()) return Forbid();
            var tenantId = GetTenantId();
            var userId = GetUserId() ?? 0;
            var request = await _db.CustomerRequests
                .FirstOrDefaultAsync(r => r.RequestId == body.RequestId && r.TenantId == tenantId);
            if (request == null) return NotFound(new { error = "Request not found" });
            if (!request.CustomerId.HasValue || request.CustomerId.Value <= 0)
                return BadRequest(new { error = "Link or create a customer before carving a quotation" });

            var customer = await _db.CustomerMaster.AsNoTracking()
                .FirstOrDefaultAsync(c => c.customer_id == request.CustomerId.Value && c.Tenantid == tenantId);
            if (customer == null) return BadRequest(new { error = "Customer not found" });

            var details = await _db.CustomerRequestDetails
                .Where(d => d.RequestId == request.RequestId && d.TenantId == tenantId)
                .OrderBy(d => d.ItemNo)
                .ToListAsync();

            var existingQuotations = await _db.QuotationOrder.AsNoTracking()
                .Where(q => q.Tenantid == tenantId)
                .Select(q => q.PONumber)
                .ToListAsync();
            var nextPo = existingQuotations.Count == 0 ? 1000 : Math.Max(1000, existingQuotations.Max() + 1);

            var quotation = new QuotationOrder
            {
                Tenantid = tenantId,
                CustomerID = customer.customer_id,
                customercode = customer.customercode ?? "",
                CustomerName = customer.company_name ?? request.CompanyName ?? "",
                address = customer.address ?? "",
                PONumber = nextPo,
                OrderDate = DateTime.UtcNow.Date,
                Status = "Draft",
                TotalAmount = 0,
                UserId = userId,
                UserToken = 0,
                Locationid = request.LocationId,
                RequestId = request.RequestId,
                BuyerName = request.ContactName ?? "",
                CustomerRefNo = $"CR-{request.RequestId}",
                shippingInstructions = "",
                ExternalCustomerPO = "",
                isConverted = 0
            };
            _db.QuotationOrder.Add(quotation);
            await _db.SaveChangesAsync();

            var itemNo = 1;
            foreach (var line in details)
            {
                _db.QuotationOrderDetails.Add(new QuotationOrderDetails
                {
                    OrderID = quotation.OrderID,
                    Tenantid = tenantId,
                    ItemNo = itemNo++,
                    partname = line.Description,
                    PartNo = line.PartRef ?? "",
                    QtyOrdered = (int)Math.Ceiling(line.Qty),
                    Unit = line.Unit ?? "EA",
                    UnitPrice = 0,
                    Discount = 0,
                    DiscountType = "Percent",
                    DueDate = request.DesiredDate ?? DateTime.UtcNow.Date.AddDays(14),
                    JobNumber = "",
                    JobDesc = line.Notes ?? "",
                    JobPriority = 0,
                    productid = line.ProductId,
                    leadTime = "",
                    notes = line.Notes ?? "",
                    isConverted = 0
                });
            }
            await _db.SaveChangesAsync();

            var attachmentsCopied = await CopyRequestAttachmentsToQuotationAsync(
                request.RequestId, quotation.OrderID, tenantId, userId);

            request.QuotationId = quotation.OrderID;
            request.Status = CustomerRequestStatus.Quoted;
            request.UpdatedUtc = DateTime.UtcNow;
            await _db.SaveChangesAsync();

            return Ok(new
            {
                quotationId = quotation.OrderID,
                poNumber = quotation.PONumber,
                requestId = request.RequestId,
                attachmentsCopied
            });
        }

        [HttpPost("AcceptQuotation")]
        public async Task<IActionResult> AcceptQuotation([FromBody] AcceptQuotationReq body)
        {
            var tenantId = GetTenantId();
            var quotation = await _db.QuotationOrder
                .FirstOrDefaultAsync(q => q.OrderID == body.QuotationId && q.Tenantid == tenantId);
            if (quotation == null) return NotFound(new { error = "Quotation not found" });

            if (IsCustomerPortal())
            {
                var customerId = GetCustomerId();
                if (!customerId.HasValue || customerId.Value != quotation.CustomerID)
                    return Forbid();
                if (!quotation.RequestId.HasValue)
                    return BadRequest(new { error = "Quotation is not linked to a portal request" });
            }

            if (string.Equals(quotation.Status, "Converted", StringComparison.OrdinalIgnoreCase)
                || quotation.isConverted == 1)
            {
                return BadRequest(new { error = "Quotation is already converted" });
            }

            quotation.Status = "Accepted";
            await _db.SaveChangesAsync();

            if (quotation.RequestId.HasValue)
            {
                var request = await _db.CustomerRequests
                    .FirstOrDefaultAsync(r => r.RequestId == quotation.RequestId.Value && r.TenantId == tenantId);
                if (request != null)
                {
                    request.Status = CustomerRequestStatus.QuoteAccepted;
                    request.QuotationId = quotation.OrderID;
                    request.UpdatedUtc = DateTime.UtcNow;
                    await _db.SaveChangesAsync();
                }
            }

            return Ok(new { quotationId = quotation.OrderID, status = quotation.Status });
        }

        [HttpGet("GetLinkedQuotation")]
        public async Task<IActionResult> GetLinkedQuotation([FromQuery] int requestId)
        {
            var tenantId = GetTenantId();
            var request = await _db.CustomerRequests.AsNoTracking()
                .FirstOrDefaultAsync(r => r.RequestId == requestId && r.TenantId == tenantId);
            if (request == null) return NotFound(new { error = "Request not found" });
            if (!CanAccessRequest(request)) return Forbid();
            if (!request.QuotationId.HasValue) return Ok(null);

            var q = await _db.QuotationOrder.AsNoTracking()
                .FirstOrDefaultAsync(x => x.OrderID == request.QuotationId.Value && x.Tenantid == tenantId);
            if (q == null) return Ok(null);

            var details = await _db.QuotationOrderDetails.AsNoTracking()
                .Where(d => d.OrderID == q.OrderID && d.Tenantid == tenantId)
                .OrderBy(d => d.ItemNo)
                .ToListAsync();

            return Ok(new
            {
                q.OrderID,
                q.PONumber,
                q.Status,
                q.TotalAmount,
                q.OrderDate,
                q.CustomerName,
                q.isConverted,
                q.convertedOrderId,
                Details = details
            });
        }

        [HttpPost("SetLineFulfillment")]
        public async Task<IActionResult> SetLineFulfillment([FromBody] SetLineFulfillmentReq body)
        {
            if (IsCustomerPortal()) return Forbid();
            var tenantId = GetTenantId();
            if (body.Lines == null || body.Lines.Count == 0)
                return BadRequest(new { error = "Lines are required" });

            var ids = body.Lines.Select(l => l.OrderDetailId).ToList();
            var details = await _db.CustomerOrderDetails
                .Where(d => ids.Contains(d.ID) && d.Tenantid == tenantId)
                .ToListAsync();

            foreach (var line in body.Lines)
            {
                var detail = details.FirstOrDefault(d => d.ID == line.OrderDetailId);
                if (detail == null) continue;
                var method = (line.FulfillmentMethod ?? "Make").Trim();
                if (!string.Equals(method, "Make", StringComparison.OrdinalIgnoreCase)
                    && !string.Equals(method, "Buy", StringComparison.OrdinalIgnoreCase))
                {
                    return BadRequest(new { error = $"Invalid fulfillment method for line {line.OrderDetailId}" });
                }
                detail.FulfillmentMethod = string.Equals(method, "Buy", StringComparison.OrdinalIgnoreCase) ? "Buy" : "Make";
            }

            await _db.SaveChangesAsync();
            return Ok(new { updated = details.Count });
        }

        [HttpPost("CreateVendorRfqFromOrderLines")]
        public async Task<IActionResult> CreateVendorRfqFromOrderLines([FromBody] CreateVendorRfqReq body)
        {
            if (IsCustomerPortal()) return Forbid();
            var tenantId = GetTenantId();
            var userId = GetUserId() ?? 0;
            if (body.CustomerOrderId <= 0 || body.OrderDetailIds == null || body.OrderDetailIds.Count == 0)
                return BadRequest(new { error = "Customer order and Buy line ids are required" });

            var order = await _db.CustomerOrder
                .FirstOrDefaultAsync(o => o.OrderID == body.CustomerOrderId && o.Tenantid == tenantId);
            if (order == null) return NotFound(new { error = "Customer order not found" });

            var lines = await _db.CustomerOrderDetails
                .Where(d => d.OrderID == body.CustomerOrderId
                    && d.Tenantid == tenantId
                    && body.OrderDetailIds.Contains(d.ID))
                .OrderBy(d => d.ItemNo)
                .ToListAsync();
            if (lines.Count == 0) return BadRequest(new { error = "No matching order lines" });

            foreach (var line in lines)
            {
                line.FulfillmentMethod = "Buy";
            }

            var existingVos = await _db.VendorQuotations.AsNoTracking()
                .Where(v => v.Tenantid == tenantId)
                .Select(v => v.PONumber)
                .ToListAsync();
            var nextPo = existingVos.Count == 0 ? 1000 : Math.Max(1000, existingVos.Max() + 1);

            var vq = new VendorQuotations
            {
                Tenantid = tenantId,
                PONumber = nextPo,
                OrderDate = DateTime.UtcNow.Date,
                DueDate = lines.Min(l => l.DueDate),
                Status = "Draft",
                TotalAmount = 0,
                UserId = userId,
                UserToken = 0,
                VendorID = 0,
                VendorName = "",
                vendorcode = "",
                address = "",
                contactName = "",
                VendorOrderType = "RFQ",
                VendorPoNumber = "",
                shippingInstructions = $"Buy RFQ for CO#{order.PONumber}",
                AdditionalNotes = $"Created from customer order {order.OrderID}",
                locationid = order.locationId,
                isSent = false,
                isconverted = 0,
                CustomerOrderId = order.OrderID,
                IsResponseOnly = false
            };
            _db.VendorQuotations.Add(vq);
            await _db.SaveChangesAsync();

            var itemNo = 1;
            foreach (var line in lines)
            {
                _db.VendorQuotationsDetails.Add(new VendorQuotationsDetails
                {
                    OrderID = vq.OrderID,
                    Tenantid = tenantId,
                    ItemNo = itemNo++,
                    itemname = line.partname,
                    PartNo = line.PartNo,
                    QtyOrdered = line.QtyOrdered,
                    Unit = line.Unit,
                    UnitPrice = 0,
                    Discount = 0,
                    DiscountType = "Percent",
                    DueDate = line.DueDate,
                    JobDesc = line.JobDesc ?? "",
                    JobNumber = line.JobNumber ?? "",
                    notes = line.notes ?? "",
                    productid = line.productid,
                    LineType = "Subcontract",
                    glcode = "",
                    Received = ""
                });
                line.VendorQuotationId = vq.OrderID;
            }

            await _db.SaveChangesAsync();
            return Ok(new
            {
                vendorQuotationId = vq.OrderID,
                poNumber = vq.PONumber,
                lineCount = lines.Count,
                message = "Master vendor RFQ created. Use multi-vendor send from Vendor Quotations to solicit bids."
            });
        }

        private bool CanAccessRequest(CustomerRequest request)
        {
            if (!IsCustomerPortal()) return true;
            var userId = GetUserId() ?? 0;
            return request.PortalUserId == userId;
        }

        private string? FilterCommentsForCaller(string? commentsJson)
        {
            if (string.IsNullOrWhiteSpace(commentsJson) || !IsCustomerPortal())
                return commentsJson;
            try
            {
                using var doc = JsonDocument.Parse(commentsJson);
                if (doc.RootElement.ValueKind != JsonValueKind.Array) return "[]";
                var visible = new List<JsonElement>();
                foreach (var el in doc.RootElement.EnumerateArray())
                {
                    var isInternal = el.TryGetProperty("isInternal", out var flag)
                        && flag.ValueKind == JsonValueKind.True;
                    if (!isInternal
                        && el.TryGetProperty("IsInternal", out var flag2)
                        && flag2.ValueKind == JsonValueKind.True)
                    {
                        isInternal = true;
                    }
                    if (!isInternal) visible.Add(el.Clone());
                }
                return JsonSerializer.Serialize(visible);
            }
            catch
            {
                return commentsJson;
            }
        }

        private static string NextSimpleCustomerCode(IEnumerable<string?> takenCodes)
        {
            var taken = new HashSet<string>(
                takenCodes.Where(c => !string.IsNullOrWhiteSpace(c)).Select(c => c!.Trim()),
                StringComparer.OrdinalIgnoreCase);
            var seq = 1;
            while (taken.Contains($"C{seq}")) seq++;
            return $"C{seq}";
        }

        private async Task<List<object>> ListAttachmentDtosAsync(int requestId, int tenantId)
        {
            var rows = await _db.CustomerRequestAttachments.AsNoTracking()
                .Where(a => a.RequestId == requestId && a.TenantId == tenantId)
                .OrderBy(a => a.Id)
                .ToListAsync();
            return rows.Select(ToAttachmentDto).ToList();
        }

        private static object ToAttachmentDto(CustomerRequestAttachment a) => new
        {
            id = a.Id,
            name = a.Name,
            size = a.Size,
            fileUniqueno = a.FileUniqueno,
            uploadFile = a.UploadFile,
            fileUrl = a.UploadFile,
            fileCode = a.FileCode,
            createdBy = a.CreatedBy,
            contentType = ModuleFileStorage.GetContentType(a.Name)
        };

        private async Task SyncAttachmentsJsonAsync(CustomerRequest request)
        {
            var rows = await _db.CustomerRequestAttachments.AsNoTracking()
                .Where(a => a.RequestId == request.RequestId && a.TenantId == request.TenantId)
                .OrderBy(a => a.Id)
                .Select(a => new
                {
                    id = a.Id,
                    name = a.Name,
                    size = a.Size,
                    fileUniqueno = a.FileUniqueno,
                    uploadFile = a.UploadFile,
                    fileCode = a.FileCode
                })
                .ToListAsync();

            request.AttachmentsJson = rows.Count == 0
                ? null
                : JsonSerializer.Serialize(rows);
            _db.CustomerRequests.Update(request);
            await _db.SaveChangesAsync();
        }

        /// <summary>
        /// Copies request drawings/docs into the carved customer quotation (independent blobs).
        /// </summary>
        private async Task<int> CopyRequestAttachmentsToQuotationAsync(
            int requestId, int quotationOrderId, int tenantId, int userId)
        {
            var sourceAttachments = await _db.CustomerRequestAttachments.AsNoTracking()
                .Where(a => a.RequestId == requestId && a.TenantId == tenantId)
                .OrderBy(a => a.Id)
                .ToListAsync();
            if (sourceAttachments.Count == 0) return 0;

            var copied = 0;
            var dtoList = new List<object>();
            foreach (var src in sourceAttachments)
            {
                if (string.IsNullOrWhiteSpace(src.UploadFile)) continue;

                var nextFileUniqueNo = await _db.QuotationOrderAttachment.AnyAsync()
                    ? await _db.QuotationOrderAttachment.MaxAsync(x => x.FileUniqueno) + 1
                    : 1;
                var ext = Path.GetExtension(src.UploadFile) ?? "";
                var blobName = $"{nextFileUniqueNo}{ext}";

                var sourceInfo = ModuleFileStorage.CreateFileInfo(
                    tenantId, ModuleFileStorage.CustomerRequestsFolder, src.UploadFile, userId);
                var destInfo = ModuleFileStorage.CreateFileInfo(
                    tenantId, ModuleFileStorage.QuotationsFolder, blobName, userId);

                var ok = await ModuleFileStorage.CopyBlobAsync(_db, _configuration, sourceInfo, destInfo);
                if (!ok) continue;

                var row = new QuotationOrderAttachment
                {
                    orderid = quotationOrderId,
                    Name = src.Name,
                    size = src.Size,
                    FileUniqueno = nextFileUniqueNo,
                    UploadFile = blobName,
                    TenantID = tenantId,
                    FileCode = src.FileCode ?? "",
                    Pageno = "0",
                    createdby = userId
                };
                _db.QuotationOrderAttachment.Add(row);
                await _db.SaveChangesAsync();
                copied++;
                dtoList.Add(new
                {
                    id = row.Id,
                    name = row.Name,
                    size = row.size,
                    fileUniqueno = row.FileUniqueno,
                    uploadFile = row.UploadFile,
                    fileUrl = row.UploadFile,
                    pageNo = row.Pageno,
                    createdBy = row.createdby
                });
            }

            if (dtoList.Count > 0)
            {
                var quotation = await _db.QuotationOrder
                    .FirstOrDefaultAsync(q => q.OrderID == quotationOrderId && q.Tenantid == tenantId);
                if (quotation != null)
                {
                    quotation.AttachmentsJson = JsonSerializer.Serialize(dtoList);
                    await _db.SaveChangesAsync();
                }
            }

            return copied;
        }
    }

    public class CustomerRequestSaveReq
    {
        public int RequestId { get; set; }
        public string Title { get; set; } = "";
        public string? Description { get; set; }
        public string? CompanyName { get; set; }
        public string? ContactName { get; set; }
        public DateTime? DesiredDate { get; set; }
        public int? LocationId { get; set; }
        public string? Status { get; set; }
        public int PortalUserId { get; set; }
        public List<CustomerRequestDetailReq>? Details { get; set; }
    }

    public class CustomerRequestDetailReq
    {
        public string Description { get; set; } = "";
        public string? PartRef { get; set; }
        public decimal Qty { get; set; }
        public string? Unit { get; set; }
        public string? Notes { get; set; }
        public int? ProductId { get; set; }
    }

    public class CustomerRequestCommentsReq
    {
        public int RequestId { get; set; }
        public string? CommentsJson { get; set; }
    }

    public class LinkCustomerReq
    {
        public int PortalUserId { get; set; }
        public int CustomerId { get; set; }
    }

    public class CreateCustomerFromPortalReq
    {
        public int PortalUserId { get; set; }
        public string? CompanyName { get; set; }
    }

    public class CreateQuotationFromRequestReq
    {
        public int RequestId { get; set; }
    }

    public class AcceptQuotationReq
    {
        public int QuotationId { get; set; }
    }

    public class SetLineFulfillmentReq
    {
        public List<LineFulfillmentItem> Lines { get; set; } = new();
    }

    public class LineFulfillmentItem
    {
        public int OrderDetailId { get; set; }
        public string FulfillmentMethod { get; set; } = "Make";
    }

    public class CreateVendorRfqReq
    {
        public int CustomerOrderId { get; set; }
        public List<int> OrderDetailIds { get; set; } = new();
    }
}
