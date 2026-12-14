using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using CimmpleAPI.Data;
using CimmpleAPI.Data.Models;
using CimmpleAPI.Data.Dtos;
using CimmpleAPI.Services;
using CimmpleAPI.Services.Workflow;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;

namespace CimmpleAPI.Controllers
{
    [ApiController]
    [Route("api/[controller]")]
    public class ShippingController : ApiBaseController
    {
        private readonly CimmpleDbContext _context;
        private readonly InventoryService _inventoryService;
        private readonly NotificationService _notificationService;
        private readonly WorkflowSyncService _workflowSync;

        public ShippingController(
            CimmpleDbContext context,
            InventoryService inventoryService,
            NotificationService notificationService,
            WorkflowSyncService workflowSync)
        {
            _context = context;
            _inventoryService = inventoryService;
            _notificationService = notificationService;
            _workflowSync = workflowSync;
        }

        [HttpGet("GetShippableItems/{orderId}")]
        public IActionResult GetShippableItems(int orderId)
        {
            try
            {
                var tenantId = GetTenantId();
                var denied = DenyOrderLocation(orderId, tenantId);
                if (denied != null)
                    return denied;

                var detailsList = _context.CustomerOrderDetails
                    .AsNoTracking()
                    .Where(d => d.OrderID == orderId && d.Tenantid == tenantId)
                    .ToList();

                var orderDetailIds = detailsList.Select(d => d.ID).ToList();
                var shippingDetails = _context.ShippingDetails
                    .Where(sd => sd.OrderDetailID.HasValue && orderDetailIds.Contains(sd.OrderDetailID.Value))
                    .Join(_context.Shipping,
                        sd => sd.ShipmentId,
                        s => s.Id,
                        (sd, s) => new { sd.OrderDetailID, sd.ShippedQty, s.TenantId })
                    .Where(x => x.TenantId == tenantId)
                    .GroupBy(x => x.OrderDetailID!.Value)
                    .ToDictionary(g => g.Key, g => g.Sum(x => x.ShippedQty));

                var jobOrdersByDetail = _context.JobOrderMaster
                    .AsNoTracking()
                    .Where(jo => jo.Tenantid == tenantId && orderDetailIds.Contains(jo.CustomerOrderDetailID))
                    .Select(jo => new { jo.CustomerOrderDetailID, jo.Status, jo.JobOrderID, jo.CreatedDate })
                    .ToList()
                    .GroupBy(jo => jo.CustomerOrderDetailID)
                    .ToDictionary(g => g.Key, g => g.First());

                var orderDate = _context.CustomerOrder
                    .AsNoTracking()
                    .Where(o => o.OrderID == orderId && o.Tenantid == tenantId)
                    .Select(o => (DateTime?)o.OrderDate)
                    .FirstOrDefault();

                var productIds = detailsList
                    .Where(d => d.productid.HasValue && d.productid.Value > 0)
                    .Select(d => d.productid!.Value)
                    .Distinct()
                    .ToList();
                var onHandByProduct = productIds.Count == 0
                    ? new Dictionary<int, decimal>()
                    : _context.InventoryBalance
                        .AsNoTracking()
                        .Where(b => b.Tenantid == tenantId && b.ProductId != null && productIds.Contains(b.ProductId.Value))
                        .GroupBy(b => b.ProductId!.Value)
                        .Select(g => new { ProductId = g.Key, Qty = g.Sum(x => x.QuantityOnHand) })
                        .ToList()
                        .ToDictionary(x => x.ProductId, x => x.Qty);

                var vendorOrderIds = detailsList
                    .Where(d => d.VendorOrderId.HasValue && d.VendorOrderId.Value > 0)
                    .Select(d => d.VendorOrderId!.Value)
                    .Distinct()
                    .ToList();
                var receivedByVendorOrderPart = new Dictionary<(int OrderId, string PartNo), int>();
                if (vendorOrderIds.Count > 0)
                {
                    var voLines = _context.VendorOrderDetails
                        .AsNoTracking()
                        .Where(v => vendorOrderIds.Contains(v.OrderID) && v.Tenantid == tenantId)
                        .Select(v => new { v.OrderID, v.PartNo, v.ReceivedQty })
                        .ToList();
                    foreach (var group in voLines.GroupBy(v => (v.OrderID, PartNo: (v.PartNo ?? "").Trim().ToLowerInvariant())))
                    {
                        receivedByVendorOrderPart[group.Key] = group.Sum(x => x.ReceivedQty ?? 0);
                    }
                }

                var shippableItems = detailsList.Select(d =>
                {
                    var calculatedShippedQty = shippingDetails.ContainsKey(d.ID) ? shippingDetails[d.ID] : d.ShippedQty;
                    var hasJobOrder = jobOrdersByDetail.ContainsKey(d.ID);
                    decimal? onHand = null;
                    if (d.productid.HasValue && onHandByProduct.TryGetValue(d.productid.Value, out var qtyOnHand))
                        onHand = qtyOnHand;
                    var fulfillmentMethod = string.IsNullOrWhiteSpace(d.FulfillmentMethod) ? "Make" : d.FulfillmentMethod.Trim();
                    var isBuy = string.Equals(fulfillmentMethod, "Buy", StringComparison.OrdinalIgnoreCase);
                    var vendorOrderId = d.VendorOrderId;
                    var buyReady = false;
                    var availableQty = d.QtyOrdered - calculatedShippedQty;
                    if (isBuy && vendorOrderId.HasValue && vendorOrderId.Value > 0)
                    {
                        var partKey = (vendorOrderId.Value, (d.PartNo ?? "").Trim().ToLowerInvariant());
                        var received = receivedByVendorOrderPart.TryGetValue(partKey, out var qty) ? qty : 0;
                        availableQty = BuyFulfillmentRules.AvailableToShip(d.QtyOrdered, calculatedShippedQty, received);
                        buyReady = BuyFulfillmentRules.IsBuyReady(d.QtyOrdered, calculatedShippedQty, received);
                    }
                    else if (isBuy)
                    {
                        availableQty = 0;
                        buyReady = false;
                    }
                    return new
                    {
                        id = d.ID,
                        itemNo = d.ItemNo,
                        partNo = d.PartNo,
                        partName = d.partname,
                        qtyOrdered = d.QtyOrdered,
                        shippedQty = calculatedShippedQty,
                        availableQty,
                        shippingStatus = d.ShippingStatus,
                        hasJobOrder,
                        jobOrderStatus = hasJobOrder ? (jobOrdersByDetail[d.ID].Status ?? "Draft") : "No Job Order",
                        quantityOnHand = onHand,
                        minShipDate = hasJobOrder
                            ? jobOrdersByDetail[d.ID].CreatedDate.ToString("yyyy-MM-dd")
                            : orderDate?.ToString("yyyy-MM-dd"),
                        fulfillmentMethod,
                        vendorOrderId,
                        buyReady
                    };
                }).ToList();

                return Ok(new { result = shippableItems });
            }
            catch (Exception ex)
            {
                return StatusCode(500, new { error = ex.Message });
            }
        }

