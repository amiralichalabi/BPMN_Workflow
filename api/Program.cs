using System.Buffers.Text;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Threading.RateLimiting;
using BpmnStudio;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.ResponseCompression;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;

var builder = WebApplication.CreateBuilder(new WebApplicationOptions { Args = args, ContentRootPath = AppContext.BaseDirectory });
if (OperatingSystem.IsWindows() && string.IsNullOrEmpty(builder.Configuration["urls"]))
    builder.WebHost.UseUrls("http://127.0.0.1:8080");   // local test: reachable only from this computer
var behindProxy = builder.Configuration.GetValue<bool>("BehindProxy");
// The app can live under a sub-path of a bigger site (e.g. https://site/bpmn/): set BasePath=/bpmn
var basePath = (builder.Configuration["BasePath"] ?? "").Trim().TrimEnd('/');
if (basePath.Length > 0 && !basePath.StartsWith('/')) basePath = "/" + basePath;
// Auth:Mode = Builtin (own login, default) | TrustedHeader (the host site signs users in and forwards them in headers)
var external = string.Equals(builder.Configuration["Auth:Mode"], "TrustedHeader", StringComparison.OrdinalIgnoreCase);
if (external && (builder.Configuration["Auth:SharedKey"] ?? "").Length < 24)
    throw new InvalidOperationException("Auth:SharedKey must be at least 24 characters in TrustedHeader mode.");
var embedOrigins = (builder.Configuration["EmbedOrigins"] ?? "")
    .Split([',', ' '], StringSplitOptions.RemoveEmptyEntries)
    .Where(o => Uri.TryCreate(o, UriKind.Absolute, out var u) && (u.Scheme is "https" or "http") && u.AbsolutePath == "/" && !o.Contains('*'))
    .Select(o => o.TrimEnd('/')).ToArray();

var connString = builder.Configuration.GetConnectionString("Default")
    ?? throw new InvalidOperationException("ConnectionStrings:Default is not configured (SQL Server).");
builder.Services.AddDbContext<AppDb>(o => o.UseSqlServer(connString, sql => sql.EnableRetryOnFailure(5, TimeSpan.FromSeconds(5), null)));
// Cookie-encryption keys live in the database too: any number of app instances share them and restarts keep sessions.
builder.Services.AddDataProtection().SetApplicationName("bpmn-studio").PersistKeysToDbContext<AppDb>();
builder.Services.AddMemoryCache();
builder.Services.AddResponseCompression(o =>
{
    o.EnableForHttps = true;
    o.MimeTypes = ResponseCompressionDefaults.MimeTypes.Concat(["image/svg+xml", "application/xml", "text/css", "text/javascript"]);
});
if (external)
{
    builder.Services.AddAuthentication(TrustedHeaderDefaults.Scheme).AddScheme<TrustedHeaderOptions, TrustedHeaderHandler>(TrustedHeaderDefaults.Scheme, o =>
    {
        o.SharedKey = builder.Configuration["Auth:SharedKey"] ?? "";
        o.UserHeader = builder.Configuration["Auth:UserHeader"] ?? o.UserHeader;
        o.RoleHeader = builder.Configuration["Auth:RoleHeader"] ?? o.RoleHeader;
        o.KeyHeader = builder.Configuration["Auth:KeyHeader"] ?? o.KeyHeader;
    });
}
else
{
builder.Services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme).AddCookie(o =>
{
    o.Cookie.Name = "studio.sid";
    o.Cookie.Path = basePath.Length > 0 ? basePath : "/";
    o.Cookie.HttpOnly = true;
    o.Cookie.SameSite = SameSiteMode.Strict;
    o.Cookie.SecurePolicy = CookieSecurePolicy.SameAsRequest;
    o.ExpireTimeSpan = TimeSpan.FromHours(8);
    o.SlidingExpiration = true;
    o.Events.OnRedirectToLogin = c => { c.Response.StatusCode = 401; return Task.CompletedTask; };
    o.Events.OnRedirectToAccessDenied = c => { c.Response.StatusCode = 403; return Task.CompletedTask; };
    // Fast revocation: a disabled user or changed role is rejected within seconds (or immediately, cache is cleared on change).
    o.Events.OnValidatePrincipal = async c =>
    {
        if (!int.TryParse(c.Principal?.FindFirstValue("uid"), out var uid)) { c.RejectPrincipal(); await c.HttpContext.SignOutAsync(); return; }
        var cache = c.HttpContext.RequestServices.GetRequiredService<IMemoryCache>();
        if (!cache.TryGetValue("u:" + uid, out string? state))
        {
            var db = c.HttpContext.RequestServices.GetRequiredService<AppDb>();
            var u = await db.Users.AsNoTracking().Where(x => x.Id == uid).Select(x => new { x.Disabled, x.Role }).FirstOrDefaultAsync();
            state = u is null || u.Disabled ? "off" : u.Role;
            cache.Set("u:" + uid, state, TimeSpan.FromSeconds(20));
        }
        if (state == "off" || state != c.Principal!.FindFirstValue(ClaimTypes.Role))
        {
            c.RejectPrincipal();
            await c.HttpContext.SignOutAsync();
        }
    };
});
}
// machine-to-machine access (/api/v1): API keys, in addition to the user sign-in above
builder.Services.AddAuthentication().AddScheme<AuthenticationSchemeOptions, ApiKeyHandler>(ApiKeyDefaults.Scheme, _ => { });
// Secure by default: every endpoint requires a signed-in user unless it says AllowAnonymous.
builder.Services.AddAuthorizationBuilder()
    .SetFallbackPolicy(new AuthorizationPolicyBuilder().RequireAuthenticatedUser().Build())
    .AddPolicy("Designer", p => p.RequireRole("designer", "admin"))
    .AddPolicy("Admin", p => p.RequireRole("admin"))
    .AddPolicy("ApiKey", p => p.AddAuthenticationSchemes(ApiKeyDefaults.Scheme).RequireRole("apikey"));
builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = 429;
    o.AddPolicy("login", ctx => RateLimitPartition.GetFixedWindowLimiter(
        ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 10, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
    o.AddPolicy("apikey", ctx => RateLimitPartition.GetFixedWindowLimiter(
        ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 300, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
    o.AddPolicy("public", ctx => RateLimitPartition.GetFixedWindowLimiter(
        ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 60, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
});

var app = builder.Build();

// ---------- DB init + first admin ----------
using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<AppDb>();
    for (var attempt = 1; ; attempt++)   // SQL Server may still be starting
    {
        try
        {
            await db.Database.EnsureCreatedAsync();
            foreach (var (guard, body) in AppDb.HardeningSql) await db.Database.ExecuteSqlRawAsync(guard + " EXEC sp_executesql {0};", body);
            break;
        }
        catch (Exception ex) when (attempt < 30)
        {
            app.Logger.LogWarning("Database not ready (attempt {Attempt}/30): {Message}", attempt, ex.Message);
            await Task.Delay(3000);
        }
    }
    if (!external && !await db.Users.AnyAsync())
    {
        var configured = builder.Configuration["AdminPassword"];
        if (configured is { Length: > 0 and < 10 }) throw new InvalidOperationException("AdminPassword must be at least 10 characters.");
        var pw = string.IsNullOrEmpty(configured) ? RandomPassword() : configured;
        db.Users.Add(new User { Username = "admin", PasswordHash = Pw.Hash(pw), Role = "admin" });
        await db.SaveChangesAsync();
        if (string.IsNullOrEmpty(configured))
            app.Logger.LogWarning("INITIAL ADMIN PASSWORD (shown once) -> username: admin  password: {Password}", pw);
    }
}

// ---------- middleware ----------
if (basePath.Length > 0)
{
    app.UsePathBase(basePath);
    app.Use((ctx, next) =>
    {
        if (!ctx.Request.Path.HasValue || ctx.Request.Path.Value!.Length == 0) { ctx.Response.Redirect(ctx.Request.PathBase + "/"); return Task.CompletedTask; }   // /bpmn -> /bpmn/
        return next();
    });
}
if (behindProxy)
{
    // Only enable behind a reverse proxy that is the sole way to reach this port (Caddy/Nginx/Codespaces):
    // takes scheme, host and client IP from the proxy's X-Forwarded-* headers.
    app.Use((ctx, next) =>
    {
        var proto = ctx.Request.Headers["X-Forwarded-Proto"].ToString().Split(',')[0].Trim();
        if (proto is "https" or "http") ctx.Request.Scheme = proto;
        var fhost = ctx.Request.Headers["X-Forwarded-Host"].ToString().Split(',')[0].Trim();
        if (fhost.Length is > 0 and < 256) ctx.Request.Host = new HostString(fhost);
        var ip = ctx.Request.Headers["X-Forwarded-For"].ToString().Split(',')[0].Trim();
        if (System.Net.IPAddress.TryParse(ip, out var addr)) ctx.Connection.RemoteIpAddress = addr;
        return next();
    });
}
app.UseResponseCompression();
app.Use(async (ctx, next) =>
{
    var h = ctx.Response.Headers;
    h["X-Content-Type-Options"] = "nosniff";
    h["Referrer-Policy"] = "no-referrer";
    h["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()";
    // Only the read-only poster page may be embedded, and only by origins listed in EmbedOrigins.
    var frameAncestors = "'none'";
    if (embedOrigins.Length > 0 && ctx.Request.Path.Equals("/poster.html", StringComparison.OrdinalIgnoreCase))
        frameAncestors = "'self' " + string.Join(' ', embedOrigins);
    else h["X-Frame-Options"] = "DENY";
    h["Content-Security-Policy"] = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; frame-ancestors " + frameAncestors + "; base-uri 'none'; form-action 'self'";
    if (ctx.Request.Path.StartsWithSegments("/api"))
    {
        h["Cache-Control"] = "no-store";
        var m = ctx.Request.Method;
        if (!(HttpMethods.IsGet(m) || HttpMethods.IsHead(m) || HttpMethods.IsOptions(m)) && !ctx.Request.Path.StartsWithSegments("/api/v1"))
        {
            // CSRF defence in depth (cookie is SameSite=Strict): custom header + same-origin check.
            if (ctx.Request.Headers["X-Studio"] != "1") { ctx.Response.StatusCode = 400; return; }
            var origin = ctx.Request.Headers.Origin.ToString();
            if (origin.Length > 0 && (!Uri.TryCreate(origin, UriKind.Absolute, out var ou) || ou.Authority != ctx.Request.Host.Value))
            { ctx.Response.StatusCode = 403; return; }
        }
    }
    await next();
});
app.UseRateLimiter();
app.UseDefaultFiles();
app.UseStaticFiles(new StaticFileOptions
{
    OnPrepareResponse = c =>
    {
        // versioned third-party bundle: cache for a year; our own files: always revalidate (ETag)
        c.Context.Response.Headers.CacheControl = c.Context.Request.Path.StartsWithSegments("/lib")
            ? "public,max-age=31536000,immutable" : "no-cache";
    }
});
app.UseAuthentication();
app.UseAuthorization();

if (OperatingSystem.IsWindows())
    app.Lifetime.ApplicationStarted.Register(() =>
    {
        try { System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo("http://127.0.0.1:8080") { UseShellExecute = true }); }
        catch { /* browser could not be opened: user can open the address manually */ }
    });

app.MapGet("/health", () => Results.Ok(new { status = "ok" })).AllowAnonymous();

// ---------- auth ----------
if (!external)
{
app.MapPost("/api/auth/login", async (LoginRequest req, HttpContext ctx, AppDb db) =>
{
    var name = (req.Username ?? "").Trim().ToLowerInvariant();
    var u = await db.Users.FirstOrDefaultAsync(x => x.Username == name);
    if (u?.LockedUntil > DateTime.UtcNow)
    {
        await Audit.Log(db, ctx, "login_locked", user: name);
        return Api.Err(429, "حساب به‌دلیل تلاش‌های ناموفق موقتاً قفل شده است؛ چند دقیقه بعد دوباره تلاش کنید");
    }
    var ok = Pw.Verify(req.Password ?? "", u?.PasswordHash ?? Pw.Dummy) && u is { Disabled: false };
    if (!ok)
    {
        if (u != null)
        {
            u.FailedCount++;
            if (u.FailedCount >= 5) { u.LockedUntil = DateTime.UtcNow.AddMinutes(10); u.FailedCount = 0; }
            await db.SaveChangesAsync();
        }
        await Audit.Log(db, ctx, "login_failed", user: name.Length == 0 ? "anonymous" : name);
        return Api.Err(401, "نام کاربری یا رمز عبور نادرست است");
    }
    u!.FailedCount = 0;
    u.LockedUntil = null;
    await db.SaveChangesAsync();
    var identity = new ClaimsIdentity(
        [new Claim(ClaimTypes.Name, u.Username), new Claim(ClaimTypes.Role, u.Role), new Claim("uid", u.Id.ToString())],
        CookieAuthenticationDefaults.AuthenticationScheme);
    await ctx.SignInAsync(new ClaimsPrincipal(identity));
    await Audit.Log(db, ctx, "login", user: u.Username);
    return Results.Ok(new { username = u.Username, role = u.Role });
}).AllowAnonymous().RequireRateLimiting("login");

app.MapPost("/api/auth/logout", async (HttpContext ctx) => { await ctx.SignOutAsync(); return Results.Ok(); });
}

app.MapGet("/api/auth/me", (ClaimsPrincipal p) =>
    Results.Ok(new { username = p.Identity!.Name, role = p.FindFirstValue(ClaimTypes.Role), external }));

if (!external)
{
app.MapPost("/api/auth/password", async (PasswordRequest req, HttpContext ctx, AppDb db) =>
{
    var uid = int.Parse(ctx.User.FindFirstValue("uid")!);
    var u = await db.Users.FirstAsync(x => x.Id == uid);
    if (!Pw.Verify(req.Current ?? "", u.PasswordHash)) return Api.Err(400, "رمز فعلی نادرست است");
    if ((req.Next ?? "").Length < 10) return Api.Err(400, "رمز جدید باید حداقل ۱۰ نویسه باشد");
    u.PasswordHash = Pw.Hash(req.Next!);
    await db.SaveChangesAsync();
    await Audit.Log(db, ctx, "password_changed");
    return Results.Ok();
});

// ---------- users (admin) ----------
app.MapGet("/api/users", async (AppDb db) =>
    Results.Ok(await db.Users.AsNoTracking().OrderBy(u => u.Username)
        .Select(u => new { u.Id, u.Username, u.Role, u.Disabled, u.CreatedAt }).ToListAsync()))
    .RequireAuthorization("Admin");

app.MapPost("/api/users", async (CreateUserRequest req, HttpContext ctx, AppDb db) =>
{
    var name = (req.Username ?? "").Trim().ToLowerInvariant();
    if (!Regex.IsMatch(name, "^[a-z0-9._-]{3,32}$")) return Api.Err(400, "نام کاربری باید ۳ تا ۳۲ نویسه انگلیسی/عدد باشد");
    if ((req.Password ?? "").Length < 10) return Api.Err(400, "رمز عبور باید حداقل ۱۰ نویسه باشد");
    if (req.Role is not ("viewer" or "designer" or "admin")) return Api.Err(400, "نقش نامعتبر است");
    if (await db.Users.AnyAsync(x => x.Username == name)) return Api.Err(409, "این نام کاربری قبلاً وجود دارد");
    db.Users.Add(new User { Username = name, PasswordHash = Pw.Hash(req.Password!), Role = req.Role });
    await db.SaveChangesAsync();
    await Audit.Log(db, ctx, "user_created", detail: new { name, req.Role });
    return Results.Ok();
}).RequireAuthorization("Admin");

app.MapPost("/api/users/{id:int}/disabled", async (int id, DisableRequest req, HttpContext ctx, AppDb db, IMemoryCache cache) =>
{
    if (id.ToString() == ctx.User.FindFirstValue("uid")) return Api.Err(400, "نمی‌توانید حساب خودتان را غیرفعال کنید");
    var u = await db.Users.FirstOrDefaultAsync(x => x.Id == id);
    if (u is null) return Api.Err(404, "کاربر یافت نشد");
    u.Disabled = req.Disabled;
    await db.SaveChangesAsync();
    cache.Remove("u:" + id);
    await Audit.Log(db, ctx, req.Disabled ? "user_disabled" : "user_enabled", detail: new { u.Username });
    return Results.Ok();
}).RequireAuthorization("Admin");

app.MapPost("/api/users/{id:int}/role", async (int id, RoleRequest req, HttpContext ctx, AppDb db, IMemoryCache cache) =>
{
    if (id.ToString() == ctx.User.FindFirstValue("uid")) return Api.Err(400, "نقش حساب خودتان را نمی‌توانید تغییر دهید");
    if (req.Role is not ("viewer" or "designer" or "admin")) return Api.Err(400, "نقش نامعتبر است");
    var u = await db.Users.FirstOrDefaultAsync(x => x.Id == id);
    if (u is null) return Api.Err(404, "کاربر یافت نشد");
    u.Role = req.Role;
    await db.SaveChangesAsync();
    cache.Remove("u:" + id);   // the user's current session is rejected and must sign in again with the new role
    await Audit.Log(db, ctx, "user_role_changed", detail: new { u.Username, req.Role });
    return Results.Ok();
}).RequireAuthorization("Admin");

app.MapPost("/api/users/{id:int}/password", async (int id, ResetPasswordRequest req, HttpContext ctx, AppDb db, IMemoryCache cache) =>
{
    if ((req.Password ?? "").Length < 10) return Api.Err(400, "رمز جدید باید حداقل ۱۰ نویسه باشد");
    var u = await db.Users.FirstOrDefaultAsync(x => x.Id == id);
    if (u is null) return Api.Err(404, "کاربر یافت نشد");
    u.PasswordHash = Pw.Hash(req.Password!);
    u.FailedCount = 0; u.LockedUntil = null;
    await db.SaveChangesAsync();
    cache.Remove("u:" + id);
    await Audit.Log(db, ctx, "password_reset", detail: new { u.Username });
    return Results.Ok();
}).RequireAuthorization("Admin");
}

// ---------- API keys (admin) ----------
app.MapGet("/api/apikeys", async (AppDb db) =>
    Results.Ok(await db.ApiKeys.AsNoTracking().OrderByDescending(k => k.Id).Select(k => new { k.Id, k.Name, k.Prefix, k.CreatedBy, k.CreatedAt, k.LastUsedAt, k.Revoked }).ToListAsync()))
    .RequireAuthorization("Admin");

app.MapPost("/api/apikeys", async (ApiKeyRequest req, HttpContext ctx, AppDb db) =>
{
    var name = Clip(req.Name, 80);
    if (name.Length == 0) return Api.Err(400, "نام کلید الزامی است (مثلاً نام سیستمی که از آن استفاده می‌کند)");
    var raw = "bpmk_" + Base64Url.EncodeToString(RandomNumberGenerator.GetBytes(32));
    var k = new ApiKey { Name = name, Prefix = raw[..12], KeyHash = ApiKeyHandler.Hash(raw), CreatedBy = Api.UserName(ctx) };
    db.ApiKeys.Add(k);
    await db.SaveChangesAsync();
    await Audit.Log(db, ctx, "apikey_created", detail: new { name, k.Prefix });
    return Results.Ok(new { id = k.Id, name, key = raw });      // the only time the key is visible
}).RequireAuthorization("Admin");

app.MapPost("/api/apikeys/{id:long}/revoke", async (long id, HttpContext ctx, AppDb db) =>
{
    var k = await db.ApiKeys.FirstOrDefaultAsync(x => x.Id == id);
    if (k is null) return Api.Err(404, "کلید یافت نشد");
    k.Revoked = true;
    await db.SaveChangesAsync();
    await Audit.Log(db, ctx, "apikey_revoked", detail: new { k.Name, k.Prefix });
    return Results.Ok();
}).RequireAuthorization("Admin");

// ---------- workflow structure for the screen (ids of the steps, lanes, flows) ----------
app.MapGet("/api/diagrams/{id:guid}/versions/{n:int}/model", async (Guid id, int n, ClaimsPrincipal user, AppDb db, IMemoryCache cache) =>
{
    if (await IsHidden(db, user, id)) return Api.Err(404, "نمودار یافت نشد");
    var (model, err) = await LoadModel(db, cache, id, n);
    return model is null ? Api.Err(err!.Value.code, err.Value.msg) : Results.Ok(WorkflowModelBuilder.Describe(model));
});

// ---------- /api/v1: read-only structure API for other systems (API key) ----------
// A case should remember the workflow id + version number it started with; "latest" is only for convenience.
var v1 = app.MapGroup("/api/v1").RequireAuthorization("ApiKey").RequireRateLimiting("apikey");

v1.MapGet("/workflows", async (AppDb db) =>
{
    var rows = await db.Diagrams.AsNoTracking().Where(d => !d.Archived).OrderBy(d => d.SystemName).ThenBy(d => d.Title).Take(1000).ToListAsync();
    return Results.Ok(rows.Select(d => new { id = d.Id, name = d.Title, system = d.SystemName, actor = d.Actor, role = d.Role, headVersion = d.HeadVersion, updatedAt = d.UpdatedAt }));
});

v1.MapGet("/workflows/{id:guid}", async (Guid id, AppDb db) =>
{
    var d = await db.Diagrams.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id && !x.Archived);
    if (d is null) return Api.Err(404, "workflow not found");
    var versions = await db.Versions.AsNoTracking().Where(v => v.DiagramId == id).OrderByDescending(v => v.Number)
        .Select(v => new { number = v.Number, message = v.Message, author = v.Author, createdAt = v.CreatedAt }).ToListAsync();
    return Results.Ok(new { id = d.Id, name = d.Title, system = d.SystemName, actor = d.Actor, role = d.Role, description = d.Description, headVersion = d.HeadVersion, versions });
});

v1.MapGet("/workflows/{id:guid}/versions/{ver}/model", async (Guid id, string ver, AppDb db, IMemoryCache cache) =>
{
    var (n, e) = await ResolveVersion(db, id, ver); if (e is not null) return Api.Err(e.Value.code, e.Value.msg);
    var (model, err) = await LoadModel(db, cache, id, n);
    return model is null ? Api.Err(err!.Value.code, err.Value.msg) : Results.Ok(new { workflowId = id, version = n, model = WorkflowModelBuilder.Describe(model) });
});

v1.MapGet("/workflows/{id:guid}/versions/{ver}/start", async (Guid id, string ver, AppDb db, IMemoryCache cache) =>
{
    var (n, e) = await ResolveVersion(db, id, ver); if (e is not null) return Api.Err(e.Value.code, e.Value.msg);
    var (model, err) = await LoadModel(db, cache, id, n);
    return model is null ? Api.Err(err!.Value.code, err.Value.msg) : Results.Ok(new { workflowId = id, version = n, starts = WorkflowModelBuilder.Start(model) });
});

v1.MapGet("/workflows/{id:guid}/versions/{ver}/steps/{stepId}/next", async (Guid id, string ver, string stepId, AppDb db, IMemoryCache cache) =>
{
    var (n, e) = await ResolveVersion(db, id, ver); if (e is not null) return Api.Err(e.Value.code, e.Value.msg);
    var (model, err) = await LoadModel(db, cache, id, n);
    if (model is null) return Api.Err(err!.Value.code, err.Value.msg);
    if (!model.Nodes.TryGetValue(stepId, out var node)) return Api.Err(404, "step not found in this version");
    return Results.Ok(new { workflowId = id, version = n, result = WorkflowModelBuilder.Next(model, node) });
});

// returns (and creates once) the read-only poster link of a version; append &at=<stepId>&case=<label> to show where a case is
v1.MapPost("/workflows/{id:guid}/versions/{ver}/poster-link", async (Guid id, string ver, HttpContext ctx, AppDb db) =>
{
    var (n, e) = await ResolveVersion(db, id, ver); if (e is not null) return Api.Err(e.Value.code, e.Value.msg);
    if (!await db.Versions.AnyAsync(v => v.DiagramId == id && v.Number == n)) return Api.Err(404, "version not found");
    var share = await db.Shares.FirstOrDefaultAsync(x => x.DiagramId == id && x.VersionNumber == n && !x.Revoked);
    if (share is null)
    {
        share = new ShareLink { Token = Base64Url.EncodeToString(RandomNumberGenerator.GetBytes(24)), DiagramId = id, VersionNumber = n, CreatedBy = Api.UserName(ctx) };
        db.Shares.Add(share);
        await db.SaveChangesAsync();
        await Audit.Log(db, ctx, "share_created", id, new { version = n, via = "api" });
    }
    return Results.Ok(new { version = n, token = share.Token, url = $"{ctx.Request.Scheme}://{ctx.Request.Host}{ctx.Request.PathBase}/poster.html?t={share.Token}" });
});

app.MapGet("/api/audit", async (AppDb db) =>
    Results.Ok(await db.AuditEvents.AsNoTracking().OrderByDescending(a => a.Id).Take(300).ToListAsync()))
    .RequireAuthorization("Admin");

// ---------- diagrams ----------
app.MapGet("/api/diagrams", async (bool? archived, HttpContext ctx, AppDb db) =>
{
    var wantArchived = archived == true;
    if (wantArchived && !ctx.User.IsInRole("admin")) return Api.Err(403, "فقط مدیر می‌تواند بایگانی را ببیند");
    var rows = await db.Diagrams.AsNoTracking().Where(d => d.Archived == wantArchived).OrderByDescending(d => d.UpdatedAt).Take(500).ToListAsync();
    return Results.Ok(rows.Select(Dto));   // searching/sorting happens in the browser: instant, no server round-trips
});

static string Clip(string? v, int max) { v = (v ?? "").Trim(); return v.Length > max ? v[..max] : v; }

app.MapPost("/api/diagrams", async (CreateDiagramRequest req, HttpContext ctx, AppDb db) =>
{
    var title = Clip(req.Title, 120);
    var system = Clip(req.SystemName, 80);
    if (title.Length == 0) return Api.Err(400, "نام گردش کار الزامی است");
    if (system.Length == 0) return Api.Err(400, "سامانه (پروژه) الزامی است");
    var xml = string.IsNullOrWhiteSpace(req.Xml) ? XmlGuard.Blank() : req.Xml;
    if (XmlGuard.Validate(xml) is { } err) return Api.Err(400, err);
    var user = Api.UserName(ctx);
    var d = new Diagram
    {
        Title = title, SystemName = system, Actor = Clip(req.Actor, 80), Role = Clip(req.Role, 80),
        Description = Clip(req.Description, 500), CreatedBy = user, UpdatedBy = user, HeadVersion = 1   // dates are set by the server
    };
    db.Diagrams.Add(d);
    db.Versions.Add(new DiagramVersion
    {
        DiagramId = d.Id, Number = 1, Xml = xml, Message = "ایجاد نمودار", Author = user,
        ContentHash = XmlGuard.Hash(xml), ParentHash = "", SizeBytes = xml.Length
    });
    await db.SaveChangesAsync();
    await Audit.Log(db, ctx, "diagram_created", d.Id, new { title, system });
    return Results.Ok(Dto(d));
}).RequireAuthorization("Designer");

app.MapGet("/api/diagrams/{id:guid}", async (Guid id, HttpContext ctx, AppDb db) =>
{
    var d = await db.Diagrams.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id);
    return d is null || (d.Archived && !ctx.User.IsInRole("admin")) ? Api.Err(404, "نمودار یافت نشد") : Results.Ok(Dto(d));
});

app.MapPatch("/api/diagrams/{id:guid}", async (Guid id, PatchDiagramRequest req, HttpContext ctx, AppDb db) =>
{
    var d = await db.Diagrams.FirstOrDefaultAsync(x => x.Id == id);
    if (d is null) return Api.Err(404, "نمودار یافت نشد");
    var title = req.Title is null ? d.Title : Clip(req.Title, 120);
    var system = req.SystemName is null ? d.SystemName : Clip(req.SystemName, 80);
    if (title.Length == 0 || system.Length == 0) return Api.Err(400, "نام گردش کار و سامانه الزامی است");
    d.Title = title; d.SystemName = system;
    if (req.Actor != null) d.Actor = Clip(req.Actor, 80);
    if (req.Role != null) d.Role = Clip(req.Role, 80);
    if (req.Description != null) d.Description = Clip(req.Description, 500);
    await db.SaveChangesAsync();
    await Audit.Log(db, ctx, "diagram_updated", id, new { title, system });
    return Results.Ok(Dto(d));
}).RequireAuthorization("Designer");

app.MapPost("/api/diagrams/{id:guid}/archive", async (Guid id, HttpContext ctx, AppDb db) =>
{
    var d = await db.Diagrams.FirstOrDefaultAsync(x => x.Id == id);
    if (d is null) return Api.Err(404, "نمودار یافت نشد");
    d.Archived = true;   // reversible: every version stays, share links stop working
    await db.SaveChangesAsync();
    await Audit.Log(db, ctx, "diagram_archived", id, new { d.Title });
    return Results.Ok();
}).RequireAuthorization("Admin");

app.MapPost("/api/diagrams/{id:guid}/restore", async (Guid id, HttpContext ctx, AppDb db) =>
{
    var d = await db.Diagrams.FirstOrDefaultAsync(x => x.Id == id);
    if (d is null) return Api.Err(404, "نمودار یافت نشد");
    d.Archived = false;
    await db.SaveChangesAsync();
    await Audit.Log(db, ctx, "diagram_restored", id, new { d.Title });
    return Results.Ok();
}).RequireAuthorization("Admin");

// Permanent delete: only for an already-archived diagram, only after typing its exact name. The audit trail keeps a record.
app.MapDelete("/api/diagrams/{id:guid}", async (Guid id, [FromBody] PurgeRequest req, HttpContext ctx, AppDb db) =>
{
    var d = await db.Diagrams.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id);
    if (d is null) return Api.Err(404, "نمودار یافت نشد");
    if (!d.Archived) return Api.Err(409, "ابتدا گردش کار را بایگانی کنید");
    if (!string.Equals((req.ConfirmTitle ?? "").Trim(), d.Title, StringComparison.Ordinal))
        return Api.Err(400, "نام تایپ‌شده با نام گردش کار یکی نیست");
    var strategy = db.Database.CreateExecutionStrategy();
    await strategy.ExecuteAsync(async () =>
    {
        await using var tx = await db.Database.BeginTransactionAsync();
        // lets the SQL Server trigger accept deletes for THIS diagram only, inside this transaction only
        await db.Database.ExecuteSqlRawAsync("EXEC sp_set_session_context @key = N'purge_diagram', @value = {0};", id.ToString().ToUpperInvariant());
        await db.Versions.Where(v => v.DiagramId == id).ExecuteDeleteAsync();
        await db.Tags.Where(t => t.DiagramId == id).ExecuteDeleteAsync();
        await db.Shares.Where(x => x.DiagramId == id).ExecuteDeleteAsync();
        await db.Diagrams.Where(x => x.Id == id).ExecuteDeleteAsync();
        await db.Database.ExecuteSqlRawAsync("EXEC sp_set_session_context @key = N'purge_diagram', @value = NULL;");
        await tx.CommitAsync();
    });
    await Audit.Log(db, ctx, "diagram_purged", id, new { d.Title, system = d.SystemName });
    return Results.Ok();
}).RequireAuthorization("Admin");

