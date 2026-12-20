# اجرا در کنار یک سایت دیگر

## الف) زیردامنه
`https://bpmn.site.ir` با HTTPS و `BEHIND_PROXY=true`. بدون هیچ تغییر دیگر.

## ب) زیر یک مسیر از سایت اصلی + ورود یکپارچه
۱. `BASE_PATH=/bpmn` (برنامه همه‌ی آدرس‌هایش را نسبت به همین مسیر می‌سازد؛ `/bpmn` به `/bpmn/` هدایت می‌شود).
۲. حالت ورود یکپارچه (سایت اصلی کاربر را وارد می‌کند و نامش را در هدر می‌فرستد):
```
Auth__Mode=TrustedHeader
Auth__SharedKey=<رمز تصادفی حداقل ۲۴ نویسه>
# اختیاری: Auth__UserHeader (X-Auth-User)، Auth__RoleHeader (X-Auth-Role)، Auth__KeyHeader (X-Auth-Key)
```
در این حالت صفحه‌ی ورود، تغییر رمز و مدیریت کاربران کنار می‌رود؛ نقش از هدر می‌آید (`viewer` | `designer` | `admin`؛ هر مقدار دیگر = `viewer`). درخواست بدون رمز مشترک ناشناس است.

نمونه برای سایت .NET با YARP:
```csharp
builder.Services.AddReverseProxy()
  .LoadFromMemory(
    new[] { new RouteConfig { RouteId = "bpmn", ClusterId = "bpmn", Match = new() { Path = "/bpmn/{**rest}" }, AuthorizationPolicy = "default" } },
    new[] { new ClusterConfig { ClusterId = "bpmn", Destinations = new Dictionary<string, DestinationConfig> { ["d"] = new() { Address = "http://bpmn-studio:8080/" } } } })
  .AddTransforms(ctx =>
  {
    if (ctx.Route.RouteId != "bpmn") return;
    ctx.AddRequestTransform(t =>
    {
      var u = t.HttpContext.User;
      foreach (var h in new[] { "X-Auth-User", "X-Auth-Role", "X-Auth-Key" }) t.ProxyRequest.Headers.Remove(h);   // never trust what the browser sent
      t.ProxyRequest.Headers.Add("X-Auth-User", u.Identity?.Name ?? "");
      t.ProxyRequest.Headers.Add("X-Auth-Role", u.IsInRole("Admins") ? "admin" : u.IsInRole("Staff") ? "designer" : "viewer");
      t.ProxyRequest.Headers.Add("X-Auth-Key", builder.Configuration["Bpmn:SharedKey"]!);
      return ValueTask.CompletedTask;
    });
  });
```
(مسیر `/bpmn` را حذف نکنید؛ برنامه خودش با `BASE_PATH` آن را می‌شناسد.)

**چک‌لیست امنیتی:** پورت برنامه فقط از سایت اصلی در دسترس باشد (شبکه‌ی داخلی/localhost)؛ رمز مشترک را در سایت اصلی و برنامه یکسان و محرمانه نگه دارید؛ پروکسی هدرهای `X-Auth-*` ورودی را پاک کند؛ لینک‌های عمومی پوستر و مسیرهای `/api/v1` (کلید API) را در سایت اصلی بدون الزام ورود عبور دهید یا مستقیم از برنامه سرو کنید.

## ج) داخل پروژه‌ی .NET سایت (ماژول)
هنوز انجام نشده؛ برای آن باید روش ورود و نوع پروژه‌ی سایت مقصد مشخص شود (کد باید به کتابخانه‌ی `AddBpmnStudio()` / `MapBpmnStudio()` تبدیل شود).