        [HttpPost("CreateShipment")]
        public async Task<IActionResult> CreateShipment([FromBody] CreateShipmentRequest request)
        {
            await using (var transaction = await _context.Database.BeginTransactionAsync())
            {
                try
                {
                    var tenantId = GetTenantId();
                    var userId = GetUserId();
                    var denied = DenyOrderLocation(request.OrderId, tenantId);
                    if (denied != null)
                        return denied;

                    // Validate all line items are ready to ship
                    foreach (var item in request.LineItems)
                    {
                        var detail = _context.CustomerOrderDetails
                            .FirstOrDefault(d => d.ID == item.OrderDetailId && d.Tenantid == tenantId);

                        if (detail == null)
                            return BadRequest(new { error = $"Order detail {item.OrderDetailId} not found" });

                        // Check quantity availability
                        var availableQty = detail.QtyOrdered - detail.ShippedQty;
                        if (item.QtyToShip > availableQty)
                            return BadRequest(new { error = $"Cannot ship {item.QtyToShip} units of item {detail.ItemNo}. Only {availableQty} available." });

                        // If there's a job order, check if it's completed
                        var jobOrder = _context.JobOrderMaster
                            .FirstOrDefault(jo => jo.CustomerOrderDetailID == detail.ID && jo.Tenantid == tenantId);

                        if (jobOrder != null && jobOrder.Status != "Completed")
                            return BadRequest(new { error = $"Job Order for item {detail.ItemNo} is not completed. Status: {jobOrder.Status}" });

                        if (request.ShipDate.HasValue)
                        {
                            var shipDate = request.ShipDate.Value.Date;
                            if (jobOrder != null)
                            {
                                if (shipDate < jobOrder.CreatedDate.Date)
                                    return BadRequest(new { error = $"Ship Date cannot be earlier than the Job Start Date ({jobOrder.CreatedDate:yyyy-MM-dd}) of Job Order {jobOrder.JobOrderNumber} for item {detail.ItemNo}." });
                            }
                            else
                            {
                                var orderDate = _context.CustomerOrder
                                    .AsNoTracking()
                                    .Where(o => o.OrderID == detail.OrderID && o.Tenantid == tenantId)
                                    .Select(o => (DateTime?)o.OrderDate)
                                    .FirstOrDefault();
                                if (orderDate.HasValue && shipDate < orderDate.Value.Date)
                                    return BadRequest(new { error = $"Ship Date cannot be earlier than the Order Date ({orderDate.Value:yyyy-MM-dd}) for item {detail.ItemNo}." });
                            }
                        }
                    }

                    // Generate shipment number
                    var shipmentNumber = GenerateShipmentNumber(tenantId);

                    // Create shipment header
                    var shipment = new Shipping
                    {
                        ShipmentNo = shipmentNumber,
                        OrderId = request.OrderId,
                        ShipVia = request.Courier,
                        CourierTrackingNo = request.TrackingNumber,
                        TotalBoxNo = request.Boxes,
                        PackingType = request.PackingType ?? "Standard",
                        Terms = request.Terms ?? "",
                        ShipmentDate = request.ShipDate ?? DateTime.Now,
                        TenantId = tenantId,
                        Notes = request.Notes ?? ""
                    };

                    _context.Shipping.Add(shipment);
                    await _context.SaveChangesAsync();

                    var order = await _context.CustomerOrder
                        .FirstOrDefaultAsync(o => o.OrderID == request.OrderId && o.Tenantid == tenantId);
                    var orderLocationId = order != null && order.locationId > 0 ? order.locationId : (int?)null;

                    // Create shipment details
                    foreach (var item in request.LineItems)
                    {
                        var detail = _context.CustomerOrderDetails
                            .First(d => d.ID == item.OrderDetailId);

                        var shippingDetail = new ShippingDetails
                        {
                            ShipmentId = shipment.Id,
                            OrderDetailID = item.OrderDetailId,
                            JobId = GetJobIdForOrderDetail(item.OrderDetailId, tenantId) ?? 0,
                            ShippedQty = item.QtyToShip
                        };

                        _context.ShippingDetails.Add(shippingDetail);

                        // Update line item shipped quantity and status
                        detail.ShippedQty += item.QtyToShip;

                        if (detail.ShippedQty >= detail.QtyOrdered)
                            detail.ShippingStatus = "Shipped";
                        else if (detail.ShippedQty > 0)
                            detail.ShippingStatus = "Partially Shipped";
                        else
                            detail.ShippingStatus = "Ready to Ship";

                        var inventoryError = await IssueFinishedGoodsForShipmentAsync(
                            tenantId,
                            detail,
                            item.QtyToShip,
                            shipment.Id,
                            shipmentNumber,
                            orderLocationId,
                            userId);
                        if (!string.IsNullOrEmpty(inventoryError))
                        {
                            await transaction.RollbackAsync();
                            return BadRequest(new { error = inventoryError });
                        }
                    }

                    // Update order status
                    var previousShipStatus = await UpdateOrderShippingStatusAsync(request.OrderId, tenantId);

                    await _context.SaveChangesAsync();
                    await transaction.CommitAsync();
                    await _workflowSync.TryRefreshCustomerOrderAsync(tenantId, request.OrderId, GetUserId());

                    if (previousShipStatus != null
                        && DomainNotificationHelper.StatusBecame(previousShipStatus.Previous, previousShipStatus.Current, "Shipped"))
                    {
                        await DomainNotificationHelper.NotifyUserAsync(
                            _notificationService,
                            tenantId,
                            previousShipStatus.OwnerUserId,
                            GetUserId(),
                            NotificationService.TypeCustomerOrderShipped,
                            $"CO-{previousShipStatus.PoNumber} shipped",
                            $"Customer order CO-{previousShipStatus.PoNumber} was fully shipped.",
                            "CustomerOrder",
                            request.OrderId,
                            $"/orders/customer?open={request.OrderId}");
                    }

                    return Ok(new { result = new { shipmentId = shipment.Id, shipmentNumber = shipmentNumber, message = "Shipment created successfully" } });
                }
                catch (Exception ex)
                {
                    await transaction.RollbackAsync();
                    return StatusCode(500, new { error = ex.Message });
                }
            }
        }