// ---------- versions (the git-like part) ----------
app.MapGet("/api/diagrams/{id:guid}/versions", async (Guid id, ClaimsPrincipal user, AppDb db) =>
{
    if (await IsHidden(db, user, id)) return Api.Err(404, "نمودار یافت نشد");
    var vs = await db.Versions.AsNoTracking().Where(v => v.DiagramId == id).OrderByDescending(v => v.Number)
        .Select(v => new { v.Number, v.Message, v.Author, v.CreatedAt, v.ContentHash, v.Added, v.Removed, v.Changed, v.Moved, v.SizeBytes })
        .ToListAsync();   // Xml column is NOT loaded here: keeps the list fast
    var tags = await db.Tags.AsNoTracking().Where(t => t.DiagramId == id).ToListAsync();
    return Results.Ok(vs.Select(v => new
    {
        number = v.Number, message = v.Message, author = v.Author, createdAt = v.CreatedAt,
        hash = v.ContentHash[..8], added = v.Added, removed = v.Removed, changed = v.Changed, moved = v.Moved,
        sizeBytes = v.SizeBytes, tags = tags.Where(t => t.VersionNumber == v.Number).Select(t => t.Name)
    }));
});

app.MapGet("/api/diagrams/{id:guid}/versions/{n:int}", async (Guid id, int n, ClaimsPrincipal user, AppDb db) =>
{
    if (await IsHidden(db, user, id)) return Api.Err(404, "نمودار یافت نشد");
    var v = await db.Versions.AsNoTracking().FirstOrDefaultAsync(x => x.DiagramId == id && x.Number == n);
    if (v is null) return Api.Err(404, "نسخه یافت نشد");
    return Results.Ok(new { number = v.Number, message = v.Message, author = v.Author, createdAt = v.CreatedAt, hash = v.ContentHash[..8], xml = v.Xml });
});

