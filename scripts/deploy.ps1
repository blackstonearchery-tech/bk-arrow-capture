param(
  [string]$ProjectRoot = (Split-Path -Parent $PSScriptRoot),
  [string]$SiteId = '035d4072-8ac8-4c89-8aea-7a649390380d'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

Push-Location $ProjectRoot
try {
  Write-Host '1/4 Running JavaScript syntax checks...'
  foreach ($js in 'supabase-auth.js', 'benchmark.js', 'captures.js', 'app.js', 'zip.js', 'sw.js') {
    node --check $js
    if ($LASTEXITCODE -ne 0) {
      throw "Syntax check failed for $js"
    }
  }

  Write-Host '2/4 Verifying app shell assets exist...'
  $requiredAssets = @(
    'index.html',
    'styles.css',
    'zip.js',
    'supabase-auth.js',
    'benchmark.js',
    'captures.js',
    'app.js',
    'manifest.json',
    'sw.js',
    'logo-mark.png',
    'favicon.png',
    'icon-192.png',
    'icon-512.png',
    'apple-touch-icon.png'
  )
  foreach ($asset in $requiredAssets) {
    if (-not (Test-Path -LiteralPath $asset)) {
      throw "Missing required asset: $asset"
    }
  }

  Write-Host '3/4 Checking Netlify CLI login & linking site...'
  $statusOut = npx -y netlify-cli status 2>&1 | Out-String
  if ($statusOut -match 'Not logged in') {
    Write-Host 'Not logged in to Netlify CLI. Run this once first:'
    Write-Host '  npx netlify-cli login'
    exit 1
  }

  if (-not (Test-Path -LiteralPath '.netlify\state.json')) {
    Write-Host "Linking directory to Netlify site $SiteId (bk-arrow-capture)..."
    npx -y netlify-cli link --id $SiteId
    if ($LASTEXITCODE -ne 0) {
      throw 'Failed to link Netlify site.'
    }
  }

  Write-Host '4/4 Deploying to Netlify production...'
  npx -y netlify-cli deploy --prod --dir . --site $SiteId
  if ($LASTEXITCODE -ne 0) {
    throw 'Production deploy failed.'
  }

  Write-Host 'Done! Production deploy published to https://bk-arrow-capture.netlify.app'
} finally {
  Pop-Location
}