        [HttpGet("GetShipmentDetails/{shipmentId}")]
        public IActionResult GetShipmentDetails(int shipmentId)
        {
            try
            {
                var tenantId = GetTenantId();
                var shipmentOrderId = _context.Shipping.AsNoTracking()
                    .Where(s => s.Id == shipmentId && s.TenantId == tenantId)
                    .Select(s => (int?)s.OrderId)
                    .FirstOrDefault();
                if (!shipmentOrderId.HasValue)
                    return NotFound(new { error = "Shipment not found" });
                var denied = DenyOrderLocation(shipmentOrderId.Value, tenantId);
                if (denied != null)
                    return denied;

                var shipmentHeader = _context.Shipping
                    .Where(s => s.Id == shipmentId && s.TenantId == tenantId)
                    .Join(_context.CustomerOrder,
                        s => s.OrderId,
                        o => o.OrderID,
                        (s, o) => new { Shipment = s, Order = o })
                    .Select(so => new
                    {
                        id = so.Shipment.Id,
                        shipmentNo = so.Shipment.ShipmentNo,
                        orderId = so.Order.OrderID,
                        orderNumber = $"CO#{so.Order.PONumber}",
                        customerName = so.Order.CustomerName,
                        customerCode = so.Order.customercode,
                        courier = so.Shipment.ShipVia,
                        trackingNumber = so.Shipment.CourierTrackingNo,
                        shipmentDate = so.Shipment.ShipmentDate.ToString("yyyy-MM-dd"),
                        boxes = so.Shipment.TotalBoxNo,
                        packingType = so.Shipment.PackingType,
                        terms = so.Shipment.Terms,
                        notes = so.Shipment.Notes ?? ""
                    })
                    .FirstOrDefault();

                if (shipmentHeader == null)
                {
                    return NotFound(new { error = "Shipment not found" });
                }

                var rawItems = _context.ShippingDetails
                    .Where(sd => sd.ShipmentId == shipmentHeader.id)
                    .Join(_context.CustomerOrderDetails,
                        sd => sd.OrderDetailID,
                        od => od.ID,
                        (sd, od) => new
                        {
                            orderDetailId = od.ID,
                            partNo = od.PartNo,
                            partName = od.partname,
                            qtyShipped = sd.ShippedQty,
                            unitPrice = od.UnitPrice,
                            discount = od.Discount,
                            discountType = od.DiscountType
                        })
                    .ToList();

                var items = rawItems.Select(x => new
                {
                    x.orderDetailId,
                    x.partNo,
                    x.partName,
                    x.qtyShipped,
                    x.unitPrice,
                    discount = x.discount,
                    discountType = string.IsNullOrWhiteSpace(x.discountType) ? "Percent" : x.discountType,
                    lineTotal = ComputeLineNet(x.qtyShipped, x.unitPrice, x.discount, x.discountType)
                }).ToList();

                var shipment = new
                {
                    shipmentHeader.id,
                    shipmentHeader.shipmentNo,
                    shipmentHeader.orderId,
                    shipmentHeader.orderNumber,
                    shipmentHeader.customerName,
                    shipmentHeader.customerCode,
                    shipmentHeader.courier,
                    shipmentHeader.trackingNumber,
                    shipmentHeader.shipmentDate,
                    shipmentHeader.boxes,
                    shipmentHeader.packingType,
                    shipmentHeader.terms,
                    shipmentHeader.notes,
                    items,
                    totalAmount = items.Sum(i => i.lineTotal)
                };

                return Ok(new { result = shipment });
            }
            catch (Exception ex)
            {
                return StatusCode(500, new { error = ex.Message });
            }
        }

