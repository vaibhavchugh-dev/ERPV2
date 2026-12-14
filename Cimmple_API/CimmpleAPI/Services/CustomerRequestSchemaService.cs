using CimmpleAPI.Data;
using Microsoft.EntityFrameworkCore;

namespace CimmpleAPI.Services
{
    /// <summary>
    /// Ensures Customer Request portal tables/columns exist (CimmpleFlow schema).
    /// Same pattern as login/inbox schema ensures so List does not 500 before a migration is applied.
    /// </summary>
    public static class CustomerRequestSchemaService
    {
        public static async Task EnsureAsync(CimmpleDbContext context)
        {
            await context.Database.ExecuteSqlRawAsync(@"
IF NOT EXISTS (SELECT 1 FROM sys.schemas WHERE name = N'CimmpleFlow')
    EXEC(N'CREATE SCHEMA CimmpleFlow');

IF OBJECT_ID(N'CimmpleFlow.CustomerRequests', N'U') IS NULL
BEGIN
    CREATE TABLE CimmpleFlow.CustomerRequests (
        RequestId INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_CustomerRequests PRIMARY KEY,
        TenantId INT NOT NULL,
        LocationId INT NULL,
        CustomerId INT NULL,
        PortalUserId INT NOT NULL,
        Status NVARCHAR(32) NOT NULL,
        Title NVARCHAR(500) NOT NULL,
        Description NVARCHAR(MAX) NULL,
        CompanyName NVARCHAR(256) NULL,
        ContactName NVARCHAR(256) NULL,
        ContactEmail NVARCHAR(256) NULL,
        DesiredDate DATETIME2 NULL,
        CreatedUtc DATETIME2 NOT NULL,
        UpdatedUtc DATETIME2 NOT NULL,
        QuotationId INT NULL,
        CustomerOrderId INT NULL,
        AttachmentsJson NVARCHAR(MAX) NULL,
        CommentsJson NVARCHAR(MAX) NULL
    );
    CREATE INDEX IX_CustomerRequests_TenantId_Status ON CimmpleFlow.CustomerRequests (TenantId, Status);
    CREATE INDEX IX_CustomerRequests_TenantId_PortalUserId ON CimmpleFlow.CustomerRequests (TenantId, PortalUserId);
END

IF OBJECT_ID(N'CimmpleFlow.CustomerRequestDetails', N'U') IS NULL
BEGIN
    CREATE TABLE CimmpleFlow.CustomerRequestDetails (
        Id INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_CustomerRequestDetails PRIMARY KEY,
        RequestId INT NOT NULL,
        ItemNo INT NOT NULL,
        Description NVARCHAR(1000) NOT NULL,
        PartRef NVARCHAR(200) NULL,
        Qty DECIMAL(18,4) NOT NULL,
        Unit NVARCHAR(50) NULL,
        Notes NVARCHAR(MAX) NULL,
        ProductId INT NULL,
        TenantId INT NOT NULL,
        CONSTRAINT FK_CustomerRequestDetails_CustomerRequests_RequestId
            FOREIGN KEY (RequestId) REFERENCES CimmpleFlow.CustomerRequests(RequestId) ON DELETE CASCADE
    );
    CREATE INDEX IX_CustomerRequestDetails_RequestId ON CimmpleFlow.CustomerRequestDetails (RequestId);
END

IF OBJECT_ID(N'CimmpleFlow.CustomerRequestAttachments', N'U') IS NULL
BEGIN
    CREATE TABLE CimmpleFlow.CustomerRequestAttachments (
        Id INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_CustomerRequestAttachments PRIMARY KEY,
        RequestId INT NOT NULL,
        Name NVARCHAR(500) NOT NULL,
        Size INT NOT NULL,
        FileUniqueno INT NOT NULL,
        UploadFile NVARCHAR(500) NOT NULL,
        TenantId INT NOT NULL,
        FileCode NVARCHAR(100) NULL,
        CreatedBy INT NOT NULL
    );
END

IF COL_LENGTH(N'CimmpleFlow.QuotationOrder', N'RequestId') IS NULL AND OBJECT_ID(N'CimmpleFlow.QuotationOrder', N'U') IS NOT NULL
    ALTER TABLE CimmpleFlow.QuotationOrder ADD RequestId INT NULL;
IF COL_LENGTH(N'dbo.QuotationOrder', N'RequestId') IS NULL AND OBJECT_ID(N'dbo.QuotationOrder', N'U') IS NOT NULL
    ALTER TABLE dbo.QuotationOrder ADD RequestId INT NULL;

IF COL_LENGTH(N'CimmpleFlow.CustomerOrderDetails', N'FulfillmentMethod') IS NULL AND OBJECT_ID(N'CimmpleFlow.CustomerOrderDetails', N'U') IS NOT NULL
    ALTER TABLE CimmpleFlow.CustomerOrderDetails ADD FulfillmentMethod NVARCHAR(16) NULL;
IF COL_LENGTH(N'CimmpleFlow.CustomerOrderDetails', N'VendorQuotationId') IS NULL AND OBJECT_ID(N'CimmpleFlow.CustomerOrderDetails', N'U') IS NOT NULL
    ALTER TABLE CimmpleFlow.CustomerOrderDetails ADD VendorQuotationId INT NULL;
IF COL_LENGTH(N'CimmpleFlow.CustomerOrderDetails', N'VendorOrderId') IS NULL AND OBJECT_ID(N'CimmpleFlow.CustomerOrderDetails', N'U') IS NOT NULL
    ALTER TABLE CimmpleFlow.CustomerOrderDetails ADD VendorOrderId INT NULL;
IF COL_LENGTH(N'dbo.CustomerOrderDetails', N'FulfillmentMethod') IS NULL AND OBJECT_ID(N'dbo.CustomerOrderDetails', N'U') IS NOT NULL
    ALTER TABLE dbo.CustomerOrderDetails ADD FulfillmentMethod NVARCHAR(16) NULL;
IF COL_LENGTH(N'dbo.CustomerOrderDetails', N'VendorQuotationId') IS NULL AND OBJECT_ID(N'dbo.CustomerOrderDetails', N'U') IS NOT NULL
    ALTER TABLE dbo.CustomerOrderDetails ADD VendorQuotationId INT NULL;
IF COL_LENGTH(N'dbo.CustomerOrderDetails', N'VendorOrderId') IS NULL AND OBJECT_ID(N'dbo.CustomerOrderDetails', N'U') IS NOT NULL
    ALTER TABLE dbo.CustomerOrderDetails ADD VendorOrderId INT NULL;

IF COL_LENGTH(N'CimmpleFlow.VendorQuotations', N'CustomerOrderId') IS NULL AND OBJECT_ID(N'CimmpleFlow.VendorQuotations', N'U') IS NOT NULL
    ALTER TABLE CimmpleFlow.VendorQuotations ADD CustomerOrderId INT NULL;
IF COL_LENGTH(N'dbo.VendorQuotations', N'CustomerOrderId') IS NULL AND OBJECT_ID(N'dbo.VendorQuotations', N'U') IS NOT NULL
    ALTER TABLE dbo.VendorQuotations ADD CustomerOrderId INT NULL;

IF COL_LENGTH(N'CimmpleFlow.UserDetails', N'CustomerId') IS NULL AND OBJECT_ID(N'CimmpleFlow.UserDetails', N'U') IS NOT NULL
    ALTER TABLE CimmpleFlow.UserDetails ADD CustomerId INT NULL;
IF COL_LENGTH(N'CimmpleFlow.UserDetails', N'PortalCompanyName') IS NULL AND OBJECT_ID(N'CimmpleFlow.UserDetails', N'U') IS NOT NULL
    ALTER TABLE CimmpleFlow.UserDetails ADD PortalCompanyName NVARCHAR(256) NULL;
IF COL_LENGTH(N'dbo.UserDetails', N'CustomerId') IS NULL AND OBJECT_ID(N'dbo.UserDetails', N'U') IS NOT NULL
    ALTER TABLE dbo.UserDetails ADD CustomerId INT NULL;
IF COL_LENGTH(N'dbo.UserDetails', N'PortalCompanyName') IS NULL AND OBJECT_ID(N'dbo.UserDetails', N'U') IS NOT NULL
    ALTER TABLE dbo.UserDetails ADD PortalCompanyName NVARCHAR(256) NULL;
");
        }
    }
}