app.MapPost("/api/diagrams/{id:guid}/versions", (Guid id, SaveVersionRequest req, HttpContext ctx, AppDb db) =>
    Commit(db, ctx, id, req.Xml, req.Message, req.BaseVersion, "version_saved"))
    .RequireAuthorization("Designer");

app.MapPost("/api/diagrams/{id:guid}/versions/{n:int}/restore", async (Guid id, int n, RestoreRequest req, HttpContext ctx, AppDb db) =>
{
    var src = await db.Versions.AsNoTracking().FirstOrDefaultAsync(x => x.DiagramId == id && x.Number == n);
    if (src is null) return Api.Err(404, "نسخه یافت نشد");
    var msg = string.IsNullOrWhiteSpace(req.Message) ? $"بازگردانی به نسخه {n}" : req.Message;
    return await Commit(db, ctx, id, src.Xml, msg, req.BaseVersion, "version_restored");
}).RequireAuthorization("Designer");

// What would change if I saved now? (shown in the save dialog)
app.MapPost("/api/diagrams/{id:guid}/preview", async (Guid id, PreviewRequest req, AppDb db) =>
{
    if (XmlGuard.Validate(req.Xml) is { } err) return Api.Err(400, err);
    var d = await db.Diagrams.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id);
    if (d is null) return Api.Err(404, "نمودار یافت نشد");
    var head = await db.Versions.AsNoTracking().FirstAsync(v => v.DiagramId == id && v.Number == d.HeadVersion);
    return Results.Ok(new { headVersion = d.HeadVersion, items = BpmnDiff.Compare(head.Xml, req.Xml!) });
}).RequireAuthorization("Designer");