        private static decimal ComputeLineNet(int qty, decimal unitPrice, decimal discount, string? discountType)
        {
            var subtotal = qty * unitPrice;
            if (subtotal <= 0)
                return 0;

            var discountAmount = string.Equals(discountType, "Amount", StringComparison.OrdinalIgnoreCase)
                ? Math.Min(Math.Max(discount, 0), subtotal)
                : subtotal * (Math.Min(Math.Max(discount, 0), 100m) / 100m);

            return Math.Round(Math.Max(0, subtotal - discountAmount), 2);
        }

        [HttpGet("GetShipments/{orderId}")]
        public IActionResult GetShipments(int orderId)
        {
            try
            {
                var tenantId = GetTenantId();
                var denied = DenyOrderLocation(orderId, tenantId);
                if (denied != null)
                    return denied;

                var shipments = _context.Shipping
                    .Where(s => s.OrderId == orderId && s.TenantId == tenantId)
                    .OrderByDescending(s => s.ShipmentDate)
                    .Select(s => new
                    {
                        id = s.Id,
                        shipmentNo = s.ShipmentNo,
                        courier = s.ShipVia,
                        trackingNumber = s.CourierTrackingNo,
                        boxes = s.TotalBoxNo,
                        packingType = s.PackingType,
                        shipmentDate = s.ShipmentDate,
                        notes = s.Notes ?? "",
                        items = _context.ShippingDetails
                            .Where(sd => sd.ShipmentId == s.Id)
                            .Select(sd => new
                            {
                                orderDetailId = sd.OrderDetailID,
                                qtyShipped = sd.ShippedQty,
                                partNo = _context.CustomerOrderDetails
                                    .Where(d => d.ID == sd.OrderDetailID)
                                    .Select(d => d.PartNo)
                                    .FirstOrDefault()
                            })
                            .ToList()
                    })
                    .ToList();

                return Ok(new { result = shipments });
            }
            catch (Exception ex)
            {
                return StatusCode(500, new { error = ex.Message });
            }
        }

