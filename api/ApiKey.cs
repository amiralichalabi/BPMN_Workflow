using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using Microsoft.AspNetCore.Authentication;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace BpmnStudio;

public static class ApiKeyDefaults { public const string Scheme = "ApiKey"; }

/// <summary>Machine-to-machine access for /api/v1: header "X-Api-Key: bpmk_..." (or "Authorization: Bearer bpmk_..."). Only a hash of the key is stored.</summary>
public class ApiKeyHandler(IOptionsMonitor<AuthenticationSchemeOptions> options, ILoggerFactory logger, UrlEncoder encoder)
    : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
{
    public static string Hash(string key) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(key))).ToLowerInvariant();

    protected override async Task<AuthenticateResult> HandleAuthenticateAsync()
    {
        var key = Request.Headers["X-Api-Key"].ToString();
        var auth = Request.Headers.Authorization.ToString();
        if (key.Length == 0 && auth.StartsWith("Bearer bpmk_", StringComparison.Ordinal)) key = auth[7..];
        if (!key.StartsWith("bpmk_", StringComparison.Ordinal) || key.Length is < 20 or > 100) return AuthenticateResult.NoResult();

        var db = Context.RequestServices.GetRequiredService<AppDb>();
        var hash = Hash(key);
        var k = await db.ApiKeys.FirstOrDefaultAsync(x => x.KeyHash == hash && !x.Revoked);
        if (k is null) return AuthenticateResult.Fail("invalid api key");
        if (k.LastUsedAt is null || DateTime.UtcNow - k.LastUsedAt > TimeSpan.FromMinutes(1))
        {
            k.LastUsedAt = DateTime.UtcNow;      // at most one write per minute per key
            await db.SaveChangesAsync();
        }
        var identity = new ClaimsIdentity([new Claim(ClaimTypes.Name, "api:" + k.Name), new Claim(ClaimTypes.Role, "apikey")], Scheme.Name);
        return AuthenticateResult.Success(new AuthenticationTicket(new ClaimsPrincipal(identity), Scheme.Name));
    }

    protected override Task HandleChallengeAsync(AuthenticationProperties properties) { Response.StatusCode = 401; return Task.CompletedTask; }
    protected override Task HandleForbiddenAsync(AuthenticationProperties properties) { Response.StatusCode = 403; return Task.CompletedTask; }
}