app.MapGet("/api/diagrams/{id:guid}/diff", async (Guid id, [FromQuery(Name = "from")] int fromVersion, [FromQuery(Name = "to")] int toVersion, ClaimsPrincipal user, AppDb db) =>
{
    if (await IsHidden(db, user, id)) return Api.Err(404, "نمودار یافت نشد");
    var vs = await db.Versions.AsNoTracking().Where(v => v.DiagramId == id && (v.Number == fromVersion || v.Number == toVersion)).ToListAsync();
    var a = vs.FirstOrDefault(v => v.Number == fromVersion);
    var b = vs.FirstOrDefault(v => v.Number == toVersion);
    if (a is null || b is null) return Api.Err(404, "نسخه یافت نشد");
    return Results.Ok(new { fromVersion, toVersion, fromXml = a.Xml, toXml = b.Xml, items = BpmnDiff.Compare(a.Xml, b.Xml) });
});

// ---------- tags ----------
app.MapPost("/api/diagrams/{id:guid}/tags", async (Guid id, TagRequest req, HttpContext ctx, AppDb db) =>
{
    var name = (req.Name ?? "").Trim();
    if (!Regex.IsMatch(name, @"^[\p{L}\p{N}_\-. ]{1,40}$")) return Api.Err(400, "نام برچسب نامعتبر است");
    if (!await db.Versions.AnyAsync(v => v.DiagramId == id && v.Number == req.Version)) return Api.Err(404, "نسخه یافت نشد");
    if (await db.Tags.AnyAsync(t => t.DiagramId == id && t.Name == name)) return Api.Err(409, "این برچسب قبلاً روی نسخه‌ای گذاشته شده است");
    db.Tags.Add(new VersionTag { DiagramId = id, Name = name, VersionNumber = req.Version, CreatedBy = Api.UserName(ctx) });
    await db.SaveChangesAsync();
    await Audit.Log(db, ctx, "tag_created", id, new { name, req.Version });
    return Results.Ok();
}).RequireAuthorization("Designer");