        [HttpGet("GetAllShipments")]
        public IActionResult GetAllShipments(
            [FromQuery] string status = "All",
            [FromQuery] string searchTerm = "",
            [FromQuery] int? customerId = null,
            [FromQuery] string dateRange = "Last 30 Days",
            [FromQuery] string startDate = null,
            [FromQuery] string endDate = null,
            [FromQuery] int? locationId = null)
        {
            try
            {
                var tenantId = GetTenantId();
                if (!TryResolveListLocationFilter(locationId, out var filterLocationId, out var forbid, out var restrictToLocationIds))
                    return forbid!;

                // Build base query
                var shipmentsQuery = _context.Shipping
                    .Where(s => s.TenantId == tenantId)
                    .Join(_context.CustomerOrder,
                        s => s.OrderId,
                        o => o.OrderID,
                        (s, o) => new { Shipment = s, Order = o })
                    .Select(so => new
                    {
                        shipment = so.Shipment,
                        order = so.Order,
                        totalItems = _context.ShippingDetails
                            .Where(sd => sd.ShipmentId == so.Shipment.Id)
                            .Sum(sd => sd.ShippedQty),
                        itemCount = _context.ShippingDetails
                            .Where(sd => sd.ShipmentId == so.Shipment.Id)
                            .Count()
                    });

                if (filterLocationId.HasValue)
                {
                    shipmentsQuery = shipmentsQuery.Where(x => x.order.locationId == filterLocationId.Value);
                }
                else if (restrictToLocationIds != null)
                {
                    var allowed = restrictToLocationIds.ToList();
                    shipmentsQuery = allowed.Count == 0
                        ? shipmentsQuery.Where(x => false)
                        : shipmentsQuery.Where(x => allowed.Contains(x.order.locationId));
                }

                // Apply filters
                if (!string.IsNullOrEmpty(searchTerm))
                {
                    shipmentsQuery = shipmentsQuery.Where(x =>
                        x.shipment.ShipmentNo.Contains(searchTerm) ||
                        x.order.CustomerName.Contains(searchTerm) ||
                        x.shipment.CourierTrackingNo.Contains(searchTerm));
                }

                if (customerId.HasValue)
                {
                    shipmentsQuery = shipmentsQuery.Where(x => x.order.CustomerID == customerId.Value);
                }

                // Date range filter (presets + optional custom start/end, aligned with Customer Invoices)
                var now = DateTime.Now;
                DateTime? reqStartDate = null;
                DateTime? reqEndDate = null;
                switch ((dateRange ?? "").Trim().ToLowerInvariant())
                {
                    case "this week":
                        reqStartDate = now.Date.AddDays(-(int)now.DayOfWeek);
                        reqEndDate = reqStartDate.Value.AddDays(6);
                        break;
                    case "last 7 days":
                        reqStartDate = now.Date.AddDays(-7);
                        break;
                    case "last 30 days":
                        reqStartDate = now.Date.AddDays(-30);
                        break;
                    case "last 90 days":
                        reqStartDate = now.Date.AddDays(-90);
                        break;
                    case "this month":
                        reqStartDate = new DateTime(now.Year, now.Month, 1);
                        break;
                    case "last month":
                        reqStartDate = new DateTime(now.Year, now.Month, 1).AddMonths(-1);
                        reqEndDate = new DateTime(now.Year, now.Month, 1).AddDays(-1);
                        break;
                    case "this year":
                        reqStartDate = new DateTime(now.Year, 1, 1);
                        break;
                    case "custom":
                    case "all":
                    case "all dates":
                        break;
                    default:
                        // Unknown preset: do not silently rewrite to last 30 days
                        break;
                }

                if (!string.IsNullOrWhiteSpace(startDate) && DateTime.TryParse(startDate, out var parsedStart))
                {
                    shipmentsQuery = shipmentsQuery.Where(x => x.shipment.ShipmentDate >= parsedStart.Date);
                }
                else if (reqStartDate.HasValue)
                {
                    shipmentsQuery = shipmentsQuery.Where(x => x.shipment.ShipmentDate >= reqStartDate.Value);
                }

                if (!string.IsNullOrWhiteSpace(endDate) && DateTime.TryParse(endDate, out var parsedEnd))
                {
                    var endOfDay = parsedEnd.Date.AddDays(1).AddTicks(-1);
                    shipmentsQuery = shipmentsQuery.Where(x => x.shipment.ShipmentDate <= endOfDay);
                }
                else if (reqEndDate.HasValue)
                {
                    shipmentsQuery = shipmentsQuery.Where(x => x.shipment.ShipmentDate <= reqEndDate.Value);
                }

                // Get results and format
                var shipments = shipmentsQuery
                    .OrderByDescending(x => x.shipment.ShipmentDate)
                    .Select(x => new
                    {
                        id = x.shipment.Id,
                        shipmentNo = x.shipment.ShipmentNo,
                        orderId = x.order.OrderID,
                        orderNumber = $"CO#{x.order.PONumber}",
                        customerName = x.order.CustomerName,
                        customerCode = x.order.customercode,
                        courier = x.shipment.ShipVia,
                        trackingNumber = x.shipment.CourierTrackingNo,
                        shipmentDate = x.shipment.ShipmentDate.ToString("yyyy-MM-dd"),
                        totalItems = x.totalItems,
                        itemCount = x.itemCount,
                        boxes = x.shipment.TotalBoxNo,
                        packingType = x.shipment.PackingType,
                        notes = x.shipment.Notes ?? "",
                        status = "Shipped" // All shipments are considered shipped
                    })
                    .ToList();

                return Ok(new { result = shipments });
            }
            catch (Exception ex)
            {
                return StatusCode(500, new { error = ex.Message });
            }
        }

