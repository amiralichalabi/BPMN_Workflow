using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using Microsoft.AspNetCore.Authentication;
using Microsoft.Extensions.Options;

namespace BpmnStudio;

public static class TrustedHeaderDefaults { public const string Scheme = "TrustedHeader"; }

public class TrustedHeaderOptions : AuthenticationSchemeOptions
{
    public string UserHeader { get; set; } = "X-Auth-User";
    public string RoleHeader { get; set; } = "X-Auth-Role";
    public string KeyHeader { get; set; } = "X-Auth-Key";
    public string SharedKey { get; set; } = "";
}

/// <summary>
/// Single sign-on for when this app runs BEHIND another site's reverse proxy (e.g. YARP): the host site authenticates the user and
/// forwards the user name, role (viewer | designer | admin) and a shared secret in headers. Requests without the right secret are anonymous.
/// The app's port must only be reachable from the host site.
/// </summary>
public class TrustedHeaderHandler(IOptionsMonitor<TrustedHeaderOptions> options, ILoggerFactory logger, UrlEncoder encoder)
    : AuthenticationHandler<TrustedHeaderOptions>(options, logger, encoder)
{
    protected override Task<AuthenticateResult> HandleAuthenticateAsync()
    {
        var key = Request.Headers[Options.KeyHeader].ToString();
        if (Options.SharedKey.Length < 24 ||
            !CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(key), Encoding.UTF8.GetBytes(Options.SharedKey)))
            return Task.FromResult(AuthenticateResult.NoResult());
        var user = Request.Headers[Options.UserHeader].ToString().Trim();
        if (user.Length is 0 or > 64) return Task.FromResult(AuthenticateResult.NoResult());
        var role = Request.Headers[Options.RoleHeader].ToString().Trim().ToLowerInvariant();
        if (role is not ("viewer" or "designer" or "admin")) role = "viewer";   // least privilege for anything unknown
        var identity = new ClaimsIdentity([new Claim(ClaimTypes.Name, user), new Claim(ClaimTypes.Role, role)], Scheme.Name);
        return Task.FromResult(AuthenticateResult.Success(new AuthenticationTicket(new ClaimsPrincipal(identity), Scheme.Name)));
    }

    protected override Task HandleChallengeAsync(AuthenticationProperties properties) { Response.StatusCode = 401; return Task.CompletedTask; }
    protected override Task HandleForbiddenAsync(AuthenticationProperties properties) { Response.StatusCode = 403; return Task.CompletedTask; }
}