app.MapDelete("/api/diagrams/{id:guid}/tags/{name}", async (Guid id, string name, HttpContext ctx, AppDb db) =>
{
    var t = await db.Tags.FirstOrDefaultAsync(x => x.DiagramId == id && x.Name == name);
    if (t is null) return Api.Err(404, "برچسب یافت نشد");
    db.Tags.Remove(t);
    await db.SaveChangesAsync();
    await Audit.Log(db, ctx, "tag_deleted", id, new { name });
    return Results.Ok();
}).RequireAuthorization("Designer");

// ---------- share links (read-only poster) ----------
app.MapGet("/api/diagrams/{id:guid}/shares", async (Guid id, AppDb db) =>
    Results.Ok(await db.Shares.AsNoTracking().Where(s => s.DiagramId == id).OrderByDescending(s => s.Id)
        .Select(s => new { s.Id, s.Token, s.VersionNumber, s.CreatedBy, s.CreatedAt, s.Revoked }).ToListAsync()))
    .RequireAuthorization("Designer");

app.MapPost("/api/diagrams/{id:guid}/shares", async (Guid id, ShareRequest req, HttpContext ctx, AppDb db) =>
{
    if (!await db.Versions.AnyAsync(v => v.DiagramId == id && v.Number == req.Version)) return Api.Err(404, "نسخه یافت نشد");
    if (await db.Diagrams.AnyAsync(d => d.Id == id && d.Archived)) return Api.Err(409, "این نمودار بایگانی شده است");
    var token = Base64Url.EncodeToString(RandomNumberGenerator.GetBytes(24));
    db.Shares.Add(new ShareLink { Token = token, DiagramId = id, VersionNumber = req.Version, CreatedBy = Api.UserName(ctx) });
    await db.SaveChangesAsync();
    await Audit.Log(db, ctx, "share_created", id, new { req.Version });
    return Results.Ok(new { token });
}).RequireAuthorization("Designer");