        [HttpGet("CheckShipmentDeletionImpact")]
        public IActionResult CheckShipmentDeletionImpact([FromQuery] int shipmentId, [FromQuery] int tenantId)
        {
            try
            {
                var shipment = _context.Shipping
                    .FirstOrDefault(s => s.Id == shipmentId && s.TenantId == tenantId);

                if (shipment == null)
                {
                    return NotFound(new { error = "Shipment not found" });
                }

                var denied = DenyOrderLocation(shipment.OrderId, tenantId);
                if (denied != null)
                    return denied;

                var impact = new DeletionImpactResult
                {
                    CanDelete = true,
                    BlockingReasons = new List<string>(),
                    WillBeDeleted = new List<ImpactedEntity>(),
                    WillBeAffected = new List<ImpactedEntity>(),
                    Warnings = new List<string>()
                };

                // Get shipping details
                var shippingDetails = _context.ShippingDetails
                    .Where(sd => sd.ShipmentId == shipmentId)
                    .ToList();

                if (shippingDetails.Any())
                {
                    impact.WillBeDeleted.Add(new ImpactedEntity
                    {
                        EntityType = "Shipping Details",
                        Count = shippingDetails.Count,
                        Description = $"{shippingDetails.Count} line item(s) will be deleted"
                    });

                    // Check which order details will be affected
                    var orderDetailIds = shippingDetails
                        .Where(sd => sd.OrderDetailID.HasValue)
                        .Select(sd => sd.OrderDetailID.Value)
                        .Distinct()
                        .ToList();

                    if (orderDetailIds.Any())
                    {
                        var orderDetails = _context.CustomerOrderDetails
                            .Where(od => orderDetailIds.Contains(od.ID) && od.Tenantid == tenantId)
                            .ToList();

                        var totalQtyToRestore = shippingDetails.Sum(sd => sd.ShippedQty);
                        impact.WillBeAffected.Add(new ImpactedEntity
                        {
                            EntityType = "Order Details",
                            Count = orderDetails.Count,
                            Description = $"Shipped quantities will be restored for {orderDetails.Count} order line item(s) (total: {totalQtyToRestore} units)"
                        });

                        // Check if any of these items have been invoiced
                        var invoicedDetails = _context.InvoiceDetail
                            .Where(id => id.OrderDetailID.HasValue && orderDetailIds.Contains(id.OrderDetailID.Value))
                            .Join(_context.InvoiceMaster,
                                id => id.InvoiceId,
                                im => im.Id,
                                (id, im) => new { id.OrderDetailID, id.QtyInvoiced, im.TenantId })
                            .Where(x => x.TenantId == tenantId)
                            .GroupBy(x => x.OrderDetailID.Value)
                            .ToDictionary(g => g.Key, g => g.Sum(x => x.QtyInvoiced));

                        if (invoicedDetails.Any())
                        {
                            impact.CanDelete = false;
                            impact.BlockingReasons.Add(
                                "One or more shipment lines have been invoiced. Void the invoice or adjust billing before deleting this shipment.");
                        }
                    }
                }

                impact.Warnings.Add("This action cannot be undone");

                return Ok(new { result = impact });
            }
            catch (Exception ex)
            {
                return StatusCode(500, new { error = ex.Message, stackTrace = ex.StackTrace });
            }
        }

