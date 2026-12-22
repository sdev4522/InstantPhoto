<!DOCTYPE html>
<html lang="{{ $lang ?? 'en' }}">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>@yield('title') · TurantPhoto</title>
<style>
:root{--bg:#fff;--fg:#18181b;--muted:#71717a;--line:#e4e4e7;--brand:#e11d48}
@media (prefers-color-scheme:dark){:root{--bg:#09090b;--fg:#fafafa;--muted:#a1a1aa;--line:#27272a}}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.65 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:720px;margin:0 auto;padding:40px 20px 80px}
h1{font-size:28px;line-height:1.2;margin:0 0 4px}h2{font-size:18px;margin:32px 0 8px}
.muted{color:var(--muted);font-size:14px}a{color:var(--brand)}
li{margin:4px 0}.box{border:1px solid var(--line);border-radius:12px;padding:16px 20px;margin:20px 0}
</style>
</head>
<body><main>@yield('body')</main></body>
</html>