app.MapPost("/api/shares/{shareId:long}/revoke", async (long shareId, HttpContext ctx, AppDb db) =>
{
    var s = await db.Shares.FirstOrDefaultAsync(x => x.Id == shareId);
    if (s is null) return Api.Err(404, "پیوند یافت نشد");
    s.Revoked = true;
    await db.SaveChangesAsync();
    await Audit.Log(db, ctx, "share_revoked", s.DiagramId);
    return Results.Ok();
}).RequireAuthorization("Designer");

app.MapGet("/api/public/{token}", async (string token, HttpContext ctx, AppDb db) =>
{
    ctx.Response.Headers["X-Robots-Tag"] = "noindex";
    if (token.Length > 64) return Api.Err(404, "پیوند معتبر نیست یا لغو شده است");
    var s = await db.Shares.AsNoTracking().FirstOrDefaultAsync(x => x.Token == token && !x.Revoked);
    if (s is null) return Api.Err(404, "پیوند معتبر نیست یا لغو شده است");
    var d = await db.Diagrams.AsNoTracking().FirstAsync(x => x.Id == s.DiagramId);
    if (d.Archived) return Api.Err(404, "پیوند معتبر نیست یا لغو شده است");
    var v = await db.Versions.AsNoTracking().FirstAsync(x => x.DiagramId == s.DiagramId && x.Number == s.VersionNumber);
    return Results.Ok(new { title = d.Title, system = d.SystemName, number = v.Number, createdAt = v.CreatedAt, author = v.Author, hash = v.ContentHash[..8], xml = v.Xml, style = await StyleStore.Load(db) });
}).AllowAnonymous().RequireRateLimiting("public");