        [HttpDelete("DeleteShipment")]
        public async Task<IActionResult> DeleteShipment([FromQuery] int shipmentId, [FromQuery] int tenantId)
        {
            await using (var transaction = await _context.Database.BeginTransactionAsync())
            {
                try
                {
                    var shipment = _context.Shipping
                        .FirstOrDefault(s => s.Id == shipmentId && s.TenantId == tenantId);

                    if (shipment == null)
                    {
                        return NotFound(new { error = "Shipment not found" });
                    }

                    var denied = DenyOrderLocation(shipment.OrderId, tenantId);
                    if (denied != null)
                        return denied;

                    var shippingDetails = _context.ShippingDetails
                        .Where(sd => sd.ShipmentId == shipmentId)
                        .ToList();

                    var orderDetailIds = shippingDetails
                        .Where(sd => sd.OrderDetailID.HasValue)
                        .Select(sd => sd.OrderDetailID!.Value)
                        .Distinct()
                        .ToList();
                    if (orderDetailIds.Count > 0)
                    {
                        var invoicedQty = _context.InvoiceDetail
                            .Where(id => id.OrderDetailID.HasValue && orderDetailIds.Contains(id.OrderDetailID.Value))
                            .Join(_context.InvoiceMaster, id => id.InvoiceId, im => im.Id,
                                (id, im) => new { id.QtyInvoiced, im.TenantId, im.IsVoided })
                            .Where(x => x.TenantId == tenantId && !x.IsVoided)
                            .Sum(x => x.QtyInvoiced);
                        if (invoicedQty > 0)
                        {
                            return BadRequest(new
                            {
                                error = "Cannot delete a shipment that includes invoiced quantities. Void the invoice first."
                            });
                        }
                    }

                    foreach (var detail in shippingDetails)
                    {
                        if (detail.OrderDetailID.HasValue)
                        {
                            var orderDetail = _context.CustomerOrderDetails
                                .FirstOrDefault(od => od.ID == detail.OrderDetailID.Value && od.Tenantid == tenantId);
                            
                            if (orderDetail != null)
                            {
                                orderDetail.ShippedQty = Math.Max(0, orderDetail.ShippedQty - detail.ShippedQty);
                                
                                if (orderDetail.ShippedQty == 0)
                                    orderDetail.ShippingStatus = "Not Started";
                                else if (orderDetail.ShippedQty < orderDetail.QtyOrdered)
                                    orderDetail.ShippingStatus = "Partially Shipped";
                                else if (orderDetail.ShippedQty >= orderDetail.QtyOrdered)
                                    orderDetail.ShippingStatus = "Shipped";
                            }
                        }
                    }

                    var issues = await _context.InventoryTransaction
                        .Where(t => t.Tenantid == tenantId
                            && t.ReferenceType == "CustomerShipment"
                            && t.ReferenceId == shipmentId
                            && t.TransactionTypeId == 2)
                        .ToListAsync();
                    foreach (var issue in issues)
                    {
                        var qty = Math.Abs(issue.Quantity);
                        if (qty <= 0)
                            continue;
                        var (ok, err) = await _inventoryService.ReceiveStockInTransactionAsync(
                            tenantId,
                            issue.ProductId,
                            issue.RawMaterialId,
                            issue.LocationId,
                            qty,
                            "CustomerShipment",
                            shipmentId,
                            lotId: null,
                            createdBy: GetUserId(),
                            notes: $"Shipment {shipment.ShipmentNo} deleted");
                        if (!ok)
                        {
                            await transaction.RollbackAsync();
                            return BadRequest(new { error = $"Could not restore inventory for deleted shipment: {err}" });
                        }
                    }

                    _context.ShippingDetails.RemoveRange(shippingDetails);
                    _context.Shipping.Remove(shipment);

                    UpdateOrderShippingStatus(shipment.OrderId, tenantId);

                    await _context.SaveChangesAsync();
                    await transaction.CommitAsync();
                    await _workflowSync.TryRefreshCustomerOrderAsync(tenantId, shipment.OrderId, GetUserId());

                    return Ok(new { result = new { message = "Shipment deleted successfully" } });
                }
                catch (Exception ex)
                {
                    await transaction.RollbackAsync();
                    return StatusCode(500, new { error = ex.Message });
                }
            }
        }

