param(
  [ValidateRange(1, 65535)]
  [int]$Port = 8000
)

$routes = @{
  '/' = 'index.html'
  '/index.html' = 'index.html'
  '/research-logs.html' = 'research-logs.html'
  '/backend/research-config.js' = 'backend/research-config.js'
  '/css/style.css' = 'css/style.css'
  '/css/research-logs.css' = 'css/research-logs.css'
  '/js/data.js' = 'js/data.js'
  '/js/event-logger.js' = 'js/event-logger.js'
  '/js/metrics.js' = 'js/metrics.js'
  '/js/app.js' = 'js/app.js'
  '/js/research-logs.js' = 'js/research-logs.js'
}

$contentTypes = @{
  '.css' = 'text/css; charset=utf-8'
  '.html' = 'text/html; charset=utf-8'
  '.js' = 'text/javascript; charset=utf-8'
}

$listener = [System.Net.HttpListener]::new()
$listener.Prefixes.Add("http://127.0.0.1:$Port/")

try {
  $listener.Start()
  Write-Host "Research website: http://localhost:$Port/"
  Write-Host 'Only allowlisted website files are served. Press Ctrl+C to stop.'

  while ($listener.IsListening) {
    $context = $listener.GetContext()
    $response = $context.Response
    $path = [Uri]::UnescapeDataString($context.Request.Url.AbsolutePath)

    $response.Headers['X-Content-Type-Options'] = 'nosniff'
    $response.Headers['Referrer-Policy'] = 'strict-origin-when-cross-origin'
    $response.Headers['Cache-Control'] = 'no-store'

    if ($context.Request.HttpMethod -notin @('GET', 'HEAD')) {
      $response.StatusCode = 405
      $response.Headers['Allow'] = 'GET, HEAD'
      $response.Close()
      continue
    }

    if (-not $routes.ContainsKey($path)) {
      $response.StatusCode = 404
      $response.Close()
      continue
    }

    $filePath = Join-Path $PSScriptRoot $routes[$path]
    if (-not (Test-Path -LiteralPath $filePath -PathType Leaf)) {
      $response.StatusCode = 404
      $response.Close()
      continue
    }

    $bytes = [System.IO.File]::ReadAllBytes($filePath)
    $extension = [System.IO.Path]::GetExtension($filePath).ToLowerInvariant()
    $response.ContentType = $contentTypes[$extension]
    $response.ContentLength64 = $bytes.Length
    $response.StatusCode = 200
    if ($context.Request.HttpMethod -eq 'GET') {
      $response.OutputStream.Write($bytes, 0, $bytes.Length)
    }
    $response.Close()
  }
}
finally {
  if ($listener.IsListening) {
    $listener.Stop()
  }
  $listener.Close()
}