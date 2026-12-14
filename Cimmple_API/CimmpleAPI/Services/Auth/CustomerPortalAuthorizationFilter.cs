using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;

namespace CimmpleAPI.Services.Auth
{
    /// <summary>
    /// Restricts portalType=customer JWTs to an explicit allow-list of controllers/actions.
    /// </summary>
    public sealed class CustomerPortalAuthorizationFilter : IAuthorizationFilter
    {
        private static readonly HashSet<string> AllowedControllers = new(StringComparer.OrdinalIgnoreCase)
        {
            "CustomerRequest",
            "Auth"
        };

        private static readonly HashSet<string> DeniedAuthActions = new(StringComparer.OrdinalIgnoreCase)
        {
            "Login",
            "VendorLogin",
            "IssueIntegrationToken",
            "SupportLogin"
        };

        public void OnAuthorization(AuthorizationFilterContext context)
        {
            if (context.ActionDescriptor.EndpointMetadata.Any(m => m is AllowAnonymousAttribute))
            {
                return;
            }

            var portal = context.HttpContext.User?.FindFirst("portalType")?.Value ?? "";
            if (!string.Equals(portal, "customer", StringComparison.OrdinalIgnoreCase))
            {
                return;
            }

            var controller = context.RouteData.Values["controller"]?.ToString() ?? "";
            var action = context.RouteData.Values["action"]?.ToString() ?? "";

            if (!AllowedControllers.Contains(controller))
            {
                context.Result = new ObjectResult(new { message = "Customer portal token cannot access this endpoint." })
                {
                    StatusCode = StatusCodes.Status403Forbidden
                };
                return;
            }

            if (string.Equals(controller, "Auth", StringComparison.OrdinalIgnoreCase)
                && DeniedAuthActions.Contains(action))
            {
                context.Result = new ObjectResult(new { message = "Customer portal token cannot access this endpoint." })
                {
                    StatusCode = StatusCodes.Status403Forbidden
                };
            }
        }
    }
}