        private async Task<string?> IssueFinishedGoodsForShipmentAsync(
            int tenantId,
            CustomerOrderDetails detail,
            decimal qtyToShip,
            int shipmentId,
            string shipmentNumber,
            int? orderLocationId,
            int? userId)
        {
            if (qtyToShip <= 0)
                return null;

            int? productId = detail.productid.HasValue && detail.productid.Value > 0
                ? detail.productid
                : await ProductSourcing.EnsureFinishedProductAsync(
                    _context,
                    tenantId,
                    detail.PartNo,
                    detail.partname,
                    detail.Unit,
                    detail.UnitPrice,
                    ProductSourcing.Make);
            if (!productId.HasValue)
                return null;

            if (!detail.productid.HasValue)
                detail.productid = productId;

            var job = await _context.JobOrderMaster
                .AsNoTracking()
                .FirstOrDefaultAsync(jo => jo.CustomerOrderDetailID == detail.ID && jo.Tenantid == tenantId);

            int? locationId = null;
            if (job != null)
            {
                locationId = await _context.InventoryTransaction
                    .AsNoTracking()
                    .Where(t => t.Tenantid == tenantId
                        && t.ReferenceType == "JobOrder"
                        && t.ReferenceId == job.JobOrderID
                        && t.TransactionTypeId == 1
                        && t.ProductId != null)
                    .OrderByDescending(t => t.TransactionDate)
                    .Select(t => (int?)t.LocationId)
                    .FirstOrDefaultAsync();
            }

            if (!locationId.HasValue || locationId.Value <= 0)
                locationId = orderLocationId;

            if (!locationId.HasValue || locationId.Value <= 0)
                return "Location is required to ship from inventory. Set the customer order location.";

            var onHand = await _inventoryService.GetOnHandAsync(tenantId, productId.Value, locationId);
            var notes = onHand < qtyToShip
                ? $"Shipped {shipmentNumber} short (on hand {onHand})"
                : $"Shipped {shipmentNumber}";

            var (ok, err) = await _inventoryService.IssueStockInTransactionAsync(
                tenantId,
                productId,
                rawMaterialId: null,
                locationId.Value,
                qtyToShip,
                "CustomerShipment",
                shipmentId,
                userId,
                notes,
                allowShortage: true);
            return ok ? null : $"Shipment saved but inventory issue failed: {err}";
        }

        private string GenerateShipmentNumber(int tenantId)
        {
            var today = DateTime.Now.ToString("yyyyMMdd");
            var existingCount = _context.Shipping
                .Count(s => s.TenantId == tenantId && s.ShipmentNo.StartsWith($"SH-{today}"));

            return $"SH-{today}-{(existingCount + 1).ToString("D3")}";
        }

        private int? GetJobIdForOrderDetail(int orderDetailId, int tenantId)
        {
            // Try to find job order and get its associated job
            var jobOrder = _context.JobOrderMaster
                .FirstOrDefault(jo => jo.CustomerOrderDetailID == orderDetailId && jo.Tenantid == tenantId);

            if (jobOrder != null)
            {
                // Find the job associated with this job order
                // This is a simplified approach - you might need to adjust based on your job tracking logic
                var job = _context.jobMaster
                    .FirstOrDefault(j => j.orderid == jobOrder.JobOrderID && j.tenantid == tenantId);

                return job?.jobid;
            }

            return null;
        }

        private async Task<OrderShipStatusChange?> UpdateOrderShippingStatusAsync(int orderId, int tenantId)
        {
            var order = _context.CustomerOrder
                .First(o => o.OrderID == orderId && o.Tenantid == tenantId);

            var previous = order.Status;
            var details = _context.CustomerOrderDetails
                .Where(d => d.OrderID == orderId && d.Tenantid == tenantId)
                .ToList();

            var totalOrdered = details.Sum(d => d.QtyOrdered);
            var totalShipped = details.Sum(d => d.ShippedQty);

            if (totalShipped == 0)
                order.Status = "In Progress";
            else if (totalShipped < totalOrdered)
                order.Status = "Partially Shipped";
            else if (totalShipped == totalOrdered)
                order.Status = "Shipped";

            return await Task.FromResult(new OrderShipStatusChange
            {
                Previous = previous,
                Current = order.Status,
                OwnerUserId = order.UserId,
                PoNumber = order.PONumber
            });
        }

        private void UpdateOrderShippingStatus(int orderId, int tenantId)
        {
            _ = UpdateOrderShippingStatusAsync(orderId, tenantId).GetAwaiter().GetResult();
        }

        private IActionResult? DenyOrderLocation(int orderId, int tenantId)
        {
            var locationId = _context.CustomerOrder.AsNoTracking()
                .Where(o => o.OrderID == orderId && o.Tenantid == tenantId)
                .Select(o => (int?)o.locationId)
                .FirstOrDefault();
            if (!locationId.HasValue)
                return NotFound(new { error = "Order not found" });
            if (locationId.Value > 0 && !CanAccessLocation(locationId.Value))
                return StatusCode(403, new { error = "You do not have access to this order's site." });
            return null;
        }

        private sealed class OrderShipStatusChange
        {
            public string? Previous { get; set; }
            public string? Current { get; set; }
            public int OwnerUserId { get; set; }
            public int PoNumber { get; set; }
        }
    }

    // DTOs
    public class CreateShipmentRequest
    {
        public int OrderId { get; set; }
        public List<ShipmentLineItem> LineItems { get; set; } = new List<ShipmentLineItem>();
        public string Courier { get; set; }
        public string TrackingNumber { get; set; }
        public int? Boxes { get; set; }
        public string PackingType { get; set; }
        public string Terms { get; set; }
        public DateTime? ShipDate { get; set; }
        public string Notes { get; set; }
    }

    public class ShipmentLineItem
    {
        public int OrderDetailId { get; set; }
        public int QtyToShip { get; set; }
    }
}
