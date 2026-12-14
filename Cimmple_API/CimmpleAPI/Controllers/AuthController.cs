using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using CimmpleAPI.Data;
using CimmpleAPI.Data.Models;
using CimmpleAPI.Services;
using CimmpleAPI.Services.Auth;
using CimmpleAPI.Services.Tenancy;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace CimmpleAPI.Controllers
{
    [ApiController]
    [Route("api/[controller]")]
    public class AuthController : ApiBaseController
    {
        private readonly IAuthService _authService;
        private readonly CimmpleDbContext _db;
        private readonly IJwtTokenService _jwt;
        private readonly TokenConfigOptions _tokenConfig;
        private readonly ILogger<AuthController> _logger;

        public AuthController(
            IAuthService authService,
            CimmpleDbContext db,
            IJwtTokenService jwt,
            IOptions<TokenConfigOptions> tokenConfig,
            ILogger<AuthController> logger)
        {
            _authService = authService;
            _db = db;
            _jwt = jwt;
            _tokenConfig = tokenConfig.Value;
            _logger = logger;
        }
        [AllowAnonymous]
        [HttpPost("Login")]
        public async Task<IActionResult> Login([FromBody] LoginRequest request)
        {
            try
            {
                await SystemSettingsSchemaService.EnsureLoginSchemaAsync(_db);
                var ip = HttpContext.Connection.RemoteIpAddress?.ToString();
                var browser = Request.Headers.UserAgent.ToString();
                var (response, error, status) = await _authService.LoginAsync(request, ip, browser);
                if (response == null)
                {
                    return StatusCode(status, new { message = error, session = status == 401 ? false : (bool?)null });
                }

                return Ok(response);
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Login failed with an unhandled exception.");
                return StatusCode(500, new { message = "Login failed. Please try again." });
            }
        }
        [AllowAnonymous]
        [HttpPost("VendorLogin")]
        public async Task<IActionResult> VendorLogin([FromBody] VendorLoginRequest request)
        {
            try
            {
                await SystemSettingsSchemaService.EnsureLoginSchemaAsync(_db);
                var ip = HttpContext.Connection.RemoteIpAddress?.ToString();
                var browser = Request.Headers.UserAgent.ToString();
                var (response, error, status) = await _authService.VendorLoginAsync(request, ip, browser);
                if (response == null)
                {
                    return StatusCode(status, new { message = error, session = status == 401 ? false : (bool?)null });
                }

                return Ok(response);
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Vendor login failed with an unhandled exception.");
                return StatusCode(500, new { message = "Login failed. Please try again." });
            }
        }

        [AllowAnonymous]
        [HttpPost("CustomerLogin")]
        public async Task<IActionResult> CustomerLogin([FromBody] CustomerLoginRequest request)
        {
            try
            {
                await SystemSettingsSchemaService.EnsureLoginSchemaAsync(_db);
                var ip = HttpContext.Connection.RemoteIpAddress?.ToString();
                var browser = Request.Headers.UserAgent.ToString();
                var (response, error, status) = await _authService.CustomerLoginAsync(request, ip, browser);
                if (response == null)
                {
                    return StatusCode(status, new { message = error, session = status == 401 ? false : (bool?)null });
                }

                return Ok(response);
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Customer login failed with an unhandled exception.");
                return StatusCode(500, new { message = "Login failed. Please try again." });
            }
        }

        [AllowAnonymous]
        [HttpPost("CustomerSignup")]
        public async Task<IActionResult> CustomerSignup([FromBody] CustomerSignupRequest request)
        {
            try
            {
                // Lightweight column ensure only — full EnsureLoginSchema can block on ALTER TABLE locks.
                try
                {
                    await SystemSettingsSchemaService.EnsureCustomerPortalUserColumnsAsync(_db);
                }
                catch (Exception schemaEx)
                {
                    _logger.LogWarning(schemaEx, "Customer portal column ensure skipped/failed; signup will retry without new columns if needed.");
                }

                var ip = HttpContext.Connection.RemoteIpAddress?.ToString();
                var browser = Request.Headers.UserAgent.ToString();
                var (response, error, status, accountCreatedOnly) = await _authService.CustomerSignupAsync(request, ip, browser);
                if (accountCreatedOnly)
                {
                    return Ok(new { accountCreated = true, message = error ?? "Account created. Please sign in." });
                }
                if (response == null)
                {
                    return StatusCode(status, new { message = error, session = status == 401 ? false : (bool?)null });
                }

                return Ok(response);
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Customer signup failed with an unhandled exception.");
                var root = ex.GetBaseException().Message;
                return StatusCode(500, new { message = $"Signup failed: {root}" });
            }
        }

        [AllowAnonymous]
        [HttpGet("ResolveTenantCode")]
        public async Task<IActionResult> ResolveTenantCode([FromQuery] string code)
        {
            if (string.IsNullOrWhiteSpace(code))
            {
                return BadRequest(new { message = "Tenant code is required" });
            }

            var tenant = await _db.Tenants.AsNoTracking()
                .Where(t => t.Code != null && t.Code.ToLower() == code.Trim().ToLower())
                .Select(t => new { t.TenantId, t.Code, t.Name, t.Status })
                .FirstOrDefaultAsync();
            if (tenant == null)
            {
                return NotFound(new { message = "Tenant not found" });
            }

            return Ok(tenant);
        }
        [AllowAnonymous]
        [HttpPost("Refresh")]
        public async Task<IActionResult> Refresh([FromBody] RefreshTokenRequest request)
        {
            try
            {
                await SystemSettingsSchemaService.EnsureLoginSchemaAsync(_db);
                var (response, error, status) = await _authService.RefreshAsync(request?.RefreshToken ?? "");
                if (response == null)
                {
                    return StatusCode(status, new { message = error, session = false });
                }

                return Ok(response);
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Token refresh failed with an unhandled exception.");
                return StatusCode(500, new { message = "Session refresh failed. Please try again." });
            }
        }

        /// <summary>
        /// Ends the session that owns the given refresh token. Anonymous because it is used on idle
        /// logout, when the access token may already have expired; possession of the refresh token
        /// is the proof. Always returns 200 so it cannot be used to probe tokens.
        /// </summary>
        [AllowAnonymous]
        [HttpPost("RevokeSession")]
        public async Task<IActionResult> RevokeSession([FromBody] RefreshTokenRequest? request)
        {
            try
            {
                await _authService.RevokeSessionAsync(request?.RefreshToken ?? "");
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Revoking a session failed.");
            }

            return Ok(new { message = "Logged out" });
        }

        /// <summary>
        /// Mint a short-lived JWT for a Flow tenant/location (CimmplePay → PostJournal).
        /// Authenticated with shared IntegrationClientId/Secret from TokenConfig — not a static user JWT.
        /// </summary>
        [AllowAnonymous]
        [HttpPost("IntegrationToken")]
        public async Task<IActionResult> IntegrationToken([FromBody] IntegrationTokenRequest? request)
        {
            if (string.IsNullOrWhiteSpace(_tokenConfig.IntegrationClientId)
                || string.IsNullOrWhiteSpace(_tokenConfig.IntegrationClientSecret))
            {
                return StatusCode(503, new { message = "Integration auth is not configured on this server." });
            }

            if (request == null
                || string.IsNullOrWhiteSpace(request.ClientId)
                || string.IsNullOrWhiteSpace(request.ClientSecret)
                || request.TenantId <= 0
                || request.LocationId <= 0)
            {
                return BadRequest(new { message = "clientId, clientSecret, tenantId, and locationId are required." });
            }

            if (!FixedTimeEquals(request.ClientId.Trim(), _tokenConfig.IntegrationClientId.Trim())
                || !FixedTimeEquals(request.ClientSecret, _tokenConfig.IntegrationClientSecret))
            {
                return Unauthorized(new { message = "Invalid client credentials." });
            }

            var location = await _db.Locations.AsNoTracking()
                .FirstOrDefaultAsync(l => l.LocationId == request.LocationId && l.TenantId == request.TenantId);
            if (location == null)
            {
                return BadRequest(new { message = "Location was not found for this tenant." });
            }

            var minutes = _tokenConfig.IntegrationTokenMinutes > 0
                ? _tokenConfig.IntegrationTokenMinutes
                : 10;

            var claims = new List<Claim>
            {
                new(ClaimTypes.NameIdentifier, "0"),
                new("userId", "0"),
                new("tenantId", request.TenantId.ToString()),
                new(ClaimTypes.Name, "cimmplepay-integration"),
                new("userName", "cimmplepay-integration"),
                new("portalType", "integration"),
                new("canAccessAllLocations", "false"),
                new("defaultLocationId", request.LocationId.ToString()),
                new("locationIds", request.LocationId.ToString())
            };

            var (accessToken, expiresAtUtc) = _jwt.CreateAccessToken(claims, minutes);
            return Ok(new IntegrationTokenResponse
            {
                AccessToken = accessToken,
                ExpiresAtUtc = expiresAtUtc
            });
        }

        private static bool FixedTimeEquals(string a, string b)
        {
            var aBytes = Encoding.UTF8.GetBytes(a);
            var bBytes = Encoding.UTF8.GetBytes(b);
            if (aBytes.Length != bBytes.Length)
            {
                // Still compare to avoid short-circuit timing on length when possible
                return CryptographicOperations.FixedTimeEquals(aBytes, aBytes) & false;
            }

            return CryptographicOperations.FixedTimeEquals(aBytes, bBytes);
        }

        [Authorize]
        [HttpPost("Logout")]
        public async Task<IActionResult> Logout()
        {
            var userId = GetUserId();
            if (userId.HasValue)
            {
                await _authService.LogoutAsync(userId.Value, GetSessionId());
            }

            return Ok(new { message = "Logged out" });
        }

        [Authorize]
        [HttpGet("Me")]
        public async Task<IActionResult> Me()
        {
            var userId = GetUserId();
            if (!userId.HasValue)
            {
                return Unauthorized(new { message = "Not authenticated", session = false });
            }

            var user = await _authService.GetCurrentUserAsync(userId.Value);
            if (user == null)
            {
                return Unauthorized(new { message = "User not found", session = false });
            }

            return Ok(user);
        }

        [Authorize]
        [HttpPost("ChangePassword")]
        public async Task<IActionResult> ChangePassword([FromBody] ChangePasswordRequest request)
        {
            var userId = GetUserId();
            if (!userId.HasValue)
            {
                return Unauthorized(new { message = "Not authenticated", session = false });
            }

            var (ok, error) = await _authService.ChangePasswordAsync(userId.Value, request);
            if (!ok)
            {
                return BadRequest(new { message = error });
            }

            return Ok(new { message = "Password changed successfully" });
        }

        [Authorize]
        [HttpPost("SetDefaultLocation")]
        public async Task<IActionResult> SetDefaultLocation([FromBody] SetDefaultLocationRequest request)
        {
            var userId = GetUserId();
            if (!userId.HasValue)
            {
                return Unauthorized(new { message = "Not authenticated", session = false });
            }

            if (!CanAccessLocation(request.LocationId))
            {
                return StatusCode(403, new { message = "You do not have access to the selected location" });
            }

            var user = await _db.UserDetails.FindAsync(userId.Value);
            if (user == null)
            {
                return NotFound(new { message = "User not found" });
            }

            user.DefaultLocationId = request.LocationId;
            await _db.SaveChangesAsync();
            return Ok(new { message = "Default location updated", locationId = request.LocationId });
        }

        /// <summary>
        /// Development helper: set/reset a user's password when they have none (bootstrap).
        /// Disabled outside Development.
        /// </summary>
        [AllowAnonymous]
        [HttpPost("BootstrapPassword")]
        public async Task<IActionResult> BootstrapPassword(
            [FromBody] BootstrapPasswordRequest request,
            [FromServices] IHostEnvironment env)
        {
            if (!env.IsDevelopment())
            {
                return NotFound();
            }

            if (string.IsNullOrWhiteSpace(request.Username) || string.IsNullOrWhiteSpace(request.NewPassword))
            {
                return BadRequest(new { message = "Username and NewPassword are required" });
            }

            var query = _db.UserDetails.Where(u => u.UserName == request.Username);
            if (request.TenantId.HasValue && request.TenantId > 0)
            {
                query = query.Where(u => u.TenantID == request.TenantId.Value);
            }

            var user = await query.FirstOrDefaultAsync();
            if (user == null)
            {
                return NotFound(new { message = "User not found" });
            }

            // Only allow bootstrap when password empty or Force=true
            if (!string.IsNullOrEmpty(user.Password) && !request.Force)
            {
                return BadRequest(new { message = "User already has a password. Pass force=true to overwrite (dev only)." });
            }

            var settings = await _db.SystemSettings.FirstOrDefaultAsync(s => s.TenantId == user.TenantID)
                ?? new SystemSettings { TenantId = user.TenantID };

            if (!_authService.ValidatePasswordAgainstPolicy(request.NewPassword, settings, out var policyError))
            {
                return BadRequest(new { message = policyError });
            }

            var occupiedBefore = LoginSeatRules.Occupies(
                user, await LoginSeatService.IsAdminRoleAsync(_db, user.Role));
            var (applied, applyError) = await _authService.ValidateAndApplyPasswordAsync(
                user, request.NewPassword, settings);
            if (!applied)
                return BadRequest(new { message = applyError });

            user.ChangePassword = "N";
            user.FailedLoginCount = 0;
            user.LockoutEndUtc = null;
            if (request.CanAccessAllLocations == true)
            {
                user.CanAccessAllLocations = true;
            }

            if (LoginSeatRules.Occupies(user, await LoginSeatService.IsAdminRoleAsync(_db, user.Role)) && !occupiedBefore)
            {
                var seatDenial = await LoginSeatService.ExecuteIfAllowedAsync(
                    _db, user.TenantID, needsNewSeat: true, () => _db.SaveChangesAsync());
                if (seatDenial != null)
                    return StatusCode(409, seatDenial.ToResponse());
            }
            else
            {
                await _db.SaveChangesAsync();
            }
            await _authService.TrimPasswordHistoryAsync(user.User_UniqueID, settings.PasswordHistoryCount);
            return Ok(new { message = "Password set", userId = user.User_UniqueID, tenantId = user.TenantID });
        }
    }

    public class SetDefaultLocationRequest
    {
        public int LocationId { get; set; }
    }

    public class BootstrapPasswordRequest
    {
        public string Username { get; set; } = string.Empty;
        public string NewPassword { get; set; } = string.Empty;
        public int? TenantId { get; set; }
        public bool Force { get; set; }
        public bool? CanAccessAllLocations { get; set; }
    }
}