// ---------- workspace diagram style ----------
app.MapGet("/api/settings/style", async (AppDb db) => Results.Ok(await StyleStore.Load(db)));

app.MapPut("/api/settings/style", async (DiagramStyle req, HttpContext ctx, AppDb db) =>
{
    if (StyleStore.Validate(req) is { } err) return Api.Err(400, err);
    var json = System.Text.Json.JsonSerializer.Serialize(StyleStore.Merge(req));
    var row = await db.Settings.FirstOrDefaultAsync(x => x.Key == StyleStore.Key);
    if (row is null) db.Settings.Add(new AppSetting { Key = StyleStore.Key, Value = json, UpdatedBy = Api.UserName(ctx) });
    else { row.Value = json; row.UpdatedAt = DateTime.UtcNow; row.UpdatedBy = Api.UserName(ctx); }
    await db.SaveChangesAsync();
    await Audit.Log(db, ctx, "style_updated");
    return Results.Ok(StyleStore.Merge(req));
}).RequireAuthorization("Designer");

app.Run();

// ---------- helpers ----------
static object Dto(Diagram d) => new
{
    id = d.Id, title = d.Title, system = d.SystemName, actor = d.Actor, role = d.Role, description = d.Description, headVersion = d.HeadVersion,
    createdBy = d.CreatedBy, createdAt = d.CreatedAt, updatedBy = d.UpdatedBy, updatedAt = d.UpdatedAt, archived = d.Archived
};

// "latest" (or a number) -> a concrete version number of a non-archived workflow
static async Task<(int n, (int code, string msg)? err)> ResolveVersion(AppDb db, Guid id, string ver)
{
    var d = await db.Diagrams.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id && !x.Archived);
    if (d is null) return (0, (404, "workflow not found"));
    if (ver.Equals("latest", StringComparison.OrdinalIgnoreCase)) return (d.HeadVersion, null);
    return int.TryParse(ver, out var n) && n >= 1 && n <= d.HeadVersion ? (n, null) : (0, (404, "version not found"));
}

// parsed structure of one (immutable) version, cached
static async Task<(WorkflowModel? model, (int code, string msg)? err)> LoadModel(AppDb db, IMemoryCache cache, Guid id, int n)
{
    var key = $"model:{id}:{n}";
    if (cache.TryGetValue(key, out WorkflowModel? cached) && cached is not null) return (cached, null);
    var xml = await db.Versions.AsNoTracking().Where(v => v.DiagramId == id && v.Number == n).Select(v => v.Xml).FirstOrDefaultAsync();
    if (xml is null) return (null, (404, "version not found"));
    try
    {
        var model = WorkflowModelBuilder.Build(xml);
        cache.Set(key, model, TimeSpan.FromMinutes(30));
        return (model, null);
    }
    catch (Exception) { return (null, (422, "the BPMN file could not be read")); }
}

static async Task<bool> IsHidden(AppDb db, ClaimsPrincipal user, Guid id)
{
    var archived = await db.Diagrams.AsNoTracking().Where(d => d.Id == id).Select(d => (bool?)d.Archived).FirstOrDefaultAsync();
    return archived is null || (archived == true && !user.IsInRole("admin"));
}

static string RandomPassword()
{
    const string chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
    return new string(Enumerable.Range(0, 18).Select(_ => chars[RandomNumberGenerator.GetInt32(chars.Length)]).ToArray());
}

// Creates version head+1 from xml. Rejects stale saves (optimistic concurrency) and empty commits.
static async Task<IResult> Commit(AppDb db, HttpContext ctx, Guid id, string? xml, string? message, int baseVersion, string action)
{
    var d = await db.Diagrams.FirstOrDefaultAsync(x => x.Id == id);
    if (d is null) return Api.Err(404, "نمودار یافت نشد");
    if (d.Archived) return Api.Err(409, "این نمودار بایگانی شده است");
    if (d.HeadVersion != baseVersion)
        return Results.Json(new { error = $"در این فاصله نسخه v{d.HeadVersion} توسط شخص دیگری ثبت شده است", headVersion = d.HeadVersion }, statusCode: 409);
    if (XmlGuard.Validate(xml) is { } err) return Api.Err(400, err);

    var head = await db.Versions.AsNoTracking().FirstAsync(v => v.DiagramId == id && v.Number == d.HeadVersion);
    var hash = XmlGuard.Hash(xml!);
    if (hash == head.ContentHash) return Results.Ok(new { unchanged = true, version = head.Number });

    var items = BpmnDiff.Compare(head.Xml, xml!);
    var msg = (message ?? "").Trim();
    if (msg.Length == 0) msg = "ذخیره تغییرات";
    var user = Api.UserName(ctx);
    var v = new DiagramVersion
    {
        DiagramId = id, Number = d.HeadVersion + 1, Xml = xml!, Message = msg[..Math.Min(200, msg.Length)], Author = user,
        ContentHash = hash, ParentHash = head.ContentHash, SizeBytes = xml!.Length,
        Added = items.Count(i => i.Kind == "added"), Removed = items.Count(i => i.Kind == "removed"),
        Changed = items.Count(i => i.Kind == "changed"), Moved = items.Count(i => i.Kind == "moved")
    };
    db.Versions.Add(v);
    d.HeadVersion = v.Number;
    d.UpdatedAt = DateTime.UtcNow;
    d.UpdatedBy = user;
    try { await db.SaveChangesAsync(); }
    catch (DbUpdateException)
    {
        return Api.Err(409, "هم‌زمان نسخه دیگری ثبت شد؛ صفحه را دوباره بارگذاری کنید");
    }
    await Audit.Log(db, ctx, action, id, new { version = v.Number, message = v.Message });
    return Results.Ok(new { unchanged = false, version = v.Number, hash = hash[..8], added = v.Added, removed = v.Removed, changed = v.Changed, moved = v.Moved });
}
